// Browser tabs are session-local. A saved site is not an owner of the workspace.
function browserSessions(ctx, alive, notify, panel) {
  const side = ctx.sidebarRight
  const mounted = () => side.mounted.getSnapshot()
  const selected = () => ctx.uiSession.adapter.current.getSnapshot().key
  // DSH clears the selection on manual archive too. Remember only the last
  // selection in this window so we can look up its workspace, never reopen it.
  let lastSelection = selected()
  function selectionChanged() {
    lastSelection = selected() || lastSelection
    syncDraftRows()
  }
  const links = new Map()
  // DSH measures rows during the React commit. A rule installed only on
  // the next animation frame would let the blank row shift other workspaces.
  const draftStyle = document.createElement('style')
  document.head.append(draftStyle)
  // Home can reuse DSH's selected blank, including after a window reload.
  // Suppress only its placeholder while the plugin is in use.
  // Display state must never give the plugin archive rights over that chat.
  let previewSession
  function setPreviewSession(id) {
    if (id === previewSession) return
    previewSession = id
    syncDraftRows()
  }
  function syncDraftRows() {
    const { byId } = ctx.sessions.list.getSnapshot()
    const selectors = []
    const ids = new Set(links.keys())
    if (previewSession) {
      ids.add(previewSession)
      // The workspace picker can move the draft without moving the right panel.
      // Hide its placeholder too, without tracking it as an owned session.
      const chat = panel.chat(previewSession)
      if (chat) ids.add(chat)
    }
    for (const id of ids) {
      if (byId[id]?.blank) selectors.push('[data-row-key="session:' + CSS.escape(id) + '"]')
    }
    const css = selectors.length ? selectors.join(',') + ' { display: none !important; }' : ''
    if (draftStyle.textContent !== css) draftStyle.textContent = css
  }
  const archive = tabArchive(ctx, 'dsh-work-browser.managed-tabs', notify, id => {
    links.delete(id)
    syncDraftRows()
  })
  const wait = () => new Promise(resolve => setTimeout(resolve, 40))
  const changed = () => Error('会话已切换，已取消打开网页')

  async function reveal(session) {
    if (mounted() !== session || selected() !== session) ctx.uiWorkspace.openSession(session)
    for (let i = 0; i < 120; i++) {
      if (!alive() || selected() !== session) throw changed()
      if (mounted() === session && document.querySelector(
        '[data-sidebar-right-session="' + CSS.escape(session) + '"]:not([hidden])',
      )) return
      await wait()
    }
    throw Error('目标会话尚未就绪，请稍后重试')
  }

  async function choose(original, mode, name) {
    if (!alive() || selected() !== original) throw changed()
    const { items, archivedSessionIds } = ctx.workspaces.list.getSnapshot()
    const current = original && !archivedSessionIds.includes(original) ? original : undefined
    if (mode !== 'new' && current) {
      await reveal(original)
      return
    }
    const { byId } = ctx.sessions.list.getSnapshot()
    // Never move an active chat to a different workspace. When there is no
    // selection, Home can start a fresh draft even with multiple workspaces.
    const workspace = current ? items.find(w => w.sessionIds.includes(current))
      : items.find(w => w.sessionIds.includes(original || lastSelection))
        || items.find(w => w.workspaceId === archive.lastWorkspace())
        || items.find(w => w.title === 'default-workspace')
        || items[0]
    if (!workspace) throw Error('请先打开工作区')
    const session = await ctx.sessions.create({ workspaceId: workspace.workspaceId })
    if (!session || session === original || byId[session]) throw Error('未能创建独立会话')
    if (!alive() || selected() !== original) throw changed()
    const title = name || browserName
    links.set(session, { previous: current, title })
    syncDraftRows()
    await reveal(session)
  }

  // DSH hides inactive unsent conversations. Provide a direct way back without
  // sending a message, copying the draft or navigating an already open page.
  function returns(url, targets, initialURLs) {
    const here = mounted()
    const previous = links.get(here)?.previous
    const { byId } = ctx.sessions.list.getSnapshot()
    const archived = ctx.workspaces.list.getSnapshot().archivedSessionIds
    const results = []
    const valid = id => id && id !== here && byId[id] && !archived.includes(id)
    if (valid(previous)) results.push({ id: previous, label: '返回上个会话' })
    for (const [id, link] of links) {
      if (!valid(id) || id === previous || !byId[id].blank) continue
      const tab = side.tabsIn(id).find(t => {
        const key = id + '/' + t.id
        return (t.kind === WEB || t.kind === 'browser') &&
          (!url || targets.get(key) === url || initialURLs.get(key) === url)
      })
      if (tab) results.push({ id, tabId: tab.id, label: '切回 ' + link.title })
    }
    return results
  }
  async function resume({id, tabId, contentId}) {
    await reveal(id)
    if (!tabId) return
    if (mounted() !== id || selected() !== id) throw changed()
    if (!side.tabsIn(id).some(t => t.id === tabId && (!contentId || t.contentId === contentId)))
      throw Error('网页已关闭')
    side.focus(tabId, { reveal: true })
  }
  return {
    archive, choose, returns, resume, selected, selectionChanged, setPreviewSession, syncDraftRows,
    dispose() { archive.dispose(); draftStyle.remove(); links.clear() },
  }
}
