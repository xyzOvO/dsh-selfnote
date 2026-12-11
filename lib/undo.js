import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { memoryRoot, setFactStatus, setFactText } from './memory.js'
import { readNotes, updateNote } from './store.js'
import { setDreamStatus } from './dream.js'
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
    // 老版本写下的行没有 before 快照。留着它反复出现在「可回滚」里，
    // 用户每次点都失败一次 —— 标出来，让人知道这条撤不回来。
    const before = row.before && typeof row.before === 'object' ? row.before : null
    if (!before || (before.status === undefined && before.text === undefined)) {
      rows.push({ ...row, unrevertable: true })
      continue
    }
    rows.push(row)
  }
  const size = Number(limit)
  return Number.isFinite(size) && size > 0 ? rows.slice(-size) : rows
}

/** 覆盖写整份账本（测试与回滚整理用）。 */
const UNDO_LOCK_STALE_MS = 2000

/** 忙等 1ms：和 memory 里那把 facts 锁同节奏，别用 setTimeout 把同步段变成异步。 */
function pause(ms) {
  const shared = new Int32Array(new SharedArrayBuffer(4))
  Atomics.wait(shared, 0, 0, ms)
}

/** 账本自己的锁：O_EXCL 建文件，卡住就等，超时就认输（返回 null）。 */
function acquireUndoLock(deadlineMs = 8000) {
  const file = UNDO_PATH() + '.lock'
  mkdirSync(dirname(file), { recursive: true })
  const start = Date.now()
  // 退避：1ms 起、每次加一、封顶 15ms。Windows 的定时器粒度约 15.6ms，
  // 固定 pause(1) 实际睡 15ms 且四个进程同时醒来，谁都抢不到——原来 3 秒的期限
  // 在并发 80 次时会偶发认输（12-03 08:40 那次 npm test 就这么红的）。
  let tries = 0
  for (;;) {
    let created = false
    try {
      const fd = openSync(file, 'wx')
      created = true
      try {
        writeSync(fd, String(process.pid))
      } finally {
        closeSync(fd)
      }
      return file
    } catch (error) {
      if (created) {
        // 锁是我建的，但写 pid / 关 fd 失败：清掉，别把后续请求卡在 EEXIST 上
        try { unlinkSync(file) } catch {}
        return null
      }
      if (error?.code !== 'EEXIST') return null
      try {
        if (Date.now() - statSync(file).mtimeMs > UNDO_LOCK_STALE_MS) {
          unlinkSync(file)
          continue
        }
      } catch {
        // 锁刚被别人放掉：直接重试
      }
      if (Date.now() - start >= deadlineMs) return null
      tries += 1
      pause(Math.min(1 + tries, 15))
    }
  }
}

/**
 * 在账本锁里跑一段「读全量 → 改 → 整份写回」。
 *
 * 没有这把锁时，两个进程同时 appendUndo，后写的那份会把对方刚追加的行整份盖掉 ——
 * 账本丢行是静默的：撤销按钮看着有，点下去说「这一轮没有账本记录」。
 */
function withUndoLock(fn) {
  const file = acquireUndoLock()
  if (file === null) throw new Error('撤销账本正被别的进程占着（超过 8 秒），这次没有记账')
  try {
    return fn()
  } finally {
    try { unlinkSync(file) } catch {}
  }
}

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
  const list = Array.isArray(entries) ? entries : []
  if (list.length === 0) return 0
  return withUndoLock(() => appendUndoLocked(list, limit))
}

/** 锁内版本：读、去重、淘汰、写回必须是一段。 */
function appendUndoLocked(entries = [], limit = MAX_UNDO) {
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
export function revertRun({ runId = '', io } = {}) {
  // 默认接真实存储：只给账本、不给通道时应该照样能撤，而不是报「没有 setFactStatus」
  const port = { setFactStatus, setFactText, setDreamStatus, readNotes, updateNote, ...(io ?? {}) }
  const rows = readUndo({ runId })
  if (rows.length === 0) return { ok: false, error: '这一轮没有账本记录', reverted: 0, already: 0, failed: 0, errors: [] }
  const pending = rows.filter((row) => row.reverted !== true && row.action === 'accept' && row.unrevertable !== true)
  const already = rows.filter((row) => row.reverted === true).length
  if (pending.length === 0) return { ok: true, reverted: 0, already, failed: 0, errors: [] }

  const done = []
  const errors = []
  for (const row of pending) {
    // 寻址只看「被改的记忆」，不看这条改动当初是由哪个待办触发的。
    // 以前按 source 分支，dream 源就会去改 dream 自己的状态，记忆原封不动。
    const kind = String(row?.target?.kind ?? '')
    const id = String(row?.target?.id ?? '')
    const before = String(row?.before?.status ?? '')
    const beforeText = String(row?.before?.text ?? '')
    try {
      if (id === '' || (before === '' && beforeText === '')) throw new Error('账本缺 id 或 before 快照，没法回滚')
      if (kind === 'fact') {
        if (beforeText !== '') {
          const outcome = port.setFactText?.(id, beforeText, { via: 'undo' })
          if (outcome && outcome.ok === false) throw new Error(outcome.error ?? '写回失败')
        } else {
          const outcome = port.setFactStatus?.(id, before, { via: 'undo' })
          if (outcome && outcome.ok === false) throw new Error(outcome.error ?? '写回失败')
        }
      } else if (kind === 'note') {
        // A2：note 改动按 key 找下标、用 before.text 原文快照写回；meta 不带 key/session，保留原条目归属
        const notes = port.readNotes?.() ?? []
        const idx = notes.findIndex((n) => n && String(n.key ?? '') === id)
        if (idx < 0) throw new Error(`找不到自述条目 ${id}，可能已被删，请人工核对`)
        if (beforeText === '') throw new Error('账本缺 note 原文快照，没法回滚')
        const outcome = port.updateNote?.(idx, beforeText, {}, { via: 'undo' })
        if (outcome && outcome.ok === false) throw new Error(outcome.error ?? '写回失败')
      } else {
        throw new Error(`这条改动（${kind || '未知目标'}）没有可回滚的通道`)
      }
      // 顺手把触发这次改动的纠错建议退回待审：否则记忆回来了、待办却已标 accepted
      const dreamId = String(row?.dreamId ?? '')
      if (dreamId !== '' && typeof port.setDreamStatus === 'function') port.setDreamStatus([dreamId], 'pending')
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
  return withUndoLock(() => markRevertedLocked(want))
}

/** 锁内版本：标已回滚同样是「读全量 → 改 → 整份写回」，不锁就会把并发追加的行抹掉。 */
function markRevertedLocked(want) {
  let changed = 0
  const rows = readUndo({}).map((row) => {
    if (!want.has(row.id) || row.reverted === true) return row
    changed += 1
    return { ...row, reverted: true, revertedAt: new Date().toISOString() }
  })
  if (changed > 0) writeUndo(rows)
  return changed
}
