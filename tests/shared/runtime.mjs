import assert from 'node:assert/strict'
import { verifyArchive } from '../../packages/runtime/prepare.js'
import { createRuntime } from '../../packages/runtime/host.js'

await assert.rejects(verifyArchive(new URL('../../package.json', import.meta.url)), /校验失败/)
const runtime = createRuntime('.', {
  getFrames: () => ({ capabilities: async () => ({ supported: false }) }),
})
const tab = { key: '00000000-0000-0000-0000-000000000001', workspace: 'test' }
try {
  await assert.rejects(runtime.request('create', { ...tab, url: 'file:///local' }), /无法打开该地址/)
  await assert.rejects(
    runtime.request('create', { ...tab, url: 'https://example.test/' }),
    /当前 DSH 不支持 GPU 共享纹理/,
  )
  await assert.rejects(runtime.request('status', tab), /工作标签已关闭/)
} finally {
  await runtime.close()
}
console.log('PASS · runtime rejects corrupt archives, local files and unsupported GPU channels')
