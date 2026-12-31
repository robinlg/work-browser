// Each plugin ships independently. Follow committed tab membership, not React
// unmounts, focus changes or the intent to close (native cleanup can fail).
export function tabArchive(ctx, storageKey, notify, release) {
  const inventory = ctx.sidebarRight.openTabs
  const owners = new Map()
  const pending = new Map()
  const work = tab => ['terminal', 'browser', 'work-browser-web'].includes(tab.kind)
  const landing = tab => ['guide', 'terminal-servers', 'work-browser-home', 'work-browser-bookmarks'].includes(tab.kind)
  const tabs = id => inventory.getSnapshot().filter(t => t.sessionId === id)
  const selected = () => ctx.uiSession.adapter.current.getSnapshot().key
  const sessions = ctx.sessions.list, workspaces = ctx.workspaces.list
  const ready = () => sessions.getSnapshot().phase === 'ready' && workspaces.getSnapshot().phase === 'ready'
  let disposed = false, lastWorkspace

  // sessionStorage survives a renderer reload. Only a cold start loses it.
  // DSH can restore the same dock entries even though their processes are gone.
  // Persist only plugin-owned session and content IDs, never URLs or commands.
  const restartKey = storageKey + '.restart.v1'
  function read(area, key) {
    const entries = JSON.parse(area.getItem(key) || '[]')
    if (!Array.isArray(entries)) return []
    return entries.filter(row => Array.isArray(row) && typeof row[0] === 'string' &&
      row[0] && Array.isArray(row[1]) && row[1].length &&
      row[1].every(value => typeof value === 'string' && value))
  }
  try {
    const live = new Map(read(sessionStorage, storageKey))
    for (const [id, ids] of live) {
      if (tabs(id).some(t => work(t) && ids.includes(t.contentId))) owners.set(id, ids)
    }
    for (const [id, ids] of read(localStorage, restartKey)) {
      if (!live.has(id)) pending.set(id, ids)
    }
  } catch { /* Missing or unreadable storage must not grant archive rights. */ }

  function save() {
    try {
      if (owners.size) sessionStorage.setItem(storageKey, JSON.stringify([...owners]))
      else sessionStorage.removeItem(storageKey)
      if (owners.size || pending.size)
        localStorage.setItem(restartKey, JSON.stringify([...pending, ...owners]))
      else localStorage.removeItem(restartKey)
    } catch { /* Live tracking works without storage. */ }
  }
  function track(id) {
    const ids = tabs(id).filter(work).map(t => t.contentId)
    if (ids.length) {
      pending.delete(id)
      owners.set(id, ids)
      save()
    }
  }

  // DSH publishes the latest archive response. Serialize both plugins' requests
  // so concurrent startup cleanup cannot replace a newer workspace snapshot.
  const queue = Symbol.for('dsh.managed-tabs.archive-queue.v1')
  function enqueue(id, previous) {
    const run = () => finish(id, previous)
    globalThis[queue] = (globalThis[queue] || Promise.resolve()).then(run, run)
  }
  async function finish(id, previous) {
    if (disposed || owners.has(id)) return
    if (previous) {
      if (pending.get(id) !== previous || !ready()) return
      pending.delete(id)
      // One attempt only. Never archive later after an unpin, task or manual restore.
      save()
    }
    try {
      // Only exact, previously recorded layout placeholders may be ignored.
      if (tabs(id).some(t => !landing(t) && !(work(t) && previous?.includes(t.contentId)))) return
      const { items, archivedSessionIds, pinnedSessionIds } = workspaces.getSnapshot()
      const workspace = items.find(w => w.sessionIds.includes(id))
      const session = sessions.getSnapshot().byId[id]
      if (!workspace || !session || archivedSessionIds.includes(id) || pinnedSessionIds.includes(id)) return
      if (session.running) return notify('AI 仍在运行，已保留会话')
      if (selected() === id) lastWorkspace = workspace.workspaceId
      // DSH refuses active jobs. Never request stopActivity or force a retry.
      await ctx.uiWorkspace.archiveSession(id)
    } catch {
      if (!disposed) notify('会话未能自动归档，请稍后手动归档')
    } finally {
      if (!disposed && !owners.has(id)) release(id)
    }
  }

  const stops = []
  function recover() {
    if (disposed || !ready()) return
    for (const stop of stops.splice(0)) stop()
    for (const [id, ids] of pending) enqueue(id, ids)
  }
  if (pending.size) {
    stops.push(sessions.subscribe(recover), workspaces.subscribe(recover))
    recover()
  }
  save()
  const stop = inventory.subscribe(() => {
    let changed = false
    for (const [id, previous] of owners) {
      const ids = tabs(id).filter(work).map(t => t.contentId)
      if (ids.length === previous.length && ids.every((value, i) => value === previous[i])) continue
      changed = true
      if (ids.length) owners.set(id, ids)
      else {
        owners.delete(id)
        enqueue(id)
      }
    }
    if (changed) save()
  })
  return {
    track,
    vacant: id => tabs(id).every(landing),
    lastWorkspace: () => lastWorkspace,
    dispose() { disposed = true; stop(); for (const unsubscribe of stops) unsubscribe() },
  }
}
