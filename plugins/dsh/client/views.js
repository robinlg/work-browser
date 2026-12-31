const browserName = '开发者浏览器'
const icons = {
  picture: 'M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3ZM10 9.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM4 18l4-4 3 3 5-6 5 5',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20',
  plus: 'M5 12h14M12 5v14',
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  more: 'M5 12h.3M12 12h.3M19 12h.3',
  chat: 'M21 14a4 4 0 0 1-4 4H9l-6 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3ZM7 9h10M7 13h6',
  stack: 'm12 3 10 5-10 5L2 8Zm-9 10 9 4 9-4M3 17l9 4 9-4',
  git: 'M6 3v12m0 0a3 3 0 1 0 .01 0M6 15c8 0 12-2 12-6m0 0a3 3 0 1 1 .01 0',
  list: 'M4 5h16v15H4zM8 3v4m8-4v4M8 13l3 3 5-5',
  logs: 'M4 18V9m5 9V4m6 14v-6m5 6V7',
  file: 'M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6M9 16h6',
  play: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M10 8l6 4-6 4Z',
  time: 'M3 12a9 9 0 1 0 2-6L3 8M3 3v5h5M12 7v5l3 2',
  x: 'm6 6 12 12M18 6 6 18',
  edit: 'M4 20h4L21 7l-4-4L4 16Zm10-14 4 4',
  home: 'm2 11 10-9 10 9M5 9v12h14V9M10 21v-7h4v7',
}
function svg(k) {
  return (
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="' +
    (k === 'more' ? 3.6 : 1.8) +
    '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    (icons[k] || icons.globe) +
    '"/></svg>'
  )
}
function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
const cut = (s) => '<span class="wb-cut">' + esc(s) + '</span>'
const btn = (op, content, cls = '', title = '') =>
  '<button type="button" data-wb="' +
  esc(op) +
  '" class="' +
  cls +
  '" ' +
  (title ? 'aria-label="' + esc(title) + '" title="' + esc(title) + '"' : '') +
  '>' +
  content +
  '</button>'
const iconBtn = (op, k, title, cls = '') => btn(op, svg(k), 'wb-icon ' + cls, title)
const theme = {
  github: ['git', '#24292f'],
  wikipedia: ['globe', '#526d91'],
}
function badge(item) {
  const [k, color] = theme[item.id] || ['globe', '#476ca3']
  const origin = item.url ? new URL(item.url).origin : ''
  return (
    '<span class="wb-badge" data-wb-origin="' +
    esc(origin) +
    '" style="--wb-fallback:' +
    color +
    '">' +
    svg(k) +
    '</span>'
  )
}
const byId = (db, id) => db.items.find((x) => x.id === id)
function siteUrl(raw) {
  const text = raw.trim()
  if (!text) throw Error('请输入网址')
  let u
  try {
    u = new URL(
      text.includes('://')
        ? text
        : (/^(?:localhost|\d+\.|\[)/i.test(text) ? 'http://' : 'https://') + text,
    )
  } catch {
    throw Error('请输入有效的 HTTP 或 HTTPS 网址')
  }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.href.length > 4096)
    throw Error('请使用不含账号密码的 HTTP(S) 网址')
  return u.href
}
function safePage(raw) {
  try {
    const u = new URL(siteUrl(raw))
    if (
      /(?:login|oauth|sso|captcha|password|session|auth|secret|token|callback|reset)/i.test(
        u.pathname,
      )
    )
      return ''
    if (u.pathname.length > 512 || u.pathname.split('/').some((x) => x.length > 64)) return ''
    return u.origin + u.pathname
  } catch {
    return ''
  }
}
function sidebarMarkup(db, active, opened = []) {
  const openRows = opened.map(({ key, title, active }) => {
    const token = encodeURIComponent(key)
    return '<div class="wb-open-row">' +
      btn('resume:' + token, svg('globe') + cut(title),
        'wb-opened' + (active ? ' wb-current' : ''), '切回 ' + title) +
      iconBtn('close-tab:' + token, 'x', '关闭网页 ' + title, 'wb-close-tab') +
      '</div>'
  }).join('')
  return (
    '<div class="wb-branch ' +
    (active ? 'wb-current' : '') +
    '">' +
    iconBtn('fold', db.expanded ? 'down' : 'right', db.expanded ? '收起网站列表' : '展开网站列表') +
    btn('home', svg('globe') + browserName, 'wb-main') +
    '</div>' +
    (db.expanded && opened.length
      ? '<div class="wb-open-list"><div class="wb-group-label">已打开</div>' + openRows + '</div>'
      : '')
  )
}
function homeMarkup(db) {
  return (
    '<div class="wb-front" data-background="' + esc(db.background || 'air') + '">' +
    '<div class="wb-home-scroll"><div class="wb-art" aria-hidden="true"></div>' +
    '<div class="wb-hero"><div class="wb-line wb-mast"><h1>' + browserName + '</h1></div><form class="wb-search">' +
    svg('globe') +
    '<input aria-label="开发者浏览器网址" spellcheck="false" placeholder="输入网址或网站名称" autocomplete="off">' +
    iconBtn('go', 'arrow', '前往', 'wb-primary') +
    '</form></div>' +
    '<div class="wb-line wb-site-heading"><h2>我的网站</h2>' +
    btn('book', '全部网站' + svg('right'), 'wb-link') +
    btn('create', svg('plus') + '添加网站', 'wb-primary') +
    '</div>' +
    (db.items.length
      ? '<div class="wb-sites">' +
        db.items.slice(0, 6).map((a) => btn(
          'open:' + a.id,
          badge(a) + cut(a.name) + (a.url ? '' : '<small>待设置</small>'),
          'wb-site',
          a.url || '设置 ' + a.name,
        )).join('') + '</div>'
      : '<div class="wb-empty">添加网站后，可在这里快速打开。</div>') +
    '<div class="wb-line wb-divider"><h2>最近访问</h2>' +
    (db.recent.length
      ? btn('restore', svg('time') + '恢复最近 ' + Math.min(3, db.recent.length) + ' 页', 'wb-link')
      : '') +
    '</div>' +
    (db.recent.length
      ? db.recent
          .slice(0, 8)
          .map((a, j) =>
            btn(
              'recent:' + j,
              badge(a) +
                cut(a.name) +
                '<small class="wb-cut">' +
                esc(
                  a.name === new URL(a.url).host ? new URL(a.url).pathname : new URL(a.url).host,
                ) +
                '</small>' +
                svg('right'),
              'wb-recent',
              a.url,
            ),
          )
          .join('') + btn('clear', '清空记录', 'wb-quiet')
      : '<div class="wb-empty">浏览过的网页会显示在这里</div>') +
    '</div>' +
    '<button type="button" data-wb="background" class="wb-switch" aria-haspopup="dialog" aria-expanded="false">' +
    svg('picture') + '换背景</button>' +
    '</div>'
  )
}
const groups = (db) => [...new Set(db.items.map((x) => x.group))]
function libraryMarkup(db, group) {
  const list = db.items.filter((a) => !group || a.group === group)
  return (
    '<div class="wb-books"><div class="wb-line wb-library-heading"><h1>全部网站</h1>' +
    btn('back-home', svg('back') + '<span>返回首页</span>', 'wb-back-home', '返回首页') +
    btn('create', svg('plus') + '添加网站', 'wb-primary') +
    '</div>' +
    '<div class="wb-filters">' +
    ['', ...groups(db)]
      .map((name, i) => btn('group:' + i, esc(name || '全部'), group === name ? 'wb-current' : ''))
      .join('') +
    '</div>' +
    (list
      .map(
        (a) =>
          '<div class="wb-entry" draggable="true" data-site="' +
          a.id +
          '">' +
          btn(
            'open:' + a.id,
            badge(a) +
              '<div>' +
              cut(a.name) +
              '<small class="wb-cut">' +
              esc(a.url ? new URL(a.url).host : '待设置') +
              '</small></div>',
            'wb-dest',
          ) +
          iconBtn('edit:' + a.id, 'edit', '编辑 ' + a.name) +
          iconBtn('menu:' + a.id, 'more', '管理 ' + a.name) +
          '</div>',
      )
      .join('') || '<div class="wb-empty">这个分组还没有网站</div>') +
    '</div>'
  )
}
