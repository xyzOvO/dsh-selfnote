import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-promote-'))
process.env.DSH_MEMORY_DIR = dir
process.env.DSH_SELFNOTE_DIR = join(dir, 'selfnote')
process.env.DSH_SELFNOTE_NO_OPEN = '1'

const memory = await import('../lib/memory.js')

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

console.log('5. 候选自动升级')

check('首次提取：命中 1 次，不升级', () => {
  const s = memory.promotionState({ existing: null, sessionId: 's1', now: Date.parse('2026-12-01T00:00:00Z') })
  assert.equal(s.hitCount, 1)
  assert.deepEqual(s.seenSessions, ['s1'])
  assert.equal(s.promote, false)
})

check('同一会话再次提取：命中累加但不升级', () => {
  const s = memory.promotionState({
    existing: { hitCount: 1, seenSessions: ['s1'] },
    sessionId: 's1',
    now: Date.parse('2026-12-02T00:00:00Z'),
  })
  assert.equal(s.hitCount, 2)
  assert.deepEqual(s.seenSessions, ['s1'])
  assert.equal(s.promote, false, '同一次对话里重复提取不能自己把自己升上去')
})

check('跨两个会话复现：自动升级', () => {
  const s = memory.promotionState({
    existing: { hitCount: 1, seenSessions: ['s1'] },
    sessionId: 's2',
    now: Date.parse('2026-12-02T00:00:00Z'),
  })
  assert.equal(s.hitCount, 2)
  assert.deepEqual(s.seenSessions, ['s1', 's2'])
  assert.equal(s.promote, true)
})

check('已升级过的不会重复升级', () => {
  const s = memory.promotionState({
    existing: { hitCount: 5, seenSessions: ['s1', 's2'], status: 'approved' },
    sessionId: 's3',
    now: Date.parse('2026-12-03T00:00:00Z'),
  })
  assert.equal(s.promote, false)
  assert.equal(s.hitCount, 6)
})

check('bumpRepeatedCandidate 落盘并按跨会话规则升级', () => {
  memory.writeFacts([
    { id: 'f-x', text: '他偏好先看结论', status: 'candidate', created: '2026-11-01', hitCount: 1, seenSessions: ['s1'] },
  ])
  const r1 = memory.bumpRepeatedCandidate({ text: '他偏好先看结论', sessionId: 's1' })
  assert.equal(r1.ok, true)
  assert.equal(r1.promoted, false, '同会话不该升级')
  let row = memory.readFacts().find((f) => f.id === 'f-x')
  assert.equal(row.hitCount, 2)
  assert.equal(row.status, 'candidate')

  const r2 = memory.bumpRepeatedCandidate({ text: '他偏好先看结论', sessionId: 's2' })
  assert.equal(r2.promoted, true)
  row = memory.readFacts().find((f) => f.id === 'f-x')
  assert.equal(row.status, 'approved', '跨会话复现应自动转正')
  assert.equal(row.promotedAt !== undefined, true, '要留升级时间，便于回溯')
})

check('文本不存在时 bump 不报错，返回 not-found', () => {
  const r = memory.bumpRepeatedCandidate({ text: '根本没这条', sessionId: 's1' })
  assert.equal(r.ok, false)
  assert.equal(r.reason, 'not-found')
})

check('空白差异不算不同条目（NFKC + 空白折叠）', () => {
  memory.writeFacts([
    { id: 'f-y', text: '他偏好先看结论', status: 'candidate', created: '2026-11-01', hitCount: 1, seenSessions: ['s1'] },
  ])
  const r = memory.bumpRepeatedCandidate({ text: '  他偏好先看结论\n', sessionId: 's2' })
  assert.equal(r.ok, true, '折叠空白后应命中同一条')
  assert.equal(r.promoted, true)
})

console.log(`\n${pass} 项通过`)
process.exit(process.exitCode ?? 0)
