/**
 * 规则层的动作分发：从 lib/index.js 的 memory_rules 工具抽出的纯函数，
 * 供 HTTP /rules 路由与工具共用同一份实现，避免两处逻辑漂移。
 *
 * 所有依赖都从 deps 注入，缺省绑定真实模块：测试传桩、生产零参数即可。
 */

import {
  readRules as defaultReadRules,
  writeRules as defaultWriteRules,
  backupRulesBeforeCompile as defaultBackupRulesBeforeCompile,
  upsertRule as defaultUpsertRule,
  compileFromMemory as defaultCompileFromMemory,
  matchRules as defaultMatchRules,
  recordHit as defaultRecordHit,
  rulesLog as defaultRulesLog,
} from './rules.js'
import { readNotes as defaultReadNotes } from './store.js'
import { listFacts as defaultListFacts } from './memory.js'
import { readPersona as defaultReadPersona } from './persona.js'

/**
 * 执行一条规则动作，返回与 memory_rules 工具 execute 完全一致的形状。
 * 抽自 index.js memory_rules，HTTP /rules 与工具共用。
 *
 * @param {string} action 动作：list / compile / match / add / hit / log；缺省 list
 * @param {object} [args={}] 工具参数：query / top / trigger / action_text / boundary / id / session_id
 * @param {object} [deps={}] 依赖注入；缺省用真实模块（readRules / writeRules / upsertRule /
 *   compileFromMemory / matchRules / recordHit / rulesLog / readNotes / listFacts / readPersona）
 * @returns {{ok: true, ...}|{ok: false, error: string}}
 */
export function rulesAction(action, args = {}, deps = {}) {
  const act = String(action ?? 'list').trim() || 'list'
  const {
    readRules = defaultReadRules,
    writeRules = defaultWriteRules,
    backupRulesBeforeCompile = defaultBackupRulesBeforeCompile,
    upsertRule = defaultUpsertRule,
    compileFromMemory = defaultCompileFromMemory,
    matchRules = defaultMatchRules,
    recordHit = defaultRecordHit,
    rulesLog = defaultRulesLog,
    readNotes = defaultReadNotes,
    listFacts = defaultListFacts,
    readPersona = defaultReadPersona,
  } = deps ?? {}

  if (act === 'list') {
    const rules = readRules()
    return { ok: true, rules, total: rules.length }
  }
  if (act === 'match') {
    const q = String(args?.query ?? '').trim()
    if (q === '') return { ok: false, error: 'match 需要 query' }
    const matches = matchRules(q, readRules(), { top: Number(args?.top ?? 5) })
    return { ok: true, matches }
  }
  if (act === 'add') {
    const trigger = String(args?.trigger ?? '').trim()
    const ruleAction = String(args?.action_text ?? '').trim()
    if (trigger === '' || ruleAction === '') return { ok: false, error: 'add 需要 trigger 与 action_text' }
    const rule = upsertRule({ trigger, action: ruleAction, boundary: String(args?.boundary ?? '').trim(), origin: 'manual' })
    return { ok: true, rule }
  }
  if (act === 'compile') {
    const persona = readPersona()
    const compiled = compileFromMemory({
      notes: readNotes(),
      facts: listFacts('approved'),
      persona: [persona.l0, persona.l1].filter(Boolean).join('\n'),
    })
    const all = readRules()
    const byId = new Set(all.map((r) => r.id))
    let added = 0
    for (const row of compiled) if (!byId.has(row.id)) { all.push(row); byId.add(row.id); added += 1 }
    if (added > 0) { backupRulesBeforeCompile(); writeRules(all) }
    return { ok: true, compiled: compiled.length, added, total: all.length }
  }
  if (act === 'hit') {
    const id = String(args?.id ?? '').trim()
    if (id === '') return { ok: false, error: 'hit 需要 id' }
    try { return { ok: true, ...recordHit(id, String(args?.session_id ?? '')) } }
    catch (error) { return { ok: false, error: String(error?.message ?? error) } }
  }
  if (act === 'log') return { ok: true, log: rulesLog() }
  return { ok: false, error: '未知 action，可用 list / compile / match / add / hit / log' }
}
