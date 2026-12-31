import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const version = '40.0.0'
const archive = 'electron-v' + version + '-darwin-arm64.zip'
const download = 'https://github.com/electron/electron/releases/download/v' + version + '/' + archive
const expected = readFileSync(new URL('./electron.sha256', import.meta.url), 'utf8').split(' ')[0]
const executable = 'Electron.app/Contents/MacOS/Electron'
const local = fileURLToPath(new URL('../.runtime/' + executable, import.meta.url))

export async function verifyArchive(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  if (hash.digest('hex') !== expected) throw Error('Electron 安装包校验失败，请重试')
}

// Download only when opening a page. Use a versioned user cache so reinstalls
// and concurrent tabs share a complete runtime without modifying node_modules.
export function prepareRuntime(signal) {
  const cache = join(homedir(), 'Library', 'Caches', 'dsh-work-browser')
  const dest = join(cache, archive.slice(0, -4) + '-' + expected.slice(0, 12))
  const cached = join(dest, executable)
  let task, progress, zip
  async function install() {
    await mkdir(cache, { recursive: true, mode: 0o700 })
    const tmp = await mkdtemp(join(cache, 'download-'))
    try {
      zip = join(tmp, archive)
      const unpacked = join(tmp, 'unpacked')
      progress = '首次打开，正在下载 Electron'
      try {
        await run('/usr/bin/curl', [
          '-q', '--fail', '--location', '--silent', '--show-error', '--proto', '=https',
          '--connect-timeout', '15', '--max-time', '600', '--retry', '2', '--output', zip, download,
        ], { signal })
      } catch {
        throw Error('Electron 下载失败，请检查 GitHub 连接和可用磁盘空间后重试')
      }
      progress = '正在校验 Electron 安装包…'
      await verifyArchive(zip)
      progress = '正在解压 Electron…'
      await run('/usr/bin/ditto', ['-x', '-k', zip, unpacked], { signal })
      if (!existsSync(join(unpacked, executable))) throw Error('Electron 解压失败，请重试')
      try {
        await rename(unpacked, dest)
      } catch (e) {
        if (!existsSync(cached)) throw e // Another DSH instance may have finished first.
      }
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  }
  return {
    path: () => existsSync(local) ? local : cached,
    async poll() {
      if (process.platform !== 'darwin' || process.arch !== 'arm64')
        throw Error('开发者浏览器目前仅支持 Apple Silicon Mac')
      if (existsSync(local) || existsSync(cached)) return {}
      if (!task) {
        progress = '正在准备浏览器…'
        // Retain a failure until a poll observes it, even if it happened
        // between requests. A retry can then start a fresh download.
        task = install().then(() => true, error => ({ error }))
      }
      // Short requests keep progress visible even on slow connections.
      let timer
      try {
        const ready = await Promise.race([
          task,
          new Promise(resolve => { timer = setTimeout(resolve, 750, false) }),
        ])
        if (ready) {
          task = undefined
          if (ready.error) throw ready.error
          return {}
        }
        const size = zip && await stat(zip).then(s => s.size, () => 0)
        const detail = size && progress.includes('下载') ? ' · ' + Math.floor(size / 1048576) + ' / 109 MiB' : ''
        return { progress: progress + detail }
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
