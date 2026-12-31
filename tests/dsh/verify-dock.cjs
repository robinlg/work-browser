const assert = require('node:assert/strict')

module.exports = async function verifyDock({ p, canvas, tools, rows, snap }) {
  const frame = tools.contentFrame()
  const menu = frame.locator('devtools-button.main-menu')
  const options = frame.locator('.location-menu devtools-button')
  assert.equal(await p.locator('[data-web-devtool-position]').count(), 0)
  const sides = ['undocked', 'left', 'bottom', 'right']
  async function dock(side) {
    const current = await p.locator('[data-web-devtool-dock]:visible').getAttribute('data-web-devtool-dock')
    await menu.click({ timeout: 4000 })
    await options.first().waitFor({ timeout: 3500 })
    assert.equal(await options.count(), sides.length)
    assert.deepEqual(await options.evaluateAll(items => items.map(el => el.toggled)), sides.map(s => s === current))
    if (side === 'right') await snap('dock-menu')
    await options.nth(sides.indexOf(side)).click()
    await p.locator('[data-web-devtool-dock="' + side + '"]:visible').waitFor({ timeout: 3500 })
    await options.first().waitFor({ state: 'hidden', timeout: 3500 })
  }
  const split = p.locator('[data-web-devtool-split]:visible')
  const screen = p.locator('.wb-screen:visible').first()
  const bar = p.locator('.wb-address:visible').first()
  const ready = () => p.waitForFunction(() => {
    const c = document.querySelector('[data-web-devtool-content] canvas')
    return c && c.clientWidth > 0 && c.clientWidth === c.parentElement.clientWidth &&
      c.clientHeight === c.parentElement.clientHeight
  })
  async function inspect(right) {
    await ready()
    const a = await screen.boundingBox(), b = await tools.boundingBox()
    const top = await bar.boundingBox()
    assert(Math.abs(a.y - top.y - top.height) < 1)
    if (right) {
      assert(Math.abs(a.x + a.width + 1 - b.x) < 1 && a.y === b.y && a.height === b.height)
      assert(Math.abs(b.x + b.width - top.x - top.width) < 1)
    } else {
      assert(Math.abs(a.y + a.height + 1 - b.y) < 1 && a.x === b.x && a.width === b.width)
    }
    assert.equal(await split.getAttribute('aria-orientation'), right ? 'vertical' : 'horizontal')
    const hit = await split.evaluate(el => {
      const b = el.getBoundingClientRect(), vertical = b.width === 1
      const x = b.left + b.width / 2, y = b.top + b.height / 2
      return [Math.min(b.width, b.height), getComputedStyle(el).cursor,
        [-3, 0, 3].every(d => document.elementFromPoint(x + (vertical ? d : 0), y + (vertical ? 0 : d)) === el)]
    })
    assert.deepEqual(hit, [1, right ? 'ew-resize' : 'ns-resize', true])
    return right ? b.width : b.height
  }
  async function drag(right, offset) {
    const before = await inspect(right)
    const line = await split.boundingBox()
    const x = line.x + line.width / 2, y = line.y + line.height / 2
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.evaluate(() => { window.dragTrace = [] })
    await p.mouse.move(x + (right ? offset : 0), y + (right ? 0 : offset), { steps: 60 })
    await p.mouse.up()
    const after = await inspect(right)
    const values = await p.evaluate(() => {
      const trace = window.dragTrace
      window.dragTrace = null
      return trace
    })
    // Count displayed size changes, not animation callbacks. Keep timings
    // diagnostic since refresh rate and desktop load vary between machines.
    const axis = right ? 1 : 2
    const end = values.findLastIndex((v, i) => i > 0 && v[axis] !== values[i - 1][axis])
    assert(end > 0, '未采集到分隔线移动')
    const moving = values.slice(0, end + 1)
    const lag = moving.map(v => Math.abs(v[axis] - v[axis + 2])).sort((a, b) => a - b)
    const changes = moving.slice(1).filter((v, i) => v[axis + 2] !== moving[i][axis + 2]).length
    const duration = values[end][0] - values[0][0]
    console.log('DRAG', right ? 'right' : 'bottom', offset, {
      durationMs: Math.round(duration),
      changes,
      changesPerSecond: Math.round(1000 * changes / duration),
      p95GapPx: lag[Math.floor(lag.length * 0.95)],
    })
    assert(changes > 1, '拖动期间网页未连续更新')
    assert(Math.abs(before - after - offset) < 2, [before, after, offset].join(','))
    return after
  }
  await ready()
  await canvas.evaluate(c => {
    const frame = document.querySelector('[data-web-devtool-frame]')
    const doc = frame.contentWindow
    const samples = []
    function sample() {
      const rect = c.getBoundingClientRect()
      window.dragTrace?.push([
        performance.now(), c.parentElement.clientWidth, c.parentElement.clientHeight,
        c.clientWidth, c.clientHeight,
      ])
      samples.push([rect.width, rect.height, c.width, c.height])
      window.sampleDock = requestAnimationFrame(sample)
    }
    sample()
    window.finishDock = () => {
      cancelAnimationFrame(window.sampleDock)
      return { samples, same: frame.contentWindow === doc && frame === document.querySelector('[data-web-devtool-frame]') }
    }
  })
  await drag(false, -45)
  const bottom = await drag(false, 105)
  await snap('dock-bottom')
  await dock('right')
  await drag(true, -70)
  const right = await drag(true, 95)
  await snap('dock-right')
  await dock('bottom')
  assert(Math.abs(await inspect(false) - bottom) < 1)
  await split.dblclick()
  await inspect(false)
  assert.equal(await split.getAttribute('aria-valuenow'), '57')
  await dock('right')
  assert(Math.abs(await inspect(true) - right) < 1)
  // Cancelling restores the previous layout and must end the drag.
  const line = await split.boundingBox()
  const x = line.x + line.width / 2, y = line.y + line.height / 2
  await p.mouse.move(x, y)
  for (const cancel of [true, false]) {
    await split.evaluate(s => s.addEventListener('pointerdown', e => {
      window.dockPointer = e.pointerId
    }, { once: true }))
    await p.mouse.down()
    await p.mouse.move(x - 42, y, { steps: 12 })
    const moved = (await tools.boundingBox()).width
    assert(Math.abs(moved - right - 42) < 2)
    await split.evaluate((s, cancel) => {
      const pointerId = window.dockPointer
      delete window.dockPointer
      if (cancel) s.dispatchEvent(new PointerEvent('pointercancel', { pointerId }))
      else s.releasePointerCapture(pointerId)
    }, cancel)
    await p.mouse.move(x, y, { steps: 2 })
    await p.mouse.up()
    assert(Math.abs(await inspect(true) - (cancel ? right : moved)) < 1)
  }
  await dock('left')
  await ready()
  const left = await tools.boundingBox()
  assert(Math.abs(left.x + left.width + 1 - (await screen.boundingBox()).x) < 1)
  const handle = await split.boundingBox()
  await p.mouse.move(handle.x + 4, handle.y + 25)
  await p.mouse.down()
  await p.mouse.move(handle.x + 44, handle.y + 25, { steps: 16 })
  await p.mouse.up()
  await ready()
  assert(Math.abs((await tools.boundingBox()).width - left.width - 40) < 2)
  await split.press('ArrowRight')
  await ready()
  assert((await tools.boundingBox()).width > left.width + 40)
  await snap('dock-left')
  await dock('undocked')
  await ready()
  assert.equal(await split.count(), 0)
  const panel = p.locator('[data-web-devtool-panel]:visible')
  const move = p.locator('[data-web-devtool-move]:visible')
  const resize = p.locator('[data-web-devtool-resize]:visible')
  async function pull(handle, dx, dy) {
    const box = await handle.boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x + dx, y + dy, { steps: 10 })
    await p.mouse.up()
  }
  const start = await panel.boundingBox()
  await pull(move, -45, -55)
  await pull(resize, 30, 35)
  const moved = await panel.boundingBox()
  assert.equal(moved.x, start.x - 45)
  assert.equal(moved.y, start.y - 55)
  assert.equal(moved.width, start.width + 30)
  assert.equal(moved.height, start.height + 35)
  await snap('dock-floating')
  await dock('bottom')
  assert(Math.abs(await inspect(false) - (await p.locator('[data-web-devtool-dock]:visible').boundingBox()).height * 0.57) < 1)
  await dock('undocked')
  await ready()
  assert.deepEqual(await panel.boundingBox(), moved)
  console.log('PASS · DevTools 菜单四个停靠位置、左侧拖动、浮窗移动和缩放及恢复')
  await dock('right')
  await ready()
  const { samples, same } = await p.evaluate(() => window.finishDock())
  assert(same)
  assert.equal(await rows.count(), 1)
  assert(samples.length > 30)
  const bad = samples.filter(([w,h,pw,ph]) => Math.abs(w * ph - h * pw) > 2 * (w + h))
  assert.equal(bad.length, 0, JSON.stringify(bad.slice(0,4)))
  console.log('PASS · 上下、左右连续拖动，'+samples.length+' 帧无非等比拉伸，切换保留独立尺寸、调试面板和 Network 记录')
}
