// Each plugin ships independently. Follow committed tab membership, not React
// unmounts, focus changes or the intent to close (native cleanup can fail).
export function tabArchive(ctx, storageKey, notify, release) {
  const inventory = ctx.sidebarRight.openTabs
  const owners = new Map()
  const work = tab => ['terminal', 'browser', 'work-browser-web'].includes(tab.kind)
  const landing = tab => ['guide', 'terminal-servers', 'work-browser-home', 'work-browser-bookmarks'].includes(tab.kind)
  const tabs = id => inventory.getSnapshot().filter(t => t.sessionId === id)
  const selected = () => ctx.uiSession.adapter.current.getSnapshot().key
  let disposed = false, lastWorkspace
  // A reload may resume monitoring only if an exact live occurrence survives.
  // No address, command or chat content is stored.
  try {
    for (const [id, ids] of JSON.parse(sessionStorage.getItem(storageKey) || '[]')) {
      if (Array.isArray(ids) && tabs(id).some(t => work(t) && ids.includes(t.contentId))) owners.set(id, ids)
    }
  } catch { /* Live tracking works without storage. */ }
  function save() {
    try {
      if (owners.size) sessionStorage.setItem(storageKey, JSON.stringify([...owners]))
      else sessionStorage.removeItem(storageKey)
    } catch { /* Storage unavailable. */ }
  }
  function track(id) {
    const ids = tabs(id).filter(work).map(t => t.contentId)
    if (ids.length) {
      owners.set(id, ids)
      save()
    }
  }
  async function finish(id) {
    // Let a synchronous replacement or a plugin teardown finish first.
    await Promise.resolve()
    if (disposed || owners.has(id)) return
    try {
      if (tabs(id).some(t => !landing(t))) return
      const { items, archivedSessionIds, pinnedSessionIds } = ctx.workspaces.list.getSnapshot()
      const workspace = items.find(w => w.sessionIds.includes(id))
      const session = ctx.sessions.list.getSnapshot().byId[id]
      if (!workspace || !session || archivedSessionIds.includes(id) || pinnedSessionIds.includes(id)) return
      if (session.running) return notify('AI 仍在运行，已保留会话')
      if (selected() === id) lastWorkspace = workspace.workspaceId
      // DSH refuses active jobs. Never request stopActivity or force a retry.
      await ctx.uiWorkspace.archiveSession(id)
    } catch {
      if (!disposed) notify('标签已关闭，会话未能自动归档，请稍后手动归档')
    } finally {
      if (!disposed && !owners.has(id)) release(id)
    }
  }
  const stop = inventory.subscribe(() => {
    let changed = false
    for (const [id, previous] of owners) {
      const ids = tabs(id).filter(work).map(t => t.contentId)
      if (ids.length === previous.length && ids.every((value, i) => value === previous[i])) continue
      changed = true
      if (ids.length) owners.set(id, ids)
      else {
        owners.delete(id)
        void finish(id)
      }
    }
    if (changed) save()
  })
  return {
    track,
    vacant: id => tabs(id).every(landing),
    lastWorkspace: () => lastWorkspace,
    dispose() { disposed = true; stop() },
  }
}
