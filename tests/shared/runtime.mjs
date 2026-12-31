import assert from 'node:assert/strict'
import { verifyArchive } from '../../packages/runtime/prepare.js'
import { createRuntime } from '../../packages/runtime/host.js'

await assert.rejects(verifyArchive(new URL('../../package.json', import.meta.url)), /校验失败/)
const runtime = createRuntime('.', { onFrame() {} })
try {
  await assert.rejects(runtime.request('create', {
    key: '00000000-0000-0000-0000-000000000001', workspace: 'test', url: 'file:///local',
  }), /无法打开该地址/)
} finally {
  await runtime.close()
}
console.log('PASS · shared runtime rejects corrupt archives and local file URLs')
