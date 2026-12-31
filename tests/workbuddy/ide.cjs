// Test only the temporary, unpacked VSIX. No startup debug flags or real website.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { execFileSync, spawn } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const profile = process.env.WORK_BROWSER_TEST
const fixtures = {
  orders: '/fixture/orders',
  'get-common-config': '/api/v1/base-platform/get-common-config',
  'get-license': '/api/v1/gateway/get-license',
  captcha: '/api/v1/user-center/captcha',
}
const endpoint = process.env.WORK_BROWSER_FIXTURE || 'orders'
assert(Object.hasOwn(fixtures, endpoint))
const route = fixtures[endpoint]
const method = ['orders','get-common-config'].includes(endpoint) ? 'POST' : 'GET'
const log = (...args) => console.log('WB-PROBE', ...args)

if (require.main === module) {
  const folder = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'work-browser-test-'))
  const pkg = require('../../plugins/workbuddy/package.json')
  const zip = path.resolve(__dirname, '../../release', pkg.name + '-' + pkg.version + '.vsix')
  execFileSync('unzip', ['-q', zip, '-d', folder])
  const extension = path.join(folder, 'extension')
  const draft = process.argv.includes('--draft')
  const replace = (file, anchor, value) => {
    const target = path.join(extension, file)
    const source = fs.readFileSync(target, 'utf8')
    assert(source.includes(anchor))
    fs.writeFileSync(target, source.replace(anchor, () => value))
  }
  replace('extension.cjs', 'onFrame(key, data) {', "onFrame(key, data) { if(data.id<=4)console.log('WB-PROBE sent',data.id, data.jpeg?.length)")
  replace('page.js', 'if (id <= newest) return', "if (id<=4) post('probe', {info:'received '+id}); if (id <= newest) return")
  replace('page.js', "post('frameAck', { frameId: id })", "if(id<=4) post('probe',{info:'drawn '+id}); post('frameAck', { frameId: id })")
  if (process.argv.includes('--stall-decode')) {
    replace('page.js', 'await img.decode()', `if (!welcome.hidden) await new Promise(() => {})
        await img.decode()`)
    replace('page.js', 'img = await createImageBitmap', "post('probe',{info:'retry bitmap'}); img = await createImageBitmap")
  }
  // Drop the first frame of a static page. The real transport must recover
  // without a navigation, extra user input, or toggling the DevTools dock.
  if (process.argv.includes('--drop-frame')) {
    replace('extension.cjs', 'const send = views.get(key)', `if (data.id === 1) {
      console.log('WB-PROBE dropped first frame')
      return
    }
    const send = views.get(key)`)
  }
  // Simulate a compositor that produces neither a paint nor a usable first
  // capture during startup, so the frame acknowledgement timer never starts.
  if (process.argv.includes('--no-paint')) {
    replace('extension.cjs', "case 'recover':", "case 'recover': console.log('WB-PROBE recovering');")
    replace('runtime/main.cjs', 'function paint(image) {', `const resumeAt = Date.now() + 2300
    function paint(image) {
      if (Date.now() < resumeAt) return`)
  }
  const driver = '\n;(' + clickNetworkRow + ')(' + JSON.stringify(endpoint) + ')'
  replace('bridge/packages/devtools/server.js', 'customizeDock(r.data.toString())',
    `((source) => {
      if (!source.includes('web-devtool:dock')) throw Error('Missing Dock side menu')
      return source
    })(customizeDock(r.data.toString()))`)
  replace('bridge/packages/devtools/server.js', '.end(network)', '.end(network + ' + JSON.stringify(driver) + ')')
  fs.appendFileSync(path.join(extension, 'page.js'), '\n;(' + driveBrowser + ')()')
  replace('extension.cjs', "case 'viewport':", "case 'probe': console.log('WB-PROBE', msg.info); break; case 'viewport':")
  replace('extension.cjs', "const read = file => readFileSync(join(__dirname, file), 'utf8')",
    "const read = file => readFileSync(join(__dirname, file), 'utf8').replace('__SITE__', process.env.WORK_BROWSER_SITE)")
  // Only ever send the synthetic fixture to a test draft, with explicit --draft.
  replace('chat-context.cjs', 'const result = await commands.executeCommand(command, { extensionId, contexts: [item] })', `
    if (command !== 'CodeBuddy.chat.addContext' || extensionId !== 'robinlg.work-browser' ||
        item.kind !== 'code' || item.label !== '${endpoint}' ||
        !item.content.includes(process.env.WORK_BROWSER_SITE + '${route}') ||
        /TEST_QUERY|TEST_PASSWORD|TEST_RESPONSE/.test(item.content)) throw Error('unexpected fixture')
    const file = require('node:path').join(process.env.WORK_BROWSER_TEST, 'quote.json')
    require('node:fs').writeFileSync(file, JSON.stringify(item))
    const result = ${draft
      ? 'await commands.executeCommand(command, { extensionId, contexts: [item] })'
      : "{ accepted: true, handles: ['test'] }"}
    if(result?.accepted && result.handles?.length === 1)
      require('node:fs').writeFileSync(file + '.accepted', 'ok')`)
  let visits = 0
  const fixture = http.createServer(async (req, res) => {
    if (req.url === '/') {
      visits++
      if (process.argv.includes('--slow')) await delay(2500)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><title>Work Browser · 订单测试</title>
        <style>body{font:15px system-ui;background:#f4f7fc;color:#223455;margin:24px}button{background:#1854c9;color:white;padding:12px 25px;border:0;border-radius:6px;font:inherit;cursor:pointer}span{color:#087354;margin-left:15px}</style>
        <button>查询订单</button><span></span><h2>订单查询</h2><p>${method} ${route}</p>
        <script>document.querySelector('button').onclick = async () => {
        const response = await fetch('${route}?token=TEST_QUERY',{method:'${method}',
          headers:{'Content-Type':'application/json'},body:'${method}' === 'GET' ? undefined : JSON.stringify({product:'sample',password:'TEST_PASSWORD'})})
        document.querySelector('span').textContent = '成功 · ' + (await response.json()).count + ' 条记录'
        }</script>`)
    } else if (req.url === route + '?token=TEST_QUERY' && req.method === method) {
      log('page received click',method,route)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{"code":200,"count":3,"token":"TEST_RESPONSE"}')
    } else { res.writeHead(404); res.end() }
  })
  fixture.listen(0, '127.0.0.1', () => {
    const profile = path.join(folder, 'profile')
    for (const dir of ['User', 'extensions', 'demo']) fs.mkdirSync(path.join(profile, dir), { recursive: true })
    fs.writeFileSync(path.join(profile, 'User/settings.json'), JSON.stringify({
      'workbench.startupEditor': 'none', 'extensions.autoUpdate': false,
      'extensions.autoCheckUpdates': false, 'update.mode': 'none', 'telemetry.telemetryLevel': 'off',
    }))
    const child = spawn('/Applications/CodeBuddy CN.app/Contents/MacOS/Electron', [
      '--user-data-dir=' + profile, '--extensions-dir=' + path.join(profile, 'extensions'),
      '--extensionDevelopmentPath=' + extension, '--extensionTestsPath=' + __filename,
      '--new-window', '--skip-welcome', '--skip-release-notes', path.join(profile, 'demo'),
    ], { env: { ...process.env, WORK_BROWSER_TEST: profile, WORK_BROWSER_DRAFT: draft ? '1' : '',
      WORK_BROWSER_SITE: 'http://127.0.0.1:' + fixture.address().port } })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) {
      require('node:readline').createInterface({ input: stream }).on('line', line => {
        if (/WB-PROBE|ide\.cjs:\d+|robinlg\.work-browser|work-browser-test-.*extension\/extension\.cjs/.test(line)) {
          console.log(line.slice(0, 400))
          output += line
        }
      })
    }
    const timeout = setTimeout(() => child.kill(), 100000)
    child.once('exit', code => {
      clearTimeout(timeout)
      fixture.close()
      fixture.closeAllConnections()
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
      if (process.argv.includes('--no-paint') && !output.includes('WB-PROBE recovering'))
        process.exitCode = 1
      if (process.argv.includes('--stall-decode') && !output.includes('WB-PROBE retry bitmap'))
        process.exitCode = 1
      if (code || !output.includes('WB-PROBE PASS') || !output.includes('WB-PROBE resized right dock') ||
          visits !== 1) process.exitCode = 1
    })
  })
}

exports.run = async () => {
  const vscode = require('vscode')
  const draft = !!process.env.WORK_BROWSER_DRAFT
  assert(profile && path.basename(path.dirname(profile)).startsWith('work-browser-test-'))
  try {
    // Exercise the packaged default and explicit override in the disposable profile only.
    const setting = 'workbench.browser.showInTitleBar'
    const settings = () => vscode.workspace.getConfiguration()
    assert.equal(settings().inspect(setting).globalValue, undefined)
    assert.equal(settings().get(setting), false)
    await settings().update(setting, true, vscode.ConfigurationTarget.Global)
    assert.equal(settings().get(setting), true)
    await settings().update(setting, undefined, vscode.ConfigurationTarget.Global)
    assert.equal(settings().get(setting), false)
    log('starting Work Browser')
    await vscode.commands.executeCommand('workBrowser.open')
    const exists = file => fs.existsSync(path.join(profile, file))
    for (let i = 0; i < 120 && !exists('quote.json.accepted'); i++) await delay(250)
    assert(exists('quote.json'), 'no quote received')
    const text = fs.readFileSync(path.join(profile, 'quote.json'), 'utf8')
    assert.doesNotMatch(text, /TEST_QUERY|TEST_PASSWORD|TEST_RESPONSE/)
    const { label, content, kind } = JSON.parse(text)
    assert.equal(label, endpoint)
    assert.equal(kind, 'code')
    assert(content.includes(process.env.WORK_BROWSER_SITE + route))
    assert(content.startsWith(method + '  ·  200'))
    if (endpoint === 'get-license' || endpoint === 'captcha') {
      assert.match(content, /仅引用摘要/)
      assert.doesNotMatch(content, /curl --globoff|查询参数|sample|count|请求头\n|返回　|来源　/)
    } else {
      const preview = content.slice(0, 500)
      assert(preview.startsWith(method + '  ·  200 OK'))
      assert(preview.includes(route + '\n\n返回　code 200  ·  count = 3'))
      assert(preview.includes('参数　product = sample'))
      assert(preview.includes('来源　' + new URL(process.env.WORK_BROWSER_SITE).host))
      if (method === 'POST') assert.match(content, /请求正文[\s\S]*"product": "sample"/)
      assert(content.includes('curl --globoff -X ' + method))
      assert.match(content, /响应正文[\s\S]*"count": 3/)
      assert.match(content, /耗时明细[\s\S]*请求发起链/)
    }
    assert(!exists('DevToolsActivePort'))
    assert(exists('quote.json.accepted'), 'missing addContext acknowledgement')
    if (draft) log('WorkBuddy accepted one native context')
    log('PASS canvas click -> Network row -> filtered quote', method, endpoint, draft ? '-> native action' : '')
  } catch (err) { log('FAIL', err.message); throw err }
}

function driveBrowser() {
  const probe = info => post('probe', { info })
  window.addEventListener('message', e => {
    if (e.source !== frame?.contentWindow || e.data?.type !== 'web-devtool:dock') return
    const split = $('[data-web-devtool-split]')
    if (document.body.dataset.webDevtoolDock !== 'right' || split.getAttribute('aria-orientation') !== 'vertical') return
    const before = frame.clientWidth
    split.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    if (frame.clientWidth > before && canvas.clientWidth > 0) probe('resized right dock')
  })
  if (button.textContent.trim() || !button.querySelector('svg') ||
      !button.getAttribute('aria-label') || !button.title.includes('F12'))
    return probe('FAIL expected icon-only DevTools button with accessible name and F12 hint')
  probe('webview loaded')
  new MutationObserver(() => probe($('output').textContent)).observe($('output'), { childList: true })
  bar.value = '__SITE__'
  $('form').requestSubmit()
  const poll = setInterval(() => {
    if (button.disabled || !$('aside').hidden) return
    clearInterval(poll)
    probe('painted, opening dock')
    button.click()
    const check = setInterval(() => {
      if (!frame || frame.clientHeight < 80 || canvas.clientHeight < 80) return
      clearInterval(check)
      probe('same document: canvas ' + canvas.clientHeight + ' + iframe ' + frame.clientHeight)
      setTimeout(() => {
        const rect = canvas.getBoundingClientRect()
        const px = ctx.getImageData(35 * canvas.width / rect.width, 35 * canvas.height / rect.height, 1, 1).data
        probe('button pixel ' + px.join(','))
        if (px[2] < px[0] + 70) return
        for (const type of ['pointermove', 'pointerdown', 'pointerup']) canvas.dispatchEvent(new PointerEvent(type,
          { clientX: rect.x + 60, clientY: rect.y + 42, button: 0, buttons: type === 'pointerdown' ? 1 : 0 }))
      }, 3400)
    }, 150)
  }, 150)
}

function clickNetworkRow(endpoint) {
  const timer = setInterval(() => {
    const rows = []
    function visit(root) {
      rows.push(...root.querySelectorAll('tr'))
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) visit(el.shadowRoot)
    }
    visit(document)
    const button = rows.find(row => row.textContent.includes(endpoint))?.querySelector('devtools-floating-button')
    if (!button) return
    clearInterval(timer)
    // Change sides after capture. The original row must still quote successfully.
    parent.postMessage({ type: 'web-devtool:dock', side: 'right' }, '*')
    setTimeout(() => button.click(), 500)
  }, 300)
}
