/**
 * Dreaming Lite：纠错建议的审核存储。
 *
 * 只做一件事：把「机械检测揪出的可疑记忆」一行一条存成待审报告，
 * 人明确勾选后才逐条落盘。这里不判断对错、不自动改记忆 ——
 * 证据由检测层给，决定由人给。
 *
 * 形状沿用 corrections.js 的成熟套路：坏行隔离、按 id 去重、按时间升序、超上限丢最旧。
 */
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { selfnoteRoot } from './store.js'
import { writeAtomic } from './atomic.js'
import { contentId } from './explain.js'

export const DREAMS_PATH = join(selfnoteRoot(), 'dreams.jsonl')
const MAX_DREAMS = 200
const VALID_ACTIONS = ['confirm', 'downgrade', 'correct', 'add', 'conflict', 'merge', 'retire']
const VALID_STATUS = ['pending', 'accepted', 'rejected']

function normalizeText(value) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

/** dream_id：同一条建议（同 action + 同目标 + 同证据位置）重扫是同一个 id。 */
export function dreamId(input = {}) {
  const action = String(input.action ?? '')
  const target = input.target && typeof input.target === 'object' ? input.target : {}
  const ev = input.evidence && typeof input.evidence === 'object' ? input.evidence : {}
  const sessionId = String(input.sessionId ?? ev.sessionId ?? '')
  const index = Number(input.index ?? ev.index ?? 0)
  const key = String(target.id ?? target.key ?? '')
  return createHash('sha1')
    .update(`${action}|${String(target.kind ?? '')}|${key}|${sessionId}|${index}`)
    .digest('hex')
    .slice(0, 12)
}

function normalizeDream(raw) {
  if (raw === null || typeof raw !== 'object') return null
  const target = raw.target && typeof raw.target === 'object' ? raw.target : {}
  const evidence = raw.evidence && typeof raw.evidence === 'object' ? raw.evidence : {}
  const id = String(raw.dream_id ?? '').trim()
  if (id === '') return null
  return {
    dream_id: id,
    created: String(raw.created ?? ''),
    target: { kind: String(target.kind ?? ''), id: String(target.id ?? ''), key: String(target.key ?? '') },
    action: VALID_ACTIONS.includes(raw.action) ? raw.action : '',
    old: String(raw.old ?? ''),
    new: String(raw.new ?? ''),
    evidence: { sessionId: String(evidence.sessionId ?? ''), index: Number(evidence.index ?? 0), quote: String(evidence.quote ?? '') },
    confidence: typeof raw.confidence === 'number' ? raw.confidence : 0,
    reason: String(raw.reason ?? ''),
    hint: String(raw.hint ?? ''),
    status: VALID_STATUS.includes(raw.status) ? raw.status : 'pending',
    // 附加字段（conflict 两边互指、merge 取代关系）——不扩状态枚举，用附加字段表达（OW C1 决定）
    ...(raw.conflictWith ? { conflictWith: String(raw.conflictWith) } : {}),
    ...(raw.oldExpired === true ? { oldExpired: true } : raw.oldExpired === false ? { oldExpired: false } : {}),
    ...(raw.conflictDate ? { conflictDate: String(raw.conflictDate) } : {}),
    ...(raw.supersededBy ? { supersededBy: String(raw.supersededBy) } : {}),
  }
}

let pendingBadRows = []
function flushBadRows() {
  if (pendingBadRows.length === 0) return
  const file = join(selfnoteRoot(), `dreams.bad-${Date.now().toString(36)}-${process.pid}.jsonl`)
  writeAtomic(file, pendingBadRows.join('\n') + '\n')
  pendingBadRows = []
}

export function readDreams() {
  if (!existsSync(DREAMS_PATH)) return []
  const list = []
  for (const line of readFileSync(DREAMS_PATH, 'utf8').split('\n')) {
    const text = line.trim()
    if (text === '') continue
    try {
      const entry = normalizeDream(JSON.parse(text))
      if (entry !== null) list.push(entry)
      else if (!pendingBadRows.includes(text)) pendingBadRows.push(text)
    } catch {
      if (!pendingBadRows.includes(text)) pendingBadRows.push(text)
    }
  }
  return list
}

export function writeDreams(list) {
  const normalized = list.map((entry) => normalizeDream(entry)).filter((e) => e !== null)
  const rows = normalized.map((entry) => JSON.stringify(entry))
  writeAtomic(DREAMS_PATH, rows.length === 0 ? '' : rows.join('\n') + '\n')
  flushBadRows()
}

function withId(raw) {
  const base = raw && typeof raw === 'object' ? raw : {}
  const id = String(base.dream_id ?? '').trim() || dreamId(base)
  return { ...base, dream_id: id, created: String(base.created ?? new Date().toISOString()) }
}

function compare(a, b) {
  const left = String(a.created ?? '')
  const right = String(b.created ?? '')
  if (left !== right) return left < right ? -1 : 1
  return String(a.dream_id) < String(b.dream_id) ? -1 : String(a.dream_id) > String(b.dream_id) ? 1 : 0
}

/** 追加建议。按 dream_id 去重、按 created 升序、超 200 丢最旧；返回真正新增数。 */
export function appendDreams(items = []) {
  const byId = new Map()
  for (const entry of readDreams()) byId.set(entry.dream_id, entry)
  let added = 0
  for (const raw of items) {
    const withIdentity = withId(raw)
    const entry = normalizeDream(withIdentity)
    if (entry === null) continue
    if (byId.has(entry.dream_id)) continue
    byId.set(entry.dream_id, entry)
    added += 1
  }
  if (added === 0) return 0
  const list = [...byId.values()].sort(compare)
  const trimmed = list.length > MAX_DREAMS ? list.slice(list.length - MAX_DREAMS) : list
  writeDreams(trimmed)
  return added
}

function encodeCursor(entry) {
  return Buffer.from(`${entry.created}|${entry.dream_id}`, 'utf8').toString('base64')
}
function decodeCursor(cursor) {
  if (typeof cursor !== 'string' || cursor === '') return null
  const raw = Buffer.from(cursor, 'base64').toString('utf8')
  const sep = raw.lastIndexOf('|')
  if (sep <= 0 || sep === raw.length - 1) return null
  return { created: raw.slice(0, sep), dream_id: raw.slice(sep + 1) }
}

/** 翻页：默认只给 pending（人还没裁决的），total 保留全部供审计。 */
export function listDreams({ cursor = null, limit = 30, status = 'pending' } = {}) {
  const all = readDreams().sort(compare)
  const pool = status === 'all' ? all : all.filter((e) => e.status === status)
  const mark = decodeCursor(cursor)
  const rest = mark === null ? pool : pool.filter((e) => compare(e, mark) > 0)
  const n = Number(limit)
  const size = n === 0 ? 0 : Math.max(1, n || 30)
  const items = rest.slice(0, size)
  const nextCursor = items.length > 0 && rest.length > items.length ? encodeCursor(items[items.length - 1]) : null
  return { items, nextCursor, total: all.length, pending: all.filter((e) => e.status === 'pending').length }
}

/** 标记审核结果。返回真正改动数。 */
export function setDreamStatus(ids, status) {
  if (!VALID_STATUS.includes(status)) return 0
  const wanted = new Set((Array.isArray(ids) ? ids : [ids]).map((id) => String(id)))
  const list = readDreams()
  let marked = 0
  for (const entry of list) {
    if (!wanted.has(entry.dream_id) || entry.status === status) continue
    entry.status = status
    marked += 1
  }
  if (marked > 0) writeDreams(list)
  return marked
}

/* ================= 五类机械检测 ================= */

const DAY = 86400000
const TEMPORAL_WORDS = ['目前', '现行', '今年', '现在', '当前', '如今', '现阶段', '暂时', ' lately']
const OPPOSITES = [
  ['用', '不用'], ['是', '不是'], ['要', '不要'],
  ['启用', '不启用'], ['支持', '不支持'], ['同意', '不同意'],
]
const SECRET_PATTERN = /(token|api[_-]?key|password|passwd|secret|credential)\s*[=:]\s*(\S+)/gi

/** 密钥只按名字指代，值换成 <redacted> —— 报告要给人看，不能把密钥又抄一遍。 */
export function redactSecrets(text) {
  return String(text ?? '').replace(SECRET_PATTERN, (_m, name) => `${name}=<redacted>`)
}

function correction(input = {}) {
  return {
    action: '',
    target: { kind: '', id: '', key: '' },
    old: '',
    new: '',
    evidence: { sessionId: '', index: 0, quote: '' },
    confidence: 0,
    reason: '',
    hint: '',
    ...input,
  }
}

/** 1. 引用失效：citation 核不回（会话/记录不在，或引文已改）→ downgrade（绝不删）。quote 也交给 checkCitation，让「会话还在但原话被改」同样被抓到。 */
export function detectStaleCitations({ facts = [], sessions = [], checkCitation = () => ({ ok: false }) } = {}) {
  const out = []
  for (const fact of facts) {
    if (!fact || typeof fact !== 'object') continue
    const cite = fact.citation && typeof fact.citation === 'object' ? fact.citation : {}
    if (String(cite.sessionId ?? '') === '') continue
    const hasQuote = typeof cite.quote === 'string' && cite.quote !== ''
    const check = checkCitation({
      sessionId: cite.sessionId,
      index: Number(cite.index ?? 0),
      date: cite.date,
      ...(hasQuote ? { quote: cite.quote } : {}),
    })
    if (check && check.ok === true) continue
    out.push(correction({
      action: 'downgrade',
      target: { kind: 'fact', id: String(fact.id ?? '') },
      old: String(fact.text ?? ''),
      evidence: {
        sessionId: String(cite.sessionId),
        index: Number(cite.index ?? 0),
        ...(hasQuote ? { quote: cite.quote } : {}),
      },
      confidence: 0.95,
      reason: `证据无法核对：${check?.error ?? '会话或记录已不存在'}`,
    }))
  }
  return out
}

/** 2. 过期：approved + created 超 180 天 + 正文含时效词。不用 heat，不碰 retired。 */
export function detectExpired({ facts = [], notes = [], now = Date.now(), noteTtlDays = 14 } = {}) {
  const out = []
  for (const fact of facts) {
    if (!fact || typeof fact !== 'object') continue
    if (String(fact.status ?? '') !== 'approved') continue
    const created = Date.parse(String(fact.created ?? ''))
    if (!Number.isFinite(created) || now - created <= 180 * DAY) continue
    const text = String(fact.text ?? '')
    if (!TEMPORAL_WORDS.some((word) => text.includes(word))) continue
    out.push(correction({
      action: 'retire',
      target: { kind: 'fact', id: String(fact.id ?? '') },
      old: text,
      confidence: 0.7,
      reason: '带时效词且超过 180 天未复核，请确认是否仍成立',
    }))
  }
  // notes 侧：稳定型写得再稳，带时效词且远超临时保质期（默认 4 倍）也该回头看。
  const noteWindow = Math.max(1, Number(noteTtlDays) || 14) * 4 * DAY
  for (const note of notes) {
    if (!note || typeof note !== 'object') continue
    const tier = String(note.tier ?? '')
    if (tier !== 'stable' && tier !== 'core') continue
    const created = Date.parse(`${String(note.date ?? '')}T00:00:00Z`)
    if (!Number.isFinite(created) || now - created <= noteWindow) continue
    const text = String(note.text ?? '')
    if (!TEMPORAL_WORDS.some((word) => text.includes(word))) continue
    out.push(correction({
      action: 'retire',
      target: { kind: 'note', key: String(note.key ?? ''), id: String(note.key ?? '') },
      old: text,
      confidence: 0.6,
      reason: `带时效词且超过 ${Math.round(noteWindow / DAY)} 天，请确认是否仍成立`,
    }))
  }
  return out
}

/** 3. 重复：notes 同 key 即报（key 是唯一标识，出现两行本身就是异常）；facts 用 NFKC + 空白折叠比正文。 */
export function detectDuplicates({ notes = [], facts = [] } = {}) {
  const out = []
  const seenKeys = new Set()
  for (const note of notes) {
    if (!note || typeof note !== 'object') continue
    const key = String(note.key ?? '').trim()
    if (key === '') continue
    if (seenKeys.has(key)) {
      out.push(correction({
        // 同 key 的 note 重复没有可靠的对错可判：合并要「保留哪条」的正文，
        // scan 给不出来（new 恒为空），出 merge 只会让「采纳」必然失败。
        // 与 conflict 未过期同类处理：只提示，交给人去设置页删多余那条。
        action: 'confirm',
        target: { kind: 'note', key },
        old: String(note.text ?? ''),
        confidence: 0.9,
        reason: `同 key（${key}）出现重复行，请在设置页删掉多余那条`,
        hint: '这条只提示，采纳等于「知道了」，不会自动改自述',
      }))
      continue
    }
    seenKeys.add(key)
  }
  const seenFacts = new Map()
  for (const fact of facts) {
    if (!fact || typeof fact !== 'object') continue
    const norm = normalizeText(fact.text)
    if (norm === '') continue
    if (seenFacts.has(norm)) {
      out.push(correction({
        action: 'merge',
        target: { kind: 'fact', id: String(fact.id ?? '') },
        old: String(fact.text ?? ''),
        new: seenFacts.get(norm),
        confidence: 0.9,
        reason: '同正文的重复事实，请确认合并',
      }))
      continue
    }
    seenFacts.set(norm, String(fact.id ?? ''))
  }
  return out
}

/**
 * 4. 对立：同一 key/topic + 整词否定对立才报。纯字面，不做语义推断（宁漏勿误）。
 * 两边都留、不改状态；conflictWith 指向另一条原文。
 */
/**
 * 这条记忆是不是已经「过期」到可以被新说法顶掉了。
 * 只认能证明的：note 看日期，fact 看是不是已采纳 + 创建日期。
 */
function expiredSince(entry, kind, now) {
  const limit = 180 * DAY
  const raw = String(kind === 'fact' ? entry?.created ?? '' : entry?.date ?? '')
  const stamp = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00Z` : raw)
  if (!Number.isFinite(stamp)) return false
  if (kind === 'fact' && String(entry?.status ?? '') !== 'approved') return false
  if (Number(now) - stamp < limit) return false
  // 「老」不等于「过期」：长期偏好本来就该一直有效。
  // 只有原文自己写了时效词（目前 / 今年 / 暂时…），才说明它当时是限时的、现在可能变了。
  const text = `${String(entry?.text ?? '')} ${String(entry?.title ?? '')}`
  return TEMPORAL_WORDS.some((word) => text.includes(word))
}

export function detectConflicts({ notes = [], facts = [], now = Date.now() } = {}) {
  const out = []
  const pairs = (list, kind) => {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i]
        const b = list[j]
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object') continue
        const keyA = String(a.key ?? '')
        const keyB = String(b.key ?? '')
        if (keyA === '' || keyA !== keyB) continue
        const textA = String(a.text ?? '')
        const textB = String(b.text ?? '')
        for (const [pos, neg] of OPPOSITES) {
          const aPos = textA.includes(pos) && !textA.includes(neg)
          const bNeg = textB.includes(neg)
          const bPos = textB.includes(pos) && !textB.includes(neg)
          const aNeg = textA.includes(neg)
          if ((aPos && bNeg) || (bPos && aNeg)) {
            const target = aPos ? a : b
            const other = aPos ? b : a
            out.push(correction({
              action: 'conflict',
              // 自动档只在「旧的那条已经过期」时才敢动手（只留新的）；没过期就得人来判。
              oldExpired: expiredSince(target, kind, now),
              target: { kind, id: String(target.id ?? ''), key: keyA },
              old: String(target.text ?? ''),
              conflictWith: String(other.text ?? ''),
              conflictDate: String(other.date ?? other.created ?? ''),
              confidence: 0.8,
              reason: `同 key（${keyA}）出现「${pos}」与「${neg}」的对立，两边都留、请人工判断`,
              hint: '可用 wiki_context 查证这条',
            }))
            break
          }
        }
      }
    }
  }
  pairs(notes, 'note')
  pairs(facts, 'fact')
  return out
}

/** 5. 会话级残留：note.session（12hex）与 session.id 的短哈希比对，90 天无活动才提示。 */
export function detectSessionResidue({ notes = [], sessions = [], now = Date.now(), inactivityDays = 90 } = {}) {
  const out = []
  const byToken = new Map()
  for (const session of sessions) {
    if (!session || typeof session !== 'object') continue
    byToken.set(contentId(String(session.id ?? '')), session)
  }
  for (const note of notes) {
    if (!note || typeof note !== 'object') continue
    const token = String(note.session ?? '').trim()
    if (!/^[0-9a-f]{12}$/.test(token)) continue
    const session = byToken.get(token)
    if (!session) continue
    const mtime = Number(session.mtime ?? 0)
    if (!Number.isFinite(mtime) || now - mtime <= inactivityDays * DAY) continue
    out.push(correction({
      action: 'confirm',
      target: { kind: 'note', id: '' },
      old: String(note.text ?? ''),
      evidence: { sessionId: String(session.id ?? ''), index: 0 },
      confidence: 0.75,
      reason: '会话级记忆的来源会话已超过 ' + inactivityDays + ' 天无活动，请确认是否归档（本建议只提示，不自动落盘）',
    }))
  }
  return out
}

/* ================= 类型化更正准入 ================= */

const ADMIT_ACTIONS = new Set(['correct', 'merge'])

/**
 * 单值口头更正的机读准入判定：
 *   - 只有单值更正（非整包替换）、old/new 明确、出处完整、目标唯一才 allowed（mode=value）
 *   - 语义变化（整包替换签名）→ meaning-change
 *   - 缺参数 / 出处 → missing-params
 *   - 目标不唯一 → ambiguous-target
 * 结果纯机读：allowed / reason(code) / mode；不改条目、不写盘。
 */
export function admitDreamCorrection(row) {
  const action = String(row?.action ?? '')
  if (!ADMIT_ACTIONS.has(action)) return { allowed: false, reason: 'not-correction' }

  const target = row.target && typeof row.target === 'object' ? row.target : {}
  const kind = String(target.kind ?? '')
  const hasId = String(target.id ?? '').trim() !== ''
  const hasKey = String(target.key ?? '').trim() !== ''
  const targetCount = (kind === 'note' ? (hasKey ? 1 : 0) : (hasId ? 1 : 0))
  if (targetCount !== 1) return { allowed: false, reason: 'ambiguous-target' }

  const newText = String(row.new ?? '')
  // new 是落盘动作的唯一必需值；old 缺失属旧结构条目，按单值更正兼容放行
  if (newText.trim() === '') return { allowed: false, reason: 'missing-params' }

  // 出处可选：无 citation 的旧条目照旧放行（与 assertCitation 的无出处放行一致）；
  // 只有「给了 sessionId 却给不出合法 index」才算参数不齐。
  const evidence = row.evidence && typeof row.evidence === 'object' ? row.evidence : {}
  if (String(evidence.sessionId ?? '').trim() !== '') {
    const index = Number(evidence.index ?? 0)
    if (!Number.isInteger(index) || index < 0) return { allowed: false, reason: 'missing-params' }
  }

  if (looksLikeReplace(newText)) return { allowed: false, reason: 'meaning-change' }

  return { allowed: true, mode: 'value' }
}

/** 整包替换签名：JSON 对象/数组、KV 集合、或是换行多字段块，视为语义变化而非单值更正。 */
function looksLikeReplace(text) {
  const t = String(text ?? '').trim()
  if (/^[{[]/.test(t)) return true
  if (/(?:^|\n)\s*[\w-]+\s*[:=]\s*\S/.test(t)) return true
  if (t.includes('\n') && t.split(/\n/).filter((x) => x.trim() !== '').length > 1) return true
  return false
}

/**
 * 批量门：对 correction 类条目做准入判定。
 *  - allowed → 原样返回并注入 admission='value'
 *  - 拒绝 → 降级为 confirm（只提示），带 admission=code + 机读 hint，不写记忆
 *  - 非 correction 条目 → 原样返回（不干预既有检测）
 */
export function admitDreamCorrections(rows = []) {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    if (!row || typeof row !== 'object' || !ADMIT_ACTIONS.has(String(row.action ?? ''))) return row
    const verdict = admitDreamCorrection(row)
    if (verdict.allowed) return { ...row, admission: 'value' }
    return {
      ...row,
      action: 'confirm',
      admission: verdict.reason,
      hint: String(row.hint ?? '') || '这条只提示，采纳等于「知道了」，不会自动改自述',
    }
  })
}

/**
 * scan 用：只给更正类条目注入机读 admission，不降级 action。
 * 降级是人工审核层的动作，扫描报告须保留原始 action 分类（summary 计数依赖它）。
 */
function annotateDreamCorrections(rows = []) {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    if (!row || typeof row !== 'object' || !ADMIT_ACTIONS.has(String(row.action ?? ''))) return row
    const verdict = admitDreamCorrection(row)
    return { ...row, admission: verdict.allowed ? 'value' : verdict.reason }
  })
}

/* ================= 编排：扫描 → 五类检测 → 待审报告 ================= */

const defaultIo = () => ({
  readNotes: () => ([]),
  readFacts: () => ([]),
  listSessions: () => ([]),
  readSession: (session) => (session && session.records ? session : { records: [] }),
  checkCitation: () => ({ ok: false, error: '未提供 checkCitation' }),
})

/**
 * 跑一次 dreaming：读最近 N 个会话 + notes/facts，五类机械检测汇总成待审报告。
 * 只append 报告、不改任何记忆；每条建议必须人审后逐条 apply。
 * transcripts 不当指令：只读文件、不进 prompt（这里干脆不读正文，只用 checkCitation 核证据）。
 */
export function scan({ sessionCount = 20, now = Date.now(), io = {} } = {}) {
  const port = { ...defaultIo(), ...io }
  let sessions = []
  try { sessions = port.listSessions().slice(0, Math.max(0, Number(sessionCount) || 0)) } catch { sessions = [] }
  let notes = []
  let facts = []
  try { notes = port.readNotes() ?? [] } catch { notes = [] }
  try { facts = port.readFacts() ?? [] } catch { facts = [] }

  // 输入前提：连一份可检测的记忆都没有，就别假装扫过了。
  // 这与「有输入但没查出问题」是两件事，必须分开报。
  const hasNotes = Array.isArray(notes) && notes.length > 0
  const hasFacts = Array.isArray(facts) && facts.length > 0
  const emptySummary = { stale: 0, expired: 0, duplicate: 0, conflict: 0, residue: 0 }
  if (!hasNotes && !hasFacts) {
    return {
      ok: false,
      error: '没有可检测的记忆：notes 与 facts 都是空的，先写点东西再来扫',
      added: 0,
      scanned: sessions.length,
      summary: emptySummary,
      skipped: { stale: 'no-input', expired: 'no-input', duplicate: 'no-input', conflict: 'no-input', residue: 'no-input' },
    }
  }

  const detected = [
    ...detectStaleCitations({ facts, sessions, checkCitation: port.checkCitation }),
    ...detectExpired({ facts, notes, now }),
    ...detectDuplicates({ notes, facts }),
    ...detectConflicts({ notes, facts }),
    ...detectSessionResidue({ notes, sessions, now }),
  ]

  // 类型化准入：给更正类条目注入机读 admission；action 分类与既有 summary 语义保持不变
  const admitted = annotateDreamCorrections(detected)

  const summary = { stale: 0, expired: 0, duplicate: 0, conflict: 0, residue: 0 }
  const actionKey = { downgrade: 'stale', retire: 'expired', merge: 'duplicate', conflict: 'conflict', confirm: 'residue' }
  const created = new Date(now).toISOString()
  const rows = admitted.map((d) => {
    const action = String(d.action ?? '')
    if (actionKey[action]) summary[actionKey[action]] += 1
    const ev = d.evidence && typeof d.evidence === 'object' ? d.evidence : {}
    const raw = {
      ...d,
      created,
      status: 'pending',
      dream_id: dreamId({ action, target: d.target, sessionId: ev.sessionId, index: ev.index }),
    }
    return redactSecretsInDream(raw)
  })
  const added = appendDreams(rows)

  // 每类检测各自的输入前提：没有对应输入时明确标 no-input，而不是记一个 0 让人误以为「查过了没问题」。
  const skipped = {
    stale: facts.some((f) => f && f.citation) ? '' : 'no-input',
    expired: facts.some((f) => f?.status === 'approved') || notes.some((n) => n && n.date) ? '' : 'no-input',
    duplicate: notes.some((n) => n?.key) || hasFacts ? '' : 'no-input',
    conflict: notes.some((n) => n?.key) ? '' : 'no-input',
    residue: notes.some((n) => n?.session) ? '' : 'no-input',
  }
  return { ok: true, added, scanned: sessions.length, summary, skipped }
}

/** 对一条 correction 的所有文本字段脱敏（new/old/reason/quote/目标文本）。 */
function redactSecretsInDream(raw) {
  const clean = (v) => redactSecrets(v)
  return {
    ...raw,
    old: clean(raw.old),
    new: clean(raw.new),
    reason: clean(raw.reason),
    hint: clean(raw.hint),
    conflictWith: clean(raw.conflictWith),
    supersededBy: clean(raw.supersededBy),
    evidence: { ...(raw.evidence ?? {}), quote: clean(raw.evidence?.quote) },
    target: raw.target && typeof raw.target === 'object'
      ? { ...raw.target, id: clean(raw.target.id), key: clean(raw.target.key) }
      : raw.target,
  }
}

/* ================= 落盘：人审后逐条 apply ================= */

/** 写函数返回对象且明确 ok:false 才算失败；数字/undefined（测试 spy）向后兼容视为成功。 */
function writeOk(result, errors) {
  if (result && typeof result === 'object' && result.ok === false) {
    errors.push(String(result.error ?? 'write failed'))
    return false
  }
  return true
}

/**
 * 把人勾选的 dream 逐条落到记忆上。apply 是外部注入的一组写函数
 * （setFactStatus / setFactText / stageFact / readNotes / updateNote），
 * 本模块不直接 import 写路径，保持 dream 层无副作用、可单测。
 *
 * 铁律：
 *   - ids 为空 → 零回调、零落盘（人没勾就不动）
 *   - 只处理 status==='pending' 的条目；未知 id 进 failed，不静默吞
 *   - note 类 correct 用 readNotes 找下标 → updateNote，meta 绝不传 key/session，
 *     否则会把会话级条目的 @session 标记抹掉（OW「别让功能相互冲突」）
 *   - downgrade 只降到 candidate，不删；conflict / confirm 不改状态不猜对错
 *   - 成功后标 accepted；某条回调抛错只让那条 failed，不影响别的
 */
/**
 * A3：按 id 改正文 / 归属（correct / merge）前，若建议自带出处就先验一次。
 * 这是防「dreams.jsonl 被塞一条伪造的正确/合并，无出处直接改记忆」。
 * 收窄说明：downgrade 的证据本身就是「核不回的 citation」，强制校验会误伤核心功能；
 * retire / conflict 是状态操作且大多无 citation、可回滚。故只对 correct / merge 生效。
 * 无 citation 的检测（如 detectDuplicates 的 merge）照旧放行——没有出处可验，不制造假门槛。
 */
function assertCitation(row, apply) {
  const ev = row.evidence && typeof row.evidence === 'object' ? row.evidence : {}
  const sessionId = String(ev.sessionId ?? '')
  if (sessionId === '' || typeof apply.checkCitation !== 'function') return
  const check = apply.checkCitation({
    sessionId,
    index: Number(ev.index ?? 0),
    date: ev.date,
    ...(ev.seq !== undefined ? { seq: Number(ev.seq) } : {}),
    ...(String(ev.quote ?? '') !== '' ? { quote: String(ev.quote) } : {}),
  })
  if (!check || check.ok !== true) {
    throw new Error('出处无法核对，拒绝改动记忆：' + String(check?.error ?? 'citation 失效'))
  }
}

export function applyDreams({ ids = [], apply = {}, now = Date.now() } = {}) {
  const result = { ok: true, applied: 0, failed: 0, errors: [], changes: [] }
  const idList = Array.isArray(ids) ? ids.map((x) => String(x ?? '').trim()).filter(Boolean) : []
  if (idList.length === 0) return result

  const all = readDreams()
  const byId = new Map(all.map((r) => [r.dream_id, r]))
  const appliedIds = []

  for (const id of idList) {
    const row = byId.get(id)
    if (!row || row.status !== 'pending') {
      result.failed += 1
      result.errors.push({ dream_id: id, error: 'not found or not pending' })
      continue
    }
    const t = row.target && typeof row.target === 'object' ? row.target : {}
    const kind = String(t.kind ?? '')
    const action = String(row.action ?? '')
    const meta = { reason: row.reason, dream_id: id }
    const localErrors = []
    try {
      const verdict = admitDreamCorrection(row)
      if (!verdict.allowed && (action === 'correct' || action === 'merge')) {
        // 缺保留值沿用原文案，避免改变下游既有的具体错误信息契约
        if (verdict.reason === 'missing-params' && action === 'merge' && kind === 'note') {
          throw new Error('note merge 缺少保留文本')
        }
        throw new Error('更正准入拒绝：' + verdict.reason)
      }
      switch (action) {
        case 'downgrade':
          if (kind !== 'fact') throw new Error('note 目标没有「降级」这个状态，只能由人判断')
          if (!writeOk(apply.setFactStatus?.(String(t.id ?? ''), 'candidate', meta), localErrors)) throw new Error(localErrors[0])
          result.changes.push({ kind: 'fact', id: String(t.id ?? ''), from: 'approved', to: 'candidate' })
          break
        case 'retire':
          if (kind !== 'fact') throw new Error('note 目标不支持自动退役，请在待确认区人工处理')
          if (!writeOk(apply.setFactStatus?.(String(t.id ?? ''), 'retired', meta), localErrors)) throw new Error(localErrors[0])
          result.changes.push({ kind: 'fact', id: String(t.id ?? ''), from: 'approved', to: 'retired' })
          break
        case 'correct':
          assertCitation(row, apply)
          if (kind === 'fact') {
            const pool = apply.readFacts?.() ?? []
            const rowBefore = pool.find((f) => f && String(f.id ?? '') === String(t.id ?? ''))
            const beforeText = String(rowBefore?.text ?? '')
            if (!writeOk(apply.setFactText?.(String(t.id ?? ''), String(row.new ?? ''), meta), localErrors)) throw new Error(localErrors[0])
            result.changes.push({ kind: 'fact', id: String(t.id ?? ''), from: String(rowBefore?.status ?? ''), beforeText, to: String(row.new ?? '') })
          } else if (kind === 'note') {
            const notes = apply.readNotes?.() ?? []
            const idx = notes.findIndex((n) => n && String(n.key ?? '') === String(t.key ?? ''))
            if (idx < 0) throw new Error('note key not found')
            const beforeText = String(notes[idx]?.text ?? '')
            // meta 只带说明，绝不传 key/session —— 否则抹掉会话级条目的 @session 标记
            if (!writeOk(apply.updateNote?.(idx, String(row.new ?? ''), {}, meta), localErrors)) throw new Error(localErrors[0])
            // A2：记账带原文快照，否则撤销时无法把 note 正文写回去
            result.changes.push({ kind: 'note', id: String(t.key ?? ''), beforeText, to: String(row.new ?? '') })
          } else {
            throw new Error('correct 的 target.kind 只能是 fact / note')
          }
          break
        case 'add': {
          // stageFact 强制要求 citation：从报告 evidence 同源构造，否则这条必失败
          const ev = row.evidence && typeof row.evidence === 'object' ? row.evidence : {}
          const citation = { sessionId: String(ev.sessionId ?? ''), index: Number(ev.index ?? 0) }
          if (!writeOk(apply.stageFact?.({ text: String(row.new ?? ''), kind: 'fact', reason: row.reason, citation }), localErrors)) throw new Error(localErrors[0])
          break
        }
        case 'merge': {
          assertCitation(row, apply)
          // supersededBy 优先取显式字段，否则从 new（保留条 id）派生——scan 的 detectDuplicates 只写 new
          const keepId = String(row.supersededBy ?? row.new ?? '').trim()
          if (kind === 'fact') {
            if (!keepId) throw new Error('merge 缺少保留条 id')
            const pool = apply.readFacts?.() ?? []
            const beforeStatus = String(pool.find((f) => f && String(f.id ?? '') === String(t.id ?? ''))?.status ?? 'approved')
            if (!writeOk(apply.setFactStatus?.(String(t.id ?? ''), 'retired', { ...meta, supersededBy: keepId }), localErrors)) throw new Error(localErrors[0])
            result.changes.push({ kind: 'fact', id: String(t.id ?? ''), from: beforeStatus, to: 'retired' })
          } else if (kind === 'note') {
            // note merge 必须有明确的保留文本；没有就是空操作，宁可 failed 也不静默标 accepted
            const keepText = String(row.new ?? '').trim()
            if (!keepText) throw new Error('note merge 缺少保留文本')
            const notes = apply.readNotes?.() ?? []
            const idx = notes.findIndex((n) => n && String(n.key ?? '') === String(t.key ?? ''))
            if (idx < 0) throw new Error('note key not found')
            const beforeText = String(notes[idx]?.text ?? '')
            if (!writeOk(apply.updateNote?.(idx, keepText, {}, meta), localErrors)) throw new Error(localErrors[0])
            result.changes.push({ kind: 'note', id: String(t.key ?? ''), beforeText, to: keepText })
          } else {
            throw new Error('merge 的 target.kind 只能是 fact / note')
          }
          break
        }
        case 'conflict': {
          // 只有「旧的已经过期」才敢替人做决定：留新的、退旧的。
          // 没过期说明两边都还站得住，交给人判——猜错一次就是长期记忆被写坏。
          if (row.oldExpired !== true) break
          if (kind !== 'fact') throw new Error('note 目标的冲突需要人工判断，不能自动取舍')
          const newText = String(row.conflictWith ?? row.new ?? '').trim()
          if (newText === '') throw new Error('conflict 缺新说法正文，无法定位要保留的那条')
          const pool = apply.readFacts?.() ?? []
          const stale = String(t.id ?? '')
          const fresh = pool.find((f) => f && String(f.text ?? '') === newText && String(f.id ?? '') !== stale)
          if (!fresh) throw new Error('conflict 找不到新说法对应的记忆，可能在别处已被改掉')
          if (!writeOk(apply.setFactStatus?.(stale, 'retired', { ...meta, supersededBy: String(fresh.id ?? '') }), localErrors)) throw new Error(localErrors[0])
          // A2：第一条已落盘就先记账；第二条失败不能把第一条的改动从账本抹掉
          result.changes.push({ kind: 'fact', id: stale, from: 'approved', to: 'retired' })
          if (!writeOk(apply.setFactStatus?.(String(fresh.id ?? ''), 'approved', meta), localErrors)) throw new Error(localErrors[0])
          result.changes.push({ kind: 'fact', id: String(fresh.id ?? ''), from: String(fresh.status ?? 'candidate'), to: 'approved' })
          break
        }
        case 'confirm':
          // 只提示、不改记忆：会话残留这类事没有可靠的对错可判
          break
        default:
          throw new Error('unknown action: ' + action)
      }
      appliedIds.push(id)
      result.applied += 1
    } catch (err) {
      result.failed += 1
      result.errors.push({ dream_id: id, error: String(err?.message ?? err) })
    }
  }

  if (appliedIds.length > 0) {
    setDreamStatus(appliedIds, 'accepted')
    // read-back：确认裁决态真写进去了，没写进去的退回 failed（spec 5.6）
    const after = new Map(readDreams().map((r) => [r.dream_id, r.status]))
    for (const id of appliedIds) {
      if (after.get(id) !== 'accepted') {
        result.applied -= 1
        result.failed += 1
        result.errors.push({ dream_id: id, error: 'read-back: 未能标记 accepted' })
      }
    }
  }
  result.ok = result.failed === 0
  return result
}
