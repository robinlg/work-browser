import { get as httpGet } from 'node:http'
import { get as httpsGet } from 'node:https'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const lifetime = 7 * 24 * 60 * 60 * 1000
const maxBytes = 192 * 1024

// Only fetch from the saved origin. Never forward the bookmark path, cookies or credentials.
function readSite(origin, path, signal, redirects = 2) {
  const url = new URL(path, origin)
  if (url.origin !== origin || url.username || url.password) throw Error('Different icon origin')
  return new Promise((resolve, reject) => {
    const get = url.protocol === 'https:' ? httpsGet : httpGet
    const req = get(
      url,
      {
        signal,
        headers: {
          'User-Agent': 'dsh-plugin-dev-browser (+https://github.com/robinlg/dsh-plugin-dev-browser)',
          'Accept-Encoding': 'identity',
        },
      },
      async (res) => {
        try {
          if (
            [301, 302, 303, 307, 308].includes(res.statusCode) &&
            res.headers.location &&
            redirects
          ) {
            res.destroy()
            resolve(
              await readSite(origin, new URL(res.headers.location, url), signal, redirects - 1),
            )
            return
          }
          if (
            res.statusCode !== 200 ||
            (Number(res.headers['content-length']) > maxBytes && path !== '/')
          )
            throw Error('No icon')
          const chunks = []
          let size = 0
          for await (const chunk of res) {
            size += chunk.length
            if (size > maxBytes) {
              if (path !== '/') throw Error('Image too large')
              break
            }
            chunks.push(chunk)
          }
          resolve({
            bytes: Buffer.concat(chunks),
            type: res.headers['content-type']?.split(';')[0],
            url,
          })
        } catch (e) {
          res.destroy()
          reject(e)
        }
      },
    )
    req.on('error', reject)
  })
}

function image({ bytes: b, type }) {
  const sig = b.subarray(0, 8).toString('hex')
  let mime
  if (sig.startsWith('00000100') && b.length > 22) mime = 'image/x-icon'
  else if (sig === '89504e470d0a1a0a') mime = 'image/png'
  else if (sig.startsWith('ffd8ff')) mime = 'image/jpeg'
  else if (sig.startsWith('47494638')) mime = 'image/gif'
  else if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP')
    mime = 'image/webp'
  else if (type === 'image/svg+xml' && /<svg[\s>]/i.test(b.toString('utf8', 0, 1024))) mime = type
  if (!mime) throw Error('Invalid icon')
  return 'data:' + mime + ';base64,' + b.toString('base64')
}

// Discover custom icon paths without running the site's HTML or scripts.
function links({ bytes, url }) {
  const head = bytes
    .toString('utf8')
    .split(/<\/head\s*>/i, 1)[0]
    .replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  const regular = [],
    touch = []
  for (const [tag] of head.matchAll(/<link\s[^>]{1,2048}>/gi)) {
    const attrs = {}
    for (const [, key, a, b, c] of tag.matchAll(
      /\s(rel|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    ))
      attrs[key.toLowerCase()] = a ?? b ?? c
    if (!attrs.href || !attrs.rel) continue
    try {
      const link = new URL(attrs.href.replaceAll('&amp;', '&'), url)
      if (link.origin !== url.origin || link.username || link.password) continue
      const rel = attrs.rel.toLowerCase().split(/\s+/)
      if (rel.includes('icon')) regular.push(link.href)
      else if (rel.includes('apple-touch-icon')) touch.push(link.href)
    } catch {}
  }
  return [...new Set([...regular, ...touch])]
    .filter((h) => h !== url.origin + '/favicon.ico')
    .slice(0, 3)
}
async function discover(origin) {
  const signal = AbortSignal.timeout(6500)
  const icon = async (path) => image(await readSite(origin, path, signal))
  try {
    return await icon('/favicon.ico')
  } catch {}
  const page = await readSite(origin, '/', signal)
  for (const path of links(page)) {
    try {
      return await icon(path)
    } catch {}
  }
  return null
}

export function createFavicons(root) {
  const folder = join(root, 'favicons'),
    pending = new Map()
  async function load(origin) {
    const file = join(folder, createHash('sha256').update(origin).digest('hex'))
    let old
    try {
      const meta = await stat(file)
      if (meta.size < maxBytes * 1.5) {
        const cached = await readFile(file, 'utf8')
        if (
          /^data:image\/(?:png|x-icon|jpeg|webp|gif|svg\+xml);base64,[a-zA-Z0-9+/]+=*$/.test(cached)
        ) {
          old = cached
          if (Date.now() - meta.mtimeMs < lifetime) return old
        }
      }
    } catch {}
    const src = await discover(origin).catch(() => null)
    if (!src) return old || null
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 })
      const tmp = file + '.' + randomUUID()
      await writeFile(tmp, src, { mode: 0o600, flag: 'wx' })
      await rename(tmp, file)
    } catch {}
    return src
  }
  return (origin, library) => {
    if (!library.items.some((item) => item.url && new URL(item.url).origin === origin)) return null
    if (!pending.has(origin))
      pending.set(
        origin,
        load(origin).finally(() => pending.delete(origin)),
      )
    return pending.get(origin)
  }
}
