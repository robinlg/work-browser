#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../plugins/dsh/native"
[[ "$(uname -sm)" == "Darwin arm64" ]] || { echo '当前运行时仅适配 Apple Silicon Mac'; exit 1; }
make -B
mkdir -p ../../../.runtime
dest="$(cd ../../../.runtime && pwd)"
archive=electron-v40.0.0-darwin-arm64.zip
src="${1:-$dest/$archive}"
if [[ ! -f "$src" ]]; then
  curl --fail --location --retry 3 "https://github.com/electron/electron/releases/download/v40.0.0/$archive" -o "$src"
fi
[[ "$(shasum -a 256 "$src" | cut -d' ' -f1)" == "$(cut -d' ' -f1 ../../../packages/runtime/electron.sha256)" ]] || { echo 'Electron 校验失败'; exit 1; }
ditto -x -k "$src" "$dest"
