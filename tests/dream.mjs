/**
 * Dreaming Lite：纠错报告的审核存储（dreams.jsonl）。
 * 跑法：node tests/dream.mjs
 *
 * 这里测的不是「函数能返回」，而是几条会咬人的契约：
 *   1. dream_id 稳定且是 12 位 hex —— 重扫同一条建议不该翻倍
 *   2. 坏行隔离 —— 一行坏 JSON 不拖垮整个池子，也不许被写回时无声抹掉
 *   3. 审核门槛 —— 标过 accepted/rejected 的不再进 report
 *   4. 上限 200 —— 满了丢最旧，留最新
 */

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-dream-'))
process.env.DSH_SELFNOTE_DIR = dir
process.env.DSH_MEMORY_DIR = join(dir, 'memory')
mkdirSync(join(dir, 'memory'), { recursive: true })

const dream = await import('../lib/dream.js')
const { contentId } = await import('../lib/explain.js')
const memory = await import('../lib/memory.js')

const base = (over = {}) => ({
  target: { kind: 'fact', id: 'f1' },
  action: 'downgrade',
  old: '旧',
  new: '',
  evidence: { sessionId: 's1', index: 1, quote: '证据原话' },
  confidence: 0.8,
  reason: '测试',
  hint: '',
  ...over,
})

/* ---------------- 1. dream_id 稳定 ---------------- */

const id1 = dream.dreamId({ action: 'downgrade', target: { kind: 'fact', id: 'f1' }, sessionId: 's1', index: 1 })
const id2 = dream.dreamId({ action: 'downgrade', target: { kind: 'fact', id: 'f1' }, sessionId: 's1', index: 1 })
const id3 = dream.dreamId({ action: 'downgrade', target: { kind: 'fact', id: 'f1' }, sessionId: 's1', index: 2 })
assert.match(id1, /^[0-9a-f]{12}$/, 'dream_id 应是 12 位 hex')
assert.equal(id1, id2, '同输入 dream_id 必须稳定')
assert.notEqual(id1, id3, '不同 index 的 dream_id 必须不同')
console.log('1. dream_id 是 12 位 hex、同输入稳定、不同 index 不同')

/* ---------------- 2. append 按 id 去重 ---------------- */

assert.equal(dream.appendDreams([base({ target: { kind: 'fact', id: 'f1' } }), base({ target: { kind: 'fact', id: 'f2' } })]), 2)
assert.equal(dream.readDreams().length, 2)
assert.equal(dream.appendDreams([base({ target: { kind: 'fact', id: 'f1' } })]), 0, '同 id 重扫不重复')
assert.equal(dream.readDreams().length, 2)
console.log('2. append 按 id 去重')

/* ---------------- 3. 坏行隔离 ---------------- */

const keepRow = dream.dreamId({ action: 'downgrade', target: { kind: 'fact', id: 'keep' }, sessionId: 's1', index: 1 })
writeFileSync(dream.DREAMS_PATH, 'not json\n' + JSON.stringify(base({ dream_id: keepRow, target: { kind: 'fact', id: 'keep' } })) + '\n')
assert.equal(dream.readDreams().length, 1, '坏行跳过，好行留下')
dream.appendDreams([base({ target: { kind: 'fact', id: 'f3' } })]) // 触发写回 → flush bad
assert.equal(dream.readDreams().length, 2)
const badFiles = readdirSync(dir).filter((f) => f.startsWith('dreams.bad-'))
assert.equal(badFiles.length, 1, '坏行要隔离到 bad 文件，不许无声抹掉')
console.log('3. 坏行隔离到 dreams.bad-*.jsonl')

/* ---------------- 4. 审核门槛：status 过滤 ---------------- */

dream.writeDreams([]) // 清空前面留下的 keep/f3
dream.appendDreams([base({ target: { kind: 'fact', id: 'a' } }), base({ target: { kind: 'fact', id: 'b' } })])
const before = dream.readDreams()
const idA = before.find((r) => r.target.id === 'a').dream_id
assert.equal(dream.setDreamStatus([idA], 'accepted'), 1)
const pending = dream.listDreams({ status: 'pending' })
assert.equal(pending.items.length, 1, '标过 accepted 的不再进 pending')
assert.equal(pending.items[0].target.id, 'b')
assert.equal(pending.total, 2, 'total 仍算全部（审计用）')
console.log('4. setDreamStatus 后该项退出 report，total 保留')

/* ---------------- 5. 上限 200，丢最旧 ---------------- */

const many = Array.from({ length: 205 }, (_, i) => base({ created: new Date(Date.now() + i).toISOString(), target: { kind: 'fact', id: 'm' + i } }))
dream.writeDreams([])
assert.equal(dream.appendDreams(many), 205)
const all = dream.readDreams()
assert.equal(all.length, 200, '超过 200 丢最旧')
assert.equal(all[0].target.id, 'm5', '丢的是最旧的 5 条')
assert.equal(all[199].target.id, 'm204', '最新一条必须留下')
console.log('5. 池子上限 200，满了丢最旧留最新')

/* ================= 检测节：五类机械检测 ================= */

const DAY = 86400000
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10)

/* ---------------- 6. 引用失效：只降级不删 ---------------- */

const staleFacts = [
  { id: 'f-stale', text: '某事实', status: 'approved', citation: { sessionId: 'gone', index: 1 } },
  { id: 'f-ok', text: '另一事实', status: 'approved', citation: { sessionId: 'alive', index: 2 } },
  // P1：会话还在，但引文（quote）已被改过 —— 必须也算失效
  { id: 'f-quote-stale', text: '引文被改', status: 'approved', citation: { sessionId: 'alive', index: 3, quote: '原话A' } },
]
const fakeCheck = (c) => {
  if (c.sessionId !== 'alive') return { ok: false, error: '找不到会话' }
  if (c.quote && c.quote !== '原话B') return { ok: false, error: '原话或引文已变更' }
  return { ok: true }
}
const stale = dream.detectStaleCitations({ facts: staleFacts, sessions: [], checkCitation: fakeCheck })
assert.equal(stale.length, 2, '会话找不到 + 引文改过，两条都进报告')
const staleBySession = stale.find((r) => r.target.id === 'f-stale')
const staleByQuote = stale.find((r) => r.target.id === 'f-quote-stale')
assert.equal(staleBySession?.action, 'downgrade', '引用失效只降级，不删除')
assert.match(staleBySession?.reason ?? '', /证据/, '理由要说清是证据问题')
assert.ok(staleByQuote, 'P1：会话命中但引文改过，必须报失效')
assert.equal(staleByQuote.evidence.quote, '原话A', 'P1：evidence 必须带 quote')
assert.match(staleByQuote.reason, /引文|原话/, 'P1：理由要点明是引文问题')
console.log('6. 引用失效 → downgrade；P1 引文改过也降级')

/* ---------------- 7. 过期：approved + 超 180 天 + 时效词，不看 heat ---------------- */

const expiredFacts = [
  { id: 'f-exp', text: '目前我们用旧方案', status: 'approved', created: iso(200) },
  { id: 'f-timeless', text: '他偏好先看结论', status: 'approved', created: iso(200) },
  { id: 'f-retired', text: '目前的东西', status: 'retired', created: iso(200) },
  { id: 'f-recent', text: '目前的方案', status: 'approved', created: iso(1) },
]
const exp = dream.detectExpired({ facts: expiredFacts, now: Date.now() })
assert.equal(exp.length, 1, '只有 approved + 过期 + 时效词才建议退休')
assert.equal(exp[0].action, 'retire')
assert.equal(exp[0].target.id, 'f-exp')
console.log('7. 过期 → 只有 approved+超期+时效词才 retire，heat/无时效词不算')

/* ---------------- 8. 重复：NFKC + 空白折叠，notes 同 key ---------------- */

const dupNotes = [
  { key: 'style.length', text: '先看结论', tier: 'stable' },
  { key: 'style.length', text: '先 看 结论', tier: 'stable' },
  { key: 'other', text: '别的东西', tier: 'stable' },
]
const dupFacts = [
  { id: 'f1', text: '他住在北京', status: 'approved' },
  { id: 'f2', text: '他住在北京', status: 'approved' },
]
const dups = dream.detectDuplicates({ notes: dupNotes, facts: dupFacts })
assert.ok(dups.some((d) => d.target.kind === 'note' && d.action === 'confirm' && d.target.key === 'style.length'), '同 key 的 note 重复 → confirm（只提示，merge 给不出保留文本会必然失败）')
assert.ok(dups.some((d) => d.target.kind === 'fact' && d.action === 'merge'), '同正文的 fact → merge')
console.log('8. 重复 → note 同 key 只提示，fact 同正文归一化后 merge')

/* ---------------- 9. 对立：同 key + 整词否定才报，两边都留 ---------------- */

const conflictNotes = [
  { key: 'tool', text: '用 vim', tier: 'stable' },
  { key: 'tool', text: '不用 vim', tier: 'stable' },
  { key: 'greet', text: '我不是来说这个的', tier: 'stable' },
  { key: 'greet', text: '你好', tier: 'stable' },
]
const conflicts = dream.detectConflicts({ notes: conflictNotes })
assert.equal(conflicts.length, 1, '只有同 key + 整词对立才报；"我不是来说这个的"不报')
assert.equal(conflicts[0].action, 'conflict')
assert.ok(conflicts[0].conflictWith, '要带 conflictWith 指向另一条，不猜对错')
console.log('9. 对立 → 同 key 整词否定才报，带 conflictWith 两边都留')

/* ---------------- 10. 会话级残留：90 天无活动才提示 ---------------- */

const tok = contentId('s1')
const residueNotes = [
  { text: '会话级记忆', session: tok, tier: 'stable', date: '' },
  { text: '长期记忆', session: '', tier: 'stable', date: '' },
]
const residue = dream.detectSessionResidue({
  notes: residueNotes,
  sessions: [{ id: 's1', mtime: Date.now() - 100 * DAY }],
  now: Date.now(),
  inactivityDays: 90,
})
assert.equal(residue.length, 1, '只有会话级且 90 天无活动的才提示')
assert.equal(residue[0].action, 'confirm')
assert.equal(dream.detectSessionResidue({
  notes: residueNotes,
  sessions: [{ id: 's1', mtime: Date.now() - 30 * DAY }],
  now: Date.now(),
  inactivityDays: 90,
}).length, 0, '30 天内有活动不提示')
console.log('10. 会话级残留 → 90 天无活动才 confirm 提示')

/* ---------------- 11. secrets 脱敏：只按名字指代 ---------------- */

assert.match(dream.redactSecrets('token=abc123'), /<redacted>/, '密钥值要替换掉')
assert.doesNotMatch(dream.redactSecrets('token=abc123'), /abc123/, '原文密钥不许留在报告里')
assert.equal(dream.redactSecrets('普通文本'), '普通文本', '普通文本不动')
console.log('11. secrets 脱敏：值 → <redacted>，普通文本不动')

/* ---------------- 12. scan 编排：五类汇总 + 补 id/时间/status + 落盘 ---------------- */

dream.writeDreams([]) // 清空前面的池子，scan 从这里干净起步
const scanFacts = [
  { id: 'f-s', text: '目前旧方案', status: 'approved', created: iso(200), citation: { sessionId: 'gone', index: 1 } },
  { id: 'f-d1', text: '同一事实', status: 'approved' },
  { id: 'f-d2', text: '同一事实', status: 'approved' },
]
const scanNotes = [
  { key: 'tool', text: '用 vim', tier: 'stable' },
  { key: 'tool', text: '不用 vim', tier: 'stable' },
]
const scanResult = dream.scan({
  sessionCount: 5,
  now: Date.now(),
  io: {
    readNotes: () => scanNotes,
    readFacts: () => scanFacts,
    listSessions: () => [],
    readSession: () => ({ records: [] }),
    checkCitation: (c) => ({ ok: c.sessionId === 'alive', error: c.sessionId === 'alive' ? '' : '找不到' }),
  },
})
assert.ok(scanResult.added >= 3, '五类检测汇总后至少落盘 3 条（失效/过期/重复/对立）')
assert.ok(scanResult.summary.stale >= 1 && scanResult.summary.duplicate >= 1 && scanResult.summary.conflict >= 1, 'summary 分类计数要齐')
const stored = dream.readDreams()
assert.equal(stored.length, scanResult.added)
for (const row of stored) {
  assert.match(row.dream_id, /^[0-9a-f]{12}$/, 'scan 产出必须带 dream_id')
  assert.notEqual(row.created, '', 'scan 产出必须带 created')
  assert.equal(row.status, 'pending', 'scan 产出必须是 pending，等人审')
}
console.log('12. scan 编排：五类汇总 + 补 id/时间/pending + 落盘')

/* ================= apply 节：人审后逐条落盘 ================= */

/* ---------------- 13. 未指定 id：绝不落盘 ---------------- */

dream.writeDreams([])
dream.appendDreams([base({ action: 'downgrade', target: { kind: 'fact', id: 'fa' } })])
const spy0 = []
const noop = {
  setFactStatus: (...a) => spy0.push(['status', ...a]),
  setFactText: (...a) => spy0.push(['text', ...a]),
  stageFact: (...a) => spy0.push(['stage', ...a]),
  updateNote: (...a) => spy0.push(['update', ...a]),
  appendNote: (...a) => spy0.push(['append', ...a]),
  readNotes: () => [],
  writeNotes: () => {},
}
const r0 = dream.applyDreams({ ids: [], apply: noop })
assert.equal(r0.applied, 0)
assert.equal(spy0.length, 0, 'ids 为空时一个回调都不许调用')
assert.equal(dream.readDreams()[0].status, 'pending', '未落盘的仍是 pending')
console.log('13. 未指定 id → 零回调、零落盘')

/* ---------------- 14. 逐 action 映射 ---------------- */

dream.writeDreams([])
const rows = [
  base({ action: 'downgrade', target: { kind: 'fact', id: 'f-down' }, old: 'x' }),
  base({ action: 'retire', target: { kind: 'fact', id: 'f-ret' }, old: 'x' }),
  base({ action: 'correct', target: { kind: 'fact', id: 'f-cor' }, new: '订正后' }),
  base({ action: 'add', target: { kind: 'fact', id: '' }, new: '新增事实' }),
  base({ action: 'merge', target: { kind: 'fact', id: 'f-merge' }, new: 'f-keep', supersededBy: 'f-keep' }),
  base({ action: 'conflict', target: { kind: 'fact', id: 'f-conf' }, conflictWith: '另一条' }),
  base({ action: 'confirm', target: { kind: 'note', key: 'k-confirm' }, old: '仅提示' }),
]
dream.appendDreams(rows)
const applyRows = dream.readDreams()
const spy = []
const fake = {
  setFactStatus: (id, status, meta) => spy.push(['status', id, status, meta]),
  setFactText: (id, text, meta) => spy.push(['text', id, text, meta]),
  stageFact: (input) => spy.push(['stage', input, String(input?.text ?? '')]),
  updateNote: (i, text, limits, meta) => spy.push(['update', i, text, limits, meta]),
  appendNote: (text, limits, meta) => spy.push(['append', text, limits, meta]),
  readNotes: () => [{ key: 'kn', text: '旧', session: 'abc123def456' }],
  writeNotes: (list) => spy.push(['writeNotes', list]),
}
const r1 = dream.applyDreams({ ids: applyRows.map((r) => r.dream_id), apply: fake })
assert.equal(r1.applied, applyRows.length, '所有 id 都应成功落盘')
assert.ok(spy.some((c) => c[0] === 'status' && c[1] === 'f-down' && c[2] === 'candidate'), 'downgrade → candidate')
assert.ok(spy.some((c) => c[0] === 'status' && c[1] === 'f-ret' && c[2] === 'retired'), 'retire → retired')
assert.ok(spy.some((c) => c[0] === 'text' && c[1] === 'f-cor' && c[2] === '订正后'), 'correct fact → setFactText')
assert.ok(spy.some((c) => c[0] === 'stage' && c[2] === '新增事实'), 'add → stageFact')
assert.ok(spy.some((c) => c[0] === 'status' && c[1] === 'f-merge' && c[2] === 'retired'), 'merge → 被并条目 retired')
assert.ok(!spy.some((c) => c[0] === 'status' && c[1] === 'f-conf'), 'conflict → 不改状态')
assert.ok(!spy.some((c) => c[0] === 'stage' && c[2] === '仅提示'), 'confirm → 不落盘')
console.log('14. 逐 action 映射：downgrade/retire/correct/add/merge/conflict/confirm')

/* ---------------- 15. note correct 不丢 @session（别让功能相互冲突） ---------------- */

dream.writeDreams([])
dream.appendDreams([base({ action: 'correct', target: { kind: 'note', key: 'kn' }, new: '改后文本' })])
const noteRow = dream.readDreams()[0]
const spy2 = []
const fake2 = {
  setFactStatus: (...a) => spy2.push(['status', ...a]),
  setFactText: (...a) => spy2.push(['text', ...a]),
  stageFact: (...a) => spy2.push(['stage', ...a]),
  updateNote: (i, text, limits, meta) => spy2.push(['update', i, text, limits, meta]),
  appendNote: (...a) => spy2.push(['append', ...a]),
  readNotes: () => [{ key: 'kn', text: '旧', session: 'abc123def456' }],
  writeNotes: (list) => spy2.push(['writeNotes', list]),
}
dream.applyDreams({ ids: [noteRow.dream_id], apply: fake2 })
const upd = spy2.find((c) => c[0] === 'update')
assert.ok(upd, 'note correct 走 updateNote')
assert.equal(upd[1], 0, '下标从 readNotes 找 key 得到')
assert.equal(upd[2], '改后文本')
assert.ok(!upd[3] || (!('key' in upd[3]) && !('session' in upd[3])), 'meta 绝不传 key/session，否则抹掉 @session 标记')
console.log('15. note correct 走 updateNote 且 meta 不传 key/session（@session 不丢）')

/* ---------------- 16. 成功后标 accepted，未知 id 进 failed ---------------- */

const after = dream.readDreams().filter((r) => r.status === 'accepted')
assert.ok(after.length >= 1, '落盘成功的 dream 标 accepted')
const rUnknown = dream.applyDreams({ ids: ['deadbeef1234'], apply: fake2 })
assert.equal(rUnknown.applied, 0)
assert.equal(rUnknown.failed, 1, '未知 id 进 failed，不静默吞掉')
console.log('16. 成功标 accepted，未知 id 进 failed')

/* ---------------- 17. 写函数返回 {ok:false} 必须记 failed，不许静默标 accepted（审查 H2） ---------------- */

dream.writeDreams([])
dream.appendDreams([base({
  dream_id: 'ccccccccccc1',
  action: 'correct', target: { kind: 'fact', id: 'f-gone' }, new: '订正后',
})])
const goneRow = dream.readDreams()[0]
const failApis = {
  setFactStatus: () => ({ ok: false, error: '找不到事实' }),
  setFactText: () => ({ ok: false, error: '没有这条记忆（可能刚被改过）' }),
  stageFact: () => ({ ok: false, error: '缺少 citation' }),
  readNotes: () => [],
  updateNote: () => ({ ok: false, error: '没有这一条' }),
}
const rFail = dream.applyDreams({ ids: [goneRow.dream_id], apply: failApis })
assert.equal(rFail.applied, 0, '写函数 {ok:false} 不许算成功')
assert.equal(rFail.failed, 1, '写函数 {ok:false} 必须进 failed')
assert.ok(String(rFail.errors[0]?.error ?? '').includes('没有这条记忆'), 'error 要写清真实原因')
assert.equal(dream.readDreams()[0].status, 'pending', '失败不标 accepted')
console.log('17. 写函数 {ok:false} → failed 且保持 pending（不静默吞）')

/* ---------------- 18. add 必须带 citation，并检查 stageFact 返回（审查 H1） ---------------- */

dream.writeDreams([])
dream.appendDreams([base({
  dream_id: 'ccccccccccc2',
  action: 'add', target: { kind: 'fact', id: '' }, new: '新增规则',
  evidence: { sessionId: 's-add', index: 7, quote: '' },
})])
const addRow = dream.readDreams()[0]
let stagedInput = null
const rAdd = dream.applyDreams({
  ids: [addRow.dream_id],
  apply: { stageFact: (input) => { stagedInput = input; return { ok: true, fact: { id: 'f-new' } } } },
})
assert.equal(rAdd.applied, 1)
assert.ok(stagedInput, 'add 调 stageFact')
assert.equal(stagedInput.citation?.sessionId, 's-add', 'add 从 evidence 构造 citation（否则 stageFact 必失败）')
assert.equal(stagedInput.citation?.index, 7)

dream.writeDreams([])
dream.appendDreams([base({
  dream_id: 'ccccccccccc3',
  action: 'add', target: { kind: 'fact', id: '' }, new: '另一条',
  evidence: { sessionId: 's-add', index: 8, quote: '' },
})])
const addRow2 = dream.readDreams()[0]
const rAddFail = dream.applyDreams({
  ids: [addRow2.dream_id],
  apply: { stageFact: () => ({ ok: false, error: '这条已经记过了' }) },
})
assert.equal(rAddFail.failed, 1, 'stageFact {ok:false} 也要进 failed')
assert.equal(dream.readDreams()[0].status, 'pending')
console.log('18. add 从 evidence 构造 citation，stageFact 失败进 failed')

/* ---------------- 19. merge 完整映射 + note merge 不空操作（审查 H3） ---------------- */

dream.writeDreams([])
dream.appendDreams([
  base({ dream_id: 'ccccccccccc4', action: 'merge', target: { kind: 'fact', id: 'f-dup' }, new: 'f-keep', old: '重复文本' }),
  base({ dream_id: 'ccccccccccc5', action: 'merge', target: { kind: 'note', key: 'k-dup' }, old: '重复笔记' }),
])
const mergeRows = dream.readDreams()
const spy19 = []
const rMerge = dream.applyDreams({
  ids: mergeRows.map((r) => r.dream_id),
  apply: {
    setFactStatus: (...a) => { spy19.push(['status', ...a]); return { ok: true } },
    setFactText: (...a) => { spy19.push(['text', ...a]); return { ok: true } },
    readNotes: () => [{ key: 'k-dup', text: '重复笔记' }, { key: 'k-dup', text: '重复笔记2' }],
    updateNote: (...a) => { spy19.push(['update', ...a]); return { ok: true } },
  },
})
const retired = spy19.find((c) => c[0] === 'status' && c[1] === 'f-dup')
assert.ok(retired, '被并条目 retire')
assert.equal(retired[2], 'retired')
assert.equal(retired[3]?.supersededBy, 'f-keep', 'supersededBy 从 new 派生，scan 没显式写也不能丢')
assert.equal(rMerge.failed, 1, 'note 类 merge 无明确保留文本 → failed，禁止空操作计入 applied')
console.log('19. merge：supersededBy 从 new 派生 + note merge 不空操作')

/* ---------------- 19b. supersededBy 必须真实落盘到 facts.jsonl（复审 MEDIUM：spy 假绿） ---------------- */

memory.writeFacts([
  { id: 'f-dup', text: '重复文本', status: 'approved', created: '2026-11-30', kind: 'fact', channel: 'rel' },
  { id: 'f-keep', text: '重复文本', status: 'approved', created: '2026-11-30', kind: 'fact', channel: 'rel' },
])
dream.writeDreams([])
dream.appendDreams([base({
  dream_id: 'ccccccccccd1', action: 'merge', target: { kind: 'fact', id: 'f-dup' }, new: 'f-keep', old: '重复文本',
})])
const mergeRealId = dream.readDreams()[0].dream_id
const rMergeReal = dream.applyDreams({ ids: [mergeRealId], apply: { setFactStatus: memory.setFactStatus } })
assert.equal(rMergeReal.applied, 1, '真实 setFactStatus 下 merge 应成功')
const dupAfter = memory.readFacts().find((f) => f.id === 'f-dup')
assert.equal(dupAfter?.status, 'retired', '被并条目 retired')
assert.equal(dupAfter?.supersededBy, 'f-keep', 'supersededBy 必须真实写进 facts.jsonl，不能只出现在 spy 参数里')
console.log('19b. merge supersededBy 真实落盘到 facts.jsonl')

/* ---------------- 20. secrets 脱敏覆盖 conflictWith / hint（审查 M1） ---------------- */

dream.writeDreams([])
dream.scan({
  now: Date.now(),
  io: {
    readNotes: () => [
      { key: 'k', text: '用 vim token=leakme999' },
      { key: 'k', text: '不用 vim token=hunter222' },
    ],
    readFacts: () => [], listSessions: () => [], checkCitation: () => ({ ok: false }),
  },
})
const conflictRow = dream.readDreams().find((r) => r.action === 'conflict')
assert.ok(conflictRow, '对立检测产出 conflict')
assert.ok(!JSON.stringify(conflictRow).includes('leakme999'), 'conflictWith/hint 里的密钥值也要脱敏')
console.log('20. conflictWith / hint 也做 secrets 脱敏')

/* ---------------- 21. listDreams limit=0 返回空页（审查 L1） ---------------- */

dream.writeDreams([base({ dream_id: 'ccccccccccc6' })])
assert.equal(dream.listDreams({ limit: 0 }).items.length, 0, 'limit=0 返回空页')
console.log('21. listDreams limit=0 → 空页')

/* ---------- 22–24：空转必须报错 + 检测面扩到 notes ---------- */

const emptyScan = dream.scan({ io: { readNotes: () => [], readFacts: () => [], listSessions: () => [] } })
assert.equal(emptyScan.ok, false, '没有任何可检测记忆时应报错，而不是静默返回 added:0')
assert.match(String(emptyScan.error ?? ''), /没有可检测/, `错误文案要说清原因，实际：${emptyScan.error}`)
assert.equal(emptyScan.added, 0)
console.log('22. scan 在 notes/facts 全空时明确报错（区分「没输入」与「没问题」）')

dream.writeDreams([])
const notesOnly = dream.scan({
  io: {
    readNotes: () => [{ date: '2026-12-01', text: '只有一条笔记', tier: 'stable', pin: false, key: '', session: '' }],
    readFacts: () => [],
    listSessions: () => [],
  },
})
assert.equal(notesOnly.ok, true, '有 notes 就该正常跑，哪怕扫不出问题')
assert.equal(typeof notesOnly.skipped, 'object', 'summary 要带每类的输入前提标注')
assert.equal(notesOnly.skipped.conflict, 'no-input', '没有带 key 的笔记时，冲突检测应标 no-input')
console.log('23. 有输入但无问题时 ok:true 且 summary 标注 no-input')

const oldNotes = dream.detectExpired({
  facts: [],
  notes: [{ date: '2026-01-01', text: '现在是草稿阶段，暂时先这样', tier: 'stable', pin: false, key: 'stage.now', session: '' }],
  now: Date.parse('2026-12-01T00:00:00Z'),
  noteTtlDays: 14,
})
assert.equal(oldNotes.length, 1, '稳定型带时效词且远超保质期，应报一条')
assert.equal(oldNotes[0].action, 'retire')
assert.equal(oldNotes[0].target.kind, 'note')
console.log('24. notes 侧过期检测：稳定型 + 时效词 + 超 4 倍保质期')

console.log('\napply 节 10 项通过')
console.log('\n存储 5 + 检测 7 + apply 10 + 空转/notes 3 = 25 项全部通过')

/* ---------------- A 档新增断言：correct/merge 记账 + 出处校验 ---------------- */
// 复用顶部已加载的 dream / memory（绑定顶部临时目录），不切 env、不重复 import。
// 顺序要紧：merge 会整份重写 facts，放最后，避免冲掉前面 correct 用的 f-a1。
const baseA = (over = {}) => ({
  dream_id: over.dream_id || 'aaaaaaaaaaa1',
  action: '', target: {}, old: '', new: '', evidence: { sessionId: '', index: 0, quote: '' },
  confidence: 0, reason: '', hint: '', status: 'pending', created: new Date().toISOString(), ...over,
})
const mkFactA = (id, text) => ({ id, text, status: 'approved', created: '2026-11-01T00:00:00.000Z', updated: '2026-11-01T00:00:00.000Z', history: [] })

memory.writeFacts([mkFactA('f-a1', '原文A1')])
dream.writeDreams([baseA({ action: 'correct', target: { kind: 'fact', id: 'f-a1' }, new: '订正A1' })])
const rA1 = dream.applyDreams({ ids: ['aaaaaaaaaaa1'], apply: { setFactText: memory.setFactText, readFacts: memory.readFacts } })
const chA1 = rA1.changes.find((c) => c.id === 'f-a1')
assert.equal(rA1.applied, 1, 'A1 correct 应成功')
assert.equal(chA1?.beforeText, '原文A1', 'A1 correct 必须带原文快照')
assert.equal(memory.readFacts().find((f) => f.id === 'f-a1')?.text, '订正A1', 'A1 correct 真实改正文')
console.log('A1. correct 产出可回滚 beforeText')

dream.writeDreams([baseA({ dream_id: 'aaaaaaaaaaa3', action: 'correct', target: { kind: 'fact', id: 'f-a1' }, new: '伪造订正', evidence: { sessionId: 'gone-session', index: 3 } })])
const rA3 = dream.applyDreams({ ids: ['aaaaaaaaaaa3'], apply: { setFactText: memory.setFactText, readFacts: memory.readFacts, checkCitation: () => ({ ok: false, error: '会话不存在' }) } })
assert.equal(rA3.failed, 1, 'A3 出处核不回的 correct 必须失败')
assert.match(rA3.errors[0].error, /出处无法核对/, 'A3 报错要说明原因')
assert.equal(memory.readFacts().find((f) => f.id === 'f-a1')?.text, '订正A1', 'A3 拒绝时正文不许被改')
console.log('A3. 失效出处的 correct 被拒')

// A3 审查修复：checkCitation 必须收到 quote/seq，否则伪造 dream 只要 index 命中就能过校验
dream.writeDreams([baseA({ dream_id: 'aaaaaaaaaaa5', action: 'correct', target: { kind: 'fact', id: 'f-a1' }, new: '伪造订正5', evidence: { sessionId: 's1', index: 1, quote: '证据原话' } })])
let seenCitation = null
const rA3q = dream.applyDreams({ ids: ['aaaaaaaaaaa5'], apply: { setFactText: memory.setFactText, readFacts: memory.readFacts, checkCitation: (c) => { seenCitation = c; return { ok: true } } } })
assert.equal(rA3q.applied, 1, 'A3 quote 校验放行时 correct 应成功')
assert.equal(seenCitation?.quote, '证据原话', 'A3 必须把 evidence.quote 转给 checkCitation，否则正文校验形同虚设')
assert.equal(seenCitation?.index, 1, 'A3 必须把 evidence.index 转给 checkCitation')
console.log('A3. checkCitation 收到 quote/index（审查修复 #1）')

dream.writeDreams([baseA({ dream_id: 'aaaaaaaaaaa4', action: 'downgrade', target: { kind: 'fact', id: 'f-a1' }, old: '订正A1', evidence: { sessionId: 'gone-session', index: 3 } })])
const rA3d = dream.applyDreams({ ids: ['aaaaaaaaaaa4'], apply: { setFactStatus: memory.setFactStatus, checkCitation: () => ({ ok: false }) } })
assert.equal(rA3d.applied, 1, 'A3 downgrade 自带失效引用，不能被校验误伤')
console.log('A3. downgrade 不被校验误伤')

memory.writeFacts([mkFactA('f-dup', '重复'), mkFactA('f-keep', '重复')])
dream.writeDreams([baseA({ dream_id: 'aaaaaaaaaaa2', action: 'merge', target: { kind: 'fact', id: 'f-dup' }, new: 'f-keep', supersededBy: 'f-keep', old: '重复' })])
const rA1m = dream.applyDreams({ ids: ['aaaaaaaaaaa2'], apply: { setFactStatus: memory.setFactStatus, readFacts: memory.readFacts } })
assert.equal(rA1m.applied, 1, 'A1 merge 应成功')
assert.equal(rA1m.changes.find((c) => c.id === 'f-dup')?.from, 'approved', 'A1 merge 必须带 before 状态')
console.log('A1. merge 产出可回滚 changes')


/* ---------------- 25. 类型化更正准入：单值放行 / 参数缺失降级 / 语义变化拒绝 ---------------- */

// 25a. 合法单值口头更正：old/new 明确、出处完整、目标唯一 → allowed + value
const goodCorrection = base({
  action: 'correct',
  target: { kind: 'fact', id: 'f-admit-good' },
  old: '旧值', new: '新值',
  evidence: { sessionId: 's-admit', index: 2, quote: '口头更正原话' },
})
const verdictGood = dream.admitDreamCorrection(goodCorrection)
assert.equal(verdictGood.allowed, true, '参数齐全的单值更正应放行')
assert.equal(verdictGood.mode, 'value', '单值更正走 value 模式')
console.log('25a. 单值更正 → allowed, mode=value')

// 25b. 参数缺失：new 为空 → missing-params，批量准入降级为 confirm（只提示）
const missingNew = base({
  action: 'merge',
  target: { kind: 'note', key: 'k-admit' },
  old: '旧文本', new: '',
})
const verdictMissing = dream.admitDreamCorrection(missingNew)
assert.equal(verdictMissing.allowed, false, '缺 new 的更正应被拒')
assert.equal(verdictMissing.reason, 'missing-params', '拒绝原因应是机读 missing-params')
const [downgraded] = dream.admitDreamCorrections([missingNew])
assert.equal(downgraded.action, 'confirm', '被拒条目降级为 confirm')
assert.equal(downgraded.admission, 'missing-params', '降级条目带机读 code')
console.log('25b. 参数缺失 → missing-params，降级 confirm')

// 25c. 目标不唯一 → ambiguous-target
const ambiguous = base({ action: 'correct', target: { kind: 'fact', id: '' }, old: '旧', new: '新' })
assert.equal(dream.admitDreamCorrection(ambiguous).reason, 'ambiguous-target', '目标不唯一应给 ambiguous-target')
console.log('25c. 目标不唯一 → ambiguous-target')

// 25d. 语义变化：整包替换 → meaning-change，apply 拒绝改动
const semanticChange = base({
  action: 'correct',
  target: { kind: 'fact', id: 'f-admit-sem' },
  old: '旧值', new: '{"field":"整包替换"}',
  evidence: { sessionId: 's-admit', index: 3, quote: '整包' },
})
const verdictSem = dream.admitDreamCorrection(semanticChange)
assert.equal(verdictSem.allowed, false, '语义变化应被拒')
assert.equal(verdictSem.reason, 'meaning-change', '语义变化给机读 meaning-change')
memory.writeFacts([mkFactA('f-admit-sem', '旧值')])
dream.writeDreams([baseA({
  dream_id: 'aaaaaaaaaaa7',
  action: 'correct', target: { kind: 'fact', id: 'f-admit-sem' },
  old: '旧值', new: '{"field":"整包替换"}',
  evidence: { sessionId: 's-admit', index: 3 },
})])
const rSem = dream.applyDreams({ ids: ['aaaaaaaaaaa7'], apply: { setFactText: memory.setFactText, readFacts: memory.readFacts } })
assert.equal(rSem.failed, 1, 'apply 层遇到语义变化应拒绝')
assert.equal(memory.readFacts().find((f) => f.id === 'f-admit-sem')?.text, '旧值', '语义变化拒绝后正文不许被改')
console.log('25d. 语义变化 → meaning-change，apply 拒绝落盘')

// 25e. 向后兼容：旧条目无 mode/admission 字段仍正常 apply
dream.writeDreams([baseA({ dream_id: 'aaaaaaaaaaa8', action: 'correct', target: { kind: 'fact', id: 'f-a1' }, new: '兼容旧值' })])
memory.writeFacts([mkFactA('f-a1', '原文A1')])
const rLegacy = dream.applyDreams({ ids: ['aaaaaaaaaaa8'], apply: { setFactText: memory.setFactText, readFacts: memory.readFacts } })
assert.equal(rLegacy.applied, 1, '旧结构条目不应因新字段失效')
console.log('25e. 旧 dreams 条目无新字段仍可 apply')

/* ---------------- A2：note/conflict 改动必须记账（否则撤销时无法回滚） ---------------- */

const notePoolA2 = [{ key: 'k-undo', text: '自述原文甲', session: '' }]
dream.writeDreams([baseA({ dream_id: 'aaaaaaaaaaaN1', action: 'correct', target: { kind: 'note', key: 'k-undo' }, new: '自述改后乙' })])
const rNoteC = dream.applyDreams({
  ids: ['aaaaaaaaaaaN1'],
  apply: {
    readNotes: () => notePoolA2.map((n) => ({ ...n })),
    updateNote: (idx, text) => { notePoolA2[idx].text = text; return { ok: true } },
  },
})
assert.equal(rNoteC.applied, 1, 'A2 note correct 成功')
const nc = rNoteC.changes.find((c) => c.kind === 'note' && c.id === 'k-undo')
assert.ok(nc, 'A2 note correct 必须产出 change')
assert.equal(nc.beforeText, '自述原文甲', 'A2 note change 带原文快照供回滚')
console.log('A2a. note correct 产出可回滚 change')

notePoolA2[0].text = '自述改后乙'
dream.writeDreams([baseA({ dream_id: 'aaaaaaaaaaaN2', action: 'merge', target: { kind: 'note', key: 'k-undo' }, new: '自述保留丙' })])
const rNoteM = dream.applyDreams({
  ids: ['aaaaaaaaaaaN2'],
  apply: {
    readNotes: () => notePoolA2.map((n) => ({ ...n })),
    updateNote: (idx, text) => { notePoolA2[idx].text = text; return { ok: true } },
  },
})
assert.equal(rNoteM.applied, 1, 'A2 note merge 成功')
const nm = rNoteM.changes.find((c) => c.kind === 'note' && c.id === 'k-undo')
assert.ok(nm, 'A2 note merge 必须产出 change')
assert.equal(nm.beforeText, '自述改后乙', 'A2 note merge change 带原文快照')
console.log('A2b. note merge 产出可回滚 change')

// conflict 部分失败：第一条 stale retire 已落盘，第二条 fresh approve 失败 —— 已落盘的必须记账
memory.writeFacts([mkFactA('f-cf-stale', '旧说法'), mkFactA('f-cf-fresh', '新说法')])
dream.writeDreams([baseA({
  dream_id: 'aaaaaaaaaaaC1', action: 'conflict', oldExpired: true,
  target: { kind: 'fact', id: 'f-cf-stale' }, conflictWith: '新说法',
})])
const rCf = dream.applyDreams({
  ids: ['aaaaaaaaaaaC1'],
  apply: {
    readFacts: () => [mkFactA('f-cf-stale', '旧说法'), { ...mkFactA('f-cf-fresh', '新说法'), status: 'candidate' }],
    setFactStatus: (id, status) => ({ ok: id !== 'f-cf-fresh', ...(id === 'f-cf-fresh' ? { error: '第二条写失败' } : {}) }),
  },
})
assert.equal(rCf.failed, 1, 'conflict 第二条写失败 → failed')
assert.equal(rCf.changes.length, 1, 'A2 conflict 第一条已落盘的 retire 必须仍记账')
assert.equal(rCf.changes[0]?.id, 'f-cf-stale', '记账的是已落盘那条')
console.log('A2c. conflict 部分失败时已落盘改动仍记账')

process.exit(0)
