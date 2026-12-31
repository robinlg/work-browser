// Build away from the GitHub installation, which may be linked to a running DSH.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

const root = resolve(import.meta.dirname, '..')
const read = path => readFileSync(path, 'utf8')
const pkg = JSON.parse(read(join(root, 'package.json')))
if (process.env.GITHUB_REF_TYPE === 'tag') {
  assert.equal(process.env.GITHUB_REF_NAME, 'v' + pkg.version, 'Tag must match package.json')
}
// Keep GitHub and linked installations on their original DSH identity.
// Only the npm build uses the public name for package resolution and client loading.
const patch = read(join(root, 'cordis.patch.yml'))
const original = pkg.name
pkg.name = pkg.npmPackageName
delete pkg.npmPackageName
assert.match(pkg.name, /^dsh-plugin-[a-z0-9-]+$/)
assert.equal(pkg.repository.url, 'git+https://github.com/robinlg/' + pkg.name + '.git')
assert.ok(patch.includes('name: ' + original + '\n'))
const npmPatch = patch.replace('name: ' + original + '\n', 'name: ' + pkg.name + '\n')

const stage = mkdtempSync(join(root, '.npm-pack-'))
try {
  const sources = ['README.md','src','scripts/build.cjs','runtime']
  const tracked = execFileSync('git', ['ls-files', '-z', '--', ...sources], { cwd: root, encoding: 'utf8' })
  for (const path of tracked.split('\0').filter(Boolean)) {
    mkdirSync(dirname(join(stage, path)), { recursive: true })
    copyFileSync(join(root, path), join(stage, path))
  }
  const manifest = join(stage, 'package.json')
  writeFileSync(join(stage, 'cordis.patch.yml'), npmPatch)
  writeFileSync(manifest, JSON.stringify(pkg))
  execFileSync('npm', ['run', 'build'], { cwd: stage, stdio: 'inherit' })

  const client = read(join(stage, pkg.exports['./client']))
  let moduleId
  runInNewContext(client, { window: { __ModuleLoader__: { load: mod => { moduleId = mod.id } } } })
  assert.equal(moduleId, pkg.name)
  delete pkg.private
  delete pkg.scripts
  delete pkg.devDependencies
  pkg.files = ['cordis.patch.yml','dist/client.js','src/host','src/backgrounds.json','runtime']
  writeFileSync(manifest, JSON.stringify(pkg, null, 2) + '\n')
  const out = resolve(process.argv[2] || '.')
  mkdirSync(out, { recursive: true })
  execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', out], { cwd: stage, stdio: 'inherit' })
} finally {
  rmSync(stage, { recursive: true, force: true })
}
