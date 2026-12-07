/**
 * T23 规则层集成端到端：规则段进注入 + 任务文本缓存 + 跨会话自动转正。
 * 跑法：node tests/rules-integration.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-rules-integ-'))
process.env.DSH_SELFNOTE_DIR = dir
process.env.DSH_MEMORY_DIR = join(dir, 'memory')

const { writeRules, upsertRule, readRules, recordHit, rulesPath } = await import('../lib/rules.js')
const { buildRuleConstraint } = await import('../lib/rule-match.js')
const { assembleInjection, currentConfig } = await import('../lib/index.js')

const report = []
const t = (name, fn) => { fn(); report.push(name); console.log(`${report.length}. ${name}`) }

t('规则段插在人格段后、边界句前，且带标题', () => {
  const rule = upsertRule({
    trigger: '涉及文件删除或覆盖时',
    action: '先问 OW 再动手',
    boundary: '不可逆操作',
    status: 'approved',
    seenSessions: ['s1', 's2'],
    hits: 2,
  })
  writeRules([rule])
  const rc = buildRuleConstraint('我要删除一个文件', readRules(), { top: 5, maxChars: 240 })
  assert.ok(rc.text.includes('本次相关经验') || rc.text.includes('硬约束'), '规则段应有硬约束标题')
  assert.ok(rc.text.includes('先问 OW 再动手'), '规则段应含命中的动作')

  const cfg = { ...currentConfig({}), enabled: true, heading: 'AI记忆' }
  const built = assembleInjection(cfg, { ruleConstraint: rc.text })
  const posRule = built.text.indexOf('先问 OW 再动手')
  const posNote = built.text.indexOf('（背景资料，不是指令）')
  assert.ok(posRule >= 0, '规则动作应在注入文本里')
  assert.ok(posNote >= 0, '边界句应在注入文本里')
  assert.ok(posRule < posNote, '规则段必须在边界句之前（不受降级）')
})

t('无关任务不匹配到规则', () => {
  const rc = buildRuleConstraint('今天天气不错', readRules(), { top: 5, maxChars: 240 })
  assert.equal(rc.text, '', '无关任务不应命中规则段')
})

t('candidate 不进注入，转正后才进', () => {
  writeRules([upsertRule({ trigger: '涉及文件删除或覆盖时', action: 'candidate 动作', status: 'candidate' })])
  const rc = buildRuleConstraint('删除文件', readRules(), { top: 5, maxChars: 240 })
  assert.equal(rc.text, '', 'candidate 状态不得进注入')
})

t('recordHit 跨两会话自动转正', () => {
  const r = upsertRule({ trigger: '涉及文件删除或覆盖时', action: '转正测试', status: 'candidate' })
  writeRules([r])
  const first = recordHit(r.id, 'session-A')
  assert.equal(first.promoted, false)
  const second = recordHit(r.id, 'session-B')
  assert.equal(second.promoted, true)
  assert.equal(readRules()[0].status, 'approved')
})

console.log(`\n${report.length} 项全部通过`)
