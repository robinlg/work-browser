const fs = require('node:fs'),
  assert = require('node:assert/strict')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
module.exports = async function verify({ chromium, dir, root, child, stop }) {
  let browser, p
  const http = require('node:http')
  const servers = []
  async function listen(handler) {
    const server = http.createServer(handler)
    servers.push(server)
    await new Promise((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve),
    )
    return 'http://127.0.0.1:' + server.address().port
  }
  try {
    for (
      let i = 0;
      i < 80 && !fs.existsSync(dir + '/DevToolsActivePort') && child.exitCode === null;
      i++
    )
      await wait(200)
    if (!fs.existsSync(dir + '/DevToolsActivePort'))
      throw Error('isolated instance unavailable ' + child.exitCode)
    const port = Number(fs.readFileSync(dir + '/DevToolsActivePort', 'utf8').split('\n')[0])
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { timeout: 5000 })
    for (let i = 0; i < 40; i++) {
      const pages = browser.contexts()[0].pages()
      for (const pg of pages) {
        const t = await pg
          .locator('body')
          .innerText({ timeout: 1000 })
          .catch(() => '')
        if (i % 10 === 0) console.log('window', t.slice(0, 80))
        if (/预览版说明/.test(t) || await pg.locator('.wb-nav').count()) {
          p = pg
          break
        }
      }
      if (p) break
      await wait(400)
    }
    if (!p) throw Error('plugin did not start')
    p.setDefaultTimeout(5000)
    p.on('pageerror', (e) => console.log('render error', e.message.slice(0, 140)))
    p.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('autofocusing'))
        console.log('console', m.text().slice(0, 140))
    })
    const snap = (n) => p.screenshot({ path: root + '/' + n + '.png' })
    if (await p.getByRole('button', { name: '继续', exact: true }).isVisible())
      await p.getByRole('button', { name: '继续', exact: true }).click()
    const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
    const act = async (op, base = p) =>
      base
        .locator('[data-wb="' + op + '"]:visible')
        .first()
        .click()
    await p.bringToFront()
    await p.locator('[data-test-session]').first().waitFor({ state: 'attached' })
    await wait(600)
    const nav = p.locator('.wb-nav')
    const home = () => act('home', nav)
    await nav.locator('.wb-main').waitFor()
    assert.equal(await nav.locator('.wb-branch button').count(), 2)
    assert.equal(await nav.locator('.wb-main').innerText(), '开发者浏览器')
    if (process.argv.includes('--check-archive-home')) {
      const active = p.locator('[data-test-session]').first()
      const first = await active.getAttribute('data-test-session')
      const original = await p.evaluate(id => window.testWorkspace(id), first)
      await active.click({modifiers: ['Shift']})
      await p.waitForFunction(id => {
        const current = document.querySelector('[data-test-session]')?.dataset.testSession
        return current && current !== id
      }, first)
      const second = await active.getAttribute('data-test-session')
      const workspace = await p.evaluate(id => window.testWorkspace(id), second)
      assert(workspace && workspace !== original)
      await p.evaluate(id => window.testArchive(id), second)
      await active.waitFor({state:'detached'})
      async function openAfterArchive(expected) {
        await home()
        await p.locator('.wb-front:visible').waitFor()
        const id = await p.locator('[data-sidebar-right-session][data-sidebar-right-panel]:visible')
          .first().getAttribute('data-sidebar-right-session')
        assert(id && id !== second && id !== first)
        assert.equal(await p.evaluate(s => window.testWorkspace(s), id), expected)
        assert.deepEqual(await p.evaluate(() => window.testArchived()), [second])
        assert.equal(await p.locator('[data-row-key="session:' + id + '"]').isVisible(), false)
        assert.equal(await p.getByText('请先打开工作区', {exact:true}).count(), 0)
        return id
      }
      const homeId = await openAfterArchive(workspace)
      await home()
      await p.locator('[data-sidebar-right-session="' + homeId + '"] .wb-front:visible').waitFor()
      console.log('PASS · 手动归档后在原工作区打开首页，重复点击不恢复旧聊天或显示占位行')
      return
    }
    const fixture = await (await import('./demo.js')).demo()
    servers.push(fixture)
    const openFixture = async (path = '/test') => {
      await home()
      const input = p.locator('.wb-search:visible input')
      await input.fill(fixture.origin + path)
      await input.press('Enter')
    }
    if (process.argv.includes('--check-tools')) return await require('./verify-tools.cjs')({p, wait, snap, home, openFixture})
    if (process.argv.includes('--check-switch')) return await require('./verify-sessions.cjs')({p, snap, home, act, nav, fixture, root, click})
    const activeInput = p.locator('[contenteditable=true]:visible').first()
    await activeInput.fill('待办清单 · 保留这段草稿')
    const originalChat = await p.locator('[data-test-session]').getAttribute('data-test-session')
    await home()
    await p.locator('.wb-search:visible').waitFor({ timeout: 10000 })
    await wait(500)
    if (process.argv.includes('--check-icons')) {
      await p.waitForFunction(
        () => document.querySelectorAll('.wb-sites .wb-loaded img').length === 2,
        null,
        { timeout: 11000 },
      )
      assert.equal(await p.locator('.wb-sites .wb-loaded img').count(), 2)
      console.log('PASS · 两个公开站点图标已加载')
    }
    await snap('home')
    if (process.argv.includes('--check-backgrounds')) {
      const front = p.locator('.wb-front:visible')
      const current = () => front.getAttribute('data-background')
      const choices = front.locator('.wb-choices button')
      const select = (key) => front.locator('[data-choice="' + key + '"]')
      const input = front.locator('input')
      const picture = async (name) => {
        await p.mouse.move(0, 0)
        await wait(180)
        const bounds = await front.boundingBox()
        await p.screenshot({ path: root + '/' + name + '.png', clip: { ...bounds, height: 416 } })
      }
      assert.equal(await current(), 'air')
      for (const width of [800, 420, 320]) {
        await front.evaluate((el, width) => {
          const view = el.closest('.wb-view')
          view.style.inlineSize = width + 'px'
          view.style.flex = 'none'
        }, width)
        await front.locator('h1').click()
        await picture('air-' + width)
        await act('background', front)
        assert.equal(await choices.count(), 5)
        await picture('picker-' + width)
        await select('orbit').hover()
        assert.equal(await current(), 'orbit')
        await p.keyboard.press('Escape')
        assert.equal(await current(), 'air')
        assert.equal(await choices.count(), 0)
      }
      await act('background', front)
      await select('warm').hover()
      await front.locator('h1').click()
      assert.equal(await current(), 'air')
      assert.equal(await choices.count(), 0)
      await input.fill('保留输入')
      for (const key of ['lake', 'air', 'orbit', 'warm', 'blank']) {
        await act('background', front)
        await select(key).click()
        assert.equal(await current(), key)
        assert.equal(await choices.count(), 0)
        assert.equal(await input.inputValue(), '保留输入')
        await picture(key)
      }
      const saved = JSON.parse(fs.readFileSync(root + '/test-data/bookmarks.json', 'utf8'))
      assert.equal(saved.background, 'blank')
      await p.reload()
      await p.locator('[data-test-session]').first().waitFor({ state: 'attached' })
      await wait(600)
      await home()
      await front.locator('[data-wb="open:github"]').waitFor()
      assert.equal(await current(), 'blank')
      await act('background', front)
      assert.equal(await select('blank').getAttribute('aria-pressed'), 'true')
      await p.keyboard.press('ArrowUp')
      await p.keyboard.press('Enter')
      assert.equal(await current(), 'warm')
      console.log('PASS · 默认背景、预览与取消、五种背景、输入保留、空白重载与键盘选择')
      return
    }
    const sites = p.locator('.wb-sites:visible')
    assert.equal(await p.locator('.wb-hero:visible').innerText(), '开发者浏览器')
    for (const width of [800, 420]) {
      await sites.evaluate((grid, width) => {
        grid.closest('.wb-view').style.inlineSize = width + 'px'
        grid.closest('.wb-view').style.flex = 'none'
      }, width)
      const positions = await sites.locator('.wb-site').evaluateAll((buttons) =>
        buttons.map((button) => {
          const icon = button.querySelector('.wb-badge').getBoundingClientRect()
          const label = button.querySelector('.wb-cut').getBoundingClientRect()
          return [icon.y + icon.height / 2, label.y]
        }),
      )
      assert.equal(positions.length, 2)
      for (const pos of positions) assert.deepEqual(pos, positions[0])
      const front = await p.locator('.wb-front:visible').boundingBox()
      const row = await sites.boundingBox()
      await p.screenshot({
        path: root + '/favorites-' + width + '.png',
        clip: { ...front, height: row.y + row.height - front.y + 10 },
      })
      console.log('PASS · 网站图标中心与文字对齐', width, positions)
    }
    await sites.evaluate((grid) => {
      const view = grid.closest('.wb-view')
      view.style.removeProperty('inline-size')
      view.style.removeProperty('flex')
    })
    assert.equal(await nav.locator('[data-pin], .wb-opened').count(), 0)
    assert.deepEqual(await p.locator('.wb-sites:visible [data-wb^="open:"]').allTextContents(), [
      'GitHub',
      '维基百科',
    ])
    assert.equal(await p.locator('[data-wb="demo"]').count(), 0)
    console.log('PASS · 默认两个公开站点仅在首页显示')
    assert.equal(await activeInput.count(), 0)
    await act('fold', nav)
    assert.equal(await p.locator('.wb-open-row').count(), 0)
    await act('fold', nav)
    if (!process.argv.includes('--check-links'))
      await require('./test-workbench.cjs')({ p, root, act, click, home, wait, nav, snap, listen })
    const beforeDemo = await p.locator('.wb-screen canvas').count()
    await openFixture()
    await wait(1450)
    const view = p.locator('.wb-screen canvas:visible').first()
    const time = () =>
      view.evaluate((w) => [
        w.closest('[data-sidebar-right-session]').dataset.sidebarRightSession,
        w.closest('[data-work-tab]').dataset.workTab, w.dataset.epoch,
      ].join(':'))
    await p.locator('.wb-screen canvas[data-frame]:visible').first().waitFor({ timeout: 180000 })
    const original = await time()
    const firstSession = await p.locator('[data-test-session]').getAttribute('data-test-session')
    assert.notEqual(firstSession, originalChat)
    await click('AI 会话')
    assert.equal((await activeInput.innerText()).trim(), '')
    await activeInput.fill('保留这段草稿')
    await click('收起会话')
    await wait(500)
    await snap('working')
    const tools = p.locator('iframe[title="DSH DevTools"]:visible').first()
    const f = tools.contentFrame()
    assert.equal(await tools.count(), 0)
    await snap('closed')
    const icon = p.locator('[data-web-devtool-toggle]:visible')
    if (!process.argv.includes('--both')) {
      assert.equal(await p.locator('[data-web-devtool-toggle]').count(), 0)
      assert.equal(await p.locator('.wb-controls:visible').count(), 1)
      console.log('PASS · 工作台单独启动，独立网页无调试入口')
      return
    }
    assert.equal(await icon.count(), 1)
    assert.equal(await icon.innerText(), '')
    assert.equal(await icon.locator('svg').count(), 1)
    // Sample the caret pixels in the empty synthetic field, without a debugger UI.
    await view.click({ position: { x: 68, y: 158 } })
    const blink = await view.evaluate(async (canvas) => {
      const scale = canvas.width / canvas.clientWidth
      const samples = []
      for (let i = 0; i < 15; i++) {
        await new Promise((resolve) => setTimeout(resolve, 120))
        const ctx = canvas.getContext('2d')
        const rgba = ctx.getImageData(28 * scale, 150 * scale, 14 * scale, 23 * scale).data
        samples.push(rgba.reduce((n, c) => n + c, 0))
      }
      return samples.filter((v, i) => i && v !== samples[i - 1]).length
    })
    console.log('光标像素变化次数', blink)
    if (blink < 2) await snap('caret')
    assert(blink >= 2)
    await p.evaluate(() => {
      window.testQuotes = []
      window.addEventListener('message', (event) => {
        if (event.data?.type === 'web-devtool:quote') window.testQuotes.push(event.data.detail)
      })
    })
    await view.click({ position: { x: 80, y: 90 } })
    await wait(400)
    await icon.click()
    await wait(1600)
    await snap('open')
    const ready = () =>
      f.getByRole('tab', { name: 'Network', exact: true }).waitFor({ timeout: 9000 })
    await ready()
    console.log('Network ready')
    await f
      .getByRole('button', { name: /Don't show again|Don’t show again/ })
      .first()
      .click({ timeout: 1000 })
      .catch(() => {})
    const hit = async (x) => {
      const b = await view.boundingBox()
      await p.mouse.click(b.x + x, b.y + 90)
      await wait(540)
    }
    assert.equal(await f.locator('tr').filter({ hasText: 'sync-notice' }).count(), 0)
    await hit(80)
    await hit(188)
    await snap('rows')
    const rows = f.locator('tr').filter({ hasText: 'sync-notice' })
    assert.equal(await rows.count(), 2)
    await rows.nth(0).locator('td').first().click()
    for (const name of ['Headers', 'Payload', 'Response']) {
      await f.getByRole('tab', { name, exact: true }).click()
      await wait(300)
      await snap(name)
    }
    for (const i of [1, 0]) {
      const cell = rows.nth(i).locator('td').first()
      await cell.hover()
      await wait(180)
      await cell.locator('devtools-floating-button').click()
      await wait(350)
    }
    await rows.nth(1).locator('td').first().hover()
    await wait(200)
    await snap('dsh-real')
    const text = p.locator('[contenteditable=true]:visible').first()
    assert((await text.innerText()).includes('保留这段草稿'))
    assert.match(await text.innerText(), /000000000003[\s\S]+50002[\s\S]+000000000002/)
    const captures = await p.evaluate(() => window.testQuotes)
    const firstQuote = captures[0]
    assert.match(firstQuote.requestHeaders['content-type'], /json/)
    assert.match(firstQuote.responseHeaders['content-type'], /json/)
    assert(Object.keys(firstQuote.timing).length > 2)
    assert(firstQuote.chain.at(-1).endsWith('/api/sync-notice'))
    assert(firstQuote.chain[0].endsWith('/test'))
    const cards = text.locator('[data-dsh-request-card] [data-quote-preview-text]')
    if (process.argv.includes('--check-picker')) {
      const originalView = await view.elementHandle()
      const frame = await tools.elementHandle()
      const quotes = text.locator('[data-composer-quote]')
      const picker = p.getByRole('button', { name: '选择工作区', exact: true })
      async function pick(name, count) {
        await picker.click()
        await p.getByRole('menuitem', { name }).click()
        await picker.filter({ hasText: name }).waitFor()
        await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        await p.locator('[data-row-key^="session:"][aria-selected=true]').first().waitFor({ state: 'hidden', timeout: 1200 })
        await quotes.nth(count - 1).waitFor()
        assert.equal(await quotes.count(), count)
        assert((await text.innerText()).includes('保留这段草稿'))
        assert(await view.evaluate((el, prev) => el === prev, originalView))
        assert(await tools.evaluate((el, prev) => el === prev, frame))
        assert.equal(await rows.count(), 2)
      }
      await p.evaluate(() => window.addSecondWorkspace())
      await pick(/second-workspace/, 2)
      await click('收起会话')
      await click('AI 会话')
      await quotes.nth(1).waitFor()
      const cell = rows.first().locator('td').first()
      await cell.hover()
      await cell.locator('devtools-floating-button').click()
      await quotes.nth(2).waitFor()
      await p.locator('[data-wb=page]:visible').first().click()
      await quotes.nth(3).waitFor()
      await pick(/默认工作区/, 4)
      await pick(/second-workspace/, 4)
      await nav.locator('.wb-opened.wb-current').hover()
      await nav.locator('.wb-open-row:has(.wb-current) .wb-close-tab').click()
      await view.waitFor({ state: 'hidden' })
      await picker.filter({ hasText: /second-workspace/ }).waitFor()
      assert.equal(await quotes.count(), 4)
      console.log('PASS · 切换工作区保留网页与调试记录，继续引用请求和网页，关闭后目标草稿仍在')
      return
    }
    for (const i of [0, 1]) {
      await cards.nth(i).click()
      await rows
        .nth(1 - i)
        .locator('xpath=self::tr[contains(@class,"highlighted-row")]')
        .waitFor({ timeout: 2400 })
      await snap('flash-' + i)
    }
    console.log('PASS · 同名请求分别定位、原生 Network 高亮、四部分数据')
    await f.getByRole('tab', { name: 'Console', exact: true }).click()
    await f
      .getByText(/通知同步超时/)
      .first()
      .waitFor({ timeout: 4500 })
    await snap('Console')
    console.log('Console 展示当前标签的模拟异常')
    await cards.first().click()
    await f.locator('tr.highlighted-row').first().waitFor()
    if (process.argv.includes('--check-links')) {
      await icon.click()
      await cards.first().click()
      await p.locator('[data-dsh-request-details]:visible').waitFor()
      console.log('PASS · Console 返回 Network，面板关闭后回退至详情')
      return
    }
    await icon.click()
    await tools.waitFor({ state: 'detached' })
    assert.equal(await time(), original)
    await icon.click()
    await ready()
    await wait(300)
    assert.equal(await rows.count(), 0)
    await hit(80)
    assert.equal(await rows.count(), 1)
    await icon.click()
    console.log('工具开关、页面保留及新记录隔离通过')
    // Use a redirect to open a second copy without reusing the first tab.
    await openFixture('/again')
    await wait(950)
    const all = p.locator('.wb-screen canvas')
    await snap('two-tabs')
    assert.equal(await all.count(), beforeDemo + 2)
    assert.notEqual(await time(), original)
    assert.equal(await tools.count(), 0)
    await icon.click()
    await ready()
    await wait(525)
    // The same URL in the second tab must start a distinct document and network history.
    const urls = await all.evaluateAll((v) => v.map((el) => el.getURL()))
    const fixtureURL = fixture.origin + '/test'
    assert.equal(await view.evaluate((el) => el.getURL()), fixtureURL)
    assert.equal(urls.filter((url) => url === fixtureURL).length, 2, JSON.stringify(urls))
    assert.equal(await rows.count(), 0)
    await hit(185)
    assert.equal(await rows.count(), 1)
    await rows.first().locator('td').first().hover()
    await rows.first().locator('devtools-floating-button').click()
    await wait(350)
    assert.match(await text.innerText(), /000000000001/)
    console.log('同网址两次打开有独立网页和首个请求 ID')
    const other = await listen((req, res) => res.end('<title>Other</title>'))
    const addr = p.locator('input[aria-label="工作网址"]:visible').first()
    await addr.fill(other)
    await addr.press('Enter')
    await tools.waitFor({ state: 'detached' })
    console.log('离开当前来源时工具断开')
    const next = p.locator('[data-test-session]')
    const id = await next.getAttribute('data-test-session')
    assert.notEqual(firstSession, id)
    assert(!(await text.innerText()).includes('000000000002'))
    await next.click()
    await p.waitForFunction(
      (s) =>
        document.querySelector('[data-test-session]')?.dataset.testSession &&
        document.querySelector('[data-test-session]').dataset.testSession !== s,
      id,
      { timeout: 5000 },
    )
    await wait(500)
    const contents = await p.locator('[contenteditable=true]:visible').first().innerText()
    assert(!contents.includes('000000000002'))
    console.log('独立会话没有带入原草稿')
    await p.locator('[data-test-session]').click()
    await wait(700)
    assert.equal(await next.getAttribute('data-test-session'), id)
    assert.match(await text.innerText(), /000000000001/)
    const fixtureTabs = nav.locator('.wb-opened').filter({hasText:new URL(fixtureURL).host})
    await fixtureTabs.first().click()
    await p.waitForFunction(id => document.querySelector('[data-test-session]')?.dataset.testSession === id, firstSession)
    if (!await text.isVisible()) await click('AI 会话')
    assert.match(
      await p.locator('[contenteditable=true]:visible').first().innerText(),
      /000000000003[\s\S]+000000000002/,
    )
    console.log('返回原会话，两条引用仍在')
    await nav.locator('.wb-opened').filter({hasText:new URL(other).host}).first().click()
    await p.waitForFunction(id => document.querySelector('[data-test-session]')?.dataset.testSession === id, id)
    // Exercise keyboard, scroll, navigation, popup and the shared workspace profile.
    let feedback = []
    const formSite = await listen((req, res) => {
      if (req.url === '/favicon.ico') {
        res.writeHead(204)
        res.end()
        return
      }
      if (req.url.startsWith('/record?')) {
        feedback.push(new URL(req.url, 'http://localhost').searchParams)
        res.end('ok')
        return
      }
      res.writeHead(200, { 'content-type': 'text/html;charset=utf-8' })
      res.end(`<!doctype html><title>工作表单</title>
      <style>body{font:16px system-ui;margin:20px;height:2300px}input,button{display:block;padding:8px;margin:6px;height:42px;box-sizing:border-box}</style>
      <input id="who" placeholder="账号"><input type="password" id="pw"><button id="submit">提交模拟表单</button>
      <a href="/popup" target="_blank">打开标签</a><script>
      const report=()=>fetch('/record?'+new URLSearchParams({name:who.value,len:pw.value.length,scroll:window.scrollY,cookie:document.cookie.includes('demo=1'),path:location.pathname}))
      report();document.cookie='demo=1;path=/;SameSite=Lax'
      submit.onclick=report;window.onscroll=()=>report()
      </script>`)
    })
    await addr.fill(formSite + '/form')
    await addr.press('Enter')
    await wait(1100)
    await view.click({ position: { x: 80, y: 40 } })
    await p.keyboard.type('user')
    await p.keyboard.insertText('中文')
    await p.keyboard.press('Tab')
    await p.keyboard.type('abc123')
    await wait(240)
    await view.click({ position: { x: 70, y: 136 } })
    for (let n = 0; n < 40 && feedback.length < 2; n++) await wait(80)
    const last = () => Object.fromEntries(feedback.at(-1) || [])
    assert.equal(last().name, 'user中文')
    assert.equal(last().len, '6')
    await p.mouse.wheel(0, 280)
    await wait(530)
    assert(+last().scroll > 0)
    await p.mouse.wheel(0, -500)
    await wait(480)
    assert.equal(+last().scroll, 0)
    const prev = await all.count()
    await view.click({ position: { x: 59, y: 178 } })
    await wait(1150)
    assert.equal(await all.count(), prev + 1)
    assert.equal(last().path, '/popup')
    assert.equal(last().cookie, 'true')
    await addr.fill(formSite + '/two')
    await addr.press('Enter')
    await wait(620)
    await p.locator('.wb-address:visible [title=后退]').click()
    await wait(650)
    assert.equal(await addr.inputValue(), formSite + '/popup')
    await p.locator('.wb-address:visible [title=前进]').click()
    await wait(620)
    assert.equal(await addr.inputValue(), formSite + '/two')
    console.log('英文与中文输入、Tab、模拟密码、滚动、弹出标签、同工作区 Cookie、前进后退通过')

    const api = await listen((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
      res.end(JSON.stringify({ code: 48291, data: 'order-result', accessToken: 'PRIVATE_RESPONSE' }))
    })
    const page = (
      await listen((req, res) => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.end(
          '<title>Local Orders</title><button onclick="fetch(\'' +
            api +
            '/v2/orders?key=order-filter&apiKey=PRIVATE_QUERY\')">GET orders</button>',
        )
      })
    ).replace('127.0.0.1', 'localhost')
    await home()
    const address = p.locator('.wb-search:visible input')
    await address.fill(page + '/store?ref=PRIVATE_PAGE')
    await address.press('Enter')
    await wait(1050)
    assert.equal(await view.evaluate((w) => w.getURL()), page + '/store?ref=PRIVATE_PAGE')
    assert.equal(await tools.count(), 0)
    await icon.click()
    await ready()
    await wait(600)
    const area = await view.boundingBox()
    await p.mouse.click(area.x + 30, area.y + 17)
    const cell = f.locator('tr').filter({ hasText: 'orders' }).first().locator('td').first()
    await cell.hover()
    await cell.locator('devtools-floating-button').click()
    await wait(450)
    const result = await text.innerText()
    for (const field of [page, api, '/v2/orders', '48291', 'order-filter', 'order-result', '[已隐藏]'])
      assert.ok(result.includes(field), 'Missing ' + field)
    assert.ok(!result.includes('PRIVATE_'))
    console.log('跨来源请求保留普通查询参数和响应正文，过滤页面查询串、API 密钥和响应令牌')
    await snap('generic')
    await icon.click()
    await snap('generic-end')
    console.log('PASS', root)
  } catch (e) {
    console.log('failed', e.stack.slice(0, 550))
    process.exitCode = 1
    if (p) await p.screenshot({ path: root + '/failed.png' }).catch(() => {})
  } finally {
    for (const s of servers) s.close()
    await browser?.close().catch(() => {})
    stop()
  }
}
