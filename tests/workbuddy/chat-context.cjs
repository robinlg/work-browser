const assert = require('node:assert/strict')
const test = require('node:test')
const { requestContext, addContext } = require('../../plugins/workbuddy/chat-context.cjs')
const details = {
  method: 'POST', site: 'https://web.example', path: '/api/get-common-config/',
  pageOrigin: 'https://web.example', elapsedMs: 60, httpStatus: 200,
  requestHeaders: { accept: 'application/json' }, responseHeaders: { date: 'test' },
  payload: { page: 1 }, responseBody: { count: 3 }, timing: { sendingMs: 1 },
  chain: ['https://web.example/index.js'],
}
const format = d => JSON.stringify({
  Request: { method: d.method, url: d.site + d.path, pageOrigin: d.pageOrigin,
    payload: d.payload, query: d.query, requestId: d.requestId, headers: d.requestHeaders, curl: 'curl --globoff -X POST' },
  Response: { httpStatus: d.httpStatus, body: d.responseBody, bodyNote: d.responseNote, headers: d.responseHeaders },
  Timing: { elapsedMs: d.elapsedMs, ...d.timing }, 'Request initiator chain': d.chain,
})
test('native label and hover show the request without a file name or line numbers', () => {
  const { item, truncated } = requestContext(details, format)
  assert.equal(item.label, 'get-common-config')
  assert.equal(truncated, false)
  assert.match(item.content, /^POST  ·  200 OK  ·  60 ms/)
  assert.match(item.content, /请求正文[\s\S]*"page": 1[\s\S]*响应正文[\s\S]*"count": 3/)
  assert.match(item.content, /请求头[\s\S]*响应头[\s\S]*耗时明细\n发送请求  1 ms[\s\S]*请求发起链[\s\S]*cURL/)
  assert.equal(requestContext({ ...details, path: '/orders/[id]' }, format).item.label, 'orders')
  assert.equal(requestContext({ ...details, path: '/' }, format).item.label, '/')
})
test('result-first preview keeps original fields, duplicate parameters and exact timings below', () => {
  const { item } = requestContext({ ...details,
    query: [['tag','A'], ['tag','B']], payload: { locale: 'zh-CN' }, requestId: 'request-42',
    responseBody: { code: 200, data: [1,2,3] }, timing: {waitingMs:52, receivingMs:8} }, format)
  assert.equal(item.content.split('\n\n查询参数')[0], [
    'POST  ·  200 OK  ·  60 ms', '/api/get-common-config/', '',
    '返回　code 200  ·  3 条记录', '参数　tag = A  ·  tag = B  ·  locale = zh-CN',
    '耗时　等待 52 ms  /  接收 8 ms', '来源　web.example',
  ].join('\n'))
  assert.match(item.content, /查询参数\ntag = A\ntag = B/)
  assert(item.content.includes('请求 ID  request-42'))
  assert(item.content.includes('等待响应  52 ms'))
})
test('an error is visible even with large parameters and no timing details', () => {
  const { item } = requestContext({ ...details, httpStatus: 403, timing: {},
    payload: { text: 'a'.repeat(2000) }, responseBody: {code: 42, msg: '无权限'} }, format)
  const hover = item.content.slice(0,500)
  assert.match(hover, /403 Forbidden[\s\S]*返回　code 42  ·  无权限[\s\S]*来源　web.example/)
  assert.doesNotMatch(hover, /耗时　|undefined/)
  assert(item.content.includes('a'.repeat(2000)))
  assert(requestContext({...details, httpStatus:0, responseBody:undefined,
    responseNote:'引用时请求尚未结束'}, format).item.content.includes('返回　引用时请求尚未结束'))
})
test('long bodies stay within the native limit without removing other sections', () => {
  const { item, truncated } = requestContext({ ...details,
    payload: '字'.repeat(65000), responseBody: '🌐'.repeat(35000) }, format)
  assert(truncated && item.content.length <= 50000)
  assert.equal(item.content.match(/已截断/g).length, 2)
  assert.doesNotMatch(item.content, /[\uD800-\uDFFF]/u)
  assert.match(item.content, /请求发起链[\s\S]*curl --globoff/)
})
test('only addContext is called and a rejected or missing receipt never triggers a resend', async () => {
  const { item } = requestContext(details, format)
  const extensionId = 'robinlg.work-browser'
  const calls = []
  let receipt = { accepted: true, handles: ['fixture'] }
  const commands = {
    getCommands: async () => ['CodeBuddy.chat.addContext', 'CodeBuddy.addToChat'],
    executeCommand: async (...args) => { calls.push(args); return receipt },
  }
  await addContext(commands, extensionId, item)
  assert.deepEqual(calls[0], ['CodeBuddy.chat.addContext', { extensionId, contexts: [item] }])
  receipt = { accepted: false, reason: 'chat_unavailable' }
  await assert.rejects(addContext(commands, extensionId, item), /chat_unavailable/)
  receipt = undefined
  await assert.rejects(addContext(commands, extensionId, item), /unconfirmed/)
  commands.getCommands = async () => ['CodeBuddy.addToChat']
  await assert.rejects(addContext(commands, extensionId, item), /unsupported/)
  assert.equal(calls.length, 3)
})
