SDK ?= /Applications/DeepSeek Harness.app/Contents/Resources/app.asar.unpacked/dsh/node_modules/@deepseek-ai/libreoffice-kit/frame-forwarding
NODE_INCLUDE ?= /opt/homebrew/include/node
export MACOSX_DEPLOYMENT_TARGET ?= 13.0
bridge.node: bridge.mm
	clang++ -std=c++17 -O2 -fobjc-arc -I"$(NODE_INCLUDE)" -I"$(SDK)/include" -bundle -undefined dynamic_lookup -o $@ bridge.mm "$(SDK)/prebuilds/darwin-arm64/libdsh_frame_forwarding_sdk.a" -framework Metal -framework IOSurface -framework Foundation -framework CoreVideo
