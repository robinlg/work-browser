import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import backgrounds from '../client/backgrounds.json' with { type: 'json' }

// Only persist shortcuts and local preferences, never request bodies or sessions.
export function validateLibrary(input) {
  if (input?.version !== 1 || !Array.isArray(input.items) || !Array.isArray(input.recent))
    throw Error('网站数据格式不正确')
  const seen = new Set()
  function site(x, history = false) {
    const id = String(x.id)
    if (!/^[a-zA-Z0-9-]{1,50}$/.test(id) || (!history && seen.has(id))) throw Error('网站标识无效')
    if (!history) seen.add(id)
    const url = String(x.url || '')
    if (url) {
      const u = new URL(url)
      if (
        !['http:', 'https:'].includes(u.protocol) ||
        u.username ||
        u.password ||
        url.length > 4096 ||
        (history && (u.search || u.hash))
      )
        throw Error('网址不符合保存要求')
    }
    return {
      id,
      url,
      name: String(x.name || '').slice(0, 60),
      group: String(x.group || '其他').slice(0, 24),
    }
  }
  const items = input.items.map((x) => site(x))
  const order = (a) => [...new Set(a)].filter((id) => seen.has(id))
  // Preserve the previous home order, then include sites formerly shown only in the sidebar.
  if (Array.isArray(input.stars)) {
    const rank = new Map(order(input.stars).map((id, i) => [id, i]))
    items.sort((a, b) => (rank.get(a.id) ?? items.length) - (rank.get(b.id) ?? items.length))
  }
  return {
    version: 1,
    items,
    pins: order(input.pins),
    expanded: input.expanded !== false,
    background: typeof input.background === 'string' && Object.hasOwn(backgrounds, input.background)
      ? input.background : 'air',
    recent: input.recent.slice(0, 12).map((x) => site(x, true)),
  }
}
export function createLibrary(dir) {
  let pending = Promise.resolve()
  const file = () => {
    if (!dir) throw Error('请从工作台启动器打开 DSH')
    return join(dir, 'bookmarks.json')
  }
  return {
    async get() {
      await pending.catch(() => {})
      try {
        return validateLibrary(JSON.parse(await readFile(file(), 'utf8')))
      } catch (error) {
        if (error.code === 'ENOENT') return null
        throw Error('无法读取网站列表，请检查本地 bookmarks.json')
      }
    },
    save(input) {
      const data = validateLibrary(input)
      pending = pending
        .catch(() => {})
        .then(async () => {
          const target = file()
          await mkdir(dir, { recursive: true, mode: 0o700 })
          const tmp = target + '.' + randomUUID()
          await writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' })
          await rename(tmp, target)
        })
      return pending
    },
  }
}
