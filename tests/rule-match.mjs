/**
 * 规则匹配（纯函数）测试：无命中、状态门、排序、截断、渲染、词元命中。
 * 跑法：node tests/rule-match.mjs
 */

import assert from 'node:assert/strict'

const { buildRuleConstraint, scoreRule } = await import('../lib/rule-match.js')

const HEADING = '本次相关经验（按当前任务匹配，硬约束，必须遵守）：'

function makeRule(id, extra = {}) {
  return {
    id,
    trigger: '',
    triggerTokens: [],
    action: '',
    boundary: '',
    source: { sessionId: 'session-fixture', index: 1, quote: 'fixture quote' },
    status: 'approved',
    hits: 0,
    seenSessions: [],
    ...extra,
  }
}

let passed = 0
function check(name, fn) {
  fn()
  passed += 1
  console.log(`${passed}. ${name}`)
}

check('无命中返回空对象', () => {
  const out = buildRuleConstraint('今天天气很好', [
    makeRule('r1', { trigger: '简洁', action: '用中文' }),
  ])
  assert.deepEqual(out, { text: '', used: [], chars: 0 })
})

check('只有 approved 规则入选', () => {
  const out = buildRuleConstraint('回答要简洁', [
    makeRule('candidate-1', { trigger: '回答要简洁', action: '候选动作', status: 'candidate' }),
    makeRule('retired-1', { trigger: '回答要简洁', action: '退役动作', status: 'retired' }),
    makeRule('approved-1', { trigger: '回答要简洁', action: '批准动作' }),
  ])
  assert.deepEqual(out.used, ['approved-1'])
  assert.ok(out.text.includes('批准动作'))
  assert.ok(!out.text.includes('候选动作'))
  assert.ok(!out.text.includes('退役动作'))
})

check('按 score 降序排列', () => {
  const low = makeRule('low', { trigger: '回答简洁', action: '低分' })
  const high = makeRule('high', { trigger: '回答要简洁', action: '高分' })
  assert.ok(scoreRule('回答要简洁', high) > scoreRule('回答要简洁', low))
  const out = buildRuleConstraint('回答要简洁', [low, high])
  assert.deepEqual(out.used, ['high', 'low'])
})

check('top 截断只取前 N 条', () => {
  const rules = ['a', 'b', 'c'].map((id) =>
    makeRule(id, { trigger: '回答要简洁', action: `动作-${id}` }),
  )
  const out = buildRuleConstraint('回答要简洁', rules, { top: 2 })
  assert.deepEqual(out.used, ['a', 'b'])
  assert.ok(!out.text.includes('动作-c'))
})

check('maxChars 超限丢弃后续条目', () => {
  const out = buildRuleConstraint(
    '回答要简洁',
    [
      makeRule('r1', { trigger: '回答要简洁', action: '简洁' }),
      makeRule('r2', { trigger: '回答要简洁', action: '简洁' }),
    ],
    { heading: 'H', top: 5, maxChars: 12 },
  )
  assert.deepEqual(out.used, ['r1'])
  assert.equal(out.text, 'H\n· 简洁（见 r1）')
})

check('boundary 有则渲染、无则省略', () => {
  const withB = buildRuleConstraint(
    '回答要简洁',
    [makeRule('b1', { trigger: '回答要简洁', action: '简洁回答', boundary: '长文除外' })],
    { heading: 'H' },
  )
  assert.equal(withB.text, 'H\n· 简洁回答（长文除外，见 b1）')

  const withoutB = buildRuleConstraint(
    '回答要简洁',
    [makeRule('b2', { trigger: '回答要简洁', action: '简洁回答' })],
    { heading: 'H' },
  )
  assert.equal(withoutB.text, 'H\n· 简洁回答（见 b2）')
})

check('used 按入选顺序返回 id', () => {
  const out = buildRuleConstraint('回答要简洁', [
    makeRule('z9', { trigger: '回答要简洁', action: '甲' }),
    makeRule('a1', { trigger: '回答要简洁', action: '乙' }),
  ])
  assert.deepEqual(out.used, ['z9', 'a1'])
  assert.equal(out.text.split('\n').length - 1, out.used.length)
})

check('段头只在有条目时出现且固定在第一行', () => {
  const none = buildRuleConstraint('无关内容', [
    makeRule('x', { trigger: '回答要简洁', action: '动作' }),
  ])
  assert.equal(none.text, '')

  const some = buildRuleConstraint('回答要简洁', [
    makeRule('x', { trigger: '回答要简洁', action: '动作' }),
  ])
  assert.equal(some.text.split('\n')[0], HEADING)
})

check('query 与 triggerTokens 命中即可入选', () => {
  const tokenOnly = makeRule('tokens-1', {
    trigger: '',
    triggerTokens: ['中文', '简洁'],
    action: '用中文简洁答',
  })
  const out = buildRuleConstraint('回答要简洁', [tokenOnly])
  assert.deepEqual(out.used, ['tokens-1'])
  assert.ok(scoreRule('回答要简洁', tokenOnly) > 0)
})

check('纯事实规则（action 空）跳过', () => {
  const fact = makeRule('fact-1', {
    trigger: '回答要简洁',
    action: '',
    boundary: '纯事实',
  })
  const out = buildRuleConstraint('回答要简洁', [fact])
  assert.deepEqual(out, { text: '', used: [], chars: 0 })
})

check('scoreRule 返回 0-1 归一化值', () => {
  assert.equal(scoreRule('', makeRule('x', { trigger: '简洁' })), 0)
  assert.equal(scoreRule('回答要简洁', null), 0)
  const exact = scoreRule('回答要简洁', makeRule('x', { trigger: '回答要简洁' }))
  assert.equal(exact, 1)
  const partial = scoreRule('回答要简洁', makeRule('x', { trigger: '回答简洁' }))
  assert.ok(partial > 0 && partial < 1)
})

check('chars 等于 text 的字符数', () => {
  const out = buildRuleConstraint('回答要简洁', [
    makeRule('c', { trigger: '回答要简洁', action: '动作', boundary: '边界' }),
  ])
  assert.equal(out.chars, out.text.length)
})

console.log(`rule-match: ${passed} 项全绿`)
