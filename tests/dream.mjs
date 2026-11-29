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

console.log('\n存储节 5 项通过')
process.exit(0)
