/**
 * 撤销账本的跨进程锁：多进程并发 appendUndo 不许丢行。
 * 跑法：node tests/undo-lock.mjs
 */

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-undolock-'))
const undoUrl = pathToFileURL(join(process.cwd(), 'lib', 'undo.js')).href

const WORKER = `
const { appendUndo } = await import(process.env.SELFNOTE_UNDO_URL)
const tag = process.env.SELFNOTE_WORKER
for (let i = 0; i < 20; i += 1) {
  appendUndo([{
    runId: 'run-' + tag,
    action: 'accept',
    target: { kind: 'fact', id: tag + '-' + i },
    before: { status: 'candidate' },
    at: new Date().toISOString(),
  }])
}
`

function runWorker(tag) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', WORKER], {
      env: { ...process.env, DSH_MEMORY_DIR: dir, SELFNOTE_UNDO_URL: undoUrl, SELFNOTE_WORKER: tag },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let err = ''
    child.stderr.on('data', (chunk) => { err += String(chunk) })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`worker ${tag} 退出码 ${code}：${err}`))))
  })
}

process.env.DSH_MEMORY_DIR = dir
const { readUndo, appendUndo, markReverted } = await import('../lib/undo.js')

/* 1. 四个进程各追加 20 行：总行数必须是 80，不许被对方的整份写回盖掉 */
await Promise.all(['a', 'b', 'c', 'd'].map(runWorker))
const rows = readUndo({})
assert.equal(rows.length, 80, '实测 ' + rows.length)
const ids = new Set(rows.map((row) => row.target.id))
assert.equal(ids.size, 80, '有重复或缺失：' + ids.size)
for (const tag of ['a', 'b', 'c', 'd']) {
  for (let i = 0; i < 20; i += 1) assert.ok(ids.has(`${tag}-${i}`), `缺 ${tag}-${i}`)
}
console.log('1. 四个进程并发追加 80 行，一行没丢')

/* 2. 锁用完就放掉，不留残锁 */
assert.equal(existsSync(join(dir, 'undo.jsonl.lock')), false, '锁文件没清掉')
console.log('2. 锁文件用完即清')

/* 3. 单进程追加仍然去重 */
const dupRow = readUndo({}).find((row) => row.target.id === 'a-0')
const again = appendUndo([{ ...dupRow }])
assert.equal(again, 0, '重复 id 应该被跳过')
assert.equal(readUndo({}).length, 80)
console.log('3. 重复 id 不重复落账')

/* 4. markReverted 也走同一把锁：标已回滚时不许把并发追加的行抹掉 */
const appended = appendUndo([{ runId: 'run-e', action: 'accept', target: { kind: 'fact', id: 'e-0' }, before: { status: 'candidate' } }])
assert.equal(appended, 1)
const first = readUndo({}).find((row) => row.target.id === 'e-0')
const marked = markReverted([first.id])
assert.equal(marked, 1)
assert.equal(readUndo({}).length, 81)
assert.equal(readUndo({}).find((row) => row.target.id === 'e-0').reverted, true)
console.log('4. 标已回滚只改自己那行，不整份覆盖')

console.log('\nundo-lock: 4 项全部通过')
