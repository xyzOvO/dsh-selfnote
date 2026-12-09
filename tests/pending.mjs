import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-pending-'))
process.env.DSH_MEMORY_DIR = dir
process.env.DSH_SELFNOTE_DIR = join(dir, 'selfnote')
process.env.DSH_SELFNOTE_NO_OPEN = '1'

const { pendingItems, acceptItem, rejectItem, deferItem } = await import('../lib/pending.js')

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

const dreams = [
  { dream_id: 'd00000000001', action: 'retire', status: 'pending', reason: '过期', old: '旧事实', created: '2026-12-01T01:00:00.000Z' },
  { dream_id: 'd00000000002', action: 'merge', status: 'rejected', reason: '重复', old: '重复条', created: '2026-12-01T02:00:00.000Z' },
]
const candidates = [
  { id: 'rv-1', text: '复核要核回一手原文', risk: 'procedure', verified: true, boundary: true, sampleCount: 8, evidence: [{ sessionId: 's1', index: 3 }] },
]
const facts = [
  { id: 'f-cand', text: '他偏好先看结论', status: 'candidate', created: '2026-12-01T03:00:00.000Z' },
  { id: 'f-ok', text: '已经采纳的', status: 'approved', created: '2026-11-01T00:00:00.000Z' },
]

const io = {
  readDreams: () => dreams,
  listCandidates: () => candidates,
  readFacts: () => facts,
  applyDreams: ({ ids }) => { io.calls.push(['dream', ids]); return { applied: 1, failed: 0 } },
  setDreamStatus: (ids, status) => { io.calls.push(['dreamStatus', ids, status]); return ids.length },
  stageCandidate: (id) => { io.calls.push(['review', id]); return { ok: true } },
  discardCandidate: (id) => { io.calls.push(['reviewReject', id]); return { ok: true } },
  setFactStatus: (id, status) => { io.calls.push(['fact', id, status]); return { ok: true } },
  calls: [],
}

console.log('2. 待确认聚合')

check('三源都进视图，rejected 与 approved 不出现', () => {
  const items = pendingItems({ io })
  const ids = items.map((x) => x.id)
  assert.ok(ids.includes('d00000000001'), 'dream pending 应入选')
  assert.ok(!ids.includes('d00000000002'), 'dream rejected 不该入选')
  assert.ok(ids.includes('rv-1'), 'review 候选应入选')
  assert.ok(ids.includes('f-cand'), 'fact candidate 应入选')
  assert.ok(!ids.includes('f-ok'), 'approved 不该入选')
  assert.equal(items.length, 3)
})

check('每条都带 source 与来源标签', () => {
  const items = pendingItems({ io })
  assert.deepEqual(new Set(items.map((x) => x.source)), new Set(['dream', 'review', 'fact']))
})

check('按 createdAt 降序排列', () => {
  const items = pendingItems({ io })
  const times = items.map((x) => x.createdAt ?? '')
  const sorted = [...times].sort().reverse()
  assert.deepEqual(times, sorted, `排序不对：${times.join(' , ')}`)
})

check('影响分排序：高 hitCount/seenSessions 的旧项排在低分新项前', () => {
  const scoringIo = {
    readDreams: () => [],
    listCandidates: () => [],
    readFacts: () => [
      // 老项但影响分高：hitCount 5 + seenSessions 2 = 7
      { id: 'f-high', text: '反复出现的老结论', status: 'candidate', created: '2026-11-01T00:00:00.000Z', hitCount: 5, seenSessions: ['s1', 's2'] },
      // 新项影响分 0
      { id: 'f-low', text: '刚出现的新结论', status: 'candidate', created: '2026-12-01T00:00:00.000Z', hitCount: 0, seenSessions: [] },
    ],
  }
  const items = pendingItems({ io: scoringIo })
  assert.equal(items[0].id, 'f-high', '高影响分旧项应排在前')
  assert.equal(items[1].id, 'f-low', '低影响分新项应排在后')
})

check('acceptItem 分发到各自通道', () => {
  io.calls.length = 0
  acceptItem({ id: 'f-cand', source: 'fact' }, { io })
  acceptItem({ id: 'd00000000001', source: 'dream' }, { io })
  acceptItem({ id: 'rv-1', source: 'review' }, { io })
  assert.deepEqual(io.calls[0], ['fact', 'f-cand', 'approved'])
  assert.equal(io.calls[1][0], 'dream')
  assert.deepEqual(io.calls[2], ['review', 'rv-1'])
})

check('rejectItem 标状态不留悬空', () => {
  io.calls.length = 0
  rejectItem({ id: 'f-cand', source: 'fact' }, { io })
  rejectItem({ id: 'd00000000001', source: 'dream' }, { io })
  rejectItem({ id: 'rv-1', source: 'review' }, { io })
  assert.equal(io.calls.length, 3)
  assert.deepEqual(io.calls[0], ['fact', 'f-cand', 'retired'])
  assert.deepEqual(io.calls[1], ['dreamStatus', ['d00000000001'], 'rejected'])
  assert.deepEqual(io.calls[2], ['reviewReject', 'rv-1'])
})

check('deferItem 不动任何东西', () => {
  io.calls.length = 0
  const r = deferItem({ id: 'f-cand', source: 'fact' })
  assert.equal(r.deferred, true)
  assert.equal(io.calls.length, 0)
})

check('空输入返回空数组，不抛错', () => {
  const empty = { readDreams: () => [], listCandidates: () => [], readFacts: () => [] }
  assert.deepEqual(pendingItems({ io: empty }), [])
})

console.log('4. 字段透传')

check('dream 条目的 oldExpired 不能在中转层丢掉', () => {
  const io = {
    readDreams: () => [
      { dream_id: 'd-conflict', status: 'pending', action: 'conflict', reason: '对立', old: '旧的', new: '新的', oldExpired: true, created: '2026-12-01' },
    ],
    listCandidates: () => [],
    readFacts: () => [],
  }
  const items = pendingItems({ io })
  assert.equal(items.length, 1)
  assert.equal(items[0].oldExpired, true, '丢掉这个字段，自动档就永远不敢处理过期冲突')
})

check('A4 一源抛错不影响其它源', () => {
  const bad = {
    readDreams: () => { throw new Error('dream 源坏了') },
    listCandidates: () => [{ id: 'rv-ok', text: '复盘候选', status: 'pending' }],
    readFacts: () => [{ id: 'f-ok2', text: '事实候选', status: 'candidate' }],
  }
  const items = pendingItems({ io: bad })
  assert.equal(items.length, 2, 'dream 源抛错，另外两源照常返回')
  assert.ok(items.some((i) => i.source === 'review'))
  assert.ok(items.some((i) => i.source === 'fact'))
})

check('A4 全源抛错返回空数组不冒泡', () => {
  const bad = {
    readDreams: () => { throw new Error('x') },
    listCandidates: () => { throw new Error('y') },
    readFacts: () => { throw new Error('z') },
  }
  assert.deepEqual(pendingItems({ io: bad }), [])
})

console.log(`\n${pass} 项通过`)
process.exit(process.exitCode ?? 0)
