// Only installed in an isolated --verify profile. No LLM message is sent.
window.__ModuleLoader__.load({
  id: 'web-devtool-session-test',
  meta: () => ({ stylesheets: {} }),
  factory(require) {
    const h = require('react').createElement
    let first
    return {
      inject: ['slots', 'sessions', 'uiWorkspace', 'workspaces'],
      apply(ctx) {
        window.addSecondWorkspace = () => ctx.workspaces.create({ path: '__TEST_WORKSPACE__' })
        window.testArchived = () => ctx.workspaces.list.getSnapshot().archivedSessionIds
        window.testArchive = id => ctx.uiWorkspace.archiveSession(id)
        window.testWorkspace = id => ctx.workspaces.list.getSnapshot().items
          .find(w => w.sessionIds.includes(id))?.workspaceId
        function Switch({ sessionId }) {
          const change = async (event) => {
            if (event.shiftKey) {
              const workspace = await window.addSecondWorkspace()
              return ctx.uiWorkspace.openWorkspace(workspace.workspaceId)
            }
            if (first) return ctx.uiWorkspace.openSession(first)
            const item = ctx.workspaces.list
              .getSnapshot()
              .items.find((w) => w.sessionIds.includes(sessionId))
            first = sessionId
            ctx.uiWorkspace.openSession(await ctx.sessions.create({ workspaceId: item.workspaceId }))
          }
          return h('button', {
            'aria-label': '测试会话隔离',
            style: { height: 2, width: 8, display: 'block' },
            'data-test-session': sessionId,
            onClick: change,
          })
        }
        const name = 'conversation.input.dock'
        ctx.slots.inject(name, () =>
          ctx.slots.register({ name, id: 'web-devtool-session-test' }, Switch),
        )
      },
    }
  },
})
