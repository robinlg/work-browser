// Build away from the GitHub installation, which may be linked to a running DSH.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

const root = resolve(import.meta.dirname, '..')
const read = path => readFileSync(path, 'utf8')
const pkg = JSON.parse(read(join(root, 'package.json')))
if (process.env.GITHUB_REF_TYPE === 'tag') {
  assert.equal(process.env.GITHUB_REF_NAME, 'v' + pkg.version, 'Tag must match package.json')
}
const patch = read(join(root, 'cordis.patch.yml'))
assert.equal(pkg.name, 'work-browser')
assert.ok(patch.includes('id: ' + pkg.name + '\n'))
assert.ok(patch.includes('name: ' + pkg.name + '\n'))

const stage = mkdtempSync(join(root, '.npm-pack-'))
try {
  // Build from the checkout, including moved files before their first commit.
  // Ship only the DSH entry point, its native bridge and the shared runtime.
  const sources = [
    'scripts/build-dsh.cjs', 'packages/core/input.js',
    ...['host.js', 'main.cjs', 'prepare.js', 'electron.sha256'].map(name => 'packages/runtime/' + name),
    ...['index', 'examples', 'library', 'favicons'].map(name => 'plugins/dsh/host/' + name + '.js'),
    'plugins/dsh/native/bridge.node', 'plugins/dsh/native/DSH-SDK-LICENSE',
  ]
  for (const path of sources) {
    mkdirSync(dirname(join(stage, path)), { recursive: true })
    copyFileSync(join(root, path), join(stage, path))
  }
  cpSync(join(root, 'plugins/dsh/client'), join(stage, 'plugins/dsh/client'), { recursive: true })
  const repo = pkg.repository.url.slice(4, -4)
  const readme = read(join(root, 'plugins/dsh/README.md'))
    .replaceAll('](../../docs/', '](' + repo + '/raw/main/docs/')
    .replaceAll('](../../', '](' + repo + '/blob/main/')
    .replace(/\]\((host|client|native)\//g, '](' + repo + '/blob/main/plugins/dsh/$1/')
  writeFileSync(join(stage, 'README.md'), readme)
  const manifest = join(stage, 'package.json')
  writeFileSync(join(stage, 'cordis.patch.yml'), patch)
  writeFileSync(manifest, JSON.stringify(pkg))
  execFileSync('npm', ['run', 'build'], { cwd: stage, stdio: 'inherit' })

  const client = read(join(stage, pkg.exports['./client']))
  let moduleId
  runInNewContext(client, { window: { __ModuleLoader__: { load: mod => { moduleId = mod.id } } } })
  assert.equal(moduleId, pkg.name)
  delete pkg.private
  delete pkg.scripts
  delete pkg.devDependencies
  pkg.files = [
    'cordis.patch.yml', 'dist/client.js', 'plugins/dsh/host', 'plugins/dsh/client/backgrounds.json',
    'plugins/dsh/native', 'packages/runtime',
  ]
  writeFileSync(manifest, JSON.stringify(pkg, null, 2) + '\n')
  const out = resolve(process.argv[2] || '.')
  mkdirSync(out, { recursive: true })
  execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', out], { cwd: stage, stdio: 'inherit' })
} finally {
  rmSync(stage, { recursive: true, force: true })
}
