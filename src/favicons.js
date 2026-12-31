// Update only the icon nodes. Loading an image must not interrupt typing or dragging.
function createBadgeLoader(containers) {
  const cached = new Map(),
    pending = new Set(),
    failed = new Map(),
    queue = []
  let running = 0,
    closed = false
  function attach(node) {
    const src = cached.get(node.dataset.wbOrigin)
    if (!src || node.classList.contains('wb-loaded')) return
    const img = new Image()
    img.alt = ''
    img.draggable = false
    img.src = src
    node.replaceChildren(img)
    node.classList.add('wb-loaded')
  }
  function hydrate(root) {
    for (const node of root.querySelectorAll('[data-wb-origin]')) attach(node)
  }
  async function fetchIcon(origin) {
    try {
      const { src } = await rpc('favicon', { origin })
      if (!src || closed) throw Error()
      const img = new Image()
      img.src = src
      await img.decode()
      if (closed) return
      cached.set(origin, src)
      for (const root of containers()) hydrate(root)
    } catch {
      failed.set(origin, Date.now() + 60000)
    } finally {
      running--
      pending.delete(origin)
      pump()
    }
  }
  function pump() {
    while (!closed && running < 3 && queue.length) {
      running++
      void fetchIcon(queue.shift())
    }
  }
  function load(items) {
    for (const item of items) {
      if (!item.url) continue
      const origin = new URL(item.url).origin
      if (cached.has(origin) || pending.has(origin) || failed.get(origin) > Date.now()) continue
      queue.push(origin)
      pending.add(origin)
    }
    pump()
  }
  return {
    hydrate,
    load,
    dispose() {
      closed = true
      queue.length = 0
      cached.clear()
    },
  }
}
