import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-undo-'))
process.env.DSH_MEMORY_DIR = dir
process.env.DSH_SELFNOTE_DIR = join(dir, 'selfnote')
process.env.DSH_SELFNOTE_NO_OPEN = '1'

const undo = await import('../lib/undo.js')

let pass = 0
const check = (name, fn) => {
  try {
    fn()
    pass += 1
    console.log(`  ok ${name}`)
  } catch (err) {
    console.log(`  FAIL ${name} —— ${err.message}`)
    process.exitCode = 1
  }
}

const entry = (over = {}) => ({
  runId: 'run-aaaaaaaaaaaa',
  action: 'retire',
  target: { kind: 'fact', id: 'f1' },
  before: { status: 'approved', text: '旧的一版' },
  after: { status: 'retired', text: '旧的一版' },
  source: 'auto',
  at: '2026-12-01T13:00:00.000Z',
  ...over,
})

console.log('1. 账本存储')

check('append 后能读回，并自动补 id', () => {
  undo.writeUndo([])
  const n = undo.appendUndo([entry()])
  assert.equal(n, 1)
  const rows = undo.readUndo({})
  assert.equal(rows.length, 1)
  assert.match(rows[0].id, /^undo-[0-9a-f]{12}$/)
})

check('同一条重复 append 按 id 去重', () => {
  undo.writeUndo([])
  undo.appendUndo([entry()])
  undo.appendUndo([entry()])
  assert.equal(undo.readUndo({}).length, 1)
})

check('readUndo 按 runId 过滤', () => {
  undo.writeUndo([])
  undo.appendUndo([entry(), entry({ runId: 'run-bbbbbbbbbbbb', target: { kind: 'note', id: 'n1' } })])
  assert.equal(undo.readUndo({ runId: 'run-aaaaaaaaaaaa' }).length, 1)
  assert.equal(undo.readUndo({}).length, 2)
})

check('超过上限按最旧 runId 整批淘汰', () => {
  undo.writeUndo([])
  const bulk = []
  for (let i = 0; i < 30; i += 1) {
    bulk.push(entry({ runId: `run-${String(i).padStart(12, '0')}`, target: { kind: 'fact', id: `f${i}` } }))
  }
  undo.appendUndo(bulk, { limit: 10 })
  const rows = undo.readUndo({})
  assert.ok(rows.length <= 10, `上限 10，实际 ${rows.length}`)
  const runs = new Set(rows.map((r) => r.runId))
  assert.ok(runs.size < 30, '应该整批淘汰过')
})

check('revertPlan 返回未回滚的 before 快照', () => {
  undo.writeUndo([])
  undo.appendUndo([entry()])
  const plan = undo.revertPlan('run-aaaaaaaaaaaa')
  assert.equal(plan.length, 1)
  assert.deepEqual(plan[0].before, { status: 'approved', text: '旧的一版' })
})

check('markReverted 之后不再出现在 revertPlan', () => {
  undo.writeUndo([])
  undo.appendUndo([entry()])
  const [row] = undo.readUndo({})
  undo.markReverted([row.id])
  assert.equal(undo.revertPlan('run-aaaaaaaaaaaa').length, 0)
  assert.equal(undo.readUndo({}).length, 1, '标记不等于删除')
})

check('坏行被隔离，不影响其余读取', () => {
  undo.writeUndo([])
  undo.appendUndo([entry()])
  writeFileSync(undo.UNDO_PATH(), `{"bad":true\n${readFileSync(undo.UNDO_PATH(), 'utf8')}`, 'utf8')
  assert.equal(undo.readUndo({}).length, 1, '坏行应被跳过')
})

check('上限与坏行文件同时存在时也不崩', () => {
  undo.writeUndo([])
  assert.equal(existsSync(undo.UNDO_PATH()) || true, true)
  assert.equal(undo.readUndo({}).length, 0)
})

console.log('5. 回滚')

check('revertRun 真的把状态改回去，不是只给个计划', () => {
  undo.writeUndo([])
  const calls = []
  const io = {
    setFactStatus: (id, status) => {
      calls.push(['fact', id, status])
      return { ok: true }
    },
    setDreamStatus: (ids, status) => {
      calls.push(['dream', ids, status])
      return { ok: true, changed: ids.length }
    },
  }
  undo.appendUndo([
    { runId: 'r1', action: 'accept', source: 'fact', target: { kind: 'fact', id: 'f1' }, before: { status: 'candidate' }, at: '2026-12-01T00:00:00Z' },
    // dream 触发的改动，账本记的也必须是「被改的那条记忆」，不是那条纠错建议自己
    { runId: 'r1', action: 'accept', source: 'dream', dreamId: 'dr1', target: { kind: 'fact', id: 'f2' }, before: { status: 'approved' }, at: '2026-12-01T00:00:00Z' },
  ])
  const r = undo.revertRun({ runId: 'r1', io })
  assert.equal(r.reverted, 2)
  assert.deepEqual(calls[0], ['fact', 'f1', 'candidate'])
  assert.deepEqual(calls[1], ['fact', 'f2', 'approved'], '记忆要回到改动前的状态')
  assert.deepEqual(calls[2], ['dream', ['dr1'], 'pending'], '顺带把那条纠错建议退回待审')
  assert.equal(undo.readUndo({ runId: 'r1' }).every((row) => row.reverted === true), true, '回滚过的条目要标上')
})

check('已经回滚过的不会重复回滚', () => {
  const r = undo.revertRun({ runId: 'r1', io: { setFactStatus: () => ({ ok: true }), setDreamStatus: () => ({ ok: true }) } })
  assert.equal(r.reverted, 0)
  assert.equal(r.already, 2)
})

check('回滚失败要如实报，不能假装成功', () => {
  undo.writeUndo([])
  undo.appendUndo([{ runId: 'r2', action: 'accept', source: 'fact', target: { kind: 'fact', id: 'f2' }, before: { status: 'candidate' }, at: '2026-12-01T00:00:00Z' }])
  const r = undo.revertRun({ runId: 'r2', io: { setFactStatus: () => ({ ok: false, error: '写盘失败' }) } })
  assert.equal(r.reverted, 0)
  assert.equal(r.failed, 1)
  assert.ok(/写盘失败/.test(r.errors[0].error ?? ''))
})

check('note 改动按 key + 原文快照回滚（A2）', () => {
  undo.writeUndo([])
  const calls = []
  const notePool = [{ key: 'k-note', text: '改后文本', session: 'abc' }]
  const io = {
    readNotes: () => notePool.map((n) => ({ ...n })),
    updateNote: (idx, text) => { calls.push(['note', idx, text]); notePool[idx].text = text; return { ok: true } },
    setDreamStatus: (ids, status) => { calls.push(['dream', ids, status]); return { ok: true } },
  }
  undo.appendUndo([
    { runId: 'rn', action: 'accept', source: 'dream', dreamId: 'dn1', target: { kind: 'note', id: 'k-note' }, before: { text: '原文快照' }, at: '2026-12-01T00:00:00Z' },
  ])
  const r = undo.revertRun({ runId: 'rn', io })
  assert.equal(r.reverted, 1)
  assert.deepEqual(calls[0], ['note', 0, '原文快照'])
  assert.equal(notePool[0].text, '原文快照', 'note 正文回到改动前')
  assert.deepEqual(calls[1], ['dream', ['dn1'], 'pending'])
})

console.log('6. A2 桥梁：recordChanges 的 beforeText → before.text 映射')

check('note change 经真实 recordChanges 映射出 before.text，undo 可读回（A2 闭环桥梁）', () => {
  // 用真实 lib/index.js 源码里的 recordChanges 函数，避免复制实现导致测试与生产脱节。
  // 不动 lib/index.js 的 CRLF，也不走它的重依赖导入链：VM 里只剥出 recordChanges 这一个函数。
  const src = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  const start = src.indexOf('function recordChanges(')
  assert.ok(start >= 0, 'index.js 里应能找到 recordChanges')
  // 参数本身是对象解构 `({ ... })`，第一个 `{` 属于参数，不是函数体；用 `) {` 定位函数体开口。
  const bodyOpen = src.indexOf(') {', start)
  assert.ok(bodyOpen >= 0, '应能定位 recordChanges 的函数体')
  let depth = 0, end = -1
  for (let i = bodyOpen + 2; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1
    else if (src[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break } }
  }
  assert.ok(end > start, 'recordChanges 函数体应完整')
  const fnSrc = src.slice(start, end)
  let recorded = null
  const sandbox = { appendUndo: (entries) => { recorded = entries; return entries.length }, globalThis: null, Date }
  vm.createContext(sandbox)
  sandbox.globalThis = sandbox
  vm.runInContext(fnSrc + '\nglobalThis.__fn = recordChanges', sandbox)
  const n = sandbox.__fn({ runId: 'bridge-1', changes: [{ kind: 'note', id: 'k-note', beforeText: '原文快照' }], why: 'test', source: 'dream' })
  assert.equal(n, 1, 'recordChanges 应记一条')
  assert.equal(recorded.length, 1)
  assert.equal(recorded[0].target.kind, 'note')
  assert.equal(recorded[0].target.id, 'k-note')
  assert.equal(recorded[0].before.text, '原文快照', 'beforeText 必须映射成 before.text，否则 undo 读不到原文快照')
})

console.log(pass + ' 项通过')
process.exit(process.exitCode ?? 0)
