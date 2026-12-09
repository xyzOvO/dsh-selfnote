/**
 * 长期记忆的规则层核心。
 *
 * 规则由 approved 记忆条目编译而来，编译结果直接是 approved、当轮即参与 matchRules 命中
 * （自动挡默认开启，编译即生效）。手工 add 的规则仍是 candidate，需跨两会话命中两次转正。
 * 每次 compile 写回前留一份 .bak-before-compile 备份，误编译可手工还原。
 *
 * 所有路径以 selfnoteRoot 为根：优先 DSH_SELFNOTE_DIR，缺省 ~/.dsh/selfnote。
 */

import { createHash } from 'node:crypto'
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { writeAtomic } from './atomic.js'

/* ------------------------------ 路径 ------------------------------ */

function selfnoteRoot() {
  const env = String(process.env.DSH_SELFNOTE_DIR ?? '').trim()
  return env === '' ? join(homedir(), '.dsh', 'selfnote') : env
}

export const rulesPath = () => join(selfnoteRoot(), 'rules.jsonl')
const logPath = () => join(selfnoteRoot(), 'rules-log.jsonl')

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

/* ------------------------------ 读写 ------------------------------ */

export function readRules() {
  let raw
  try {
    raw = readFileSync(rulesPath(), 'utf8')
  } catch {
    return []
  }
  const out = []
  for (const line of String(raw).split('\n')) {
    const text = line.trim()
    if (text === '') continue
    try {
      const obj = JSON.parse(text)
      if (obj !== null && typeof obj === 'object' && typeof obj.id === 'string') out.push(obj)
    } catch {
      /* 坏行跳过，不炸 */
    }
  }
  return out
}

export function writeRules(rules) {
  const list = Array.isArray(rules) ? rules : []
  ensureDir(dirname(rulesPath()))
  const text = list.map((rule) => JSON.stringify(rule)).join('\n')
  writeAtomic(rulesPath(), text === '' ? '' : text + '\n')
}

/** compile 写回前留备份；返回备份路径，规则库还不存在时返回 null。 */
export function backupRulesBeforeCompile() {
  const p = rulesPath()
  if (!existsSync(p)) return null
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const bak = p + '.bak-' + stamp + '-before-compile'
  copyFileSync(p, bak)
  return bak
}

/* ------------------------------  upsert ------------------------------ */

function makeId(trigger, action) {
  const basis = String(trigger ?? '') + '|' + String(action ?? '')
  return 'r-' + createHash('sha256').update(basis).digest('hex').slice(0, 12)
}

export function upsertRule(rule) {
  const input = rule && typeof rule === 'object' ? rule : {}
  const all = readRules()
  const id = typeof input.id === 'string' && input.id !== ''
    ? input.id
    : makeId(input.trigger, input.action)
  const idx = all.findIndex((r) => r.id === id)
  const base = idx >= 0 ? all[idx] : {}
  const now = new Date().toISOString()
  const next = {
    id,
    trigger: input.trigger ?? base.trigger ?? '',
    triggerTokens: Array.isArray(input.triggerTokens) ? input.triggerTokens.slice()
      : (Array.isArray(base.triggerTokens) ? base.triggerTokens.slice() : []),
    action: input.action ?? base.action ?? '',
    boundary: input.boundary ?? base.boundary ?? '',
    source: input.source ?? base.source ?? {},
    status: input.status ?? base.status ?? 'candidate',
    hits: input.hits ?? base.hits ?? 0,
    seenSessions: Array.isArray(input.seenSessions) ? input.seenSessions.slice()
      : (Array.isArray(base.seenSessions) ? base.seenSessions.slice() : []),
    createdAt: base.createdAt ?? now,
    updatedAt: now,
    origin: input.origin ?? base.origin ?? 'manual',
  }
  if (idx >= 0) all[idx] = next
  else all.push(next)
  writeRules(all)
  return next
}

/* ------------------------------ 编译 ------------------------------ */

/** 祈使 / 边界信号：只有带这类信号的记忆条目才值得编译成规则。 */
const IMPERATIVE_SIGNALS = [
  '先问', '必须', '一律', '不要', '涉及', '边界', '不可逆', '只写中性',
  '遇到', '除非', '除了', '否则', '才准', '才可', '禁止',
]

function hasSignal(text) {
  const value = String(text ?? '')
  return IMPERATIVE_SIGNALS.some((signal) => value.includes(signal))
}

/**
 * 失效记忆不编译：退役 / 被新条目改口（supersededBy）的 fact，
 * 即使文本带祈使信号也不能变成 approved 规则，否则旧口径会冒充现行约束。
 * 只认 memory.js 真写的字段，不臆造 conflictWith 之类。
 */
function isStaleFact(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false
  if (String(item.status ?? '') === 'retired') return true
  if (typeof item.supersededBy === 'string' && item.supersededBy !== '') return true
  if (item.retiredAt != null) return true
  return false
}

function textOf(item) {
  if (typeof item === 'string') return item
  if (item && typeof item === 'object') {
    return String(item.text ?? item.content ?? item.body ?? '')
  }
  return ''
}

function tokenize(text) {
  const value = String(text ?? '').toLowerCase()
  const tokens = []
  for (const match of value.matchAll(/[a-z0-9]+/g)) tokens.push(match[0])
  const cn = value.replace(/[^\u4e00-\u9fff]/g, '')
  for (let i = 0; i + 1 < cn.length; i += 1) tokens.push(cn.slice(i, i + 2))
  return [...new Set(tokens)]
}

export function compileFromMemory({ notes = [], facts = [], persona = '' } = {}) {
  const candidates = []
  for (const item of Array.isArray(notes) ? notes : []) {
    candidates.push({ text: textOf(item), source: item && item.source ? item.source : undefined })
  }
  for (const item of Array.isArray(facts) ? facts : []) {
    if (isStaleFact(item)) continue
    candidates.push({ text: textOf(item), source: item && item.source ? item.source : undefined })
  }
  if (persona !== '' && persona != null) candidates.push({ text: textOf(persona), source: undefined })

  const seen = new Set()
  const out = []
  for (const candidate of candidates) {
    const text = candidate.text.trim()
    if (text === '' || !hasSignal(text)) continue
    if (seen.has(text)) continue
    seen.add(text)
    const now = new Date().toISOString()
    out.push({
      id: makeId(text, text),
      trigger: text,
      triggerTokens: tokenize(text),
      action: text,
      boundary: '',
      source: candidate.source || { sessionId: '', index: -1, quote: text },
      status: 'approved',
      hits: 0,
      seenSessions: [],
      createdAt: now,
      updatedAt: now,
      origin: 'compiled',
    })
  }
  return out
}

/* ------------------------------ 匹配 ------------------------------ */

/** 独立实现的 bigrams（不 import capture.js）：去空白/标点后取 2-gram 集合。 */
function bigrams(text) {
  const value = String(text ?? '').toLowerCase().replace(/[\s\p{P}]/gu, '')
  const set = new Set()
  for (let i = 0; i + 1 < value.length; i += 1) set.add(value.slice(i, i + 2))
  if (value.length === 1) set.add(value)
  return set
}

export function matchRules(query, rules = [], { top = 5 } = {}) {
  const qGrams = bigrams(query)
  if (qGrams.size === 0) return []
  const scored = []
  for (const rule of Array.isArray(rules) ? rules : []) {
    if (!rule || rule.status !== 'approved') continue
    const tokens = Array.isArray(rule.triggerTokens) ? rule.triggerTokens.join(' ') : ''
    const rGrams = bigrams(String(rule.trigger ?? '') + ' ' + tokens)
    if (rGrams.size === 0) continue
    let shared = 0
    for (const gram of qGrams) if (rGrams.has(gram)) shared += 1
    const score = shared / Math.min(qGrams.size, rGrams.size)
    if (score > 0) scored.push({ rule, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, Math.max(0, Number(top) || 0))
}

/* ------------------------------ 命中与转正 ------------------------------ */

const LOCK_STALE_MS = 5_000
const LOCK_TIMEOUT_MS = 10_000

function sleep(ms) {
  const buf = new SharedArrayBuffer(4)
  try {
    Atomics.wait(new Int32Array(buf), 0, 0, ms)
  } catch {
    /* 不支持 Atomics.wait 的平台直接空转，靠循环重试 */
  }
}

/** openSync('wx') 互斥锁 + stale 清理；锁文件与目标同目录，用完即删。 */
function withRulesLock(fn) {
  const lock = rulesPath() + '.lock'
  ensureDir(dirname(lock))
  const deadline = Date.now() + LOCK_TIMEOUT_MS
  let fd = -1
  for (;;) {
    try {
      fd = openSync(lock, 'wx')
      break
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      try {
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) {
          unlinkSync(lock)
          continue
        }
      } catch {
        /* 别人刚删了：下一轮再抢 */
      }
      if (Date.now() > deadline) throw new Error('rules lock timeout: ' + lock)
      sleep(5)
    }
  }
  try {
    return fn()
  } finally {
    try { closeSync(fd) } catch { /* 已关则跳过 */ }
    try { unlinkSync(lock) } catch { /* 已被 stale 清理则跳过 */ }
  }
}

function appendLog(entry) {
  try {
    const file = logPath()
    ensureDir(dirname(file))
    appendFileSync(file, JSON.stringify(entry) + '\n', 'utf8')
  } catch {
    /* 日志失败不影响规则写入 */
  }
}

export function recordHit(id, sessionId) {
  return withRulesLock(() => {
    const all = readRules()
    const idx = all.findIndex((r) => r.id === id)
    if (idx < 0) throw new Error('rules: 找不到 id ' + id)
    const rule = all[idx]
    const now = new Date().toISOString()
    rule.hits = Number(rule.hits || 0) + 1
    const seen = Array.isArray(rule.seenSessions) ? rule.seenSessions.slice() : []
    if (sessionId && !seen.includes(sessionId)) seen.push(sessionId)
    rule.seenSessions = seen
    rule.updatedAt = now
    let promoted = false
    if (rule.status === 'candidate' && rule.hits >= 2 && seen.length >= 2) {
      rule.status = 'approved'
      promoted = true
    }
    writeRules(all)
    appendLog({ at: now, id, action: 'hit', promoted })
    return { promoted, rule }
  })
}

/* ------------------------------ 日志读取 ------------------------------ */

export function rulesLog() {
  try {
    return readFileSync(logPath(), 'utf8')
  } catch {
    return ''
  }
}
