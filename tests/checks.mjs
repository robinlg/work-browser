import test from 'node:test'
import assert from 'node:assert/strict'
import { createLibrary, validateLibrary } from '../src/host/library.js'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
assert.equal(JSON.parse(read('package.json')).dependencies?.['dsh-web-devtool'], undefined)
assert.doesNotMatch(read('cordis.patch.yml'), /dsh-web-devtool/)

const fresh = {
  version: 1,
  items: [{ name: '站点 A', url: 'https://intranet.example:8080/', id: 'a' }],
  stars: ['a', 'a'],
  pins: ['gone', 'a'],
  expanded: false,
  recent: [],
}
assert.deepEqual(validateLibrary(fresh).pins, ['a'])
assert(!('stars' in validateLibrary(fresh)))
assert.equal(validateLibrary(fresh).background, 'air')
const legacy = { ...fresh, sidebar: false, globalSettings: false, openMode: 'new' }
assert.deepEqual(validateLibrary(legacy),validateLibrary(fresh))
for (const background of ['unknown', 'constructor', null, ['warm']]) {
  assert.equal(validateLibrary({ ...fresh, background }).background, 'air')
}
for (const url of ['file:///etc/hosts', 'javascript:void(0)', 'http://user:pwd@site.example/']) {
  assert.throws(() => validateLibrary({ ...fresh, items: [{ ...fresh.items[0], url }] }))
}
assert.throws(() =>
  validateLibrary({ ...fresh, recent: [{ id: 'a', url: 'https://example.com/?q=private' }] }),
)
const directory = await mkdtemp(join(tmpdir(), 'dsh-hub-test-'))
try {
  const store = createLibrary(directory)
  assert.equal(await store.get(), null)
  await Promise.all([store.save(fresh), store.save({ ...fresh, expanded: true, pins: [], sidebar: false, globalSettings: false, openMode: 'new' })])
  const loaded = await createLibrary(directory).get()
  assert.equal(loaded.expanded, true)
  for (const key of ['sidebar','globalSettings','openMode']) assert(!Object.hasOwn(loaded, key))
  assert.deepEqual(loaded.pins, [])
  assert.deepEqual(loaded.items.map(item => item.id), ['a'])
  for (const background of ['air', 'lake', 'warm', 'orbit', 'blank']) {
    await store.save({ ...loaded, background })
    assert.deepEqual(await createLibrary(directory).get(), { ...loaded, background })
  }
  console.log('PASS · background defaults, invalid values and reload for all five choices')
  assert.equal((await stat(join(directory, 'bookmarks.json'))).mode & 0o777, 0o600)
} finally {
  await rm(directory, { recursive: true, force: true })
}
console.log('PASS · saved pins, ordering, reload, file permissions, invalid URLs')

import { runInNewContext } from 'node:vm'
const adapter = runInNewContext(
  readFileSync(new URL('../src/browser.js', import.meta.url), 'utf8') + ';browserAdapter',
)
for (const [engine, kind] of [
  ['chromium', 'work-browser-web'],
  ['native', 'browser'],
]) {
  const calls = []
  const provider = adapter(engine)
  const side = {
    openTab: (key, options) => calls.push([key, options.params.url, options.revealIfOpened]),
  }
  const url = 'https://example.org/'
  provider.open(side, url)
  provider.open(side, url)
  provider.open(side)
  assert.equal(provider.kind, kind)
  assert.deepEqual(calls, [
    [kind, url, false],
    [kind, url, false],
    [kind, undefined, false],
  ])
}
console.log('PASS · work and native browser routing')

import { withExamples } from '../src/host/examples.js'
const defaults = validateLibrary(withExamples(null))
assert.deepEqual(
  defaults.items.map((item) => item.url),
  ['https://github.com/', 'https://www.wikipedia.org/'],
)
assert.deepEqual(defaults.pins, ['github', 'wikipedia'])
assert(!('stars' in defaults))
const old = {
  ...defaults,
  items: [
    { id: 'git', name: 'GitLab', group: '项目协作', url: '' },
    { id: 'docs', name: '团队文档', group: '项目协作', url: 'https://docs.example/' },
    { id: 'mine', name: 'My repos', group: '代码', url: 'https://github.com/' },
  ],
  pins: ['docs', 'git'],
  stars: ['mine', 'git'],
  recent: [{ id: 'recent', name: 'Example', url: 'https://example.org/' }],
}
const updated = validateLibrary(withExamples(validateLibrary(old)))
assert.deepEqual(updated.pins, ['docs', 'wikipedia'])
assert.deepEqual(updated.items.map(item => item.id), ['mine', 'docs', 'wikipedia'])
assert(!('stars' in updated))
assert.equal(updated.recent[0].name, 'Example')
assert.deepEqual(withExamples(updated), updated)
assert.deepEqual(withExamples({ ...updated, items: [], pins: [] }).items, [])
console.log('PASS · public examples, custom sites, deduplication and removals')

import { createFavicons } from '../src/host/favicons.js'
const cacheDir = await mkdtemp(join(tmpdir(), 'dsh-icon-check-'))
try {
  const getIcon = createFavicons(cacheDir)
  assert.equal(getIcon('https://outside.example', defaults), null)
  const views = runInNewContext(
    readFileSync(new URL('../src/views.js', import.meta.url), 'utf8') + ';({homeMarkup,libraryMarkup,sidebarMarkup,badge})',
    { URL },
  )
  const sample = {
    ...defaults,
    recent: Array.from({ length: 11 }, (_, i) => ({
      name: 'Page ' + i,
      id: 'recent',
      url: 'https://github.com/' + i,
    })),
  }
  const allSites = views.libraryMarkup(updated, '')
  const menu = views.sidebarMarkup(updated, '')
  assert.match(allSites, /data-wb="back-home".*返回首页/)
  assert.match(menu, /data-wb="home".*开发者浏览器/)
  assert.doesNotMatch(menu, /<i>/)
  assert(allSites.includes('My repos') && allSites.includes('团队文档'))
  assert.doesNotMatch(menu, /团队文档|My repos|常用网站|data-pin|已打开/)
  const opened = views.sidebarMarkup({...updated,expanded:true}, false, [{key:'s/t', title:'站点', active:true}])
  assert.match(opened, /已打开.*resume:s%2Ft.*close-tab:s%2Ft.*关闭网页 站点/)
  assert.doesNotMatch(menu + allSites + views.homeMarkup(updated), /收藏|固定|data-wb="star/)
  assert(views.homeMarkup({...sample, items: Array(7).fill(sample.items[0])}).includes('添加网站'))
  const page = views.homeMarkup(sample)
  assert.equal(page.match(/data-wb="recent:/g).length, 8)
  assert(page.includes('恢复最近 3 页'))
  assert(!page.includes('Page 8'))
  assert(
    !views.badge({ id: 'recent', url: 'https://example.org/hidden?q=private' }).includes('private'),
  )
  console.log('PASS · icon origin check and recent list limits')
} finally {
  await rm(cacheDir, { recursive: true, force: true })
}

const { verifyArchive } = await import('../runtime/prepare.js')
await assert.rejects(verifyArchive(new URL('../package.json', import.meta.url)), /校验失败/)
const binary = read('runtime/bridge.node')
assert(binary.length > 0)
console.log('PASS · prebuilt bridge present and corrupt Electron archive rejected')

// Simulate two renderer lifetimes without touching the user's browser storage.
test('重启只归档已确认的专属会话，保护刷新、置顶、运行中和其他工作标签', async () => {
  const storage = () => {
    const data = new Map()
    return { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) }
  }
  function store(value) {
    const listeners = new Set()
    return {
      getSnapshot: () => value,
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
      update() { for (const fn of listeners) fn() },
    }
  }
  const env = { sessionStorage: storage(), localStorage: storage() }
  const source = read('src/tab-archive.js')
  const create = runInNewContext(source.replace('export function tabArchive', 'function tabArchive') + '\ntabArchive', env)
  const managed = ['old', 'missing', 'pinned', 'busy', 'changed', 'done', 'closed']
  const all = [...managed, 'ordinary']
  const tabs = all.map(sessionId => ({ sessionId, kind: 'work-browser-web', contentId: 'sidebar://work-browser-web/' + sessionId }))
  const inventory = store(tabs)
  const byId = Object.fromEntries(all.map(id => [id, { running: id === 'busy' }]))
  const sessions = store({ byId, phase: 'ready' })
  const workspaces = store({
    items: [{ workspaceId: 'w', sessionIds: all }], pinnedSessionIds: ['pinned'],
    archivedSessionIds: ['done'], phase: 'ready',
  })
  const calls = []
  const start = () => create({
    sidebarRight: { openTabs: inventory }, sessions: { list: sessions }, workspaces: { list: workspaces },
    uiSession: { adapter: { current: store({ key: 'ordinary' }) } },
    uiWorkspace: { archiveSession: async (...args) => calls.push(args) },
  }, 'dsh-work-browser.managed-tabs', () => {}, () => {})
  const flush = () => new Promise(resolve => setImmediate(resolve))
  let plugin = start()
  for (const id of managed) plugin.track(id)
  plugin.dispose()
  plugin = start()
  await flush()
  assert.deepEqual(calls, [])
  tabs.splice(tabs.findIndex(t => t.sessionId === 'closed'), 1)
  inventory.update()
  await flush()
  assert.deepEqual(calls, [['closed']])
  plugin.dispose()
  env.sessionStorage = storage()
  sessions.getSnapshot().phase = workspaces.getSnapshot().phase = 'pending'
  tabs.splice(tabs.findIndex(t => t.sessionId === 'missing'), 1)
  tabs.find(t => t.sessionId === 'changed').contentId = 'different'
  plugin = start()
  sessions.getSnapshot().phase = 'ready'
  sessions.update()
  await flush()
  assert.equal(calls.length, 1)
  workspaces.getSnapshot().phase = 'ready'
  workspaces.update()
  await flush()
  assert.deepEqual(calls, [['closed'], ['old'], ['missing']])
  plugin.dispose()
  byId.busy.running = false
  workspaces.getSnapshot().pinnedSessionIds = []
  workspaces.getSnapshot().archivedSessionIds = []
  plugin = start()
  await flush()
  plugin.dispose()
  assert.equal(calls.length, 3)
})
