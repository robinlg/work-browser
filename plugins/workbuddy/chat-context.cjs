// WorkBuddy displays content verbatim in its native hover and includes it in
// the draft. Only consume the filtered Network snapshot, never the raw URL.
const command = 'CodeBuddy.chat.addContext'
const { STATUS_CODES } = require('node:http')
const limit = 50000
const json = value => JSON.stringify(value, null, 2)
const lines = (...parts) => parts.filter(v => v != null && v !== '').join('\n')
const headers = values => Object.entries(values || {}).map(([k, v]) => k + ': ' + v).join('\n')
const timingLabels = {
  queuedAtMs: '排队时刻', startedAtMs: '开始时刻', totalMs: '总耗时', queueingMs: '排队',
  blockingMs: '阻塞', dnsMs: 'DNS 解析', connectingMs: '建立连接', sslMs: 'TLS 握手',
  proxyMs: '代理协商', sendingMs: '发送请求', waitingMs: '等待响应', receivingMs: '接收数据',
}

// Keep the first lines within WorkBuddy's hover. Only shorten this overview,
// leaving the filtered values and repeated query parameters intact below.
function brief(value, length = 72) {
  const text = String(value).replace(/[^\S ]+/gu, ' ').trim()
  return text.length <= length ? text : text.slice(0, length - 1).replace(/[\uD800-\uDBFF]$/, '') + '…'
}

function fields(entries) {
  const visible = entries.filter(([, value]) => value !== '[已隐藏]')
  const parts = visible.slice(0, 3).map(([key, value]) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    return brief(key, 24) + ' = ' + brief(text, 32)
  })
  if (visible.length > parts.length) parts.push('…')
  return parts.join('  ·  ') || (entries.length ? '已隐藏' : '')
}

function resultSummary(res) {
  const body = res.body
  if (res.bodyNote) return res.bodyNote
  if (body === undefined) return '未提供响应正文'
  if (Array.isArray(body)) return body.length + ' 条记录'
  if (!body || typeof body !== 'object') return brief(body) || '空字符串'
  const code = res.businessCode ?? body.code
  const message = body.message || body.msg || body.error
  const parts = []
  if (typeof code === 'number' || typeof code === 'string') parts.push('code ' + brief(code, 24))
  if (typeof message === 'string' && message !== '[已隐藏]') parts.push(brief(message, 44))
  if (Array.isArray(body.data)) parts.push(body.data.length + ' 条记录')
  else if (Number.isSafeInteger(body.count)) parts.push('count = ' + body.count)
  else if (body.data && typeof body.data === 'object') parts.push('data 含 ' + Object.keys(body.data).length + ' 个字段')
  return parts.join('  ·  ') || fields(Object.entries(body)) || '{}'
}

function overview(req, res, time) {
  const payload = req.payload
  const pairs = Array.isArray(payload) && payload.every(p => Array.isArray(p) && p.length === 2)
  const entries = pairs ? payload : payload && typeof payload === 'object' && !Array.isArray(payload)
    ? Object.entries(payload) : []
  const params = (req.query || []).concat(entries)
  const args = fields(params) || (payload !== undefined ? json(payload) : req.payloadNote || '无')
  const timing = []
  if (Number.isFinite(time.waitingMs)) timing.push('等待 ' + time.waitingMs + ' ms')
  if (Number.isFinite(time.receivingMs)) timing.push('接收 ' + time.receivingMs + ' ms')
  return lines('返回　' + brief(resultSummary(res)), '参数　' + brief(args),
    timing.length ? '耗时　' + timing.join('  /  ') : undefined,
    req.pageOrigin && '来源　' + brief(new URL(req.pageOrigin).host))
}

function requestContext(detail, formatQuote) {
  const label = detail.path.split('/').filter(s => s && s !== '[id]').at(-1) || '/'
  const { Request: req, Response: res, Timing: time, 'Request initiator chain': chain } =
    JSON.parse(formatQuote(detail))
  const status = [req.method, res.httpStatus
    ? [res.httpStatus, STATUS_CODES[res.httpStatus]].filter(Boolean).join(' ') : '未响应']
  if (time.elapsedMs != null) status.push(time.elapsedMs + ' ms')
  const path = detail.path.length > 96 ? '…' + detail.path.slice(-95) : detail.path
  const sections = [lines(status.join('  ·  '), detail.summaryOnly ? req.url : path)]
  if (detail.summaryOnly) {
    sections.push(lines(req.payloadNote, res.bodyNote, time.startedAt))
  } else {
    const section = (name, value) => { if (value) sections.push(name + '\n' + value) }
    sections.push(overview(req, res, time))
    section('查询参数', req.query?.map(([key, value]) => key + ' = ' + value).join('\n'))
    section('请求正文', lines(req.payloadNote, json(req.payload)))
    section('响应正文', lines(res.businessCode != null ? '业务码  ' + res.businessCode : undefined,
      res.bodyNote, json(res.body)))
    section('请求信息', lines('请求地址  ' + req.url, '页面来源  ' + req.pageOrigin,
      req.requestId && '请求 ID  ' + req.requestId, time.startedAt && '发起时间  ' + time.startedAt))
    section('请求头', headers(req.headers))
    section('响应头', headers(res.headers))
    section('耗时明细', lines(...Object.entries(time)
      .filter(([key]) => key.endsWith('Ms') && key !== 'elapsedMs')
      .map(([key, value]) => (timingLabels[key] || key.slice(0, -2)) + '  ' + value + ' ms')))
    section('请求发起链', chain?.join('\n'))
    section('cURL', req.curl)
  }
  // Preserve small sections and their headings if a body exceeds the IDE limit.
  let content = sections.join('\n\n')
  const truncated = content.length > limit
  if (truncated) {
    const suffix = '\n…（内容过长，已截断）'
    let remaining = limit - (sections.length - 1) * 2
    const sorted = sections.map((text, i) => ({ text, i })).sort((a, b) => a.text.length - b.text.length)
    for (const [index, { text, i }] of sorted.entries()) {
      const budget = Math.floor(remaining / (sorted.length - index))
      if (text.length > budget) {
        sections[i] = text.startsWith('cURL\n') ? 'cURL\n过长，已省略' :
          text.slice(0, budget - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix
      }
      remaining -= sections[i].length
    }
    content = sections.join('\n\n')
  }
  return { item: { kind: 'code', label, content }, truncated }
}

// Only request a context insert. A missing acknowledgement is ambiguous, so
// never retry automatically or invoke a prompt command.
async function addContext(commands, extensionId, item) {
  if (!(await commands.getCommands(true)).includes(command)) throw Error('unsupported')
  const result = await commands.executeCommand(command, { extensionId, contexts: [item] })
  if (result?.accepted !== true || result.handles?.length !== 1)
    throw Error(result?.accepted === false ? result.reason || 'rejected' : 'unconfirmed')
}

module.exports = { requestContext, addContext }
