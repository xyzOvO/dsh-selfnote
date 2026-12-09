/**
 * 待确认区：把三处分散的候选聚合成一个只读视图。
 *
 * 三源各管各的写通道，这里只做「看得见」这件事——不新建存储，零迁移。
 *  - dream  ：~/.dsh/selfnote/dreams.jsonl       status === 'pending'
 *  - review ：~/.dsh/selfnote/review/candidates   status === 'pending'
 *  - fact   ：~/.dsh/memory/facts.jsonl          status === 'candidate'
 */
import { readDreams, applyDreams, setDreamStatus } from './dream.js'
import { readFacts, setFactStatus, setFactText, stageFact, checkCitation } from './memory.js'
import { listCandidates, stageCandidate, discardCandidate } from './review.js'
import { readNotes, updateNote, writeNotes } from './store.js'

const SOURCE_LABEL = { dream: '纠错建议', review: '复盘候选', fact: '事实候选' }

function shortText(value, max = 90) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** 复盘候选的 id 形如 rv-2026-11-14T14-14-06-395Z-0-acb4f3f6，时间就从这里取。 */
function reviewTimeOf(id) {
  const m = /^rv-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/.exec(String(id ?? ''))
  if (!m) return ''
  return `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`
}

/** 生产用的真实通道；测试一律注入自己的 io。 */
export const realIo = {
  readDreams,
  applyDreams,
  setDreamStatus,
  readFacts,
  checkCitation,
  setFactStatus,
  setFactText,
  stageFact,
  listCandidates,
  stageCandidate,
  discardCandidate,
  // dream 的 retire / correct / merge 都作用在自述上，缺了这三个通道就只能静默失败
  readNotes,
  updateNote,
  writeNotes,
}

function toItem(row, source) {
  if (source === 'dream') {
    return {
      id: row.dream_id,
      source,
      sourceLabel: SOURCE_LABEL.dream,
      status: String(row.status ?? 'pending'),
      action: row.action,
      title: shortText(row.reason || row.old || row.new),
      text: row.new || row.old || '',
      evidence: row.evidence ?? null,
      createdAt: row.created ?? '',
      // 自动档靠这个字段决定「过期且冲突」能不能自己动手，别在中间层丢掉
      oldExpired: row.oldExpired === true,
    }
  }
  if (source === 'review') {
    return {
      id: row.id,
      source,
      sourceLabel: SOURCE_LABEL.review,
      status: String(row.status ?? 'pending'),
      action: 'stage',
      title: shortText(row.text),
      text: row.text ?? '',
      evidence: Array.isArray(row.evidence) ? row.evidence[0] ?? null : null,
      createdAt: reviewTimeOf(row.id),
    }
  }
  return {
    id: row.id,
    source,
    sourceLabel: SOURCE_LABEL.fact,
    status: String(row.status ?? 'candidate'),
    action: 'promote',
    title: shortText(row.text),
    text: row.text ?? '',
    evidence: row.citation ?? null,
    createdAt: row.created ?? '',
    // 自动档判「反复出现要不要转正」就看这两个字段。
    // 以前不往上传，规则永远命中 single-occurrence —— 自动档等于没开。
    hitCount: Number(row.hitCount) || 0,
    seenSessions: Array.isArray(row.seenSessions) ? row.seenSessions : [],
  }
}

/** 聚合三源，按时间降序。io 可注入（测试用），默认走真实通道。 */
export function pendingItems({ io = realIo, limit, offset } = {}) {
  const port = io ?? realIo
  const items = []
  // 三源逐源隔离：任何一源的读取函数自己抛错，都不能让整个待确认区变成空。
  // 以前只有 `?.() ?? []` 兜「函数不存在」，函数存在但抛错就会冒泡到 handler，
  // 用户看到「0 条待处理」——这是和 render 缺口同类的安静失败。
  try {
    for (const row of port.readDreams?.({}) ?? []) {
      if (row?.status !== 'pending') continue
      if (typeof row?.dream_id !== 'string') continue
      items.push(toItem(row, 'dream'))
    }
  } catch { /* dream 源坏，跳过，其余照常 */ }
  try {
    for (const row of port.listCandidates?.() ?? []) {
      // 只有明确是 pending 的才列；staged / discarded 都已处理过
      if (row?.status !== undefined && row.status !== 'pending') continue
      if (typeof row?.id !== 'string') continue
      items.push(toItem(row, 'review'))
    }
  } catch { /* review 源坏，跳过，其余照常 */ }
  try {
    for (const row of port.readFacts?.() ?? []) {
      if (row?.status !== 'candidate') continue
      items.push(toItem(row, 'fact'))
    }
  } catch { /* fact 源坏，跳过，其余照常 */ }
  // 影响分二级排序：反复出现/跨会话命中的条目优先，时间序作为次级键。
  // 不引入"命中升置信"状态机——转正仍由 auto.js / rules.js 的达标判定负责，这里只重排展示顺序。
  const impact = (r) => (Number(r.hitCount ?? 0) || 0) + (Array.isArray(r.seenSessions) ? r.seenSessions.length : 0)
  items.sort((a, b) => {
    const diff = impact(b) - impact(a)
    if (diff !== 0) return diff
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0
  })
  const start = Number.isFinite(Number(offset)) && Number(offset) > 0 ? Number(offset) : 0
  const size = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Number(limit) : 0
  return size > 0 ? items.slice(start, start + size) : items.slice(start)
}

export function pendingCount({ io } = {}) {
  return pendingItems({ io }).length
}

/**
 * 待确认区的唯一出口：永远给你一个数组。
 *
 * 以前每个调用点自己写 `pendingItems(...).items`，而 pendingItems 返回的就是数组，
 * `.items` 恒是 undefined —— 卡片永远空、自动档永远没活干，还都是「返回 0 条」这种安静失败。
 * 只留这一个函数，谁要列表谁调它，别再自己拆包。
 */
export function listPending({ io = realIo, limit, offset } = {}) {
  const page = pendingItems({ io, limit, offset })
  if (Array.isArray(page)) return page
  return Array.isArray(page?.items) ? page.items : []
}

/** 采纳：走各自原有的落盘通道，不新造写入路径。 */
export function acceptItem(item, { io = realIo } = {}) {
  const port = io ?? realIo
  if (!item || typeof item.id !== 'string') return { ok: false, error: '缺少 id' }
  if (item.source === 'fact') {
    // 改前状态要现读：账本记错了，回滚就是把记忆写成一个它从未有过的状态
    const before = (port.readFacts?.() ?? []).find((row) => row?.id === item.id)
    const outcome = port.setFactStatus(item.id, 'approved', { via: 'pending-accept' })
    if (!outcome || outcome.ok === false) return outcome ?? { ok: false, error: '写回失败' }
    return {
      ...outcome,
      changes: [{ kind: 'fact', id: item.id, from: String(before?.status ?? 'candidate'), to: 'approved' }],
    }
  }
  if (item.source === 'dream') {
    return port.applyDreams({ ids: [item.id], apply: port })
  }
  if (item.source === 'review') {
    // 复盘候选的「采纳」= 送进事实候选区，再由自动升级或人拍板转正
    return port.stageCandidate(item.id)
  }
  return { ok: false, error: `未知来源 ${item.source}` }
}

/** 拒绝：标状态而不是删掉，留痕可查。 */
export function rejectItem(item, { io = realIo } = {}) {
  const port = io ?? realIo
  if (!item || typeof item.id !== 'string') return { ok: false, error: '缺少 id' }
  if (item.source === 'fact') {
    return port.setFactStatus(item.id, 'retired', { via: 'pending-reject', reason: '用户拒绝' })
  }
  if (item.source === 'dream') {
    return { ok: true, changed: port.setDreamStatus([item.id], 'rejected') }
  }
  if (item.source === 'review') {
    return port.discardCandidate(item.id)
  }
  return { ok: false, error: `未知来源 ${item.source}` }
}

/** 稍后：什么都不做，保持 pending，门牌继续显示。 */
export function deferItem() {
  return { ok: true, deferred: true }
}
