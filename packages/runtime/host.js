import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { randomUUID, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'
import { prepareRuntime } from './prepare.js'

const helper = fileURLToPath(new URL('./main.cjs', import.meta.url))
const validKey = (k) => typeof k === 'string' && /^[a-f0-9-]{36}$/.test(k)
const web = (url) => {
  try {
    const u = new URL(url)
    return (
      ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && url.length <= 16384
    )
  } catch {
    return false
  }
}
// The DSH host consumes shared textures. A local editor extension can instead
// receive bounded JPEG frames over the same private pipe as browser events.
export function createRuntime(root, { getFrames, onFrame, localRuntime }) {
  const controller = new AbortController()
  const electron = prepareRuntime(controller.signal, localRuntime)
  const tabs = new Map()
  let current,
    idle,
    closed = false,
    serial = 0
  function launch() {
    clearTimeout(idle)
    if (current) return current
    const exe = electron.path()
    if (!existsSync(exe)) throw Error('浏览器运行环境尚未就绪，请重试')
    const profile = join(root, 'chromium')
    mkdirSync(profile, { recursive: true, mode: 0o700 })
    const env = Object.fromEntries(
      ['WB_TRACE', 'HOME', 'PATH', 'TMPDIR', 'LANG', 'USER', 'LOGNAME', '__CF_USER_TEXT_ENCODING']
        .filter((k) => process.env[k])
        .map((k) => [k, process.env[k]]),
    )
    const child = spawn(exe, ['--user-data-dir=' + profile, helper], {
      stdio: ['pipe', 'ignore', process.env.WB_TRACE ? 'inherit' : 'ignore', 'pipe'],
      env,
    })
    const pending = new Map()
    function fail() {
      if (current?.child === child) current = null
      for (const p of pending.values()) p.reject(Error('独立浏览器已退出'))
      pending.clear()
      for (const tab of tabs.values())
        if (tab.runner?.child === child) receive(tab, 'failure', '独立浏览器已退出，请重试')
    }
    child.once('exit', fail)
    child.once('error', fail)
    child.stdin.on('error', fail)
    const lines = createInterface({ input: child.stdio[3] })
    lines.on('line', (line) => {
      let m
      try {
        m = JSON.parse(line)
      } catch {
        return
      }
      if (m.event) {
        const tab = tabs.get(m.tab)
        if (tab?.runner?.child === child) receive(tab, m.event, m.data)
      } else {
        const p = pending.get(m.rid)
        if (!p) return
        pending.delete(m.rid)
        if (m.error) p.reject(Error(m.error))
        else p.resolve(m.result)
      }
    })
    function call(id, op, args = {}) {
      if (child.exitCode !== null || !child.stdin.writable)
        return Promise.reject(Error('开发者浏览器已退出'))
      return new Promise((resolve, reject) => {
        const rid = ++serial
        const timer = setTimeout(
          () => {
            pending.delete(rid)
            reject(Error('开发者浏览器响应超时'))
          },
          op === 'cdp' ? 90000 : 15000,
        )
        pending.set(rid, {
          resolve: (v) => {
            clearTimeout(timer)
            resolve(v)
          },
          reject: (e) => {
            clearTimeout(timer)
            reject(e)
          },
        })
        child.stdin.write(JSON.stringify({ ...args, rid, id, op }) + '\n')
      })
    }
    current = {
      child,
      call,
      stop() {
        child.stdin.end()
        const timer = setTimeout(() => {
          if (child.exitCode === null) child.kill()
        }, 3000)
        timer.unref()
        child.once('exit', () => clearTimeout(timer))
      },
    }
    return current
  }
  function receive(tab, event, data) {
    if (event === 'frame') {
      onFrame?.(tab.key, data)
      return
    }
    if (event === 'cdp' || event === 'detached') {
      if (tab.debug?.lease !== data.lease) return
      if (event === 'cdp') tab.debug.listener?.(data.message)
      else tab.debug.close()
      return
    }
    if (event === 'failure') tab.debug?.close()
    if (event === 'state' && data.navigating && tab.debug && tab.site !== new URL(data.url).origin)
      tab.debug.close()
    if (event === 'state') tab.state = { ...tab.state, ...data }
    if (event === 'cursor') tab.cursor = data
    if (event === 'popup' && web(data)) tab.popup = data
    if (event === 'failure' || event === 'frameError') tab.error = data
    tab.revision++
  }
  async function dispose(tab) {
    if (!tab || tab.disposed) return
    tab.disposed = true
    tabs.delete(tab.key)
    tab.debug?.close()
    try {
      await tab.runner?.call(tab.key, 'close')
    } catch {}
    if (tab.channel) await tab.ff.close(tab.channel.rx).catch(() => {})
    if (!closed && !tabs.size && current) {
      clearTimeout(idle)
      idle = setTimeout(() => {
        if (!tabs.size && current) {
          current.stop()
          current = null
        }
      }, 15000)
      idle.unref()
    }
  }
  // Host-side BrowserBridge v1. Access is one-shot and bound to a live page,
  // never to a URL lookup, a global CDP port, or the shell's WebContents.
  const tickets = new Map()
  function ticket(tab) {
    const token = randomUUID()
    tickets.set(token, { tab, epoch: tab.state.epoch })
    setTimeout(() => tickets.delete(token), 8000).unref()
    return token
  }
  async function connect({ token, site }, expired) {
    const req = tickets.get(token)
    tickets.delete(token)
    const tab = req?.tab
    if (
      !tab ||
      tab.disposed ||
      tab.debug ||
      req.epoch !== tab.state.epoch ||
      !web(tab.state.url) ||
      new URL(tab.state.url).origin !== site
    )
      throw Error('调试授权已失效，请重新点击图标')
    const lease = randomUUID()
    const call = (op, args) => tab.runner.call(tab.key, op, { ...args, lease })
    const bridge = {
      lease,
      asset: (file) => call('asset', { file }),
      send: (message) => call('cdp', { message }),
      subscribe(fn) {
        bridge.listener = fn
      },
      close() {
        if (tab.debug !== bridge) return
        tab.debug = null
        bridge.listener = null
        call('detach').catch(() => {})
        expired()
      },
    }
    tab.site = site
    tab.debug = bridge
    try {
      await call('attach', { epoch: req.epoch, site })
      return bridge
    } catch (e) {
      bridge.close()
      throw e
    }
  }
  const sweep = onFrame ? undefined : setInterval(() => {
    for (const tab of tabs.values()) if (Date.now() - tab.last > 180000) void dispose(tab)
  }, 30000)
  sweep?.unref()
  async function close() {
    closed = true
    controller.abort()
    clearTimeout(idle)
    clearInterval(sweep)
    tickets.clear()
    await Promise.all([...tabs.values()].map(dispose))
    current?.stop()
  }
  return { request, connect, close }

  async function request(op, args) {
    const { key, url } = args
    if (!validKey(key) || closed) throw Error('无效工作标签')
    if (op === 'prepare') return electron.poll()
    if (op === 'create') {
      if (tabs.has(key) || !web(url) || typeof args.workspace !== 'string' || !args.workspace)
        throw Error('无法打开该地址')
      const ff = getFrames?.()
      const tab = { key, state: {}, ff, last: Date.now(), revision: 0 }
      tabs.set(key, tab)
      try {
        if (!onFrame) {
          if (!(await ff?.capabilities())?.supported) throw Error('当前 DSH 不支持 GPU 共享纹理')
          tab.channel = await ff.channel()
          if (tab.disposed) {
            await ff.close(tab.channel.rx)
            throw Error('已关闭')
          }
        }
        tab.runner = launch()
        const partition = createHash('sha256').update(args.workspace).digest('hex').slice(0, 32)
        await tab.runner.call(key, 'create', { url, tx: tab.channel?.tx, jpeg: !!onFrame, partition })
        if (tab.disposed) throw Error('已关闭')
        return { rx: tab.channel?.rx }
      } catch (e) {
        await dispose(tab)
        throw e
      }
    }
    const tab = tabs.get(key)
    if (op === 'close') {
      await dispose(tab)
      return {}
    }
    if (!tab || tab.disposed || !tab.runner) throw Error('工作标签已关闭，请重试')
    tab.last = Date.now()
    if (op === 'ticket') return { token: ticket(tab) }
    if (op === 'status') {
      const { revision, state, cursor, error, popup } = tab
      tab.popup = null
      return args.revision === revision ? { revision } : { revision, state, cursor, error, popup }
    }
    if (op === 'go' && !web(url)) throw Error('地址无效')
    if (onFrame && op === 'frameAck' && Number.isSafeInteger(args.frameId))
      return tab.runner.call(key, op, { frameId: args.frameId })
    if (onFrame && op === 'viewport') {
      const { width, height, visible } = args
      if (![width, height].every(n => Number.isInteger(n) && n >= 12 && n <= 4096) ||
          width * height > 4194304) throw Error('无效网页尺寸')
      return tab.runner.call(key, op, { width, height, visible: visible === true })
    }
    if (op === 'dragSize') {
      const { version, width, height } = args
      if (!Number.isSafeInteger(version) || version < 1 ||
          ![width, height].every(n => Number.isInteger(n) && n >= 12 && n <= 8192))
        throw Error('无效网页尺寸')
      await tab.runner.call(key, op, { version, width, height })
    } else if (op === 'input') {
      if (!Array.isArray(args.events) || args.events.length > 128) throw Error('输入过多')
      await tab.runner.call(key, op, { events: args.events })
    } else if (['back', 'forward', 'reload', 'go', 'cancel'].includes(op))
      await tab.runner.call(key, op, { url })
    else throw Error('未知标签操作')
    return {}
  }
}
