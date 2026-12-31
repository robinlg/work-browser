// No debug listener. The only peer is the plugin host that spawned this process.
const { app, BrowserWindow, webContents, session, screen } = require('electron')
const { createInterface } = require('node:readline')
const { Socket } = require('node:net')
const out = new Socket({ fd: 3, writable: true, readable: false })
const trace = (...args) => {
  if (process.env.WB_TRACE)
    require('node:fs').appendFileSync(
      require('node:path').join(app.getPath('userData'), 'gpu.log'),
      args.join(' ') + '\n',
    )
}
const emit = (msg) => out.write(JSON.stringify(msg) + '\n')
const tabs = new Map()
app.dock?.hide()
app.on('window-all-closed', () => {})
const ready = app.whenReady()
function web(url) {
  try {
    const u = new URL(url)
    return (
      ['http:', 'https:'].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      u.href.length <= 16384
    )
  } catch {
    return false
  }
}
// An isolated blank target gives access to the matching bundled frontend. No site
// has access to the internal DevTools scheme or this WebContents.
let assets
async function loadAssets() {
  const empty = new BrowserWindow({
    show: false,
    webPreferences: { partition: 'tools', sandbox: true, contextIsolation: true },
  })
  const tools = webContents.create({ sandbox: true, partition: 'tools' })
  empty.webContents.setDevToolsWebContents(tools)
  await empty.loadURL('about:blank')
  const loaded = new Promise((resolve) => empty.webContents.once('devtools-opened', resolve))
  empty.webContents.openDevTools({ activate: false })
  await loaded
  return { empty, tools }
}
async function asset(file) {
  if (!/^devtools\/[A-Za-z0-9._/-]+$/.test(file) || file.includes('..'))
    throw Error('invalid asset')
  const { tools } = await (assets ??= loadAssets())
  const path = JSON.stringify('devtools://devtools/bundled/' + file.slice(9))
  return tools.executeJavaScript(`(async()=>{
 const r=await fetch(${path});if(!r.ok)return null
 const b=new Uint8Array(await r.arrayBuffer())
 let text=''
 for(let i=0;i<b.length;i+=32768) text+=String.fromCharCode(...b.subarray(i,i+32768))
 return {type:r.headers.get('content-type'),data:btoa(text)}
 })()`)
}
function send(t, event, data) {
  if (tabs.get(t.id) === t) emit({ tab: t.id, event, data })
}
function state(t, extra = {}) {
  const w = t.w
  send(t, 'state', {
    url: t.pending || w.getURL(),
    title: w.getTitle().slice(0, 160),
    loading: w.isLoading(),
    back: w.navigationHistory.canGoBack(),
    forward: w.navigationHistory.canGoForward(),
    epoch: t.epoch,
    ...extra,
  })
}
// A hidden BrowserWindow cannot take macOS focus. Focus emulation lets Blink
// draw its own caret, including inside password fields, without reading text.
async function pageFocus(t, enabled) {
  const channel = t.w.debugger
  t.focused = enabled
  if (!enabled && !channel.isAttached()) return
  try {
    if (!channel.isAttached()) channel.attach('1.3')
    await channel.sendCommand('Emulation.setFocusEmulationEnabled', { enabled })
  } catch {
    // Navigation or closing DevTools may have disposed this target.
    trace('focus unavailable')
  } finally {
    if (!t.focused && !t.lease && !t.w.isDestroyed() && channel.isAttached()) channel.detach()
  }
}
function detach(t) {
  if (!t.lease) return
  const lease = t.lease
  t.lease = null
  if (t.w.debugger.isAttached()) t.w.debugger.detach()
  send(t, 'detached', { lease })
  if (t.focused && t.view?.visible) void pageFocus(t, true)
}
function dispose(t) {
  if (!t || tabs.get(t.id) !== t) return
  t.focused = false
  detach(t)
  tabs.delete(t.id)
  clearTimeout(t.timer)
  t.release?.()
  if (!t.win.isDestroyed()) {
    if (!t.w.isDestroyed()) t.w.session.flushStorageData()
    t.win.destroy()
  }
  t.gpu?.stop()
}
function navigate(t, url) {
  if (!web(url)) throw Error('请输入有效的 HTTP(S) 地址')
  t.pending = url
  state(t, { error: '' })
  t.w.loadURL(url).catch(() => {})
}
function jpegFrames(t) {
  // Bound the queue to one in-flight frame plus the newest paint. A lost
  // webview message or a suspended decoder must not stall the tab forever.
  let pending, inFlight, watchdog, repaint, failures = 0
  function flush() {
    if (inFlight || !pending || !t.view?.visible) return
    const image = pending
    pending = null
    const id = ++t.n
    const jpeg = image.toJPEG(88).toString('base64')
    inFlight = id
    watchdog = setTimeout(() => {
      inFlight = undefined
      if (++failures >= 3) {
        send(t, 'frameError', '网页画面传输超时，请刷新重试')
        pending = null
        return
      }
      // A static page may never paint again. Retransmit it if nothing newer arrived.
      pending ??= image
      flush()
    }, 1800)
    send(t, 'frame', { id, jpeg })
  }
  t.ack = id => {
    if (id !== inFlight) return
    clearTimeout(watchdog)
    inFlight = undefined
    if (failures >= 3) send(t, 'frameError', '')
    failures = 0
    flush()
  }
  t.release = () => {
    clearTimeout(watchdog)
    clearTimeout(repaint)
    inFlight = pending = null
  }
  function paint(image) {
    if (!t.view?.visible || image.isEmpty()) return
    clearTimeout(repaint)
    pending = image
    flush()
  }
  t.w.on('paint', (_event, _dirty, image) => paint(image))
  // The initial paint can precede the first visible viewport. If invalidation
  // produces no new paint, ask the offscreen window for its current image.
  t.refresh = () => {
    if (!t.view?.visible) return
    clearTimeout(repaint)
    const view = t.view, seq = t.n
    repaint = setTimeout(async () => {
      try {
        const image = await t.w.capturePage(undefined, { stayHidden: true, stayAwake: true })
        if (tabs.get(t.id) === t && t.view === view && seq === t.n && !pending) paint(image)
      } catch { /* A resize or closed tab can cancel capture. */ }
    }, 900)
    t.w.invalidate()
  }
  t.w.on('did-stop-loading', t.refresh)
}
async function newTab({ id, tx, url, partition, jpeg }) {
  const gpu = jpeg ? null : require('../../plugins/dsh/native/bridge.node').create()
  for (let i = 0; gpu; i++) {
    try {
      gpu.start(tx)
      break
    } catch (e) {
      if (i === 2) throw Error('无法连接 GPU 通道')
      await new Promise((r) => setTimeout(r, 120))
    }
  }
  const ses = session.fromPartition('persist:work-' + partition)
  ses.setPermissionRequestHandler((_wc, _perm, reply) => reply(false))
  ses.setPermissionCheckHandler(() => false)
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 640,
    useContentSize: true,
    webPreferences: {
      session: ses,
      offscreen: jpeg ? true : { useSharedTexture: true },
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      backgroundThrottling: false,
      disableDialogs: true,
    },
  })
  const w = win.webContents,
    t = { id, gpu, w, win, epoch: 0, n: 0 }
  tabs.set(id, t)
  w.setFrameRate(jpeg ? 20 : 60)
  const guard = (e, raw) => {
    if (!web(raw)) e.preventDefault()
  }
  w.on('will-navigate', guard)
  w.on('will-redirect', guard)
  w.setWindowOpenHandler(({ url }) => {
    if (web(url) && t.view?.visible) send(t, 'popup', url)
    return { action: 'deny' }
  })
  w.on('will-attach-webview', (e) => e.preventDefault())
  w.on('did-start-navigation', (_, target, inPlace, main) => {
    if (!main) return
    if (!inPlace) {
      t.epoch++
      if (t.lease && (!web(target) || new URL(target).origin !== t.site)) detach(t)
    }
    t.pending = target
    state(t, { error: '', navigating: !inPlace, committed: inPlace })
  })
  function committed(_, target, main = true) {
    if (!main) return
    if (t.lease && (!web(target) || new URL(target).origin !== t.site)) detach(t)
    t.pending = ''
    state(t, { committed: true, error: '' })
    w.invalidate()
  }
  w.on('did-navigate', (e, u) => committed(e, u))
  w.on('did-navigate-in-page', committed)
  for (const e of ['page-title-updated', 'did-stop-loading', 'did-start-loading'])
    w.on(e, () => state(t))
  w.on('did-fail-load', (_, code, description, u, main) => {
    if (main && code !== -3) {
      detach(t)
      t.pending = u
      state(t, { error: description, loading: false })
    }
  })
  w.on('cursor-changed', (_, cursor) => send(t, 'cursor', cursor))
  w.on('render-process-gone', () => {
    detach(t)
    send(t, 'failure', '网页进程已退出，请重试')
  })
  // A static page may only paint once before the SDK has allocated its surface.
  // Keep only the newest loan and retry after polling, without waiting for another paint.
  t.release = () => {
    t.frame?.release()
    t.frame = null
  }
  if (jpeg) jpegFrames(t)
  else w.on('paint', (event) => {
    const tex = event.texture
    if (!tex) {
      if (t.n < 2) trace('paint not ready')
      return
    }
    t.release()
    t.frame = tex
    t.paintTime = Date.now()
    present()
    // A resize often needs a fresh surface. Poll promptly only while that
    // paint is waiting, so the next paint doesn't replace it before delivery.
    if (t.frame && t.paintTime < t.resizeUntil) {
      clearTimeout(t.timer)
      t.timer = setTimeout(pump, 1)
    }
  })
  function present() {
    const tex = t.frame
    if (!tex) return
    let retain = false
    try {
      const {
        codedSize: { width, height },
        handle,
        pixelFormat,
      } = tex.textureInfo
      const v = t.view

      if (!v?.visible) return
      if (
        !t.dragging &&
        (Math.abs(width - v.width * t.scale) > 2 || Math.abs(height - v.height * t.scale) > 2)
      )
        return
      if (pixelFormat !== 'bgra' || !Buffer.isBuffer(handle.ioSurface)) throw Error('异常纹理格式')
      const seq = t.n + 1
      if (
        gpu.present(
          width,
          height,
          seq,
          JSON.stringify({
            generation: v.version,
            revision: seq,
            requestId: t.dragging ? 'drag:' + t.scale + ':' + seq : 'view-' + seq,
          }),
          handle.ioSurface,
        )
      ) {
        if (seq === 1) trace('gpu sent')
        t.n = seq
      } else {
        if (Date.now() - t.paintTime > 2500) throw Error('surface timeout')
        retain = true
      }
    } catch {
      if (!t.failed) {
        t.failed = true
        send(t, 'failure', 'GPU 传帧失败，请重试')
      }
    } finally {
      if (!retain) t.release()
    }
  }
  function pump() {
    try {
      let event
      while ((event = gpu.poll())) {
        const m = JSON.parse(event)
        if (m.type !== 'viewport') continue
        t.release()
        t.dragging = false
        const v = (t.view = m.viewport)
        trace('viewport', v.visible, v.width, v.height)
        if (v.visible) {
          t.scale = screen.getDisplayMatching(win.getBounds()).scaleFactor
          win.setContentSize(v.width, v.height)
          w.startPainting()
          w.invalidate()
        } else {
          void pageFocus(t, false)
          w.stopPainting()
          gpu.trim()
        }
        gpu.ack(
          JSON.stringify({ type: 'viewport-applied', requestId: m.requestId, version: v.version }),
        )
      }
      if (t.frame) present()
    } catch {
      send(t, 'failure', '共享纹理连接已中断，请重试')
      dispose(t)
    }
    if (tabs.get(t.id) === t) {
      const waiting = t.frame && t.paintTime < t.resizeUntil && Date.now() - t.paintTime < 20
      t.timer = setTimeout(pump, t.view?.visible === false ? 160 : waiting ? 1 : 12)
    }
  }
  if (gpu) pump()
  w.debugger.on('message', (_, method, params, sessionId) => {
    if (t.lease)
      send(t, 'cdp', {
        lease: t.lease,
        message: { method, params, sessionId: sessionId || undefined },
      })
  })
  w.debugger.on('detach', () => {
    if (t.lease) {
      const lease = t.lease
      t.lease = null
      send(t, 'detached', { lease })
    }
  })
  if (url) navigate(t, url)
  return true
}
function input(t, evt) {
  const w = t.w
  if (!t.view?.visible) return
  switch (evt.type) {
    case 'focus':
      return pageFocus(t, evt.enabled === true)
    case 'insert':
      return w.insertText(evt.text)
    case 'edit':
      if (['copy', 'cut', 'paste', 'selectAll', 'undo', 'redo'].includes(evt.action))
        w[evt.action]()
      return
    case 'mouseMove':
    case 'mouseUp':
    case 'mouseDown':
    case 'mouseWheel':
    case 'keyDown':
    case 'keyUp':
    case 'char':
      w.sendInputEvent(evt)
      return
  }
}
async function command(m) {
  await ready
  if (m.op === 'create') return newTab(m)
  const t = tabs.get(m.id)
  if (m.op === 'close') {
    dispose(t)
    return
  }
  if (!t) throw Error('工作标签已关闭')
  const w = t.w
  switch (m.op) {
    case 'go':
      return navigate(t, m.url)
    case 'back':
      return w.navigationHistory.goBack()
    case 'forward':
      return w.navigationHistory.goForward()
    case 'reload':
      if (t.pending) navigate(t, t.pending)
      else w.reload()
      return
    case 'cancel':
      w.stop()
      return
    case 'frameAck':
      return t.ack?.(m.frameId)
    case 'viewport':
      if (t.gpu) throw Error('需要共享纹理通道')
      t.release()
      t.view = { visible: m.visible, width: m.width, height: m.height }
      if (m.visible) {
        t.win.setContentSize(m.width, m.height)
        w.startPainting()
        t.refresh()
      } else {
        void pageFocus(t, false)
        w.stopPainting()
      }
      return
    case 'dragSize':
      // Keep intermediate paints in one stream. A final viewport request,
      // hiding the tab or changing sessions invalidates all late hints.
      if (!t.view?.visible || t.view.version !== m.version) return
      if (m.width * t.scale > 8192 || m.height * t.scale > 8192 ||
          m.width * m.height * t.scale * t.scale > 16777216) return
      // Include the final resize on release, but not an idle held pointer.
      t.resizeUntil = Date.now() + 100
      t.dragging = true
      t.win.setContentSize(m.width, m.height)
      return
    case 'input':
      for (const evt of m.events) await input(t, evt)
      return
    case 'attach':
      if (
        !t.view?.visible ||
        t.lease ||
        m.epoch !== t.epoch ||
        !web(w.getURL()) ||
        m.site !== new URL(w.getURL()).origin
      )
        throw Error('当前页面已变化，请重新打开工具')
      if (!w.debugger.isAttached()) w.debugger.attach('1.3')
      t.site = m.site
      t.lease = m.lease
      return
    case 'detach':
      if (t.lease === m.lease) detach(t)
      return
    case 'asset':
      if (t.lease !== m.lease) throw Error('工具已关闭')
      return asset(m.file)
    case 'cdp': {
      if (!t.lease || m.lease !== t.lease) throw Error('调试已断开')
      const { method, params = {}, sessionId } = m.message
      if (
        !/^[A-Za-z]+\.[A-Za-z]+$/.test(method) ||
        /^(Browser|SystemInfo|Tethering|Security\.set|Target\.(?!setAutoAttach$|getTargetInfo$)|Page\.setDownloadBehavior|DOM\.setFileInputFiles|IO\.open)/.test(
          method,
        )
      )
        throw Error('当前标签不支持此操作')
      if (method === 'Target.getTargetInfo' && params.targetId) throw Error('仅支持当前标签')
      if (
        method === 'Emulation.setFocusEmulationEnabled' &&
        !sessionId &&
        !params.enabled &&
        t.focused
      )
        return {}
      if (method === 'Page.navigate' && !web(params.url)) throw Error('仅支持网页导航')
      return w.debugger.sendCommand(method, params, sessionId)
    }
    default:
      throw Error('未知操作')
  }
}
const lines = createInterface({ input: process.stdin })
lines.on('line', (line) => {
  const m = JSON.parse(line)
  if (!['input', 'status', 'cdp', 'asset'].includes(m.op)) trace('request', m.op)
  command(m).then(
    (result) => emit({ rid: m.rid, result }),
    (e) => emit({ rid: m.rid, error: String(e.message).slice(0, 240) }),
  )
})
function exit() {
  for (const t of tabs.values()) dispose(t)

  app.quit()
}
lines.on('close', () => ready.then(exit))
out.on('error', () => app.exit())
