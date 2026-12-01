import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { memoryRoot } from './memory.js'
import { writeAtomic } from './atomic.js'

/** 自动改动的账本：append-only，一行一条，可按 id 或整轮回滚。 */
export const MAX_UNDO = 2000

export const UNDO_PATH = () => join(memoryRoot(), 'undo.jsonl')

export function undoId(entry) {
  const target = entry?.target ?? {}
  // seq 让同一轮里对同一个 target 的两次改动也能各自回滚；老记录没有这维，照旧算
  const key = [entry?.runId ?? '', entry?.action ?? '', target.kind ?? '', target.id ?? '', entry?.at ?? '', entry?.seq ?? ''].join('|')
  return `undo-${createHash('sha1').update(key, 'utf8').digest('hex').slice(0, 12)}`
}

/** 读全部账本；坏行跳过，不抛错。 */
export function readUndo({ runId, limit } = {}) {
  const file = UNDO_PATH()
  if (!existsSync(file)) return []
  const rows = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const text = line.trim()
    if (text === '') continue
    let row
    try {
      row = JSON.parse(text)
    } catch {
      continue
    }
    if (!row || typeof row !== 'object' || typeof row.id !== 'string') continue
    if (runId !== undefined && row.runId !== runId) continue
    rows.push(row)
  }
  const size = Number(limit)
  return Number.isFinite(size) && size > 0 ? rows.slice(-size) : rows
}

/** 覆盖写整份账本（测试与回滚整理用）。 */
export function writeUndo(rows = []) {
  mkdirSync(dirname(UNDO_PATH()), { recursive: true })
  const text = rows.map((row) => JSON.stringify(row)).join('\n')
  writeAtomic(UNDO_PATH(), text === '' ? '' : `${text}\n`)
  return rows.length
}

/**
 * 追加改动记录：自动补 id、按 id 去重、超上限时按最旧的 runId 整批淘汰。
 * 整批淘汰而不是逐条删，是为了保证一轮要么全留痕、要么全清掉，不会留下半轮。
 */
export function appendUndo(entries = [], { limit = MAX_UNDO } = {}) {
  const existing = readUndo({})
  const seen = new Set(existing.map((row) => row.id))
  const incoming = []
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') continue
    const row = { ...raw }
    if (typeof row.id !== 'string' || row.id === '') row.id = undoId(row)
    if (seen.has(row.id)) continue
    if (typeof row.at !== 'string' || row.at === '') row.at = new Date().toISOString()
    seen.add(row.id)
    incoming.push(row)
  }
  if (incoming.length === 0) return 0

  let merged = [...existing, ...incoming]
  const cap = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Number(limit) : MAX_UNDO
  if (merged.length > cap) {
    // 按 runId 分组，取每组最早时间；整组按时间升序淘汰，直到不超上限
    const earliest = new Map()
    for (const row of merged) {
      const run = row.runId ?? ''
      const at = row.at ?? ''
      if (!earliest.has(run) || at < earliest.get(run)) earliest.set(run, at)
    }
    const order = [...earliest.entries()].sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    let guard = 0
    for (const [run] of order) {
      if (merged.length <= cap || guard >= order.length) break
      merged = merged.filter((row) => (row.runId ?? '') !== run)
      guard += 1
    }
    if (merged.length > cap) merged = merged.slice(-cap)
  }
  writeUndo(merged)
  return incoming.length
}

/** 返回这一轮还没被回滚过的 before 快照。 */
/**
 * 真的回滚：按账本里记的 before 快照把状态写回去，然后把条目标成已回滚。
 * 只回滚 accept 类——failed 那种本来就没改成，标掉反而掩盖问题。
 */
export function revertRun({ runId = '', io = {} } = {}) {
  const rows = readUndo({ runId })
  if (rows.length === 0) return { ok: false, error: '这一轮没有账本记录', reverted: 0, already: 0, failed: 0, errors: [] }
  const pending = rows.filter((row) => row.reverted !== true && row.action === 'accept')
  const already = rows.filter((row) => row.reverted === true).length
  if (pending.length === 0) return { ok: true, reverted: 0, already, failed: 0, errors: [] }

  const done = []
  const errors = []
  for (const row of pending) {
    const id = String(row?.target?.id ?? '')
    const before = String(row?.before?.status ?? '')
    const source = String(row?.source ?? row?.target?.kind ?? '')
    try {
      if (id === '' || before === '') throw new Error('账本缺 id 或 before 快照，没法回滚')
      if (source === 'fact') {
        if (typeof io.setFactStatus !== 'function') throw new Error('没有可用的 setFactStatus')
        const outcome = io.setFactStatus(id, before, { via: 'undo', from: 'approved' })
        if (outcome && outcome.ok === false) throw new Error(outcome.error ?? '写回失败')
      } else if (source === 'dream') {
        if (typeof io.setDreamStatus !== 'function') throw new Error('没有可用的 setDreamStatus')
        const outcome = io.setDreamStatus([id], before)
        if (outcome && outcome.ok === false) throw new Error(outcome.error ?? '写回失败')
      } else {
        throw new Error(`这条改动（${source || '未知来源'}）没有可回滚的状态机`)
      }
      done.push(row.id)
    } catch (err) {
      errors.push({ id: row?.id, error: String(err?.message ?? err) })
    }
  }
  if (done.length > 0) markReverted(done)
  return { ok: errors.length === 0, reverted: done.length, already, failed: errors.length, errors }
}

export function revertPlan(runId) {
  if (typeof runId !== 'string' || runId === '') return []
  return readUndo({ runId }).filter((row) => row.reverted !== true)
}

/** 标记已回滚；条目本身保留，不物理删除。 */
export function markReverted(ids = []) {
  const want = new Set(Array.isArray(ids) ? ids : [])
  if (want.size === 0) return 0
  let changed = 0
  const rows = readUndo({}).map((row) => {
    if (!want.has(row.id) || row.reverted === true) return row
    changed += 1
    return { ...row, reverted: true, revertedAt: new Date().toISOString() }
  })
  if (changed > 0) writeUndo(rows)
  return changed
}
