/**
 * 两档模式的端到端断言：不用 mock io，直接写真实存储文件，再打真实函数。
 *
 * 为什么不用注入 io：上一轮 tests/auto.mjs 手造了 `pendingItems: () => [...]` 的 io，
 * 把「真实入口恒返回空」这条断链整个绕过去了，测试全绿而自动档一条都不跑。
 * 这里的每个用例都走 pending.js / auto.js / dream.js / undo.js 的生产路径。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-twomode-'))
process.env.DSH_MEMORY_DIR = dir
process.env.DSH_SELFNOTE_DIR = join(dir, 'selfnote')
process.env.DSH_SELFNOTE_NO_OPEN = '1'
mkdirSync(join(dir, 'selfnote'), { recursive: true })

const { readFacts, bumpRepeatedCandidate } = await import('../lib/memory.js')
const { readDreams, detectConflicts } = await import('../lib/dream.js')
const { pendingItems, acceptItem } = await import('../lib/pending.js')
const { autoDecide, autoCycle, shouldRun } = await import('../lib/auto.js')
const { revertRun, readUndo } = await import('../lib/undo.js')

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

const writeJsonl = (path, rows) => {
  writeFileSync(path, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''), 'utf8')
}
const seedFacts = (rows) => writeJsonl(join(dir, 'facts.jsonl'), rows)
const seedDreams = (rows) => writeJsonl(join(dir, 'selfnote', 'dreams.jsonl'), rows)
const resetUndo = () => writeFileSync(join(dir, 'undo.jsonl'), '', 'utf8')

const factOf = (id) => readFacts().find((r) => r.id === id)
const dreamOf = (id) => readDreams().find((r) => r.dream_id === id)

const daysAgo = (n) => {
  const d = new Date(Date.now() - n * 24 * 3600 * 1000)
  return d.toISOString().slice(0, 10)
}
const stampAgo = (n) => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString()

console.log('1. 待确认区不再恒空（C1 / H5）')

check('不注入 io 时 fact 候选能列出来，并带够自动裁决要用的计数', () => {
  seedDreams([])
  seedFacts([
    { id: 'f-new', text: '这个项目用 ESM', status: 'candidate', created: daysAgo(1), hitCount: 3, seenSessions: ['s1', 's2'] },
    { id: 'f-old', text: '这个项目用 CommonJS', status: 'approved', created: daysAgo(300) },
  ])
  const items = pendingItems()
  assert.ok(Array.isArray(items), 'pendingItems 返回的就是数组，不是 {items}')
  const hit = items.find((x) => x.id === 'f-new')
  assert.ok(hit, '候选事实必须出现在待确认区')
  assert.equal(hit.hitCount, 3, 'hitCount 不透传，自动档永远判 single-occurrence')
  assert.deepEqual(hit.seenSessions, ['s1', 's2'], 'seenSessions 同样必须透传')
  assert.equal(autoDecide(hit).action, 'accept', '反复出现的候选，规则本身就该判采纳')
})

console.log('2. 自动档真能干活（C1）')

check('autoCycle 不注入 io 也能处理掉一条反复出现的候选', () => {
  seedDreams([])
  seedFacts([
    { id: 'f-rep', text: '他偏好先看结论', status: 'candidate', created: daysAgo(1), hitCount: 2, seenSessions: ['s1', 's2'] },
  ])
  resetUndo()
  const cycle = autoCycle({ runId: 'cycle-red', now: Date.now() })
  assert.equal(cycle.ok, true, '这一轮不该报错：' + JSON.stringify(cycle))
  assert.ok(cycle.handled > 0, '有可处理条目却 handled=0，就是恒空转')
  assert.equal(factOf('f-rep').status, 'approved', '采纳要落到真实存储')
})

console.log('3. 过期且冲突 → 只留新的（C3）')

check('oldExpired 的冲突：旧的退役、新的转正、结论标 accepted', () => {
  seedFacts([
    { id: 'f-cm', text: '这个项目用 TypeScript', status: 'approved', created: daysAgo(400) },
    { id: 'f-cm-new', text: '这个项目不用 TypeScript', status: 'candidate', created: daysAgo(1) },
  ])
  seedDreams([
    {
      dream_id: 'd-cm',
      action: 'conflict',
      status: 'pending',
      target: { kind: 'fact', id: 'f-cm', key: 'stack.lang' },
      old: '这个项目用 TypeScript',
      new: '这个项目不用 TypeScript',
      oldExpired: true,
      newKey: 'stack.lang',
      reason: '同 key 对立',
      created: daysAgo(1),
    },
  ])
  resetUndo()
  const r = acceptItem(pendingItems().find((x) => x.id === 'd-cm'))
  assert.equal(r.ok, true, '返回体必须有 ok：' + JSON.stringify(r))
  assert.equal(r.applied, 1)
  assert.equal(factOf('f-cm').status, 'retired', '过期的旧说法要真退役')
  assert.equal(factOf('f-cm-new').status, 'approved', '新说法要真转正')
  assert.equal(dreamOf('d-cm').status, 'accepted', '结论要落盘，不能每次重复问')
})

check('没过期的冲突一个字节都不许动', () => {
  seedFacts([
    { id: 'f-live', text: '这个项目用 TypeScript', status: 'approved', created: daysAgo(3) },
    { id: 'f-live-new', text: '这个项目不用 TypeScript', status: 'candidate', created: daysAgo(1) },
  ])
  seedDreams([
    {
      dream_id: 'd-live',
      action: 'conflict',
      status: 'pending',
      target: { kind: 'fact', id: 'f-live', key: 'stack.lang' },
      old: '这个项目用 TypeScript',
      new: '这个项目不用 TypeScript',
      oldExpired: false,
      newKey: 'stack.lang',
      reason: '同 key 对立',
      created: daysAgo(1),
    },
  ])
  resetUndo()
  const before = JSON.stringify(readFacts())
  const items = pendingItems()
  assert.equal(items.find((x) => x.id === 'd-live').oldExpired, false)
  assert.equal(autoDecide(items.find((x) => x.id === 'd-live')).action, 'skip', '两边都站得住时不许替人决定')
  const cycle = autoCycle({ runId: 'cycle-live', now: Date.now() })
  assert.equal(cycle.handled, 0)
  assert.equal(JSON.stringify(readFacts()), before, '跳过的条目不许产生任何写入')
})

console.log('4. 回滚撤回的是记忆，不是待办条目（C2）')

check('撤销一轮自动裁决，被退役的旧事实要回来', () => {
  seedFacts([
    { id: 'f-rb', text: '这个项目用 TypeScript', status: 'approved', created: daysAgo(400) },
    { id: 'f-rb-new', text: '这个项目不用 TypeScript', status: 'candidate', created: daysAgo(1) },
  ])
  seedDreams([
    {
      dream_id: 'd-rb',
      action: 'conflict',
      status: 'pending',
      target: { kind: 'fact', id: 'f-rb', key: 'stack.lang' },
      old: '这个项目用 TypeScript',
      new: '这个项目不用 TypeScript',
      oldExpired: true,
      newKey: 'stack.lang',
      reason: '同 key 对立',
      created: daysAgo(1),
    },
  ])
  resetUndo()
  const cycle = autoCycle({ runId: 'cycle-rb', now: Date.now() })
  assert.ok(cycle.handled > 0)
  assert.equal(factOf('f-rb').status, 'retired')
  const rows = readUndo({ runId: 'cycle-rb' })
  assert.ok(rows.length > 0, '自动档每一步都要进账本')
  const r = revertRun({ runId: 'cycle-rb' })
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.equal(r.failed, 0, '回滚不许有静默失败：' + JSON.stringify(r.errors))
  assert.equal(factOf('f-rb').status, 'approved', '账本记的 before 必须是记忆改前的样子')
  assert.notEqual(factOf('f-rb-new').status, 'approved', '新条的转正也要一起撤掉')
})

console.log('5. 失败要露头（H2 / M6）')

check('note 目标的自动退役不许假装成功', () => {
  seedFacts([])
  seedDreams([
    {
      dream_id: 'd-note',
      action: 'retire',
      status: 'pending',
      target: { kind: 'note', key: 'style.length' },
      old: '回答不限长度',
      reason: '过期',
      created: daysAgo(1),
    },
  ])
  resetUndo()
  const r = acceptItem(pendingItems().find((x) => x.id === 'd-note'))
  assert.equal(r.ok, false, '做不到就要说做不到，不能返回成功让人以为改了')
  assert.equal(r.failed, 1)
})

console.log('6. 长期有效的老记忆不算过期（H1）')

check('半年前写的稳定偏好，不因「老」被判成过期', () => {
  const out = detectConflicts({
    notes: [
      { key: 'deploy.tool', text: '部署用 pm2', tier: 'stable', date: daysAgo(200) },
      { key: 'deploy.tool', text: '部署不用 pm2', tier: 'stable', date: daysAgo(1) },
    ],
    facts: [],
    now: Date.now(),
  })
  const conflict = out.find((x) => x.action === 'conflict')
  assert.ok(conflict, '冲突本身还是要报')
  assert.equal(conflict.oldExpired, false, '只凭日期判过期，会把所有长期记忆都判死')
})

console.log('7. 退役的记忆不许被「重复」复活（H4）')

check('已退役的事实再被提一次，不自动转正', () => {
  seedFacts([
    { id: 'f-ret', text: '这个项目用 TypeScript', status: 'retired', created: daysAgo(30), retiredAt: stampAgo(20), hitCount: 3, seenSessions: ['s1', 's2'] },
  ])
  const r = bumpRepeatedCandidate({ text: '这个项目用 TypeScript', sessionId: 's9' })
  assert.equal(r.promoted, false, '用户主动退役的东西，AI 不能单方面恢复')
  assert.notEqual(factOf('f-ret').status, 'approved')
})

console.log('8. 自动档的触发条件真的被消费（H6）')

check('shouldRun 按会话数决定跑不跑，且默认阈值有配置来源', () => {
  assert.equal(shouldRun({ lastSessions: 0, sessions: 5, threshold: 10 }), false)
  assert.equal(shouldRun({ lastSessions: 0, sessions: 12, threshold: 10 }), true)
  assert.equal(shouldRun({ lastSessions: 9, sessions: 12, threshold: 10 }), false, '距上次只多了 3 个会话，还不够一轮')
  assert.equal(shouldRun({ lastSessions: 2, sessions: 12, threshold: 10 }), true, '距上次多了 10 个，该跑了')
  assert.equal(shouldRun({ lastSessions: 11, sessions: 12, threshold: 10 }), false)
})

console.log('9. 默认档是自动档（T25）')

{
  const { currentConfig } = await import('../lib/index.js')
  check('没有磁盘配置时默认 memoryMode=auto', () => {
    assert.equal(currentConfig({}).memoryMode, 'auto', '新装用户默认就该是自动档')
  })
}

console.log(`\n两档模式 ${pass} 项通过`)
process.exit(process.exitCode ?? 0)
