const api = acquireVsCodeApi()
const channel = '__CHANNEL__'
const post = (type, args) => api.postMessage({ ...args, type, channel })
const $ = selector => document.querySelector(selector)
const bar = $('#address'), canvas = $('canvas'), button = $('#tools')
const ctx = canvas.getContext('2d', { alpha: false })
canvas.style.visibility = 'hidden'
let frame, address, events = [], scheduled = false, newest = 0
const notice = text => { $('output').textContent = text || '' }
// The first status can arrive before navigation commits. The transport's
// acknowledgement timer only covers frames that Electron actually emitted.
const welcome = $('aside')
let firstPaintTimer, committed = false
function waitForFirstPaint() {
  if (welcome.hidden) return
  clearInterval(firstPaintTimer)
  committed = false
  button.disabled = true
  welcome.textContent = '正在打开网页…'
  let attempts = 0
  firstPaintTimer = setInterval(() => {
    if (document.hidden) return
    post('recover')
    // Runtime setup (including a first-time download) has its own progress.
    if ($('#reload').disabled) return
    attempts++
    if (committed) welcome.textContent = '网页已连接，正在重新获取画面…'
    if (attempts >= 4) {
      clearInterval(firstPaintTimer)
      welcome.textContent = (committed ? '暂时无法显示网页' : '仍在等待网站响应') + '，可点击 ↻ 重试'
    }
  }, 3000)
}
function flush() {
  scheduled = false
  if (events.length) post('input', { events: events.splice(0) })
}
connectInput(canvas, $('textarea'), event => {
  if (events.length >= 100) flush()
  events.push(event)
  if (!scheduled) requestAnimationFrame(flush)
  scheduled = true
}, bar)

new ResizeObserver(() => {
  const width = canvas.clientWidth, height = canvas.clientHeight
  if (width >= 12 && height >= 12) post('viewport', { width, height })
}).observe(canvas)
$('form').onsubmit = e => {
  e.preventDefault()
  const value = bar.value.trim()
  if (!value) return
  const local = /^(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(value)
  const url = /^https?:\/\//i.test(value) ? value : (local ? 'http://' : 'https://') + value
  bar.blur()
  waitForFirstPaint()
  notice(welcome.hidden ? '正在打开网页…' : '')
  post('go', { url })
}
bar.onfocus = () => bar.select()
bar.onkeydown = e => {
  if (e.key === 'Escape') { bar.value = address || ''; bar.blur() }
}
for (const op of ['back', 'forward', 'reload']) $('#' + op).onclick = () => {
  if (op === 'reload') waitForFirstPaint()
  post(op)
}
button.onclick = () => post('toggle')
window.addEventListener('keydown', e => {
  if (e.key !== 'F12' || e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return
  e.preventDefault()
  e.stopImmediatePropagation()
  if (!e.repeat) button.click()
}, true)

let toolsDock, toolsUrl
function dock(url, layout) {
  toolsDock?.dispose()
  toolsDock = undefined
  // Keep the original bridge URL for quote validation. Only the iframe URL
  // includes the initial dock selection used by Chromium's main menu.
  toolsUrl = url
  frame = undefined
  button.setAttribute('aria-pressed', String(!!url))
  if (!url) return
  frame = document.createElement('iframe')
  frame.title = 'DevTools Copilot'
  toolsDock = mountDevToolsDock(document.body, canvas, frame, url, () => post('toggle'), {
    state: readDockState(layout),
    save: layout => post('saveDock', { url, layout }),
  })
}
window.addEventListener('message', async e => {
  const m = e.data
  if (frame && e.source === frame.contentWindow && e.origin === new URL(frame.src).origin) {
    if (m?.type === 'web-devtool:close') post('toggle')
    if (m?.type === 'web-devtool:dock') toolsDock?.setSide(m.side)
    if (['web-devtool:quote', 'web-devtool:error'].includes(m?.type))
      post(m.type, { url: toolsUrl, detail: m.detail, message: m.message })
    return
  }
  if (m?.channel !== channel) return
  if (m.type === 'notice') {
    if (m.failed && !welcome.hidden) {
      clearInterval(firstPaintTimer)
      welcome.textContent = '请检查地址后按回车重试'
    }
    notice(m.text)
  }
  if (m.type === 'tools') dock(m.url, m.layout)
  if (m.type === 'state') {
    const s = m.state
    if (s.url && s.url !== address) bar.value = address = s.url
    $('#back').disabled = !s.back
    $('#forward').disabled = !s.forward
    $('#reload').disabled = false
    committed = !!s.committed && !s.error
    button.disabled = !committed && !frame
    if (!welcome.hidden && (s.error || m.error)) {
      clearInterval(firstPaintTimer)
      welcome.textContent = '暂时无法显示网页，请点击 ↻ 重试'
    }
    canvas.style.cursor = m.cursor === 'pointer' ? 'default' : m.cursor === 'hand' ? 'pointer' : m.cursor || 'default'
    notice(m.error || s.error)
  }
  if (m.type === 'frame') {
    const { id, jpeg } = m.data
    if (id <= newest) return
    // A visible webview can receive the first frame while Image.decode() is
    // suspended. Decode the retransmission independently of that DOM image.
    const retryFirstPaint = !welcome.hidden && newest > 0
    newest = id
    let img
    try {
      if (retryFirstPaint) {
        const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(jpeg)
          : Uint8Array.from(atob(jpeg), c => c.charCodeAt(0))
        img = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
      } else {
        img = new Image()
        img.src = 'data:image/jpeg;base64,' + jpeg
        await img.decode()
      }
      if (id !== newest) return
      if (canvas.width !== img.width) canvas.width = img.width
      if (canvas.height !== img.height) canvas.height = img.height
      ctx.drawImage(img, 0, 0)
      canvas.style.visibility = 'visible'
      clearInterval(firstPaintTimer)
      welcome.hidden = true
      if ($('output').textContent === '网页画面解码失败，正在重试…') notice('')
      post('frameAck', { frameId: id })
    } catch {
      // Leave this frame unacknowledged so the browser can retry.
      if (id === newest) notice('网页画面解码失败，正在重试…')
    } finally {
      img?.close?.()
    }
  }
})
bar.focus()
