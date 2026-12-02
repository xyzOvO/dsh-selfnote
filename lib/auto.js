/**
 * 自动档：把「等人工点的那些低风险决定」自己做完，但每一步都留可回滚记录。
 *
 * 分寸感在这里：
 *   - 证据核不回来的、能证明只是重复的、旧的已经过期又被新事实顶掉的 —— 这些可以自动做；
 *   - 真矛盾且两边都还站得住的、复盘候选 —— 这些交给人，不猜对错。
 *
 * 不做的事：不删数据。退役是打状态，记录进 undo ledger，随时能 revert。
 */

import { appendUndo } from './undo.js'
import { listPending, acceptItem as acceptPending, rejectItem as rejectPending } from './pending.js'

const MAX_PER_RUN = 20

/**
 * 单条决策。纯函数，不认识 IO，便于把规则钉在测试里。
 * 返回 { action: 'accept' | 'skip', why }
 */
export function autoDecide(item = {}) {
  const source = String(item?.source ?? '')

  if (source === 'review') return { action: 'skip', why: 'review-needs-human' }

  if (source === 'fact') {
    const hits = Number(item?.hitCount) || 0
    const sessions = Array.isArray(item?.seenSessions) ? item.seenSessions.length : 0
    if (hits >= 2 && sessions >= 2) return { action: 'accept', why: 'repeated-across-sessions' }
    return { action: 'skip', why: 'single-occurrence' }
  }

  if (source !== 'dream') return { action: 'skip', why: 'unknown-source' }

  const action = String(item?.action ?? '')
  if (action === 'confirm') return { action: 'skip', why: 'no-op' }
  if (action === 'downgrade') return { action: 'accept', why: 'stale-citation' }
  if (action === 'merge') return { action: 'accept', why: 'merge-duplicate' }
  if (action === 'retire') return { action: 'accept', why: 'expired' }
  if (action === 'conflict') {
    // 旧的已经过期、新的还成立 —— 这就是「过期且冲突」，留新的。
    if (item?.oldExpired === true) return { action: 'accept', why: 'expired-conflict-keep-new' }
    return { action: 'skip', why: 'conflict-needs-human' }
  }
  return { action: 'skip', why: 'needs-human' }
}

/**
 * 跑一轮。逐条执行，记账，统计。
 * io.acceptItem / io.rejectItem 由调用方注入（生产里是 pending.js 的同名实现）。
 */
export function runAuto({ items = [], io = {}, limit = MAX_PER_RUN, runId = '', now = Date.now() } = {}) {
  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : MAX_PER_RUN
  const list = Array.isArray(items) ? items : []
  const entries = []
  let handled = 0
  let skipped = 0
  let failed = 0
  const at = new Date(now).toISOString()
  const stamp = runId === '' ? `auto-${at}` : String(runId)

  for (const item of list) {
    if (handled >= cap) break
    const decision = autoDecide(item)
    if (decision.action !== 'accept') {
      skipped += 1
      continue
    }
    try {
      const result = io.acceptItem(item)
      if (result && result.ok === false) throw new Error(result.error ?? '执行失败')
      handled += 1
      // 账本按「真被改动的记忆」记账，不按「点了哪条待办」记账。
      // 以前记的是待办条目自身的 status（'pending'）和 dream 的 id，
      // 回滚时改的是那条 dream 的状态，记忆一个字都没回来，人却看到绿勾。
      const changes = Array.isArray(result?.changes) ? result.changes : []
      if (changes.length === 0) {
        entries.push({
          runId: stamp,
          action: 'accept',
          why: decision.why,
          seq: handled,
          source: String(item?.source ?? ''),
          dreamId: String(item?.source ?? '') === 'dream' ? String(item?.id ?? '') : '',
          target: { kind: String(item?.source ?? ''), id: String(item?.id ?? '') },
          at,
          // 没有记忆改动（例如把复盘候选送进候选区），无需回滚
          noop: true,
        })
      }
      for (const change of changes) {
        entries.push({
          runId: stamp,
          action: 'accept',
          why: decision.why,
          seq: handled,
          source: 'fact',
          dreamId: String(item?.source ?? '') === 'dream' ? String(item?.id ?? '') : '',
          before: {
            status: String(change.from ?? ''),
            // correct 这类正文改动，回滚要写回原文；auto 原先只记 status 导致「撤了但没变回来」
            ...(change.beforeText !== undefined ? { text: String(change.beforeText) } : {}),
          },
          target: { kind: String(change.kind ?? 'fact'), id: String(change.id ?? '') },
          at,
        })
      }
    } catch (err) {
      failed += 1
      entries.push({
        runId: stamp,
        action: 'failed',
        why: String(err?.message ?? err),
        seq: handled + failed,
        target: {
          kind: String(item?.target?.kind ?? item?.source ?? ''),
          id: String(item?.target?.id ?? item?.id ?? ''),
        },
        at,
      })
    }
  }

  if (entries.length > 0) appendUndo(entries)
  return {
    runId: stamp,
    handled,
    skipped,
    failed,
    remaining: Math.max(0, list.filter((item) => autoDecide(item).action === 'accept').length - handled - failed),
  }
}

/**
 * 一轮完整整理：先扫出新的纠错建议，再把待办里低风险的自己处理掉。
 * 这两步要连着跑——只处理不扫，auto 档对着空待办干瞪眼（真实数据里就发生过）。
 */
const DEFAULT_IO = {
  pendingItems: () => listPending(),
  acceptItem: (item) => acceptPending(item),
  rejectItem: (item) => rejectPending(item),
}

export function autoCycle({ io, runId = '', now = Date.now(), limit = MAX_PER_RUN } = {}) {
  const port = { ...DEFAULT_IO, ...(io ?? {}) }
  let scanned = 0
  let scanError = ''
  if (typeof port.scan === 'function') {
    try {
      const outcome = port.scan()
      if (outcome && outcome.ok === false) scanError = String(outcome.error ?? '扫描失败')
      else scanned = Number(outcome?.added) || 0
    } catch (err) {
      scanError = String(err?.message ?? err)
    }
  }
  const listed = port.pendingItems()
  const items = Array.isArray(listed) ? listed : Array.isArray(listed?.items) ? listed.items : []
  const r = runAuto({ items, io: port, limit, runId, now })
  return { ...r, ok: r.failed === 0, scanned, scanError }
}

/**
 * 攒够多少个新会话才值得跑一轮。太少没新信息，太频繁只是烧预算。
 */
export function shouldRun({ lastSessions = 0, sessions = 0, threshold = 10 } = {}) {
  const total = Number(sessions) || 0
  const since = Number(lastSessions) || 0
  if (total <= 0) return false
  return total - since >= Math.max(1, Number(threshold) || 10)
}
