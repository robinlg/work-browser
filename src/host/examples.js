const examples = [
  { id: 'github', name: 'GitHub', url: 'https://github.com/', group: '开发' },
  { id: 'wikipedia', name: '维基百科', url: 'https://www.wikipedia.org/', group: '知识' },
]

// Match all fields so editing an old shortcut makes it a personal bookmark.
const legacy = new Map([
  ['stage', ['预发环境', '研发环境', '']],
  ['git', ['GitLab', '项目协作', '']],
  ['work', ['禅道', '项目协作', '']],
  ['docs', ['团队文档', '项目协作', '']],
  ['logs', ['日志中心', '项目协作', '']],
  ['ci', ['Jenkins', '项目协作', '']],
])
export function withExamples(saved) {
  const db = saved ?? { version: 1, items: [], pins: [], expanded: true, recent: [] }
  const removed = new Set()
  for (const item of db.items) {
    const old = legacy.get(item.id)
    if (old && old[0] === item.name && old[1] === item.group && old[2] === item.url)
      removed.add(item.id)
  }
  // Respect empty libraries and explicit removal of the new samples.
  if (saved && !removed.size) return saved
  const kept = db.items.filter((item) => !removed.has(item.id))
  const add = examples.filter(
    (example) => !kept.some((item) => item.id === example.id || item.url === example.url),
  )
  const order = (ids) => [...ids.filter((id) => !removed.has(id)), ...add.map((item) => item.id)]
  return {
    ...db,
    items: [...kept, ...add.map((item) => ({ ...item }))],
    pins: order(db.pins),
  }
}
