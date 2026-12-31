import { createFavicons } from './favicons.js'
import { runtime } from '../../runtime/host.js'
import { createLibrary } from './library.js'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { withExamples } from './examples.js'
export const inject = ['connection']
export function apply(ctx) {
  const legacy = fileURLToPath(new URL('../../.local/', import.meta.url))
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  const root = process.env.DSH_WORK_BROWSER_DATA ||
    (existsSync(legacy) ? legacy : join(home, 'dsh-work-browser'))
  const favicon = createFavicons(root)
  const library = createLibrary(root)
  const browser = runtime(ctx, root)
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: '/api/dsh-work-browser',
        methods: ['POST'],
        requestBody: 'buffered',
        async fetch(req) {
          const reply = (data) => Response.json(data, { headers: { 'Cache-Control': 'no-store' } })
          try {
            if (req.headers.get('content-type') !== 'application/json') throw Error('JSON only')
            const { op, data, ...args } = await req.json()
            if (op === 'library') return reply({ data: withExamples(await library.get()) })
            if (op === 'favicon') {
              const src = await favicon(args.origin, withExamples(await library.get()))
              return reply({ src })
            }
            if (op === 'save') {
              await library.save(data)
              return reply({})
            }
            return reply(await browser(op, args))
          } catch (e) {
            return reply({ error: e.message.split('\n')[0].slice(0, 130) })
          }
        },
      }),
    'Work browser routes',
  )
}
