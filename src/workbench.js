function apply(ctx) {
  const side = ctx.sidebarRight,
    HOME = 'work-browser-home',
    BOOK = 'work-browser-bookmarks',
    id = 'dsh-work-browser/'
  const roots = new Map(),
    bindings = new Map(),
    sessions = new Map(),
    targets = new Map()
  const panel = installWorkspacePanel(ctx, (id, tab) =>
    tab.kind === WEB || (tab.kind === 'browser' && targets.has(activeId(id, tab.id))))
  const tabs = () => side.openTabs.getSnapshot()
  const sid = () => side.mounted.getSnapshot()
  const style = el('style', '', { textContent: styles })
  const nav = el('div', '', { className: 'wb wb-nav' })
  const dialog = el('dialog', '', { className: 'wb wb-dialog' })
  const badges = createBadgeLoader(() => [nav, dialog, ...roots.keys()])
  let picker
  const toast = el('div', '', { className: 'wb wb-toast' })
  toast.setAttribute('role', 'status')
  const ai = el('button', '', { type: 'button', className: 'wb wb-ai' })
  document.head.append(style)
  // DSH's portaled menu uses a CSS anchor that must precede the popup in DOM order.
  const menuRoot = el('div', 'display:contents')
  document.body.append(dialog, menuRoot)
  let db = { version: 1, items: [], pins: [], recent: [], expanded: true },
    alive = true,
    blocked = false,
    group = '',
    wide = false,
    timer,
    pending = Promise.resolve(),
    drag,
    menu,
    scheduled = false
  const activeId = (s, t) => s + '/' + t
  let loaded = false
  let browser = browserAdapter('chromium')
  const ready = Promise.all([rpc('library'), rpc('engine')])
    .then(([library, { engine }]) => {
      browser = browserAdapter(engine)
      return library
    })
    .then(({ data }) => {
      if (data) db = data
    })
    .catch((e) => {
      blocked = true
      note(e.message)
    })
  function note(message) {
    toast.textContent = message
    ;(dialog.open ? dialog : document.body).append(toast)
    clearTimeout(timer)
    timer = setTimeout(() => toast.remove(), 3000)
  }
  function write(onFailure) {
    paint()
    if (blocked) return note('未读取到本地网站列表，当前更改仅在本次窗口中生效')
    const data = structuredClone(db)
    pending = pending
      .then(() => rpc('save', { data }))
      .then(() => {
        if (alive) badges.load(data.items)
      })
      .catch((e) => {
        if (onFailure) onFailure(e)
        else note('保存失败 · ' + e.message)
      })
    return pending
  }
  function paintSidebar() {
    const archived = ctx.workspaces.list.getSnapshot().archivedSessionIds
    const { byId } = ctx.sessions.list.getSnapshot()
    const opened = []
    const counts = new Map()
    const active = side.isExpanded() && side.active()
    for (const { sessionId, tabId, kind } of tabs()) {
      if (kind !== WEB && kind !== 'browser') continue
      const key = activeId(sessionId, tabId)
      if (!byId[sessionId] || archived.includes(sessionId) ||
          !side.tabsIn(sessionId).some(t => t.id === tabId)) continue
      const url = targets.get(key) || initialURLs.get(key)
      // Restored DSH layouts can contain an empty tab without navigation
      // parameters. It has no live page to return to yet.
      if (!url) continue
      const site = db.items.find(item => item.url && (item.url === url || item.url === initialURLs.get(key)))
      const title = site?.name || new URL(url).host
      const index = (counts.get(title) || 0) + 1
      counts.set(title, index)
      opened.push({ key, title: index > 1 ? title + ' · ' + index : title, active: sessionId === sid() && tabId === active?.id })
    }
    update(nav, sidebarMarkup(db, active && [HOME, BOOK].includes(active.kind), opened))
  }
  function paint() {
    if (!alive) return
    paintSidebar()
    roots.forEach((kind, node) => {
      const markup = kind === HOME ? homeMarkup(db) : libraryMarkup(db, group)
      if (node.__html === markup) return
      const focused = node.querySelector('input') === document.activeElement
      const value = node.querySelector('input')?.value
      const scrollTop = node.querySelector('.wb-home-scroll')?.scrollTop
      update(node, markup)
      if (scrollTop) node.querySelector('.wb-home-scroll').scrollTop = scrollTop
      const input = node.querySelector('input')
      if (input && value) input.value = value
      if (input && focused) input.focus()
    })
    for (const info of bindings.values()) info.paint()
  }
  function update(node, markup) {
    if (node.__html === markup) return
    if (picker?.root === node) picker.close()
    node.__html = markup
    node.innerHTML = markup
    badges.hydrate(node)
  }
  let nativeChatTab
  function useWide(on) {
    wide = on
    const col = document.querySelector('[data-rightbar-col]')
    const tab = side.active()
    const kind = tab?.kind
    const visible = side.isExpanded() && [WEB, 'browser', BOOK, HOME].includes(kind)
    const expand = wide && visible && !side.isFullscreen()
    if (!visible || expand || side.isFullscreen()) nativeChatTab = undefined
    const viewing = visible && (kind !== 'browser' || targets.has(activeId(sid(), tab.id)))
    routing.setPreviewSession(viewing && nativeChatTab !== tab.contentId ? sid() : undefined)
    if (col) {
      col.toggleAttribute('data-wb-wide', expand)
      col.previousElementSibling?.toggleAttribute('data-wb-center', expand)
    }
    const strip = Array.from(currentPanel()?.querySelectorAll('[data-dockkit-strip-chrome]') || []).find(
      (el) =>
        el.querySelector('[data-sidebar-right-mode]') &&
        !el.closest('[hidden]') &&
        el.getBoundingClientRect().width,
    )
    if (!visible || !strip) {
      if (ai.isConnected) ai.remove()
      return
    }
    if (ai.parentElement !== strip) strip.prepend(ai)
    const show = expand || side.isFullscreen()
    update(ai, svg('chat') + (show ? 'AI 会话' : '收起会话'))
    const owner = sid()
    ai.title = show ? '显示此网页的会话' : '展开浏览区域'
    ai.onclick = () => {
      if (owner !== sid() || !panel.chat(owner) || side.active()?.contentId !== tab.contentId) return
      if (!show) return useWide(true)
      // The main column may still show Settings or another workspace panel.
      // Re-select the tab owner before exposing its native conversation.
      if (owner === routing.selected()) ctx.uiWorkspace.openSession(owner)
      reveal()
    }
  }
  function reveal() {
    if (side.isFullscreen()) side.exitFullscreen()
    useWide(false)
    schedule()
  }
  function run(fn) {
    Promise.resolve()
      .then(() => ready)
      .then(fn)
      .catch((e) => note(e.message || '暂时无法打开，请稍后重试'))
  }
  const routing = browserSessions(ctx, () => alive, note, panel)
  let queue = Promise.resolve()
  function launch(fn, mode = 'current', name, manage = false) {
    panel.reset()
    const original = routing.selected()
    queue = queue.then(async () => {
      await ready
      if (!alive) return
      await routing.choose(original, mode, name)
      if (!alive || sid() !== routing.selected()) return
      const same = side.isExpanded() && [WEB, 'browser', HOME, BOOK].includes(side.active()?.kind)
      if (!same) wide = true
      const owner = sid()
      await fn()
      if (manage && alive) routing.archive.track(owner)
      useWide(wide)
      schedule()
    }).catch(e => note(e.message))
  }
  function pageMode(url) {
    const session = routing.selected()
    if (findPage(session, url)) return 'current'
    const summary = ctx.sessions.list.getSnapshot().byId[session]
    const busy = !summary?.blank || summary.running || sessions.get(session)?.occupied !== false
    return busy || !routing.archive.vacant(session) ? 'new' : 'current'
  }
  function launchPage(url, name, mode) {
    // A right-click explicitly requesting the current chat takes precedence.
    const target = mode ?? pageMode(url)
    const manage = target === 'new' || (!mode && routing.archive.vacant(routing.selected()))
    launch(() => openPage(url), target, name || new URL(url).host, manage)
  }
  function focusTab(t) {
    if (!side.isExpanded()) side.toggleExpanded()
    side.focus(t.tabId)
  }
  function special(kind) {
    const found = tabs().find((t) => t.sessionId === sid() && t.kind === kind)
    if (found) focusTab(found)
    else side.openTab(kind)
  }
  function dashboard() {
    launch(() => special(HOME))
  }
  const widths = new Map(),
    initialURLs = new Map()
  function findPage(session, url) {
    return tabs().find(t => {
      if (t.kind !== browser.kind || t.sessionId !== session) return false
      const key = activeId(session, t.tabId)
      return targets.get(key) === url || initialURLs.get(key) === url
    })
  }
  function openPage(raw, force = false) {
    const url = siteUrl(raw)
    const found = !force && findPage(sid(), url)
    if (found) return focusTab(found)
    browser.open(side, url)
    const target = side.active()
    if (target?.kind !== browser.kind) return
    const key = activeId(sid(), target.id)
    targets.set(key, url)
    initialURLs.set(key, url)
  }
  function currentPanel() {
    return [...document.querySelectorAll('[data-sidebar-right-panel]')].find(
      (el) => el.dataset.sidebarRightSession === sid() && !el.closest('[hidden]'),
    )
  }
  function visitPage(url, name) {
    const clean = safePage(url)
    if (!clean) return
    const saved = db.items.find((a) => a.url === clean)
    const item = {
      id: saved?.id || 'recent',
      url: clean,
      name: saved?.name || name || new URL(clean).host,
    }
    if (db.recent[0]?.url === clean && db.recent[0].name === item.name) return
    db.recent = [item, ...db.recent.filter((a) => a.url !== clean)].slice(0, 12)
    write()
  }
  function toPage(item, mode) {
    if (!item.url) {
      editor(item, true)
      return
    }
    launchPage(item.url, item.name, mode)
  }
  function position(id) {
    return db.items.findIndex(item => item.id === id)
  }
  function move(id, pos) {
    const arr = db.items
    const index = position(id)
    if (index < 0 || index === pos || pos < 0 || pos >= arr.length) return
    const [item] = arr.splice(index, 1)
    arr.splice(pos, 0, item)
    write()
  }
  function pop(title, html) {
    dialog.innerHTML =
      '<div class="wb-line"><h2>' +
      esc(title) +
      '</h2>' +
      iconBtn('cancel', 'x', '关闭') +
      '</div>' +
      html
    badges.hydrate(dialog)
    if (!dialog.open) dialog.showModal()
  }
  function options(item) {
    menu = item
    const idx = position(item.id)
    pop(
      '网站选项',
      '<div class="wb-summary">' +
        badge(item) +
        cut(item.name) +
        '</div><small>' +
        esc(item.url ? new URL(item.url).host : '尚未设置网址') +
        '</small><div class="wb-actions">' +
        btn('edit:' + item.id, svg('edit') + '编辑网站') +
        (idx > 0 ? btn('up', '上移') : '') +
        (idx >= 0 && idx < db.items.length - 1 ? btn('down', '下移') : '') +
        '</div>',
    )
  }
  function editor(item, open = false) {
    const saved = item && byId(db, item.id)
    pop(
      saved ? '编辑网站' : '添加网站',
      '<form class="wb-form"><label>名称<input name="label" maxlength="60" required value="' +
        esc(item?.name || '') +
        '"></label><label>网址<input name="url" maxlength="4096" required placeholder="https://" value="' +
        esc(item?.url || '') +
        '"></label><label>分组<input name="group" list="wb-groups" maxlength="24" value="' +
        esc(item?.group || group || '其他') +
        '"></label><datalist id="wb-groups">' +
        groups(db)
          .map((v) => '<option value="' + esc(v) + '">')
          .join('') +
        '</datalist><small>网址保存在本机，请勿填写含令牌、验证码或密码的链接。</small>' +
        '<div class="wb-line">' +
        (saved ? btn('remove:' + item.id, '移除', 'wb-danger') : '') +
        btn('cancel', '取消') +
        '<button type="submit" class="wb-primary">' +
        (open ? '保存并打开' : '保存') +
        '</button></div></form>',
    )
    const form = dialog.querySelector('form')
    form.querySelector(item && !item.url ? '[name=url]' : 'input').focus()
    form.onsubmit = (e) => {
      e.preventDefault()
      try {
        const fields = new FormData(form)
        const url = siteUrl(fields.get('url'))
        if (
          /(?:[?&#](?:token|id_token|refresh_token|access_token|password|code|api_key|secret|session)=)/i.test(
            url,
          )
        )
          throw Error('请先移除网址中的凭据参数')
        const label = fields.get('label').trim()
        if (!label) throw Error('请填写名称')
        const existing = db.items.find((a) => a.url === url)
        if (existing && existing.id !== item?.id)
          throw Error('该网址已存在于「' + existing.name + '」')
        const a = item || { id: crypto.randomUUID() }
        Object.assign(a, { name: label, url, group: fields.get('group').trim() || '其他' })
        if (!saved) db.items.unshift(a)
        dialog.close()
        group = ''
        write()
        if (open) toPage(a)
      } catch (e) {
        note(e.message)
      }
    }
  }
  function command(node) {
    const [op, key] = node.dataset.wb.split(':')
    const item = byId(db, key)
    if (dialog.open && op !== 'cancel') dialog.close()
    switch (op) {
      case 'background':
        if (picker) return picker.close(true)
        picker = openBackgroundPicker(node, (selection) => {
          picker = null
          if (selection && selection !== (db.background || 'air')) {
            db.background = selection
            write()
          }
        })
        break
      case 'home':
        dashboard()
        break
      case 'back-home': {
        const bookId = node.closest('[data-sidebar-right-tab]')?.dataset.sidebarRightTab
        const session = sid()
        if (!session || !bookId) break
        launch(() => {
          if (sid() !== session || !side.tabsIn(session).some(t => t.id === bookId && t.kind === BOOK)) return
          special(HOME)
          const home = side.active()
          if (home?.kind === HOME && home.id !== bookId) side.close(bookId)
        })
        break
      }
      case 'fold':
        db.expanded = !db.expanded
        write()
        break
      case 'close-tab':
      case 'resume': {
        const match = tabs().find(t => encodeURIComponent(activeId(t.sessionId, t.tabId)) === key)
        if (!match || ![WEB, 'browser'].includes(match.kind)) return note('网页已关闭')
        const { sessionId, tabId } = match
        if (!side.tabsIn(sessionId).some(t => t.id === tabId && t.kind === match.kind)) return note('网页已关闭')
        if (op === 'resume') return routing.resume({ id: sessionId, tabId, contentId: match.contentId })
        if (typeof side.closeIn === 'function') return side.closeIn(sessionId, tabId)
        if (sessionId === sid()) return side.close(tabId)
        return note('当前版本需要先切回该网页再关闭')
      }
      case 'open':
        toPage(item)
        break
      case 'recent': {
        const recent = db.recent[Number(key)]
        launchPage(recent.url, recent.name)
        break
      }
      case 'book':
        group = ''
        launch(() => special(BOOK))
        break
      case 'group':
        group = groups(db)[Number(key) - 1] || ''
        paint()
        break
      case 'clear':
        db.recent = []
        write()
        break
      case 'restore': {
        const list = db.recent.slice(0, 3).reverse()
        const mode = pageMode(list.at(-1)?.url)
        launch(() => {
          for (const a of list) openPage(a.url)
        }, mode, '最近访问', mode === 'new' || routing.archive.vacant(routing.selected()))
        break
      }
      case 'go': {
        const input = node.closest('form').querySelector('input'),
          value = input.value.trim()
        if (!value) {
          input.focus()
          return
        }
        const found = db.items.find((x) => x.name.toLowerCase() === value.toLowerCase())
        if (found) toPage(found)
        else {
          const url = siteUrl(value)
          launchPage(url)
        }
        input.value = ''
        break
      }
      case 'menu':
        options(item)
        break
      case 'create':
        editor()
        break
      case 'edit':
        editor(item)
        break
      case 'remove':
        pop('移除网站', '<p>从列表移除「' + esc(item.name) + '」？已打开的网页会保留。</p>' +
          '<div class="wb-line">' + btn('cancel', '取消') +
          btn('confirm-remove:' + item.id, '确认移除', 'wb-danger') + '</div>')
        break
      case 'confirm-remove':
        db.items = db.items.filter(a => a.id !== key)
        db.pins = db.pins.filter(id => id !== key)
        if (!groups(db).includes(group)) group = ''
        write()
        break
      case 'up':
      case 'down':
        move(menu.id, position(menu.id) + (op === 'up' ? -1 : 1))
        break
      case 'cancel':
        dialog.close()
        break
    }
  }
  let showOpenMenu
  function OpenMenu() {
    const [state, set] = useState(null)
    useEffect(() => {
      showOpenMenu = set
      const stop = side.mounted.subscribe(() => set(null))
      return () => { showOpenMenu = undefined; stop() }
    }, [])
    if (!state) return null
    const { item, point, trigger, manage } = state
    const choices = [
      { id: 'current', label: '在当前会话打开' },
      { id: 'new', label: '在新会话打开' },
    ]
    const returns = routing.returns(item.url, targets, initialURLs)
    if (returns.length) choices.push({ type: 'separator', id: 'sessions' })
    for (const dest of returns) choices.push({ id: dest.id, label: dest.label })
    if (manage) choices.push({type:'separator', id:'settings'}, {id:'manage', label:'管理网站'})
    function select(id) {
      set(null)
      if (id === 'manage') return options(item)
      if (id === 'current' || id === 'new') return launchPage(item.url, item.name, id)
      const target = returns.find(t => t.id === id)
      if (target) routing.resume(target).catch(err => note(err.message))
    }
    return createPortal(h(Menu, {
      open: true, portal: true, contextual: true, autoFocus: true, anchor: null, anchorPoint: point,
      items: choices, returnFocus: () => trigger, onSelect: select, onClose: () => set(null),
    }), menuRoot)
  }
  function events(node) {
    node.onclick = (e) => {
      const b = e.target.closest('button[data-wb]')
      if (b) run(() => command(b))
    }
    if (node !== dialog)
      node.onsubmit = (e) => {
        e.preventDefault()
        const b = e.target.querySelector('[data-wb="go"]')
        if (b) run(() => command(b))
      }
    const row = (e) => e.target.closest('[data-site]')
    node.oncontextmenu = (e) => {
      const target = row(e)
      const trigger = target?.querySelector('.wb-dest') || e.target.closest('.wb-site, .wb-recent')
      if (!trigger) return
      const [op, key] = trigger.dataset.wb.split(':')
      const item = op === 'recent' ? db.recent[Number(key)] : byId(db, key)
      if (!item) return
      e.preventDefault()
      e.stopPropagation()
      const manage = op === 'open'
      if (!item.url && manage) return options(item)
      const rect = trigger.getBoundingClientRect()
      const point = e.clientX || e.clientY ? {x: e.clientX, y: e.clientY} : {x: rect.left, y: rect.bottom}
      showOpenMenu?.({ item, manage, point, trigger })
    }
    node.ondragstart = (e) => {
      const el = row(e)
      if (!el) return
      e.stopPropagation()
      drag = { id: el.dataset.site }
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('application/x-dsh-site', drag.id)
    }
    const clear = () => node.querySelector('[data-drop]')?.removeAttribute('data-drop')
    node.ondragover = (e) => {
      const el = row(e)
      const target = drag && el?.dataset.site
      if (!target) return
      e.preventDefault()
      e.stopPropagation()
      clear()
      if (target !== drag.id)
        el.dataset.drop = position(drag.id) < position(target) ? 'after' : 'before'
    }
    node.ondragleave = (e) => {
      const el = row(e)
      if (el && !el.contains(e.relatedTarget)) el.removeAttribute('data-drop')
    }
    node.ondragend = () => {
      clear()
      drag = null
    }
    node.ondrop = (e) => {
      const target = drag && row(e)?.dataset.site
      if (!target) return
      e.preventDefault()
      e.stopPropagation()
      clear()
      move(drag.id, position(target))
      drag = null
    }
  }
  function enhance(view, bar, session, key) {
    const getURL = () => {
      try {
        return view.getURL() || ''
      } catch {
        return ''
      }
    }
    const actions = {
      get current() {
        return sessions.get(panel.chat(session))?.current
      },
    }
    const controls = el('span', '', { className: 'wb wb-controls' })
    const isCurrent = () => sid() === session
    bar.append(controls)
    const page = () => {
      const url = safePage(getURL())
      if (!url) throw Error('请先打开普通工作网页，登录页不支持引用或添加网站')
      const known = db.items.find((x) => x.url === getURL() || x.url === url)
      return known || { id: crypto.randomUUID(), url, name: new URL(url).host, group: '其他' }
    }
    const paintBar = () => {
      let a
      try {
        a = page()
      } catch {}
      const saved = a && byId(db, a.id)
      update(
        controls,
        iconBtn('site', saved ? 'edit' : 'plus', saved ? '编辑网站' : '添加网站') +
          iconBtn('page', 'chat', '引用当前网页到会话'),
      )
    }
    controls.onclick = (e) => {
      const op = e.target.closest('[data-wb]')?.dataset.wb
      if (!op || !isCurrent()) return
      const chat = panel.chat(session)
      run(() => {
        if (!isCurrent() || !chat || panel.chat(session) !== chat) return
        const a = page()
        if (op === 'page') {
          const url = safePage(getURL())
          const text = '[网页引用，未附带页面内容] ' + url
          if (
            actions.current?.insertQuote(text, {
              label: new URL(url).host,
              title: '网页引用',
              body: text,
              detail: url,
            })
          ) {
            reveal()
            note('已引用当前网页')
          } else note('当前草稿不可编辑')
        } else {
          editor(a)
        }
      })
    }
    function navigate(e) {
      if (e?.isMainFrame === false) return
      const raw = getURL()
      if (!/^https?:/.test(raw)) return
      const requested = targets.get(key)
      if (!requested || e?.type === 'did-navigate' || e?.type === 'did-navigate-in-page')
        targets.set(key, raw)
      paintBar()
      if (isCurrent()) visitPage(raw)
      if (initialURLs.has(key) && new URL(initialURLs.get(key)).origin !== new URL(raw).origin)
        initialURLs.delete(key)
      schedule()
    }
    const events = ['did-navigate', 'did-navigate-in-page', 'dom-ready']
    for (const ev of events) view.addEventListener(ev, navigate)
    paintBar()
    navigate()
    return {
      bar,
      paint: paintBar,
      dispose() {
        controls.remove()
        for (const ev of events) view.removeEventListener(ev, navigate)
      },
    }
  }
  let prevSid, prevActive
  function sync() {
    scheduled = false
    if (!alive) return
    const root = loaded && document.querySelector('[data-sidebar-scrollport] > nav')
    if (root && nav.parentElement !== root) root.prepend(nav)
    if (!root && nav.isConnected) nav.remove()
    const current = sid(),
      a = side.active()
    if (prevSid !== current) {
      if (prevSid) widths.set(prevSid, wide)
      wide = widths.get(current) ?? true
      prevSid = current
    }
    const key = current + '/' + a?.id + '-' + side.isExpanded()
    if (key !== prevActive && current && side.isExpanded() && a?.kind === HOME) {
      wide = true
    }
    useWide(wide)
    const inventory = new Set(tabs().map((t) => activeId(t.sessionId, t.tabId)))
    for (const k of targets.keys())
      if (!inventory.has(k)) {
        targets.delete(k)
        initialURLs.delete(k)
      }
    for (const [view, info] of bindings)
      if (!view.isConnected || !info.bar.isConnected) {
        info.dispose()
        bindings.delete(view)
      }
    for (const view of document.querySelectorAll('webview[data-sidebar-browser-frame="webview"]')) {
      if (bindings.has(view)) continue
      const session = view.closest('[data-sidebar-right-session]')?.dataset.sidebarRightSession
      const tab = view.closest('[data-sidebar-right-tab]')?.dataset.sidebarRightTab
      const bar = view
        .closest('[data-plugin="@deepseek-ai/dsh-client-ui-sidebar-browser"]')
        ?.querySelector('form')
      if (bar && session && tab)
        bindings.set(view, enhance(view, bar, session, activeId(session, tab)))
    }
    if (key !== prevActive) {
      prevActive = key
      paint()
    } else paintSidebar()
  }
  function schedule() {
    if (alive && !scheduled) {
      scheduled = true
      requestAnimationFrame(sync)
    }
  }
  function slot(name, options, fn) {
    return ctx.slots.inject(name, () => ctx.slots.register({ name, ...options }, fn))
  }
  installBrowser(ctx, {
    slot,
    enhance,
    bindings,
    schedule,
    openPage,
    activeId,
    targets,
    initialURLs,
    visitPage,
  })
  for (const [kind, title] of [
    [HOME, browserName],
    [BOOK, '全部网站'],
  ]) {
    ctx.effect(
      () => ctx.sidebarRightTabs.register({
        id: id + kind, kind, title: () => title,
      }),
      kind,
    )
    slot('sidebar.right.pane.tab', { key: id + kind }, function Hub() {
      const ref = useRef()
      useEffect(() => {
        const node = ref.current
        roots.set(node, kind)
        ready
          .then(() => pending)
          .then(() => {
            if (alive && roots.has(node)) badges.load(db.items)
          })
        events(node)
        paint()
        schedule()
        return () => {
          if (picker?.root === node) picker.close()
          roots.delete(node)
        }
      }, [])
      return h('div', { ref, className: 'wb wb-view', 'data-hub': kind })
    })
  }
  // The session-scoped dock supplies the draft actions without adding buttons to the composer.
  slot(
    'conversation.input.dock',
    { id: id + 'actions' },
    function Dock({ sessionId, inputActions, useInput }) {
      const ref = useRef(inputActions)
      ref.current = inputActions
      ref.occupied = useInput(input => Boolean(input.draft || input.attachmentIds.length || input.phase !== 'plain'))
      useEffect(() => {
        sessions.set(sessionId, ref)
        schedule()
        return () => {
          if (sessions.get(sessionId) === ref) sessions.delete(sessionId)
        }
      }, [sessionId])
      return null
    },
  )
  slot('sidebar.footer.action', { id: id + 'open-menu' }, OpenMenu)
  slot('sidebar.footer.action', { id: id + 'rail' }, function Collapsed({ wide: expanded }) {
    if (expanded) return null
    return h('button', {
      type: 'button',
      title: browserName,
      'aria-label': browserName,
      onClick: dashboard,
      className: 'wb wb-short',
      dangerouslySetInnerHTML: { __html: svg('globe') },
    })
  })
  function leaveForChat(e) {
    if (!side.isExpanded() || ![WEB, 'browser', BOOK, HOME].includes(side.active()?.kind)) return
    if (
      e.type === 'keydown'
        ? !(e.metaKey && e.code === 'KeyN' && !e.shiftKey && !e.altKey)
        : !e.target.closest(
            '[data-slot="sidebar.session.action"],[data-slot-children="sidebar.session.action"],button[aria-keyshortcuts="Meta+N"]',
          )
    )
      return
    nativeChatTab = side.active().contentId
    reveal()
  }
  function onQuoted(e) {
    if (e.detail?.sessionId === sid()) reveal()
  }
  document.addEventListener('dsh:request-quoted', onQuoted)
  document.addEventListener('click', leaveForChat, true)
  document.addEventListener('keydown', leaveForChat, true)
  events(nav)
  events(dialog)
  dialog.onclose = () => toast.remove()
  const observer = new MutationObserver(schedule)
  const stop = side.mounted.subscribe(schedule),
    inventoryStop = side.openTabs.subscribe(schedule),
    titleStop = ctx.sessions.list.subscribe(() => {
      routing.syncDraftRows()
      schedule()
    }),
    selectionStop = ctx.uiSession.adapter.current.subscribe(routing.selectionChanged),
    workspaceStop = ctx.workspaces.list.subscribe(schedule)
  ready.then(() => {
    if (!alive) return
    loaded = true
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'hidden',
        'data-sidebar-right-open',
        'data-sidebar-right-panel',
        'data-sidebar-scrollport',
        'data-dockkit-content',
      ],
    })
    paint()
    schedule()
  })
  ctx.effect(
    () => () => {
      document.removeEventListener('dsh:request-quoted', onQuoted)
      document.removeEventListener('click', leaveForChat, true)
      document.removeEventListener('keydown', leaveForChat, true)
      alive = false
      picker?.close()
      badges.dispose()
      stop()
      inventoryStop()
      titleStop()
      selectionStop()
      workspaceStop()
      routing.dispose()
      observer.disconnect()
      for (const info of bindings.values()) info.dispose()
      for (const n of [nav, dialog, style, ai, toast, menuRoot]) n.remove()
      clearTimeout(timer)
      document.querySelectorAll('[data-wb-wide],[data-wb-center]').forEach((n) => {
        n.removeAttribute('data-wb-wide')
        n.removeAttribute('data-wb-center')
      })
    },
    'workbench cleanup',
  )
}
