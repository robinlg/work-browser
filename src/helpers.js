async function rpc(op, args = {}) {
  const res = await fetch('api/dsh-work-browser', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op, ...args }),
  })
  if (!res.ok) throw Error('DSH 插件连接失败')
  const data = await res.json()
  if (data.error) throw Error(data.error)
  return data
}
function el(tag, css, props = {}) {
  const item = Object.assign(document.createElement(tag), props)
  item.style.cssText = css
  return item
}
