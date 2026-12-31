const vscode = require('vscode')
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { requestContext, addContext } = require('./chat-context.cjs')
const quoteErrors = new Set([
  '仅支持不含账号密码的 HTTP(S) 请求',
  '请求路径编码异常，已跳过引用',
  '无法确认引用接收窗口',
])

let browser
exports.activate = async context => {
  const { createRuntime } = await import('./runtime/host.js')
  const { attachBridge } = await import('./bridge/packages/devtools/connection.js')
  const { customizeDock } = await import('./bridge/packages/dock/menu.js')
  const dockKey = 'workBrowser.dock.v1'
  const { formatQuote } = await import('./bridge/plugins/workbuddy/network.mjs')
  const views = new Map()
  // The profile is private to this extension. No IDE browser cookies or CDP port.
  browser = createRuntime(context.globalStorageUri.fsPath, {
    onFrame(key, data) {
      const send = views.get(key)
      // Only the renderer can confirm that a frame was actually drawn.
      if (send) void send({ type: 'frame', data }).then(undefined, () => {})
    },
  })

  function open() {
    const key = randomUUID()
    const panel = vscode.window.createWebviewPanel('workBrowser.page', 'Work Browser',
      vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] })
    const view = panel.webview
    const send = msg => view.postMessage({ ...msg, channel: key })
    views.set(key, send)
    const call = (op, args) => browser.request(op, { ...args, key })
    let live = true, started = false, creating = false, revision, timer, tools, adding = false
    let viewport = { width: 900, height: 540 }
    const resize = () => started && call('viewport', { ...viewport, visible: panel.visible })
    const notice = (text, failed = false) => live && send({ type: 'notice', text, failed })
    function closeTools() {
      const old = tools
      tools = undefined
      old?.link?.close()
      if (live) send({ type: 'tools' })
    }
    panel.onDidDispose(() => {
      live = false
      views.delete(key)
      clearInterval(timer)
      closeTools()
      void call('close').catch(() => {})
    })
    panel.onDidChangeViewState(() => { if (started) resize().catch(() => {}) })

    async function status(force = false) {
      const data = await call('status', { revision: force ? undefined : revision })
      if (!live || !data.state) return
      revision = data.revision
      const state = data.state
      if (state.title) panel.title = state.title.slice(0, 60)
      send({ type: 'state', state, cursor: data.cursor, error: data.error })
      return state
    }
    async function go(url) {
      if (started) return call('go', { url })
      if (creating) return
      creating = true
      try {
        while (live) {
          const { progress } = await call('prepare')
          if (!progress) break
          notice(progress)
        }
        if (!live) return
        await call('create', { workspace: vscode.workspace.workspaceFolders?.[0]?.uri.toString() || 'empty', url })
        if (!live) return
        started = true
        timer = setInterval(() => status().catch(() => clearInterval(timer)), 220)
        await resize()
        await status()
      } finally { creating = false }
    }
    async function toggle() {
      if (tools) return closeTools()
      if (!started) return notice('请先打开一个网页')
      const session = tools = {}
      try {
        const { state } = await call('status')
        const site = session.site = new URL(state.url).origin
        const { token } = await call('ticket')
        if (tools !== session) return
        const link = await attachBridge(site, () => {
          if (tools === session) closeTools()
        }, end => browser.connect({ site, token }, end), {
          title: '引用到 WorkBuddy Code 当前对话', allowSummary: true, customizeDock,
        })
        if (tools !== session) return link.close()
        session.link = link
        send({ type: 'tools', url: link.url, layout: context.globalState.get(dockKey) })
      } catch {
        if (tools === session) closeTools()
        notice('无法连接 DevTools，请在网页加载完成后重试')
      }
    }
    function warn(text) {
      if (live) void vscode.window.showWarningMessage(text)
    }
    async function quote(msg) {
      const d = msg.detail
      if (adding) return warn('上一条请求仍在添加，请稍后重试。')
      if (!tools?.link || msg.url !== tools.link.url || d?.pageOrigin !== tools.site)
        return warn('调试页面已切换，请重新打开 DevTools 再引用。')
      if (typeof d.path !== 'string' || !/^[A-Z][A-Z0-9-]{0,30}$/.test(d.method))
        return warn('请求缺少有效路径或 HTTP 方法，无法引用。')
      adding = true
      try {
        const { item, truncated } = requestContext(d, formatQuote)
        // A newly opened editor can display the browser before the chat extension activates.
        await vscode.extensions.getExtension('Tencent-Cloud.coding-copilot')?.activate()
        if (!live || msg.url !== tools?.link?.url) return warn('调试连接已关闭，请重新选择请求。')
        await addContext(vscode.commands, context.extension.id, item)
        const note = d.summaryOnly ? '（敏感接口仅展示摘要）' : truncated ? '（超长内容已截断）' : ''
        vscode.window.setStatusBarMessage('$(comment) 已引用 ' + item.label + note + ' · 悬停预览，点击标签查看全文', 6000)
      } catch (err) {
        if (err.message === 'unsupported') warn('当前版本不支持会话引用，请检查 WorkBuddy Code 版本及代码助手状态。')
        else if (err.message === 'rate_limited') warn('引用过于频繁，请稍后重试。')
        else if (err.message === 'chat_unavailable') warn('会话暂不可用，请打开 WorkBuddy Code 对话后重试。')
        else warn('未能确认引用结果，请先检查当前会话草稿。')
      }
      finally { adding = false }
    }
    view.onDidReceiveMessage(async msg => {
      if (!live || msg?.channel !== key) return
      try {
        switch (msg.type) {
          case 'viewport':
            viewport = { width: msg.width, height: msg.height }
            await resize()
            break
          case 'go': await go(msg.url); break
          case 'recover':
            if (started && panel.visible) {
              // Reapply the visible viewport to restart painting and capture
              // the existing page. Never replay the navigation or form data.
              if ((await status(true))?.committed && live) await resize()
            }
            break
          case 'toggle': await toggle(); break
          case 'saveDock':
            if (tools?.link && tools.link.url === msg.url)
              await context.globalState.update(dockKey, msg.layout)
            break
          case 'web-devtool:quote': await quote(msg); break
          case 'web-devtool:error':
            warn(quoteErrors.has(msg.message) ? msg.message : '无法生成请求快照，请刷新网页后重新选择 Network 请求。')
            break
          case 'input': if (started) await call('input', { events: msg.events }); break
          case 'frameAck':
            if (started) await call('frameAck', { frameId: msg.frameId })
            break
          case 'back': case 'forward': case 'reload':
            if (started) await call(msg.type)
        }
      } catch (err) { notice(err.message, msg.type === 'go' || msg.type === 'reload') }
    })
    const read = file => readFileSync(join(__dirname, file), 'utf8')
    view.html = read('page.html').replaceAll('__NONCE__', randomUUID())
      .replace('__DOCK_CSS__', () => read('bridge/packages/dock/layout.css'))
      .replace('__SCRIPT__', () => [read('input.js'), read('bridge/packages/dock/layout.js'),
        read('page.js').replace('__CHANNEL__', key)].join('\n'))
  }
  context.subscriptions.push(vscode.commands.registerCommand('workBrowser.open', open))
}
exports.deactivate = () => browser?.close()
