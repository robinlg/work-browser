// A transparent text sink lets the system IME commit full strings without
// reflecting passwords in the DSH draft. Native input is sent in ordered batches.
function connectInput(canvas, sink, send, bar) {
  const controller = new AbortController()
  const on = (node, type, fn) =>
    node.addEventListener(type, fn, { signal: controller.signal, passive: false })
  const modifiers = (e) =>
    ['shift', 'alt', 'meta', 'ctrl']
      .filter((k) => e[k + 'Key'])
      .map((k) => (k === 'ctrl' ? 'control' : k))
  let composing = false,
    drag = false
  // The visible DSH input owns native focus. Mirror it to the offscreen page.
  const focus = () => {
    if (document.activeElement === sink) send({ type: 'focus', enabled: true })
  }
  const blur = () => send({ type: 'focus', enabled: false })
  on(sink, 'focus', focus)
  on(sink, 'blur', blur)
  on(window, 'focus', focus)
  on(window, 'blur', () => {
    if (document.activeElement === sink) blur()
  })
  function mouse(e, type) {
    const b = canvas.getBoundingClientRect()
    const x = Math.max(0, Math.round(e.clientX - b.left)),
      y = Math.max(0, Math.round(e.clientY - b.top))
    const mods = modifiers(e)
    if (e.buttons & 1) mods.push('leftButtonDown')
    if (e.buttons & 2) mods.push('rightButtonDown')
    const button = ['left', 'middle', 'right'][e.button] || 'left'
    const event = { type, x, y, modifiers: mods, button, clickCount: Math.min(e.detail || 1, 3) }
    if (type === 'mouseDown') {
      drag = true
      if (e.isTrusted) canvas.setPointerCapture(e.pointerId)
      sink.style.left = Math.min(b.width - 2, x) + 'px'
      sink.style.top = Math.min(b.height - 2, y) + 'px'
      sink.focus({ preventScroll: true })
    }
    if (type === 'mouseUp') drag = false
    if (type === 'mouseWheel') {
      const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? b.height : 1
      Object.assign(event, {
        deltaX: Math.round(-e.deltaX * unit),
        deltaY: Math.round(-e.deltaY * unit),
        canScroll: true,
      })
    }
    e.preventDefault()
    send(event)
  }
  on(canvas, 'pointerdown', (e) => mouse(e, 'mouseDown'))
  on(canvas, 'pointermove', (e) => mouse(e, 'mouseMove'))
  on(canvas, 'pointerup', (e) => mouse(e, 'mouseUp'))
  on(canvas, 'pointercancel', (e) => {
    if (drag) mouse(e, 'mouseUp')
  })
  on(canvas, 'wheel', (e) => mouse(e, 'mouseWheel'))
  on(canvas, 'contextmenu', (e) => e.preventDefault())
  on(sink, 'compositionstart', () => {
    composing = true
  })
  on(sink, 'compositionend', (e) => {
    composing = false
    if (e.data) send({ type: 'insert', text: e.data })
    sink.value = ''
  })
  on(sink, 'beforeinput', (e) => {
    if (composing || e.isComposing) return
    if (e.inputType === 'insertText' && e.data) {
      e.preventDefault()
      send({ type: 'insert', text: e.data })
    }
  })
  on(sink, 'input', () => {
    if (!composing) sink.value = ''
  })
  on(sink, 'paste', (e) => {
    e.preventDefault()
    send({ type: 'edit', action: 'paste' })
  })
  const aliases = {
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    ArrowDown: 'Down',
    ArrowUp: 'Up',
    ' ': 'Space',
    Enter: 'Return',
  }
  on(sink, 'keydown', (e) => {
    e.stopPropagation()
    if (e.isComposing || composing || e.key === 'Process' || e.key === 'Dead' || e.keyCode === 229)
      return
    const k = e.key.toLowerCase()
    if (e.metaKey && k === 'l') {
      e.preventDefault()
      bar.focus()
      bar.select()
      return
    }
    const action = {
      a: 'selectAll',
      c: 'copy',
      v: 'paste',
      x: 'cut',
      z: e.shiftKey ? 'redo' : 'undo',
    }[k]
    if (e.metaKey && action) {
      e.preventDefault()
      send({ type: 'edit', action })
      return
    }
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) return
    if (['Meta', 'Control', 'Alt', 'Shift', 'CapsLock'].includes(e.key)) return
    e.preventDefault()
    const keyCode = aliases[e.key] || e.key
    const mods = modifiers(e)
    send({ type: 'keyDown', keyCode, modifiers: mods })
    if (e.key === 'Enter') send({ type: 'char', keyCode: '\r', modifiers: mods })
    send({ type: 'keyUp', keyCode, modifiers: mods })
  })
  return () => controller.abort()
}
