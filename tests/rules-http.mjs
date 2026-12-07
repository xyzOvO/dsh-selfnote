/**
 * rulesAction 的注入桩测试：六个 action 全覆盖 + 错误分支。
 * 跑法：node tests/rules-http.mjs
 */
import assert from 'node:assert/strict'
import { rulesAction } from '../lib/rules-http.js'

function makeDeps(overrides = {}) {
  const calls = []
  let backups = 0
  const deps = {
    readRules: () => [{ id: 'r-1', status: 'approved' }],
    writeRules: (rules) => calls.push(['writeRules', rules.length]),
    backupRulesBeforeCompile: () => { backups += 1; return 'bak' },
    upsertRule: (rule) => ({ id: 'r-new', ...rule }),
    compileFromMemory: () => [{ id: 'r-1' }, { id: 'r-2' }],
    matchRules: (q, rules, opts) => [{ query: q, total: rules.length, top: opts.top }],
    recordHit: (id, sessionId) => ({ promoted: true, rule: { id, sessionId } }),
    rulesLog: () => 'log line',
    readNotes: () => [{ text: '先问再动' }],
    listFacts: (status) => [{ text: '一律中性', status }],
    readPersona: () => ({ l0: '核心身份', l1: '稳定偏好' }),
  }
  return { deps: { ...deps, ...overrides }, calls, getBackups: () => backups }
}

/* 1-2. list：形状一致，空库也返回 total=0 */
let test = makeDeps()
let out = rulesAction('list', {}, test.deps)
assert.deepEqual(out, { ok: true, rules: [{ id: 'r-1', status: 'approved' }], total: 1 })
test = makeDeps({ readRules: () => [] })
out = rulesAction('list', {}, test.deps)
assert.deepEqual(out, { ok: true, rules: [], total: 0 })
console.log('1-2. list 形状与空库 total=0')

/* 3-4. match：正常透传 top，空 query 报错且不读库 */
test = makeDeps()
out = rulesAction('match', { query: '删除时', top: 3 }, test.deps)
assert.deepEqual(out, { ok: true, matches: [{ query: '删除时', total: 1, top: 3 }] })
test = makeDeps({ readRules: () => { throw new Error('不该读库') } })
out = rulesAction('match', { query: '   ' }, test.deps)
assert.deepEqual(out, { ok: false, error: 'match 需要 query' })
console.log('3-4. match 正常 + 空 query 报错')

/* 5-6. add：参数透传与缺参报错 */
test = makeDeps()
out = rulesAction('add', { trigger: ' 涉及删除 ', action_text: ' 先问 ', boundary: '先备份' }, test.deps)
assert.deepEqual(out, { ok: true, rule: { id: 'r-new', trigger: '涉及删除', action: '先问', boundary: '先备份', origin: 'manual' } })
out = rulesAction('add', { trigger: '只有 trigger' }, test.deps)
assert.deepEqual(out, { ok: false, error: 'add 需要 trigger 与 action_text' })
console.log('5-6. add 参数透传 + 缺参报错')

/* 7-10. compile：persona 拼接、去重写入、计数正确 */
test = makeDeps()
let personaInput = null
test.deps.compileFromMemory = (input) => { personaInput = input; return [{ id: 'r-1' }, { id: 'r-2' }] }
out = rulesAction('compile', {}, test.deps)
assert.equal(personaInput.persona, '核心身份\n稳定偏好', 'persona 取 [l0,l1].filter(Boolean).join')
assert.deepEqual(personaInput.notes, [{ text: '先问再动' }])
assert.deepEqual(personaInput.facts, [{ text: '一律中性', status: 'approved' }])
assert.deepEqual(out, { ok: true, compiled: 2, added: 1, total: 2 })
assert.deepEqual(test.calls[0], ['writeRules', 2])
assert.equal(test.getBackups(), 1, 'compile 写库前先备份一次')
console.log('7-10. compile 拼 persona、读记忆、去重计数、写库、写前备份')

/* 11. compile 幂等：第二次 added=0 且不写库 */
test = makeDeps({ readRules: () => [{ id: 'r-1' }, { id: 'r-2' }] })
out = rulesAction('compile', {}, test.deps)
assert.deepEqual(out, { ok: true, compiled: 2, added: 0, total: 2 })
assert.equal(test.calls.length, 0, 'added=0 不该写库')
assert.equal(test.getBackups(), 0, 'added=0 不该备份')
console.log('11. compile 幂等（第二次 added=0，不写库不备份）')

/* 12-13. hit：正常记账与缺 id 报错 */
test = makeDeps()
out = rulesAction('hit', { id: ' r-1 ', session_id: 's1' }, test.deps)
assert.deepEqual(out, { ok: true, promoted: true, rule: { id: 'r-1', sessionId: 's1' } })
out = rulesAction('hit', {}, test.deps)
assert.deepEqual(out, { ok: false, error: 'hit 需要 id' })
console.log('12-13. hit 记账 + 缺 id 报错')

/* 14-15. hit 抛错被吞成 ok:false；log 原样返回 */
test = makeDeps({ recordHit: () => { throw new Error('rules: 找不到 id') } })
out = rulesAction('hit', { id: 'missing' }, test.deps)
assert.deepEqual(out, { ok: false, error: 'rules: 找不到 id' })
out = rulesAction('log', {}, test.deps)
assert.deepEqual(out, { ok: true, log: 'log line' })
console.log('14-15. hit 异常转 ok:false + log 原样返回')

/* 16-17. 未知 action 与缺省 action=list */
test = makeDeps()
out = rulesAction('explode', {}, test.deps)
assert.deepEqual(out, { ok: false, error: '未知 action，可用 list / compile / match / add / hit / log' })
out = rulesAction(undefined, {}, test.deps)
assert.equal(out.ok, true)
assert.equal(out.total, 1)
console.log('16-17. 未知 action + 缺省 list')

/* 18. 生产零参数签名可调用（真实模块默认注入，只读 list 不触数据） */
out = rulesAction('list')
assert.equal(out.ok, true)
assert.ok(Array.isArray(out.rules))
console.log('18. 零参数调用走真实模块')

console.log('rules-http 18 项断言全部通过')
