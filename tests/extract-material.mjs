/**
 * selfnote_extract 的 material 预筛：只回他自己说的话，按记忆信号排序。
 * 跑法：node tests/extract-material.mjs
 */

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-extract-'))
process.env.DSH_SELFNOTE_DIR = dir
process.env.DSH_MEMORY_DIR = join(dir, 'memory')
process.env.DSH_SESSIONS_DIR = join(dir, 'sessions')

const { extractHandler } = await import('../lib/index.js')

/** 写一个会话：records 是 [{role, text}]，按行落 jsonl 再用 zstd 压。 */
function writeSession(project, id, records) {
  const sessionDir = join(process.env.DSH_SESSIONS_DIR, project, id)
  mkdirSync(sessionDir, { recursive: true })
  const body = records
    .map((record, index) => {
      const role = record.role === 'assistant' ? 'assistant' : 'user'
      const line = role === 'assistant'
        ? { type: 'assistant/message', seq: index, time: Date.parse('2026-12-01T10:00:00Z') + index * 1000, data: { message: { role: 'assistant', content: [{ type: 'text', text: record.text }] } } }
        : { type: 'user/message', seq: index, time: Date.parse('2026-12-01T10:00:00Z') + index * 1000, data: { content: [{ type: 'text', text: record.text }], role: 'user', source: { kind: 'user' } } }
      return JSON.stringify(line)
    })
    .join('\n') + '\n'
  writeFileSync(join(sessionDir, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(body, 'utf8')))
}

/* 0. 没跑 material 就 propose：只提醒，不拦 */
const bare = await extractHandler({ action: 'propose', topics: [{ title: '先斩后奏', summary: '没跑 material 直接提' }] })
assert.equal(bare.topics[0].ok, true, JSON.stringify(bare))
assert.match(String(bare.hint ?? ''), /没先跑 material/, JSON.stringify(bare))
console.log('0. 没跑 material 就 propose：返回 hint 提醒，但仍照常落盘')

/* 1. 没有会话：给的是明确的空，不是异常 */
const empty = await extractHandler({ action: 'material' })
assert.equal(empty.ok, false, JSON.stringify(empty))
assert.match(String(empty.error), /没有可分析的会话/)
console.log('1. 无会话时明确说没有，不抛异常')

/* 2. 默认不设门槛：普通原话也回（实测信号词在真实原话里命中率 0%，当闸门会全挡掉） */
writeSession('proj', 'session-aaaa', [
  { role: 'user', text: '以后都记住：回答先报数字，别铺垫' },
  { role: 'user', text: '今天天气不错，随便聊聊' },
  { role: 'user', text: '嗯' },
])
writeSession('proj', 'session-bbbb', [
  { role: 'user', text: '我习惯先把结论说完再补过程' },
])
const got = await extractHandler({ action: 'material' })
assert.equal(got.ok, true, JSON.stringify(got))
assert.equal(got.scanned, 2, JSON.stringify(got))
assert.equal(got.total, 3, JSON.stringify(got))
const quotes = got.items.map((item) => item.quote)
assert.ok(quotes.some((q) => q.includes('回答先报数字')), JSON.stringify(quotes))
assert.ok(quotes.some((q) => q.includes('天气不错')), JSON.stringify(quotes))
assert.ok(!quotes.some((q) => q.trim() === '嗯'), '太短的不进候选')
console.log('2. 默认不设门槛：普通原话也回，太短的不要')

/* 3. 打分是机械的：命中两类信号得 2 分，排最前 */
assert.equal(got.items[0].score, 2, JSON.stringify(got.items))
assert.ok(got.items[0].quote.includes('回答先报数字'))
assert.ok(got.items.every((item) => typeof item.sessionId === 'string' && typeof item.score === 'number'))
console.log('3. 命中两类信号的排最前（机械打分，只用于排序）')

/* 4. minScore 显式抬高才筛 */
const strict = await extractHandler({ action: 'material', minScore: 2 })
assert.equal(strict.total, 1, JSON.stringify(strict))
assert.ok(strict.items[0].quote.includes('回答先报数字'))
console.log('4. minScore 显式抬高才筛')

/* 5. limit 截断，但 total 报的是真实命中数 */
const capped = await extractHandler({ action: 'material', limit: 1 })
assert.equal(capped.items.length, 1)
assert.equal(capped.total, 3)
console.log('5. limit 只截返回条数，total 仍是真实命中数')

/* 6. sessions 窗口限制扫描范围 */
const narrow = await extractHandler({ action: 'material', sessions: 1 })
assert.equal(narrow.scanned, 1, JSON.stringify(narrow))
console.log('6. sessions 控制往前扫几个会话')

/* 7. 只回他自己说的话：assistant 的总结不进候选 */
writeSession('proj', 'session-dddd', [
  { role: 'assistant', text: '以后都记住：这条是模型自己的总结，不该冒充他的原话' },
  { role: 'user', text: '这条是我说的' },
])
const onlyUser = await extractHandler({ action: 'material', sessions: 1 })
assert.equal(onlyUser.scanned, 1, JSON.stringify(onlyUser))
assert.equal(onlyUser.total, 1, JSON.stringify(onlyUser))
assert.ok(onlyUser.items[0].quote.includes('这条是我说的'), JSON.stringify(onlyUser.items))
assert.ok(!onlyUser.items.some((item) => item.quote.includes('冒充')), JSON.stringify(onlyUser.items))
console.log('7. assistant 的总结不进候选（免得模型措辞冒充原话）')

/* 8. 坏会话文件不炸整个扫描 */
const brokenDir = join(process.env.DSH_SESSIONS_DIR, 'proj', 'session-cccc')
mkdirSync(brokenDir, { recursive: true })
writeFileSync(join(brokenDir, 'session.v4.jsonl.zstd'), Buffer.from('not a zstd frame at all', 'utf8'))
const withBroken = await extractHandler({ action: 'material' })
assert.equal(withBroken.ok, true, JSON.stringify(withBroken))
assert.equal(withBroken.scanned, 4)
assert.ok(withBroken.items.length >= 4, JSON.stringify(withBroken.items))
console.log('8. 单个会话读坏了不影响其余结果')

/* 9. 跑过 material 之后 propose 不再提醒 */
const afterMaterial = await extractHandler({ action: 'propose', topics: [{ title: '看过原话再提', summary: '先 material 后 propose' }] })
assert.equal(afterMaterial.topics[0].ok, true, JSON.stringify(afterMaterial))
assert.equal(afterMaterial.hint, undefined, JSON.stringify(afterMaterial))
console.log('9. 十分钟内跑过 material 的 propose 不再带提醒')



/* 10. 超长来源切出的片段不算完整证词：材料预筛也挡掉 */
const longText = "以后都记住这条口径：" + "很长很长的上下文铺垫".repeat(120)
writeSession('proj', 'session-eeee', [
  { role: 'user', text: longText },
  { role: 'user', text: '这条短的是完整的' },
])
const fresh = await extractHandler({ action: 'material', sessions: 1 })
assert.equal(fresh.scanned, 1, JSON.stringify(fresh))
assert.equal(fresh.total, 1, JSON.stringify({total: fresh.total, skipped: fresh.skipped}))
assert.ok(fresh.items[0].quote.includes("这条短的是完整的"), JSON.stringify(fresh.items))
assert.ok(!fresh.items.some((i) => i.quote.includes("很长很长")), '超长来源不进材料')
assert.ok(fresh.skipped.some((x) => x.reason === 'incomplete-source'), JSON.stringify(fresh.skipped))
console.log("10. 超长来源的片段不当完整证词，材料预筛也挡掉")

console.log('\nextract-material: 11 项全部通过')
