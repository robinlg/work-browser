const { spawn } = require('node:child_process')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const pluginRoot = path.resolve(__dirname, '..')
const verify = process.argv.includes('--verify')
const name = require('../package.json').name
const plugins = new Map([[name, pluginRoot]])
const dev = 'dsh-web-devtool',
  hub = 'dsh-work-browser'
if (process.argv.includes('--both')) {
  const other = name === dev ? hub : dev
  const repo = other === dev ? 'dsh-plugin-web-devtools' : 'dsh-plugin-dev-browser'
  const renamed = path.resolve(pluginRoot, '..', repo)
  const folder = fs.existsSync(renamed) ? renamed : path.resolve(pluginRoot, '..', other)
  const manifest = path.join(folder, 'package.json')
  const sibling = fs.existsSync(manifest) && require(manifest)
  const client = sibling.exports?.['./client']
  if (sibling.name !== other || typeof client !== 'string' || !fs.existsSync(path.resolve(folder, client)))
    throw Error('请在同级目录准备好 ' + other)
  plugins.set(other, folder)
}
const work = plugins.get(hub)
const debug = verify || process.argv.includes('--native-debug')
const app = '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness'
if (!fs.existsSync(app)) throw Error('请先安装 DeepSeek Harness 桌面版')
let chromium
if (verify) {
  const caches = path.join(os.homedir(), '.npm', '_npx')
  const candidates = [
    process.env.DSH_WEB_DEVTOOL_PLAYWRIGHT,
    path.join(pluginRoot, 'node_modules/playwright'),
    ...(fs.existsSync(caches)
      ? fs.readdirSync(caches).map((k) => path.join(caches, k, 'node_modules/playwright'))
      : []),
  ]
  const pw = candidates.find(
    (d) =>
      d &&
      fs.existsSync(path.join(d, 'package.json')) &&
      JSON.parse(fs.readFileSync(path.join(d, 'package.json'))).version === '1.58.2',
  )
  if (!pw) throw Error('自动测试需要 Playwright 1.58.2')
  chromium = require(pw).chromium
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), name + '-'))
const dir = root + '/profile',
  home = root + '/home',
  pr = home + '/.dsh/profiles/desktop'
fs.mkdirSync(pr + '/node_modules', { recursive: true })
fs.mkdirSync(dir)
for (const [id, folder] of plugins) fs.symlinkSync(folder, pr + '/node_modules/' + id)
const settings = {
  name: 'dsh-profile-desktop',
  private: true,
  dependencies: Object.fromEntries(Array.from(plugins, ([id, folder]) => [id, 'link:' + folder])),
  dsh: {
    profile: {
      bundles: [
        '@deepseek-ai/dsh-base',
        '@deepseek-ai/dsh-web-app',
        '@deepseek-ai/dsh-desktop-host',
        ...plugins.keys(),
      ],
    },
  },
}
if (verify && work) {
  // Test helper only. DSH normally reopens the same unsent draft on "New chat".
  const helper = pr + '/node_modules/web-devtool-session-test'
  fs.mkdirSync(helper)
  fs.writeFileSync(
    helper + '/package.json',
    JSON.stringify({
      name: 'web-devtool-session-test',
      version: '1.0.0',
      type: 'module',
      main: './index.js',
      exports: {
        '.': './index.js',
        './client': './client.js',
        './package.json': './package.json',
        './cordis.patch.yml': './cordis.patch.yml',
      },
      dsh: {
        bundle: { patch: './cordis.patch.yml' },
        client: {
          platform: 'web',
          inject: [
            '@deepseek-ai/dsh-api-session-controller',
            '@deepseek-ai/dsh-api-workspace-controller',
            '@deepseek-ai/dsh-client-ui-workspace',
            '@deepseek-ai/dsh-client-ui-conversation',
          ],
        },
      },
    }),
  )
  fs.writeFileSync(helper + '/index.js', 'export function apply(){}')
  fs.writeFileSync(
    helper + '/cordis.patch.yml',
    '- insert:\n    - id: web-devtool-session-test\n      name: web-devtool-session-test\n',
  )
  const secondWorkspace = path.join(home, 'second-workspace')
  fs.mkdirSync(secondWorkspace)
  fs.writeFileSync(helper + '/client.js', fs.readFileSync(work + '/tests/test-session.js', 'utf8')
    .replace("'__TEST_WORKSPACE__'", JSON.stringify(secondWorkspace)))
  settings.dsh.profile.bundles.push('web-devtool-session-test')
}
fs.writeFileSync(pr + '/package.json', JSON.stringify(settings))
for (const name of ['cordis.yml', 'cordis.patch.yml']) fs.writeFileSync(pr + '/' + name, '[]\n')
fs.writeFileSync(
  pr + '/pnpm-workspace.yaml',
  'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\n',
)
const env = {
  ...process.env,
  HOME: home,
  DSH_HOME: home + '/.dsh',
  ...(debug && plugins.has(dev) ? { DSH_WEB_DEVTOOL_PROFILE: dir } : {}),
  ...(work
    ? { DSH_WORK_BROWSER_DATA: verify ? path.join(root, 'test-data') : path.join(work, '.local') }
    : {}),
  DSH_DESKTOP_UPDATE_JOURNAL_DIR: root + '/updates',
}
if (!debug) delete env.DSH_WEB_DEVTOOL_PROFILE
const log = fs.openSync(root + '/app.log', 'w', 0o600)
const flags = ['--user-data-dir=' + dir]
if (debug) flags.push('--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1')
const child = spawn(app, flags, { env, cwd: home, stdio: ['ignore', log, log] })
console.log([...plugins.keys()].join(' + '), '· 隔离实例', root)
if (debug) console.log('调试端口仅在本机运行，随隔离实例退出而关闭。请仅使用测试账号。')
console.log(
  work
    ? '点击左侧「浏览器」打开工作台。'
    : '从 DSH 右侧打开「浏览器」，打开网页后点击地址栏旁的代码图标。',
)
const stop = () => {
  if (child.exitCode === null && !child.killed) child.kill('SIGTERM')
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
child.once('error', (e) => {
  console.error(e.message)
  process.exitCode = 1
})
if (verify)
  require(path.join(work || pluginRoot, 'tests', 'verify.cjs'))({ chromium, dir, root, child, stop })
