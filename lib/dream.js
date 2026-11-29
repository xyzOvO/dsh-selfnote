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
  const size = Math.max(1, Number(limit) || 30)
  const items = rest.slice(0, size)
  const nextCursor = rest.length > items.length ? encodeCursor(items[items.length - 1]) : null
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
