/**
 * 记忆层（P1）的测试：造一个假的会话目录，验证解压、检索、出处校验、缓存。
 * 跑法：node tests/memory.mjs
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'

const root = mkdtempSync(join(tmpdir(), 'selfnote-mem-'))
const sessions = join(root, 'sessions')
const cache = join(root, 'memory')

process.env.DSH_SESSIONS_DIR = sessions
process.env.DSH_MEMORY_DIR = cache
process.env.DSH_SELFNOTE_DIR = join(root, 'selfnote')

const memory = await import('../lib/memory.js')

/* ---------- 造两个会话 ---------- */

function writeSession(project, id, records) {
  const dir = join(sessions, project, id)
  mkdirSync(dir, { recursive: true })
  const body = records.map((record) => JSON.stringify(record)).join('\n') + '\n'
  writeFileSync(join(dir, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(body, 'utf8')))
}

const userMessage = (seq, time, text, kind = 'user') => ({
  type: 'user/message',
  seq,
  time,
  data: { content: [{ type: 'text', text }], role: 'user', source: { kind } },
})

const assistantMessage = (seq, time, text, reasoning) => ({
  type: 'assistant/message',
  seq,
  time,
  data: {
    message: {
      role: 'assistant',
      content: [{ type: 'reasoning', text: reasoning ?? '想一下' }, { type: 'text', text }],
    },
  },
})

writeSession('proj-a', 'session-aaaa', [
  { type: 'session', version: 4, id: 'session-aaaa' },
  userMessage(0, Date.parse('2026-11-01T10:00:00Z'), '帮我做个插件，要能检索笔记'),
  assistantMessage(1, Date.parse('2026-11-01T10:00:10Z'), '好，先写一个 wiki_recall 的骨架。'),
  userMessage(2, Date.parse('2026-11-01T10:01:00Z'), '回答要短一点，我晕字'),
  // 运行时注入的内容：带「插件」这个词，但它不是他说的
  userMessage(3, Date.parse('2026-11-01T10:02:00Z'), 'RUNTIME RUNTIME MEMORY SNAPSHOT ... 插件 插件 插件', 'dsh-runtime'),
])

writeSession('proj-b', 'session-bbbb', [
  { type: 'session', version: 4, id: 'session-bbbb' },
  userMessage(0, Date.parse('2026-11-02T09:00:00Z'), '插件装好了，加个设置页'),
  assistantMessage(1, Date.parse('2026-11-02T09:00:20Z'), '设置页走 /api/selfnote 同源接口。'),
])

/* ---------- 1. 列出会话 ---------- */

const list = memory.listSessions()
assert.equal(list.length, 2)
assert.ok(list[0].id === 'session-bbbb', '最新会话要排前面')
console.log('1. listSessions 找到 2 个会话，按时间倒序')

/* ---------- 2. 解压 + 只取正文 ---------- */

const parsed = memory.readSession(list[0])
assert.equal(parsed.records.length, 2, 'reasoning 不该被当成一轮')
assert.equal(parsed.records[0].role, 'user')
assert.match(parsed.records[1].text, /同源接口/)
assert.ok(!JSON.stringify(parsed.records).includes('想一下'), 'reasoning 不该进记忆')
console.log('2. 解压正常，reasoning/tool-call 被剔除')

/* ---------- 3. 缓存 ---------- */

assert.ok(existsSync(join(cache, 'cache', 'session-bbbb.json')), '应该写了缓存文件')
const before = readdirSync(join(cache, 'cache')).length
memory.readSession(list[0])
assert.equal(readdirSync(join(cache, 'cache')).length, before, '第二次读不该再写新文件')
console.log('3. 缓存命中，不重复解压')

/* ---------- 4. 检索：AND 命中 ---------- */

const hit = memory.searchRaw('插件 设置页')
assert.ok(hit.total >= 1)
assert.equal(hit.degraded, false)
assert.equal(hit.hits[0].session, 'session-bbbb')
assert.equal(hit.hits[0].role, 'user')
assert.match(hit.hits[0].snippet, /插件装好了/)
assert.equal(hit.hits[0].index, 1, 'citation 要指向真实行号')
console.log('4. AND 检索命中，带会话 id / 行号 / 日期')

/* ---------- 5. 检索：放宽 ---------- */

const loose = memory.searchRaw('插件 从来没提过的词')
assert.equal(loose.degraded, true, '没有一条同时含所有词时要标记放宽')
assert.ok(loose.total >= 1)
console.log('5. 多词没全中时降级为放宽，并标记 degraded')

/* ---------- 6. 用户话权重大于我的话 ---------- */

const weighted = memory.searchRaw('插件')
assert.equal(weighted.hits[0].role, 'user', '同样命中时用户原话要排前面')
console.log('6. role=user 权重更高')

/* ---------- 7. since 过滤 ---------- */

const since = memory.searchRaw('插件', { since: '2099-01-01' })
assert.equal(since.total, 0)
console.log('7. since 过滤生效')

/* ---------- 8. 行号钳制 ---------- */

assert.ok(memory.searchRaw('插件', { limit: 999 }).hits.length <= 20)
assert.ok(memory.searchRaw('插件', { limit: 0 }).hits.length >= 1, 'limit=0 不合法时退回默认')
console.log('8. limit 被夹到 1–20')

/* ---------- 9. 出处校验 ---------- */

assert.equal(memory.checkCitation({ sessionId: 'session-bbbb', index: 1 }).ok, true)
assert.equal(memory.checkCitation({ sessionId: 'session-bbbb', index: 99 }).ok, false)
assert.equal(memory.checkCitation({ sessionId: 'session-不存在', index: 0 }).ok, false)
assert.equal(memory.checkCitation(null).ok, false)
console.log('9. citation 校验：真实行号通过，其余拒绝')

/* ---------- 10. 空查询 ---------- */

assert.equal(memory.searchRaw('   ').total, 0)
console.log('10. 空查询返回空而不是全量')

/* ---------- 11. 注入内容不算他说的话 ---------- */

const older = memory.readSession(list[1])
assert.ok(!older.records.some((record) => record.text.startsWith('RUNTIME')), 'dsh-runtime 注入不该进记忆')
const noisy = memory.searchRaw('插件')
assert.ok(noisy.hits.every((hit) => !hit.snippet.includes('RUNTIME')), '检索也不该命中注入内容')
console.log('11. source.kind 不是 user 的注入内容被剔除')

/* ---------- 12. 候选事实：无出处不许进 ---------- */

const bad1 = memory.stageFact({ text: '没有出处', citation: null })
assert.equal(bad1.ok, false)
const bad2 = memory.stageFact({ text: '行号不对', citation: { sessionId: 'session-aaaa', index: 99 } })
assert.equal(bad2.ok, false)
const good = memory.stageFact({
  text: '他要求回答先报数字。',
  kind: 'preference',
  tags: ['沟通'],
  citation: { sessionId: 'session-aaaa', index: 1 },
})
assert.equal(good.ok, true, JSON.stringify(good))
assert.equal(good.fact.status, 'candidate')
assert.equal(good.fact.citation.date, '2026-11-01')
console.log('12. 出处校验挡住编造，真出处才进候选区')

/* ---------- 13. 采纳 / 退役 ---------- */

assert.equal(memory.setFactStatus(good.fact.id, 'approved').ok, true)
assert.equal(memory.listFacts('approved').length, 1)
assert.equal(memory.setFactStatus(good.fact.id, 'retired').ok, true)
assert.equal(memory.listFacts('approved').length, 0)
assert.equal(memory.setFactStatus(good.fact.id, '不存在的状态').ok, false)
console.log('13. 候选 → 采纳 → 退役，非法状态被拒')

/* 回归：退役后再恢复，retiredAt 必须被清掉，不能留下「approved 却带退役日期」的矛盾 */
assert.equal(memory.setFactStatus(good.fact.id, 'approved').ok, true)
const revived = memory.listFacts('approved').find((item) => item.id === good.fact.id)
assert.ok(revived !== undefined, '恢复后应回到 approved 列表')
assert.equal('retiredAt' in revived, false, '恢复采纳后不该残留 retiredAt')
assert.equal(memory.setFactStatus(good.fact.id, 'retired').ok, true, '复原到退役态，不影响后面的计数断言')
console.log('13b. 退役 → 恢复 → 再退役，retiredAt 被清除（回归）')

/* ---------- 14. 习惯由频次触发 ---------- */

for (const text of ['第二条', '第三条', '第四条']) {
  const fact = memory.stageFact({ text, kind: 'preference', tags: ['沟通'], citation: { sessionId: 'session-aaaa', index: 1 } })
  memory.setFactStatus(fact.fact.id, 'approved')
}
const suggestions = memory.habitSuggestions(3)
assert.ok(suggestions.some((item) => item.tag === '沟通' && item.count >= 3), JSON.stringify(suggestions))
assert.equal(memory.setHabit('回答先报数字', 'active', '沟通').ok, true)
const again = memory.habitSuggestions(3)
assert.equal(again.find((item) => item.tag === '沟通').active, true, '升成习惯后建议里要标已激活')
console.log('14. 同一标签出现 3 次才给建议，升成习惯后正确标记')

/* ---------- 15. 统计 ---------- */

const stats = memory.memoryStats()
assert.equal(stats.sessions, 2)
assert.equal(stats.approved, 3)
assert.ok(stats.cache >= 1)
console.log('15. memoryStats 数字对得上')

/* 16. 检索留痕：seenCount 与 hitCount 分开记 —— 搜到不等于用上 */
{
  writeFileSync(
    join(cache, 'facts.jsonl'),
    JSON.stringify({ id: 'f-seen', text: '一条会被搜到的事实', status: 'approved', hitCount: 0 }) + '\n',
  )
  assert.equal(memory.seenFacts(['f-seen']), 1, '第一次要记')
  let fact = memory.readFacts().find((item) => item.id === 'f-seen')
  assert.equal(fact.seenCount, 1)
  assert.equal(fact.hitCount ?? 0, 0, '热能是「进注入」才算，检索不许动它')
  assert.ok(Number.isFinite(Date.parse(fact.lastSeen)))

  assert.equal(memory.seenFacts(['f-seen']), 0, '十分钟内重复搜不算第二次')
  fact = memory.readFacts().find((item) => item.id === 'f-seen')
  assert.equal(fact.seenCount, 1)

  // 十分钟后再搜要能记上
  assert.equal(memory.seenFacts(['f-seen'], Date.now() + 11 * 60 * 1000), 1)
  fact = memory.readFacts().find((item) => item.id === 'f-seen')
  assert.equal(fact.seenCount, 2)

  assert.equal(memory.seenFacts([]), 0, '空列表不该写盘')
  console.log('16. 检索留痕：seenCount 单独记，不动热度，十分钟内去重')
}

/* 17. state.json 坏了只降级，但必须留一条 warn —— 静默吞掉会让排障的人瞎猜 */
{
  writeFileSync(join(cache, 'state.json'), '{ 这不是合法 JSON')
  const warnings = []
  globalThis.__dshSelfnoteLogger = {
    warn(message) { warnings.push(message) },
  }
  try {
    assert.deepEqual(memory.readState(), {}, '坏 state 仍按空状态降级，返回语义不变')
    assert.ok(warnings.some((message) => String(message).includes('state.json 解析失败')), '坏 state 必须留 warn')
  } finally {
    delete globalThis.__dshSelfnoteLogger
  }
  console.log('17. state.json 解析失败：降级为空状态，但必须留 warn')
}

/* ---------- 18. 采纳重复候选：旧值让位、可恢复；冲突并存；retired 可查 ---------- */
{
  const oldFact = memory.stageFact({ text: '旧说法：先报数字。', citation: { sessionId: 'session-aaaa', index: 1 } })
  assert.equal(oldFact.ok, true)
  const oldId = oldFact.fact.id
  assert.equal(memory.setFactStatus(oldId, 'approved').ok, true)

  // 重复候选：带 mergeSuggestion 指向旧条目。直接把关系写到落库记录上（模拟采集打标）再采纳。
  const dup = memory.stageFact({ text: '新说法：先举例再下结论。', citation: { sessionId: 'session-aaaa', index: 2 } })
  assert.equal(dup.ok, true)
  const dupId = dup.fact.id
  memory.writeFacts(memory.readFacts().map((f) => f.id === dupId ? { ...f, mergeSuggestion: oldId } : f))
  assert.equal(memory.setFactStatus(dupId, 'approved').ok, true)
  const oldAfter = memory.readFacts().find((f) => f.id === oldId)
  assert.equal(oldAfter.status, 'retired', '重复候选采纳后旧值必须让位')
  assert.equal(oldAfter.supersededBy, dupId, '旧值须记下被谁取代')
  assert.ok(oldAfter.history.some((h) => h.via === 'superseded' && h.supersededBy === dupId), '旧值须留取代痕迹')
  const dupAfter = memory.readFacts().find((f) => f.id === dupId)
  assert.ok(dupAfter.history.some((h) => h.via === 'supersede-adopted' && h.superseded === oldId), '新值须留双向痕迹')
  console.log('18a. 采纳重复候选 → 旧值 retired 且双向留痕')

  // 恢复旧值：连带清掉 supersededBy / retiredAt，不连锁让位别人
  assert.equal(memory.setFactStatus(oldId, 'approved').ok, true)
  const revivedAgain = memory.readFacts().find((f) => f.id === oldId)
  assert.equal('retiredAt' in revivedAgain, false)
  assert.equal('supersededBy' in revivedAgain, false, '恢复后不该残留被取代标记')
  assert.equal(memory.listFacts('approved').some((f) => f.id === dupId), true, '恢复旧值不影响新值')
  console.log('18b. 恢复旧值清标记、不连锁')

  // 冲突候选：只带 conflictWith，旧值并存
  const confOld = memory.stageFact({ text: '冲突旧条：用 A 方案。', citation: { sessionId: 'session-aaaa', index: 1 } })
  const confOldId = confOld.fact.id
  memory.setFactStatus(confOldId, 'approved')
  const conf = memory.stageFact({ text: '冲突新条：用 B 方案。', citation: { sessionId: 'session-aaaa', index: 2 } })
  const confId = conf.fact.id
  memory.writeFacts(memory.readFacts().map((f) => f.id === confId ? { ...f, conflictWith: confOldId } : f))
  memory.setFactStatus(confId, 'approved')
  assert.equal(memory.readFacts().find((f) => f.id === confOldId).status, 'approved', '冲突类不触发让位')
  console.log('18c. 冲突候选采纳后两条并存')

  // 目标已 retired：采纳指向它的重复候选，不重复让位、不追加取代痕迹
  const deadOld = memory.stageFact({ text: '一个已退役的旧条 QQQ。', citation: { sessionId: 'session-aaaa', index: 1 } })
  const deadOldId = deadOld.fact.id
  memory.setFactStatus(deadOldId, 'retired')
  const histBefore = memory.readFacts().find((f) => f.id === deadOldId).history.length
  const deadNew = memory.stageFact({ text: '指向已退役旧条的新说法。', citation: { sessionId: 'session-aaaa', index: 2 } })
  const deadNewId = deadNew.fact.id
  memory.writeFacts(memory.readFacts().map((f) => f.id === deadNewId ? { ...f, mergeSuggestion: deadOldId } : f))
  assert.equal(memory.setFactStatus(deadNewId, 'approved').ok, true)
  assert.equal(memory.readFacts().find((f) => f.id === deadOldId).history.length, histBefore, '目标已退役时不重复写取代痕迹')
  console.log('18d. 目标已退役 → 跳过让位，不重复留痕')

  // 自指防御：mergeSuggestion 指向自己时不能把自己取代掉
  const selfRef = memory.stageFact({ text: '自指候选：别把自己当旧值。', citation: { sessionId: 'session-aaaa', index: 2 } })
  const selfRefId = selfRef.fact.id
  memory.writeFacts(memory.readFacts().map((f) => f.id === selfRefId ? { ...f, mergeSuggestion: selfRefId } : f))
  assert.equal(memory.setFactStatus(selfRefId, 'approved').ok, true)
  const selfAfter = memory.readFacts().find((f) => f.id === selfRefId)
  assert.equal(selfAfter.status, 'approved', '自指 mergeSuggestion 不能让采纳项把自己取代')
  assert.equal('supersededBy' in selfAfter, false, '自指不该留下被取代标记')
  console.log('18e. 自指 mergeSuggestion 被忽略，采纳项保持 approved')

  // 检索放宽：retired 能被 searchFacts 查到，candidate 仍排除
  const retiredOnly = memory.stageFact({ text: '一个被退役的独有词 ZQX。', citation: { sessionId: 'session-aaaa', index: 1 } })
  memory.setFactStatus(retiredOnly.fact.id, 'retired')
  assert.equal(memory.searchFacts('ZQX').hits.some((f) => f.id === retiredOnly.fact.id), true, 'retired 应可检索')
  const cand = memory.stageFact({ text: '一个候选的独有词 YYY。', citation: { sessionId: 'session-aaaa', index: 1 } })
  assert.equal(memory.searchFacts('YYY').hits.some((f) => f.id === cand.fact.id), false, 'candidate 不应进检索')
  console.log('18f. retired 可查、candidate 不进检索')
}


/* ---------- 19. 字段级出处：新 fact 自带关键字段哈希与出处 ---------- */
{
  const withLineage = memory.stageFact({
    text: "字段级出处要跟着语义字段走。",
    kind: "decision",
    tags: ["出处"],
    citation: { sessionId: "session-aaaa", index: 1 },
  })
  assert.equal(withLineage.ok, true, JSON.stringify(withLineage))
  const lineage = withLineage.fact.lineage
  assert.ok(Array.isArray(lineage) && lineage.length >= 2, "新 fact 应带关键字段的 lineage")
  const textEntry = lineage.find((entry) => entry.field === "text")
  assert.ok(textEntry, "text 字段应有 lineage")
  assert.equal(textEntry.valueHash, memory.hashFieldValue("text", withLineage.fact.text))
  assert.deepEqual(textEntry.roots, [{ sessionId: "session-aaaa", index: 1 }])
  assert.equal(memory.verifyFieldLineage(withLineage.fact, "text"), true)
  assert.equal(memory.verifyFieldLineage(withLineage.fact, "kind"), true)
  console.log("19. 新 fact 带字段级 hash + roots，校验通过")
}

/* ---------- 20. 改正文：字段 hash 更新，citation 与 roots 不动 ---------- */
{
  const before = memory.listFacts().find((fact) => fact.text === "字段级出处要跟着语义字段走。")
  const citationBefore = JSON.parse(JSON.stringify(before.citation))
  const rootsBefore = JSON.parse(JSON.stringify(memory.getFieldLineage(before, "text").roots))
  const changed = memory.setFactText(before.id, "字段级出处在改正文后必须仍指向原话。", { via: "test" })
  assert.equal(changed.ok, true, JSON.stringify(changed))
  assert.deepEqual(changed.fact.citation, citationBefore, "改正文不许冲掉出处")
  const after = memory.readFacts().find((fact) => fact.id === before.id)
  assert.deepEqual(after.citation, citationBefore, "落库的 citation 不能被改正文冲掉")
  assert.deepEqual(memory.getFieldLineage(after, "text").roots, rootsBefore, "roots 仍指原出处")
  assert.notEqual(memory.getFieldLineage(after, "text").valueHash, memory.getFieldLineage(before, "text").valueHash)
  assert.equal(after.lineage.find((entry) => entry.field === "text").valueHash, memory.hashFieldValue("text", after.text))
  assert.equal(memory.verifyFieldLineage(after, "text"), true)
  assert.equal(memory.verifyFieldLineage(after, "kind"), true)
  const updates = after.history.filter((entry) => entry.field === "text")
  assert.equal(updates.length, 1, "字段 hash 变化应追加一条结构化 history")
  assert.equal(updates[0].via, "field-hash-sync")
  assert.equal(updates[0].before, memory.getFieldLineage(before, "text").valueHash)
  assert.equal(updates[0].after, memory.getFieldLineage(after, "text").valueHash)
  console.log("20. 改正文更新 hash，citation/roots 保留，history 留下结构化记录")
}

/* ---------- 21. 老 fact 没有 lineage 仍能读写，可按需补建 ---------- */
{
  const legacyPath = join(cache, "facts.jsonl")
  const legacy = { id: "f-legacy", text: "一条没有 lineage 的老记忆。", status: "approved", citation: { sessionId: "session-aaaa", index: 1 } }
  writeFileSync(legacyPath, memory.readFacts().map((fact) => JSON.stringify(fact)).join("\n") + "\n" + JSON.stringify(legacy) + "\n")
  const loaded = memory.readFacts().find((fact) => fact.id === "f-legacy")
  assert.ok(loaded, "老 fact 应可读")
  assert.equal(loaded.lineage, undefined, "老 fact 不该凭空多出 lineage")
  assert.equal(memory.getFieldLineage(loaded, "text"), undefined)
  assert.equal(memory.verifyFieldLineage(loaded, "text"), false)
  assert.equal(memory.setFactText(loaded.id, "老记忆改正文后也不报错。").ok, true)
  const after = memory.readFacts().find((fact) => fact.id === "f-legacy")
  assert.equal(after.lineage, undefined, "没有出处线索时老 fact 仍不带 lineage")
  assert.equal(after.citation.sessionId, "session-aaaa", "老 fact 的 citation 也要保住")

  const backfilled = memory.attachFieldLineage(loaded, { sessionId: "session-aaaa", index: 1 })
  assert.equal(backfilled.ok, true)
  assert.ok(Array.isArray(backfilled.fact.lineage), "可按需给老 fact 补建 lineage")
  assert.equal(memory.verifyFieldLineage(backfilled.fact, "text"), true)
  console.log("21. 老 fact 无 lineage 可读写，补建走显式调用")
}

console.log('\n18 项全部通过')
process.exit(0)
