#include "dsh_frame_forwarding.h"
#import <IOSurface/IOSurface.h>
#import <Metal/Metal.h>
#include <cstring>
#include <node_api.h>
#include <string>
// Each tab owns a separate SDK connection. Electron invokes these functions on
// its main thread.
struct Producer {
  dsh_frame_forwarding_client *channel = nullptr;
  void close() {
    if (channel)
      dsh_frame_forwarding_close(channel);
    channel = nullptr;
  }
  ~Producer() { close(); }
};
static id<MTLDevice> device;
static id<MTLCommandQueue> queue;
static std::string asString(napi_env e, napi_value a) {
  size_t n = 0;
  napi_get_value_string_utf8(e, a, nullptr, 0, &n);
  std::string s(n + 1, 0);
  napi_get_value_string_utf8(e, a, s.data(), n + 1, &n);
  s.resize(n);
  return s;
}
#define FAIL(m)                                                                \
  {                                                                            \
    napi_throw_error(e, nullptr, m);                                           \
    return nullptr;                                                            \
  }
#define ARGS(N)                                                                \
  napi_value a[N] = {};                                                        \
  size_t count = N;                                                            \
  napi_value self;                                                             \
  napi_get_cb_info(e, info, &count, a, &self, nullptr);                        \
  if (count < N && (N > 1))                                                    \
    FAIL("Missing arguments") \
  Producer *owner = nullptr;                       \
  if (napi_unwrap(e, self, (void **)&owner) != napi_ok || !owner)              \
    FAIL("Invalid producer") \
  auto &client = owner->channel;                    \
  napi_value res;                                                              \
  napi_get_undefined(e, &res);
static napi_value start(napi_env e, napi_callback_info info) {
  ARGS(1)
  if (!count)
    FAIL("Missing argument")
  if (client)
    FAIL("already connected")
  if (!device) {
    device = MTLCreateSystemDefaultDevice();
    queue = [device newCommandQueue];
  }
  if (!queue)
    FAIL("no Metal")
  char err[512] = {};
  client =
      dsh_frame_forwarding_connect(asString(e, a[0]).c_str(), err, sizeof(err));
  if (!client)
    FAIL(err)
  napi_create_string_utf8(e, device.name.UTF8String, NAPI_AUTO_LENGTH, &res);
  return res;
}
static napi_value poll(napi_env e, napi_callback_info info) {
  ARGS(1)
  if (!client)
    return res;
  dsh_frame_forwarding_event msg = {};
  int rc = dsh_frame_forwarding_poll(client, 0, &msg);
  if (rc < 0)
    FAIL("channel closed")
  if (rc == 1)
    napi_create_string_utf8(e, msg.text, NAPI_AUTO_LENGTH, &res);
  return res;
}
static napi_value ack(napi_env e, napi_callback_info info) {
  ARGS(1)
  if (!count)
    FAIL("Missing argument")
  if (client)
    dsh_frame_forwarding_send(client, asString(e, a[0]).c_str());
  return res;
}
static id<MTLTexture> texture(IOSurfaceRef s, MTLPixelFormat fmt,
                              MTLTextureUsage usage) {
  auto desc = [MTLTextureDescriptor
      texture2DDescriptorWithPixelFormat:fmt
                                   width:IOSurfaceGetWidth(s)
                                  height:IOSurfaceGetHeight(s)
                               mipmapped:NO];
  desc.storageMode = MTLStorageModeShared;
  desc.usage = usage;
  return [device newTextureWithDescriptor:desc iosurface:s plane:0];
}
static napi_value present(napi_env e, napi_callback_info info) {
  ARGS(5)
  uint32_t w = 0, h = 0, f = 0;
  napi_get_value_uint32(e, a[0], &w);
  napi_get_value_uint32(e, a[1], &h);
  napi_get_value_uint32(e, a[2], &f);
  if (!client || !w || !h || w > 8192 || h > 8192 || w * h > 16777216)
    FAIL("invalid surface")
  // Copy only between native Metal textures. We cannot release either surface
  // until the GPU finishes.
  auto dst = dsh_frame_forwarding_acquire(client, w, h);
  if (!dst) {
    napi_get_boolean(e, false, &res);
    return res;
  }
  @autoreleasepool {
    IOSurfaceRef out = (IOSurfaceRef)dsh_frame_forwarding_surface_native(dst);
    if (!out) {
      dsh_frame_forwarding_discard(client, dst);
      FAIL("no output surface")
    }
    auto t =
        texture(out, MTLPixelFormatBGRA8Unorm, MTLTextureUsageRenderTarget);
    if (!t) {
      dsh_frame_forwarding_discard(client, dst);
      FAIL("no output texture")
    }
    auto buf = [queue commandBuffer];
    bool has = false;
    napi_is_buffer(e, a[4], &has);
    if (has) {
      IOSurfaceRef in = nullptr;
      void *data = nullptr;
      size_t size = 0;
      napi_get_buffer_info(e, a[4], &data, &size);
      if (size != sizeof(in)) {
        dsh_frame_forwarding_discard(client, dst);
        FAIL("unexpected iosurface handle size")
      }
      memcpy(&in, data, size);
      if (!in || IOSurfaceGetWidth(in) != w || IOSurfaceGetHeight(in) != h) {
        dsh_frame_forwarding_discard(client, dst);
        FAIL("size mismatch")
      }
      auto src =
          texture(in, MTLPixelFormatBGRA8Unorm, MTLTextureUsageShaderRead);
      if (!src) {
        dsh_frame_forwarding_discard(client, dst);
        FAIL("no source texture")
      }
      auto blit = [buf blitCommandEncoder];
      if (!blit) {
        dsh_frame_forwarding_discard(client, dst);
        FAIL("no Metal encoder")
      }
      [blit copyFromTexture:src toTexture:t];
      [blit endEncoding];
    } else {
      dsh_frame_forwarding_discard(client, dst);
      FAIL("expected a local IOSurface handle")
    }
    [buf commit];
    [buf waitUntilCompleted];
    if (buf.status != MTLCommandBufferStatusCompleted) {
      owner->close();
      FAIL("GPU error")
    }
  }
  int ok = dsh_frame_forwarding_submit_latest(client, dst, f,
                                              asString(e, a[3]).c_str());
  if (!ok) {
    dsh_frame_forwarding_discard(client, dst);
    FAIL("submit failed")
  }
  napi_get_boolean(e, true, &res);
  return res;
}
static napi_value trim(napi_env e, napi_callback_info info) {
  ARGS(1)
  if (client)
    dsh_frame_forwarding_trim(client);
  return res;
}
static napi_value stop(napi_env e, napi_callback_info info) {
  ARGS(1)
  owner->close();
  return res;
}
static napi_value create(napi_env e, napi_callback_info) {
  napi_value exports;
  napi_create_object(e, &exports);
  napi_wrap(
      e, exports, new Producer,
      [](napi_env, void *p, void *) { delete static_cast<Producer *>(p); },
      nullptr, nullptr);
#define ADD(x)                                                                 \
  {                                                                            \
    napi_value v;                                                              \
    napi_create_function(e, #x, NAPI_AUTO_LENGTH, x, nullptr, &v);             \
    napi_set_named_property(e, exports, #x, v);                                \
  }

  ADD(start)
  ADD(poll)
  ADD(ack)
  ADD(present)
  ADD(trim)
  ADD(stop)
  return exports;
}
static napi_value init(napi_env e, napi_value exports) {
  napi_value fn;
  napi_create_function(e, "create", NAPI_AUTO_LENGTH, create, nullptr, &fn);
  napi_set_named_property(e, exports, "create", fn);
  return exports;
}
NAPI_MODULE(bridge, init)
