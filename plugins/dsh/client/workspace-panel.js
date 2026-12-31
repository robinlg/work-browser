// DSH 0.4 selects both columns by Session. Only the composer picker adopts
// a draft before navigation. Keep the original right-hand view for that
// transition without moving tabs, copying drafts or opening a new connection.
// Both plugins ship this adapter independently and share one hook per window.
function installWorkspacePanel(ctx, handles) {
  const key = Symbol.for('dsh.workspace-panel.v1')
  const current = ctx.uiSession.adapter.current
  const side = ctx.sidebarRight
  const selected = () => current.getSnapshot().key
  const owner = () => side.mounted.getSnapshot()
  const normal = id => id === selected() ? id : undefined
  const fallback = { chat: normal, reset() {} }
  if (!window[key]) {
    const views = ctx.slots.entriesOfSlot?.('rightbar')?.[0]?.inject?.()?.hooks?.views
    if (!views?.set || !views.subscribe || !side.retain) return fallback
    const navigation = ctx.uiWorkspace
    const original = navigation.openWorkspace
    const descriptor = Object.getOwnPropertyDescriptor(navigation, 'openWorkspace')
    const clients = new Set()
    let link
    function display(id) {
      const panels = views.getSnapshot()
      if (panels.some(v => v.sessionId === id) && !panels.some(v => v.selected && v.sessionId === id))
        views.set(panels.map(v => ({ ...v, selected: v.sessionId === id })))
    }
    function reset() {
      if (!link) return
      const previous = link
      link = undefined
      display(selected())
      previous.hold.then(release => release(), () => {})
    }
    function sync() {
      if (!link) return
      if (selected() !== link.chat) return reset()
      display(link.owner)
    }
    function openWorkspace(workspace, adopt, ...options) {
      // New chat uses an options object. Tree navigation uses openSession or
      // has no draft adopter. Neither should bring another Session's tabs.
      if (typeof adopt !== 'function' || options.length) return original.apply(this, arguments)
      const from = selected(), source = owner(), tab = side.active()
      const client = source && side.isExpanded() && tab &&
        [...clients].find(test => test(source, tab))
      if (!client || !from || (from !== source && (link?.chat !== from || link.owner !== source)))
        return original.apply(this, arguments)
      return original.call(this, workspace, next => {
        adopt(next)
        if (next === from || selected() !== from || owner() !== source ||
            side.active()?.contentId !== tab.contentId || !side.isExpanded() || !clients.has(client)) return
        if (next === source) return // sync() releases the hold once the owner is selected.
        const hold = link?.hold ?? side.retain(source, new AbortController().signal)
        link = { owner: source, chat: next, hold, client }
        hold.catch(() => { if (link?.hold === hold) reset() })
      })
    }
    navigation.openWorkspace = openWorkspace
    const stops = [current.subscribe(sync), views.subscribe(sync), side.openTabs.subscribe(() => {
      if (link && !side.openTabs.getSnapshot().some(t => t.sessionId === link.owner &&
        ['terminal', 'browser', 'work-browser-web'].includes(t.kind))) reset()
    })]
    window[key] = {
      clients, reset,
      chat(id) {
        return link?.owner === id && link.chat === selected() && owner() === id ? link.chat : normal(id)
      },
      remove(test) {
        clients.delete(test)
        if (link?.client === test) reset()
        if (clients.size) return
        for (const stop of stops) stop()
        if (Object.getOwnPropertyDescriptor(navigation, 'openWorkspace')?.value === openWorkspace) {
          if (descriptor) Object.defineProperty(navigation, 'openWorkspace', descriptor)
          else delete navigation.openWorkspace
        }
        delete window[key]
      },
    }
  }
  const panel = window[key]
  panel.clients.add(handles)
  ctx.effect(() => () => panel.remove(handles), 'workspace draft panel')
  return panel
}
