const WEB = 'work-browser-web'
function browserAdapter(kind) {
  const native = kind === 'native'
  return {
    kind: native ? 'browser' : WEB,
    open(side, url) {
      side.openTab(native ? 'browser' : WEB, { params: url ? { url } : {}, revealIfOpened: false })
    },
  }
}
function installBrowser(
  ctx,
  { slot, enhance, bindings, schedule, openPage, activeId, targets, initialURLs, visitPage },
) {
  const kind = WEB,
    id = 'dsh-work-browser/' + kind
  const titles = new Map(),
    changes = new EventTarget()
  const side = ctx.sidebarRight
  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id,
        kind,
        multiple: true,
        keepMounted: true,
        title: () => '工作网页',
      }),
    'Work browser tab',
  )
  slot('sidebar.right.pane.tab.title', { key: id }, function Title({ useTabInfo, sessionId }) {
    const { tab } = useTabInfo(),
      key = activeId(sessionId, tab.id)
    const [title, setTitle] = useState(() => titles.get(key))
    useEffect(() => {
      const update = () => setTitle(titles.get(key))
      update()
      changes.addEventListener(key, update)
      return () => changes.removeEventListener(key, update)
    }, [key])
    return h(
      'span',
      {
        title: title || '工作网页',
        style: { overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' },
      },
      title || '工作网页',
    )
  })
  slot('sidebar.right.pane.tab', { key: id }, function Browser({ useTabInfo, sessionId }) {
    const { tab } = useTabInfo()
    const ref = useRef(),
      instance = useRef(),
      first = useRef(tab.navigation.params?.url || '')
    useEffect(() => {
      const session =
        sessionId ||
        ref.current.closest('[data-sidebar-right-session]')?.dataset.sidebarRightSession
      const key = activeId(session, tab.id)
      const titleKey = activeId(sessionId, tab.id)
      const workspace = () =>
        ctx.workspaces.list.getSnapshot().items.find((w) => w.sessionIds.includes(session))
          ?.workspaceId || session
      const initial = targets.get(key) || first.current
      const live = (instance.current = mountPage(ctx, ref.current, {
        session,
        workspace,
        tabId: tab.id,
        key,
        initial,
        visible: tab.visible,
        active: () =>
          session === side.mounted.getSnapshot() &&
          side.isExpanded() &&
          side.active()?.id === tab.id,
        title: (value) => {
          titles.set(titleKey, value)
          changes.dispatchEvent(new Event(titleKey))
        },
        popup: (url) => openPage(url, true),
        enhance(view, bar) {
          const entry = enhance(view, bar, session, key)
          bindings.set(view, entry)
          return () => {
            entry.dispose()
            bindings.delete(view)
          }
        },
      }))
      function close() {
        live.dispose()
        titles.delete(titleKey)
        targets.delete(key)
        initialURLs.delete(key)
        schedule()
      }
      tab.signal.addEventListener('abort', close, { once: true })
      return () => {
        tab.signal.removeEventListener('abort', close)
        live.dispose()
        titles.delete(titleKey)
        instance.current = null
      }
    }, [sessionId, tab.id, tab.signal])
    useEffect(() => instance.current?.visible(tab.visible), [tab.visible])
    useEffect(
      () => tab.actions.bindCommands({ refresh: () => instance.current?.refresh() }),
      [tab.actions],
    )
    return h('div', { ref, className: 'wb-page', 'data-work-tab': tab.id })
  })
}
function mountPage(ctx, root, options) {
  const { session, initial, visible, active, title, workspace, tabId } = options
  root.innerHTML =
    '<form class="wb-address"><button type="button" title="后退">' +
    svg('right') +
    '</button><button type="button" title="前进">' +
    svg('right') +
    '</button><button type="button" title="刷新">' +
    svg('refresh') +
    '</button><label>' +
    svg('globe') +
    '<input spellcheck="false" autocomplete="off" placeholder="输入 HTTP(S) 地址" aria-label="工作网址"></label></form><div class="wb-screen"><canvas></canvas><textarea rows="1" tabindex="-1" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="工作网页输入"></textarea><div class="wb-hint"><span></span><button type="button">重试</button></div></div>'
  const bar = root.querySelector('form'),
    input = bar.querySelector('input')
  const [back, forward, reload] = bar.querySelectorAll('button')
  const screen = root.querySelector('.wb-screen'),
    canvas = screen.querySelector('canvas'),
    sink = screen.querySelector('textarea')
  const hint = screen.querySelector('.wb-hint'),
    retry = hint.querySelector('button')
  const gc = canvas.getContext('2d', { alpha: false })
  let alive = true,
    shown = visible,
    job,
    url = '',
    loading = false,
    error = '',
    lastTitle = ''
  const view = canvas
  view.getURL = () => url
  const signal = (name, data = {}) => view.dispatchEvent(Object.assign(new Event(name), data))
  const visibleNow = () =>
    alive && shown && !document.hidden && screen.clientWidth > 0 && screen.clientHeight > 0
  function info(text, again = false) {
    hint.hidden = !text
    hint.firstChild.textContent = text
    retry.hidden = !again
  }
  function failure(msg) {
    error = msg
    signal('bridge-detach')
    info(msg, true)
  }
  function pending(text) {
    error = ''
    info(text)
    signal('bridge-update')
  }
  const bridge = Object.freeze({
    version: 1,
    provider: 'chromium',
    sessionId: session,
    tabId,
    view,
    active: () => active() && visibleNow(),
    available: () => !!job?.connected && !!url && !error && !!job.epoch,
    async authorize() {
      if (!bridge.active() || !bridge.available()) throw Error('当前网页暂不可调试')
      const j = job
      await j.viewport
      if (job !== j || !bridge.active() || !bridge.available()) throw Error('网页已切换，请重新打开工具')
      return rpc('ticket', { key: j.key })
    },
  })
  bar.addEventListener('dsh:browser-bridge:v1', (e) => e.detail.accept(bridge))
  bar.dataset.workBridge = '1'
  const clean = options.enhance(view, bar)
  function close() {
    const j = job
    if (!j) return
    job = null
    j.drag = null
    signal('bridge-detach')
    signal('bridge-update')
    clearTimeout(j.timer)
    clearTimeout(j.inputTimer)
    clearTimeout(j.paintTimer)
    clearTimeout(j.resizeTimer)
    j.unsubscribe?.()
    j.rx?.close().catch(() => {})
    rpc('close', { key: j.key }).catch(() => {})
  }
  function status(j, report) {
    if (report.error) {
      close()
      failure(report.error)
      return
    }
    if (report.cursor)
      canvas.style.cursor = { hand: 'pointer', ibeam: 'text' }[report.cursor] || report.cursor
    const s = report.state
    if (s?.url) {
      const different = s.url !== url
      if (different || s.epoch !== j.epoch) {
        if (url && new URL(url).origin !== new URL(s.url).origin) signal('bridge-detach')
        url = s.url
        j.epoch = s.epoch
        canvas.dataset.epoch = String(j.epoch)
        if (document.activeElement !== input) input.value = url
      }
      loading = s.loading
      back.disabled = !s.back
      forward.disabled = !s.forward
      bar.classList.toggle('wb-loading', loading)
      reload.title = loading ? '停止' : '刷新'
      const label = s.title || new URL(url).host
      if (lastTitle !== label) {
        lastTitle = label
        title(label)
      }
      if (s.error) failure('加载失败 · ' + s.error)
      else {
        if (error || j.painted) info('')
        error = ''
        if ((different || j.record !== s.url) && s.committed && !s.loading) {
          signal('did-navigate', { url })
          j.record = s.url
        }
      }
      signal('bridge-update')
    }
    if (report.popup && bridge.active()) options.popup(report.popup)
  }
  async function poll(j) {
    if (job !== j || j.polling) return
    j.polling = true
    clearTimeout(j.timer)
    try {
      const res = await rpc('status', { key: j.key, revision: j.rev })
      if (job !== j) return
      if (res.revision !== j.rev) {
        j.rev = res.revision
        status(j, res)
      }
    } catch (e) {
      if (job === j) {
        close()
        failure(e.message)
      }
    }
    j.polling = false
    if (job === j) j.timer = setTimeout(() => poll(j), visibleNow() ? (loading ? 100 : 300) : 8000)
  }
  // Size hints do not invalidate the preceding image. Bound the queue to one
  // in flight plus the latest desired size, regardless of pointer frequency.
  async function sendSize(j, drag) {
    drag.sending = true
    try {
      while (j.drag === drag && drag.latest) {
        const size = drag.latest
        drag.latest = null
        await rpc('dragSize', { key: j.key, version: j.version, ...size })
      }
    } catch {
      if (j.drag === drag) finishDrag(j)
    } finally {
      drag.sending = false
    }
  }
  function finishDrag(j) {
    const changed = j.drag.changed
    j.drag = null
    if (!changed) return
    // Commit even if the drag ended at its initial size. The new generation
    // also invalidates any in-flight hints from this gesture.
    j.sig = null
    resize()
  }
  function dragChanged(e) {
    const j = job
    if (!j?.painted) return
    if (!e.detail) {
      if (j.drag) finishDrag(j)
    } else if (!j.resizeTimer && visibleNow()) j.drag = {}
  }
  canvas.addEventListener('dsh:devtools-drag', dragChanged)
  function resize() {
    const j = job
    const show = visibleNow()
    // A hidden tab retains its document and any DevTools session. Only stop
    // forwarding input and frames here. Navigation and disposal still detach.
    if (!j?.rx) return
    const width = Math.max(1, screen.clientWidth),
      height = Math.max(1, screen.clientHeight)
    const dpr = window.devicePixelRatio || 1
    if (show && (width < 12 || height < 12)) return
    const sig = show ? [width, height, dpr].join('x') : 'hidden'
    if (sig === j.sig) return
    if (!show) j.drag = null
    if (j.drag) {
      j.sig = sig
      j.drag.changed = true
      j.drag.latest = { width, height }
      if (!j.drag.sending) void sendSize(j, j.drag)
      return
    }
    // Let Chromium paint an intermediate viewport during a continuous drag.
    // Request only the latest size when that frame arrives, or after a short
    // timeout if a static page produces no frame. Never defer visibility changes.
    if (show && j.resizeTimer) return
    clearTimeout(j.resizeTimer)
    j.resizeTimer = null
    j.sig = sig
    if (show) {
      j.size = { width, height }
      j.resizeTimer = setTimeout(() => {
        j.resizeTimer = null
        if (job === j) resize()
      }, 90)
    } else {
      j.events.length = 0
      sink.blur()
    }
    const version = ++j.version
    j.viewport = j.rx
      .setViewport({ version, width, height, visible: show, deviceScaleFactor: dpr })
      .catch((e) => {
        if (job === j && version === j.version) failure('调整画面失败 · ' + e.message)
      })
    if (j.connected) poll(j)
  }
  async function start(dest) {
    close()
    const j = (job = { key: crypto.randomUUID(), version: 0, events: [], epoch: 0 })
    delete canvas.dataset.frame
    delete canvas.dataset.epoch
    lastTitle = ''
    url = dest
    input.value = url
    title(new URL(url).host)
    pending('正在打开工作网页…')
    try {
      const targetWorkspace = workspace()
      while (job === j) {
        const { progress } = await rpc('prepare', { key: j.key })
        if (job !== j) return
        if (!progress) break
        info(progress)
      }
      pending('正在打开工作网页…')
      const { rx } = await rpc('create', { key: j.key, url, workspace: targetWorkspace })
      if (job !== j) {
        await rpc('close', { key: j.key })
        return
      }
      const receiver = (j.rx = ctx.get('frameForwarding').connect(rx))
      j.unsubscribe = receiver.consume(
        ({ image, metadata: m }) => {
          if (job !== j || m.generation !== j.version || !visibleNow()) return
          if (canvas.width !== m.width) canvas.width = m.width
          if (canvas.height !== m.height) canvas.height = m.height
          // Keep the bitmap at the CSS size of its own viewport until the
          // next generation is ready. The screen clips overflow without scaling.
          const scale = j.drag && m.requestId?.startsWith('drag:') ? Number(m.requestId.split(':')[1]) : 0
          const width = scale ? m.width / scale : j.size.width
          const height = scale ? m.height / scale : j.size.height
          if (j.drawnWidth !== width || j.drawnHeight !== height) {
            canvas.style.width = width + 'px'
            canvas.style.height = height + 'px'
            j.drawnWidth = width
            j.drawnHeight = height
          }
          gc.drawImage(image, 0, 0)
          if (j.resizeTimer) {
            clearTimeout(j.resizeTimer)
            j.resizeTimer = null
            resize()
          }
          if (!j.painted) {
            j.painted = true
            canvas.dataset.frame = 'ready'
            if (!error) info('')
          }
        },
        () => {
          if (job === j) failure('无法接收画面')
        },
      )
      receiver.closed?.then?.(() => {
        if (job === j) {
          close()
          failure('画面通道已断开')
        }
      })
      j.connected = true
      resize()
      j.paintTimer = setTimeout(() => {
        if (job === j && visibleNow() && !j.painted && !error) failure('未收到网页画面')
      }, 12000)
    } catch (e) {
      if (job === j) {
        close()
        failure(e.message)
      }
    }
  }
  function action(op, extra = {}) {
    const j = job
    if (!j) return
    rpc(op, { key: j.key, ...extra }).catch((e) => {
      if (job === j) failure(e.message)
    })
  }
  function go(value) {
    let dest
    try {
      dest = siteUrl(value)
    } catch (e) {
      info(e.message)
      return
    }
    input.blur()
    input.value = dest
    if (!job?.connected) return start(dest)
    if (url && new URL(url).origin !== new URL(dest).origin) signal('bridge-detach')
    pending('正在加载…')
    action('go', { url: dest })
  }
  function refresh() {
    if (job) action('reload')
    else if (url) start(url)
  }
  back.disabled = forward.disabled = true
  back.onclick = () => action('back')
  forward.onclick = () => action('forward')
  reload.onclick = () => (loading ? action('cancel') : refresh())
  retry.onclick = () => start(url)
  bar.onsubmit = (e) => {
    e.preventDefault()
    go(input.value)
  }
  input.onfocus = () => input.select()
  input.onkeydown = (e) => {
    if (e.key === 'Escape') {
      input.value = url
      input.blur()
    }
  }
  const stopInput = connectInput(
    canvas,
    sink,
    (event) => {
      const j = job
      if (!j?.connected || !visibleNow() || error) return
      if (event.type === 'mouseMove' && j.events.at(-1)?.type === 'mouseMove') j.events.pop()
      j.events.push(event)
      if (!j.sending) void flush(j)
    },
    input,
  )
  async function flush(j) {
    j.sending = true
    while (job === j && j.events.length) {
      // After switching back, Chromium may still be processing the hidden
      // viewport. Do not lose the first click or send input to a hidden tab.
      const viewport = j.viewport
      await viewport
      if (job !== j || !visibleNow() || error) {
        j.events.length = 0
        break
      }
      if (viewport !== j.viewport) continue
      if (!j.events.length) break
      const events = j.events.splice(0, 96)
      try {
        await rpc('input', { key: j.key, events })
      } catch {
        break
      }
    }
    j.sending = false
  }
  const observer = new ResizeObserver(resize)
  observer.observe(screen)
  document.addEventListener('visibilitychange', resize)
  window.addEventListener('resize', resize)
  if (initial) go(initial)
  else {
    info('在上方输入网址，按回车打开')
    if (shown) input.focus()
  }
  return {
    refresh,
    visible(v) {
      shown = v
      resize()
    },
    dispose() {
      if (!alive) return
      alive = false
      close()
      delete bar.dataset.workBridge
      canvas.removeEventListener('dsh:devtools-drag', dragChanged)
      observer.disconnect()
      stopInput()
      clean()
      document.removeEventListener('visibilitychange', resize)
      window.removeEventListener('resize', resize)
      root.replaceChildren()
    },
  }
}
