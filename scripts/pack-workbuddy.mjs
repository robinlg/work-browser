import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const bridge = resolve(root, '../devtools-copilot')
const pkg = JSON.parse(readFileSync(join(root, 'plugins/workbuddy/package.json')))
const stage = mkdtempSync(join(tmpdir(), 'work-browser-vsix-'))
const out = join(root, 'release')
try {
  mkdirSync(out, { recursive: true })
  const copy = (src, dest) => cpSync(src, join(stage, dest), { recursive: true })
  for (const file of ['extension.cjs', 'chat-context.cjs', 'page.html', 'page.js', 'README.md', 'package.json'])
    copy(join(root, 'plugins/workbuddy', file), file)
  copy(join(root, 'packages/core/input.js'), 'input.js')
  for (const file of ['host.js', 'main.cjs', 'prepare.js', 'electron.sha256'])
    copy(join(root, 'packages/runtime', file), 'runtime/' + file)
  for (const path of ['packages/core/quote.mjs', 'packages/devtools', 'packages/dock', 'vendor/ws',
    'plugins/workbuddy/network.mjs'])
    copy(join(bridge, path), 'bridge/' + path)
  for (const dir of ['runtime', 'bridge'])
    writeFileSync(join(stage, dir, 'package.json'), '{"type":"module"}')
  const args = ['package', '--no-dependencies', '--skip-license',
    '--out', join(out, pkg.name + '-' + pkg.version + '.vsix')]
  const options = { cwd: stage, stdio: 'inherit' }
  try {
    execFileSync('vsce', args, options)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    execFileSync('npm', ['exec', '--yes', '--package=@vscode/vsce@3.6.2', '--', 'vsce', ...args], options)
  }
} finally {
  rmSync(stage, { recursive: true, force: true })
}
