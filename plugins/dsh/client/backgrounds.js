// Preview changes only the visible page. Commit once, on explicit selection.
function openBackgroundPicker(trigger, onClose) {
  const root = trigger.closest('.wb-view')
  const front = trigger.closest('.wb-front')
  const current = front.dataset.background
  const panel = el('div', '', { className: 'wb-picker' })
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', '选择背景')
  panel.innerHTML =
    '<div class="wb-line"><h2>选择背景</h2><button type="button" class="wb-icon" aria-label="关闭">' +
    svg('x') + '</button></div><div class="wb-choices"></div>'
  const controller = new AbortController()
  const { signal } = controller
  function close(focus = false, selection) {
    if (signal.aborted) return
    controller.abort()
    panel.remove()
    trigger.setAttribute('aria-expanded', 'false')
    front.dataset.background = current
    onClose(selection)
    if (focus) root.querySelector('.wb-switch')?.focus({ preventScroll: true })
  }
  panel.querySelector('button').onclick = () => close(true)
  const options = Object.entries(backgrounds).map(([key, label]) => {
    const button = el('button', '', { type: 'button' })
    button.dataset.choice = key
    button.setAttribute('aria-pressed', String(key === current))
    button.innerHTML = '<span class="wb-thumb" aria-hidden="true"></span>' + esc(label)
    const preview = () => { front.dataset.background = key }
    const revert = () => { front.dataset.background = current }
    button.onpointerenter = (event) => { if (event.pointerType === 'mouse') preview() }
    button.onpointerleave = revert
    button.onfocus = preview
    button.onblur = revert
    button.onclick = () => close(true, key)
    panel.querySelector('.wb-choices').append(button)
    return button
  })
  trigger.setAttribute('aria-expanded', 'true')
  trigger.after(panel)
  function outside(event) {
    if (!panel.contains(event.target) && !trigger.contains(event.target)) close()
  }
  document.addEventListener('pointerdown', outside, { capture: true, signal })
  document.addEventListener('focusin', outside, { signal })
  document.addEventListener('keydown', (event) => {
    const index = options.indexOf(event.target)
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }[event.key]
    if (event.key === 'Escape') close(true)
    else if (index !== -1 && delta) {
      const next = Math.max(0, Math.min(options.length - 1, index + delta))
      options[next].focus()
    } else return
    event.preventDefault()
    event.stopPropagation()
  }, { capture: true, signal })
  panel.querySelector('[aria-pressed=true]').focus({ preventScroll: true })
  return { root, close }
}
