/**
 * 规则匹配：按当前任务从已批准规则里挑出最相关的硬约束。
 * 纯函数，不依赖 lib/rules.js，便于独立测试。
 */

const DEFAULTS = {
  top: 5,
  maxChars: 240,
  heading: '本次相关经验（按当前任务匹配，硬约束，必须遵守）：',
}

function grams(text) {
  const value = String(text ?? '')
    .toLowerCase()
    .replace(/[\s\p{P}]/gu, '')
  const set = new Set()
  for (let i = 0; i + 1 < value.length; i += 1) set.add(value.slice(i, i + 2))
  if (value.length === 1) set.add(value)
  return set
}

function overlap(a, b) {
  const left = grams(a)
  const right = grams(b)
  if (left.size === 0 || right.size === 0) return 0
  let shared = 0
  for (const gram of left) if (right.has(gram)) shared += 1
  return shared / Math.min(left.size, right.size)
}

/** 0-1 归一化的词元/bigram 重合度，取 query 与 trigger + triggerTokens 的最高分。 */
export function scoreRule(query, rule) {
  const q = String(query ?? '')
  if (!q || !rule) return 0
  const trigger = String(rule.trigger ?? '')
  const tokens = Array.isArray(rule.triggerTokens) ? rule.triggerTokens : []
  let best = overlap(q, trigger)
  for (const token of tokens) {
    const s = overlap(q, token)
    if (s > best) best = s
  }
  return Math.max(0, Math.min(1, best))
}

/** 构造注入段落；无命中返回空对象。 */
export function buildRuleConstraint(query, rules, opts = {}) {
  const top = Math.max(0, Number(opts.top ?? DEFAULTS.top) || 0)
  const maxChars = Math.max(0, Number(opts.maxChars ?? DEFAULTS.maxChars) || 0)
  const heading = String(opts.heading ?? DEFAULTS.heading)
  const list = Array.isArray(rules) ? rules : []

  const scored = list
    .filter((r) => r && r.status === 'approved' && String(r.action ?? '').trim() !== '')
    .map((r) => ({ rule: r, score: scoreRule(query, r) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)

  if (scored.length === 0) return { text: '', used: [], chars: 0 }

  const lines = [heading]
  const used = []
  let chars = heading.length

  for (const { rule } of scored) {
    if (used.length >= top) break
    const boundary = String(rule.boundary ?? '').trim()
    const line = boundary
      ? `· ${rule.action}（${boundary}，见 ${rule.id}）`
      : `· ${rule.action}（见 ${rule.id}）`
    const extra = chars > 0 ? 1 + line.length : line.length
    if (chars + extra > maxChars) break
    lines.push(line)
    chars += extra
    used.push(rule.id)
  }

  if (used.length === 0) return { text: '', used: [], chars: 0 }
  const text = lines.join('\n')
  return { text, used, chars: text.length }
}
