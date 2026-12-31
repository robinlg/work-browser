import http from 'node:http'
const fixture = `<!doctype html><meta charset=utf-8><title>通知同步 · 本机测试页</title><style>
body{font:16px system-ui;margin:0;background:#f5f7fc;color:#1d334b;padding:16px 22px}
header,main{display:flex;align-items:center;gap:14px}header{justify-content:space-between;font-size:17px}small{color:#59718b;font-size:14px}
main{margin-top:15px;background:white;padding:14px;border:1px solid #dce2ec;border-radius:10px}
button{background:#1559cb;border:0;border-radius:7px;padding:11px 16px;color:white;font:bold 15px system-ui;cursor:pointer}
#bad{background:#fff4ef;color:#a93413}span{font-size:14px}
</style><header><b>通知同步 · 本机测试页</b><small>开发者浏览器 · 模拟数据</small></header>
<main><button id=ok>同步成功</button><button id=bad>模拟失败</button><span id=state>点击发起真实 HTTP 请求</span></main>
<div style="margin:16px 0;display:flex;gap:8px"><input aria-label="测试输入" placeholder="试试输入和 Tab" style="padding:10px;font-size:14px"><input type="password" aria-label="测试掩码" placeholder="仅输入模拟字符" style="padding:10px;font-size:14px"></div>
<div style="height:110vh;padding-top:6px">滚动测试区 · 输入内容不会提交</div>
<script>
let seq=0;
document.querySelectorAll('button').forEach(b=>b.onclick=async()=>{
 const id='00000000-0000-4000-8000-'+String(++seq).padStart(12,'0')
 const res=await fetch('api/sync-notice',{method:'POST',headers:{'Content-Type':'application/json','X-Request-ID':id},body:JSON.stringify({cursor:seq,fail:b.id==='bad'})})
 const result=await res.json()
 document.querySelector('#state').textContent='#'+seq+' · HTTP '+res.status+' · '+result.msg
 if(!res.ok)console.error(id,result.msg)
})
</script>`

const listen = (server) =>
  new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => ok('http://127.0.0.1:' + server.address().port))
  })
export async function demo() {
  const server = http.createServer(async (req, res) => {
    if (req.headers.host !== new URL(origin).host) return res.writeHead(403).end()
    if (req.url === '/again') return res.writeHead(302, { location: '/test' }).end()
    if (req.url === '/test')
      return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fixture)
    if (req.url === '/api/sync-notice' && req.method === 'POST') {
      try {
        let s = ''
        for await (const chunk of req) {
          s += chunk
          if (s.length > 1024) throw Error()
        }
        const { fail } = JSON.parse(s)
        return res
          .writeHead(fail ? 500 : 200, { 'content-type': 'application/json' })
          .end(
            JSON.stringify(fail ? { code: 50002, msg: '通知同步超时' } : { code: 200, msg: '同步成功' }),
          )
      } catch {
        return res.writeHead(400).end()
      }
    }
    res.writeHead(404).end()
  })
  const origin = await listen(server)
  return { origin, close: () => server.close() }
}
