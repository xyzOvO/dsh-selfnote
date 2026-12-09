/**
 * 规则层核心的契约测试。
 * 跑法：node tests/rules.mjs
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-rules-'))
process.env.DSH_SELFNOTE_DIR = dir

const m = await import('../lib/rules.js')
const { readRules, writeRules, upsertRule, compileFromMemory, matchRules, recordHit, rulesPath, rulesLog } = m

/* 1. 空库读成空数组 */
assert.deepEqual(readRules(), [])
console.log('1. 空库 readRules=[]')

/* 2. upsert 生成 r-<sha12> 并按 id 覆盖 */
const r1 = upsertRule({ trigger: '涉及删除时', action: '先问 OW', triggerTokens: ['删除'] })
assert.match(r1.id, /^r-[0-9a-f]{12}$/)
assert.equal(r1.status, 'candidate')
assert.equal(r1.origin, 'manual')
assert.equal(typeof r1.createdAt, 'string')
const r2 = upsertRule({ id: r1.id, trigger: '涉及删除时', action: '必须先问', status: 'approved' })
assert.equal(readRules().length, 1, '同 id 应覆盖不新增')
assert.equal(readRules()[0].action, '必须先问')
console.log('2. upsert 生成 id 且按 id 覆盖')

/* 3. compile 只收祈使条目，跳过纯事实 */
writeRules([])
const compiled = compileFromMemory({
  notes: [{ text: '涉及不可逆操作时要先问一次', source: { sessionId: 's1', index: 1, quote: '涉及不可逆操作时要先问一次' } }],
  facts: [{ text: 'node v26' }],
  persona: '一律只写中性内容，不写私人标签',
})
assert.equal(compiled.length, 2, 'note + persona 命中，纯事实跳过')
assert.ok(compiled.every((r) => r.status === 'approved' && r.origin === 'compiled'))
assert.equal(compiled[0].source.sessionId, 's1', 'source 要保留')
console.log('3. compile 收祈使跳事实，产出直接 approved')

/* 4. compile 去重 */
const dup = compileFromMemory({ notes: [{ text: '必须先问再删' }, { text: '必须先问再删' }], facts: [] })
assert.equal(dup.length, 1)
console.log('4. compile 去重')

/* 4a. compile 跳过被改口 / 已退役的 fact，不把旧口径编成 approved 规则 */
const stale = compileFromMemory({
  notes: [],
  facts: [
    { text: '涉及不可逆操作时要先问一次' },                                  // 有效
    { text: '涉及敏感配置时先确认口径', supersededBy: 'r-new' },              // 已被改口
    { text: '必须先问再删', status: 'retired' },                             // 已退役（带信号，确保不是被信号闸跳过）
  ],
})
assert.equal(stale.length, 1, '被改口/退役的 fact 都不该编译，只留有效的一条')
assert.equal(stale[0].text ?? stale[0].trigger, '涉及不可逆操作时要先问一次')
console.log('4a. compile 跳过被改口/退役的 fact')

/* 4b. compile 产出直接参与 match（自动挡即生效） */
const ruleMatch = matchRules('涉及不可逆操作时要先问一次', compiled)
assert.ok(ruleMatch.length >= 1, 'compile 产出 approved，当轮即可 match')
console.log('4b. compile 产出直接可匹配')

/* 5. match 只返 approved */
const rulesMixed = [
  { id: 'a', status: 'approved', trigger: '删除文件前先问', triggerTokens: ['删除'] },
  { id: 'b', status: 'candidate', trigger: '删除文件前先问', triggerTokens: ['删除'] },
]
const mixed = matchRules('删除文件', rulesMixed)
assert.ok(mixed.length >= 1)
assert.ok(mixed.every((x) => x.rule.status === 'approved'))
console.log('5. match 只返 approved')

/* 6. match 按 score 降序 */
const rulesRank = [
  { id: 'low', status: 'approved', trigger: '今天天气不错', triggerTokens: [] },
  { id: 'high', status: 'approved', trigger: '删除文件前先问', triggerTokens: ['删除', '文件', '先问'] },
]
const ranked = matchRules('删除文件前先问', rulesRank)
assert.equal(ranked[0].rule.id, 'high')
assert.ok(ranked[0].score >= (ranked[1]?.score ?? 0))
assert.ok(ranked.every((x) => x.score > 0 && x.score <= 1))
console.log('6. match 按 score 降序')

/* 7. match top 截断 */
const many = Array.from({ length: 8 }, (_, i) => ({ id: 'x' + i, status: 'approved', trigger: '删除文件前先问', triggerTokens: [] }))
assert.equal(matchRules('删除文件前先问', many, { top: 3 }).length, 3)
console.log('7. match top 截断')

/* 8. recordHit 累加，同会话不重复计 */
writeRules([])
const hitRule = upsertRule({ trigger: '涉及删除时', action: '先问' })
const h1 = recordHit(hitRule.id, 's1')
assert.equal(h1.rule.hits, 1)
assert.deepEqual(h1.rule.seenSessions, ['s1'])
const h2 = recordHit(hitRule.id, 's1')
assert.equal(h2.rule.hits, 2)
assert.deepEqual(h2.rule.seenSessions, ['s1'])
assert.equal(h2.promoted, false, '只有 1 个会话不转正')
console.log('8. recordHit 累加不重复计会话')

/* 9. 达标（hits>=2 且会话>=2）自动转正 */
const h3 = recordHit(hitRule.id, 's2')
assert.equal(h3.rule.hits, 3)
assert.equal(h3.rule.seenSessions.length, 2)
assert.equal(h3.promoted, true)
assert.equal(h3.rule.status, 'approved')
console.log('9. recordHit 达标自动转正')

/* 10. recordHit 写日志 */
const log = rulesLog()
assert.ok(log.includes(hitRule.id), '日志要带规则 id')
assert.ok(log.includes('promoted'), '日志要带 promoted 字段')
console.log('10. recordHit 写日志')

/* 11. 坏行跳过不炸 */
writeFileSync(rulesPath(), '{bad json\n' + JSON.stringify({ id: 'ok', trigger: 'x' }) + '\n\n')
assert.deepEqual(readRules().map((x) => x.id), ['ok'])
console.log('11. 坏行跳过')

/* 12. 多进程并发 recordHit 不丢 */
writeRules([])
const conc = upsertRule({ trigger: '并发计数', action: '先问' })
const rulesUrl = pathToFileURL(join(process.cwd(), 'lib', 'rules.js')).href
const WORKER = `
const { recordHit } = await import(process.env.RULES_URL)
for (let i = 0; i < 5; i += 1) recordHit(process.env.RULE_ID, process.env.WORKER_TAG + '-' + i)
`
function runWorker(tag) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', WORKER], {
      env: { ...process.env, RULES_URL: rulesUrl, RULE_ID: conc.id, WORKER_TAG: tag },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let err = ''
    child.stderr.on('data', (c) => { err += String(c) })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('worker ' + tag + ' 退出 ' + code + '：' + err))))
  })
}
await Promise.all(['a', 'b', 'c', 'd'].map(runWorker))
const finalRule = readRules().find((x) => x.id === conc.id)
assert.equal(finalRule.hits, 20, '实测 hits=' + finalRule.hits)
assert.equal(finalRule.seenSessions.length, 20)
assert.equal(existsSync(rulesPath() + '.lock'), false, '锁用完即清')
console.log('12. 并发 20 次 recordHit 一行不丢')

console.log('\nrules: 12 项全部通过')
