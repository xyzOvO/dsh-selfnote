import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-auto-'))
process.env.DSH_MEMORY_DIR = join(dir, 'memory')
process.env.DSH_SELFNOTE_DIR = join(dir, 'selfnote')
process.env.DSH_SELFNOTE_NO_OPEN = '1'

const auto = await import('../lib/auto.js')
const undo = await import('../lib/undo.js')
const dreamMod = await import('../lib/dream.js')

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

console.log('6. 自动档策略')

const dream = (action, extra = {}) => ({
  source: 'dream',
  id: 'd-' + action,
  action,
  target: { kind: 'fact', id: 'f-old' },
  confidence: 0.8,
  old: '旧的说法',
  new: '新的说法',
  ...extra,
})

check('证据核不回 → 自动降级，不必问人', () => {
  const d = auto.autoDecide(dream('downgrade'))
  assert.equal(d.action, 'accept')
  assert.equal(d.why, 'stale-citation')
})

check('过期 + 与新版冲突 → 直接退役旧的，只留新的', () => {
  const d = auto.autoDecide(dream('conflict', { oldExpired: true }))
  assert.equal(d.action, 'accept')
  assert.equal(d.why, 'expired-conflict-keep-new')
})

check('冲突但旧的没过期 → 交给人，不猜对错', () => {
  const d = auto.autoDecide(dream('conflict', { oldExpired: false }))
  assert.equal(d.action, 'skip')
  assert.equal(d.why, 'conflict-needs-human')
})

check('合并重复 → 自动并，并留取代指针', () => {
  const d = auto.autoDecide(dream('merge'))
  assert.equal(d.action, 'accept')
  assert.equal(d.why, 'merge-duplicate')
})

check('真实路径：冲突里旧的那条已过期，产出的建议要标出来', () => {
  const found = dreamMod.detectConflicts({
    notes: [
      // 「目前」是关键：光凭日期老不算过期，长期偏好本来就会一直有效
      { text: '这个项目目前用 TypeScript', key: 'stack.lang', date: '2020-01-01' },
      { text: '这个项目不用 TypeScript', key: 'stack.lang', date: '2026-12-01' },
    ],
    facts: [],
  })
  assert.equal(found.length, 1, '同 key 对立应当产出一条冲突建议')
  assert.equal(found[0].oldExpired, true, '旧条目三年多没动过，必须标成已过期，否则自动档永远不敢动它')
  assert.equal(auto.autoDecide({ source: 'dream', ...found[0] }).action, 'accept')
})

check('真实路径：冲突但旧的还新鲜，仍然交给人', () => {
  const found = dreamMod.detectConflicts({
    notes: [
      { text: '这个项目用 TypeScript', key: 'stack.lang', date: '2026-12-01' },
      { text: '这个项目不用 TypeScript', key: 'stack.lang', date: '2026-12-02' },
    ],
    facts: [],
  })
  assert.equal(found.length, 1)
  assert.equal(found[0].oldExpired, false)
  assert.equal(auto.autoDecide({ source: 'dream', ...found[0] }).action, 'skip')
})

check('一次性候选（只出现一次）→ 不自动转正', () => {
  const d = auto.autoDecide({
    source: 'fact',
    id: 'f1',
    status: 'candidate',
    hitCount: 1,
    seenSessions: ['s1'],
  })
  assert.equal(d.action, 'skip')
  assert.equal(d.why, 'single-occurrence')
})

check('复盘候选 → 永远交给人', () => {
  const d = auto.autoDecide({ source: 'review', id: 'rv-1' })
  assert.equal(d.action, 'skip')
  assert.equal(d.why, 'review-needs-human')
})

check('runAuto 执行决策、记账到 undo、返回统计', () => {
  undo.writeUndo([])
  const done = []
  const runId = 'auto-run-1'
  const r = auto.runAuto({
    items: [dream('downgrade'), dream('merge'), dream('conflict', { oldExpired: false })],
    io: {
      acceptItem: (item) => {
        done.push(item.id)
        return { ok: true }
      },
      rejectItem: (item) => ({ ok: true }),
    },
    runId,
    now: Date.parse('2026-12-01T00:00:00Z'),
  })
  assert.equal(r.handled, 2)
  assert.equal(r.skipped, 1)
  assert.deepEqual(done, ['d-downgrade', 'd-merge'])
  const ledger = undo.readUndo({ runId })
  assert.equal(ledger.length, 2, '每条自动改动都要留可回滚记录')
  assert.equal(ledger[0].action, 'accept')
})

check('单轮上限：超出部分不动，留待下一轮', () => {
  const items = Array.from({ length: 25 }, (_, i) => dream('merge', { id: 'd' + i }))
  const r = auto.runAuto({
    items,
    io: { acceptItem: () => ({ ok: true }), rejectItem: () => ({ ok: true }) },
    limit: 20,
    runId: 'auto-run-2',
  })
  assert.equal(r.handled, 20)
  assert.equal(r.remaining, 5)
})

check('单条失败不影响其它条，并计入 failed', () => {
  const r = auto.runAuto({
    items: [dream('merge', { id: 'ok1' }), dream('merge', { id: 'bad' }), dream('merge', { id: 'ok2' })],
    io: {
      acceptItem: (item) => {
        if (item.id === 'bad') throw new Error('写盘失败')
        return { ok: true }
      },
      rejectItem: () => ({ ok: true }),
    },
    runId: 'auto-run-3',
  })
  assert.equal(r.handled, 2)
  assert.equal(r.failed, 1)
})

check('该跑不该跑：攒够 N 个新会话才触发', () => {
  assert.equal(auto.shouldRun({ lastSessions: 100, sessions: 105, threshold: 10 }), false)
  assert.equal(auto.shouldRun({ lastSessions: 100, sessions: 112, threshold: 10 }), true)
  assert.equal(auto.shouldRun({ lastSessions: 0, sessions: 0, threshold: 10 }), false, '一个会话都没有时不该跑')
})

check('autoCycle：先扫再处理，扫出来的建议能进这一轮', () => {
  const calls = []
  const r = auto.autoCycle({
    io: {
      scan: () => {
        calls.push('scan')
        return { ok: true, added: 1 }
      },
      pendingItems: () => {
        calls.push('items')
        return [dream('merge', { id: 'm1' })]
      },
      acceptItem: () => {
        calls.push('accept')
        return { ok: true }
      },
    },
    runId: 'cycle-1',
  })
  assert.deepEqual(calls, ['scan', 'items', 'accept'])
  assert.equal(r.handled, 1)
  assert.equal(r.scanned, 1)
})

check('autoCycle：扫不出来也照常处理已有待办，并把原因带出来', () => {
  const r = auto.autoCycle({
    io: {
      scan: () => ({ ok: false, error: '没有可检测的记忆' }),
      pendingItems: () => [dream('merge', { id: 'm2' })],
      acceptItem: () => ({ ok: true }),
    },
    runId: 'cycle-2',
  })
  assert.equal(r.handled, 1)
  assert.ok(/没有/.test(r.scanError))
})

console.log(`\n${pass} 项通过`)
process.exit(process.exitCode ?? 0)
