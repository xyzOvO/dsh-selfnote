/**
 * 会话提取的预筛层。
 *
 * 插件自己不做判断——真正的「这条值不值得记」还是交给会话里的模型。
 * 这里只做一件便宜的事：把九成无关的对话挡掉，只留下有记忆信号的片段，
 * 免得每次都要把整份会话读进上下文。
 *
 * 判断标准就一句话：这句话以后还会不会用到。
 */

import { isSourceComplete } from './capture.js'

const SIGNALS = [
  /记住|记一下|记下来|记着|别忘了|别忘/,
  /以后(都|别|不要|就|要)|从今天起|从现在起|往后/,
  /每次|每当|一律|总是/,
  /别再|不要再|不准|不许|禁止/,
  /我(喜欢|不喜欢|偏好|讨厌|习惯)|我更倾向/,
  /规矩|约定|惯例|口径|原则/,
]

const QUOTE_MAX = 200
const MIN_LEN = 6

/**
 * 打分：命中几类信号就是几分。纯机械，不猜语义。
 */
export function isWorthExtracting(text) {
  const value = String(text ?? '').trim()
  // 超长/被截断的原文切出的片段看着像完整证词，其实丢了上下文：不采
  if (!isSourceComplete(value)) return 0
  if (value.length < MIN_LEN) return 0
  let score = 0
  for (const pattern of SIGNALS) {
    if (pattern.test(value)) score += 1
  }
  return score
}

/**
 * 把候选片段从会话里捞出来，按分数排序。
 * readSession 由调用方注入，这样测试不用造真实会话文件。
 */
export function collectMaterial({ io = {}, sessions = [], limit = 40, minScore = 1 } = {}) {
  const list = Array.isArray(sessions) ? sessions : []
  if (list.length === 0) {
    return { ok: false, error: '没有可分析的会话：先攒点对话再来提取', items: [], total: 0, skipped: [] }
  }

  const items = []
  const skipped = []
  for (const session of list) {
    const id = String(session?.id ?? '').trim()
    if (id === '') {
      skipped.push({ id: '', reason: 'missing-id' })
      continue
    }
    let page
    try {
      page = typeof io.readSession === 'function' ? io.readSession(id) : null
    } catch (err) {
      skipped.push({ id, reason: String(err?.message ?? err) })
      continue
    }
    const records = Array.isArray(page?.records) ? page.records : []
    if (records.length === 0) {
      skipped.push({ id, reason: 'empty' })
      continue
    }
    for (const record of records) {
      const text = String(record?.text ?? record?.content ?? '')
      if (!isSourceComplete(text)) { skipped.push({ id, reason: 'incomplete-source' }); continue }
      const score = isWorthExtracting(text)
      // minScore 可以给 0（信号词只排序不筛选），但太短的照样不算片段
      if (score < minScore || text.trim().length < MIN_LEN) continue
      items.push({
        sessionId: id,
        index: record?.index,
        date: String(record?.date ?? session?.date ?? ''),
        quote: text.slice(0, QUOTE_MAX),
        score,
      })
    }
  }

  items.sort((a, b) => b.score - a.score)
  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 40
  return { ok: true, total: items.length, items: items.slice(0, cap), skipped }
}
