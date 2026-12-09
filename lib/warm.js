/**
 * 温层（P3）
 *
 * 定位：**带指针的摘要**，介于「每回合注入的热记忆」和「按需检索的原始会话」之间。
 *   - 一条摘要必须指回原文（sessionId + 行号）。没有指针的摘要不许写进来 ——
 *     否则它就是一段无法核对的自述，跟幻觉没区别。
 *   - 可以吊销（status: void），不能删除：删了就不知道「我曾经这么以为过」。
 *   - 不进注入。只有 memory_search 命中时才浮出来，所以条数可以很多。
 */

import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { memoryRoot, readFacts, tokenize } from './memory.js'
import { countChars } from './store.js'
import { writeAtomic } from './atomic.js'

const MAX_TEXT = 300
const MAX_POINTERS = 8

export const warmPath = () => join(memoryRoot(), 'warm.jsonl')

let pendingBadRows = []
function collectBadRows(rows) {
  for (const row of rows) if (!pendingBadRows.includes(row)) pendingBadRows.push(row)
}
function flushBadRows() {
  if (pendingBadRows.length === 0) return
  mkdirSync(memoryRoot(), { recursive: true })
  writeAtomic(join(memoryRoot(), `warm.bad-${Date.now().toString(36)}-${process.pid}.jsonl`), pendingBadRows.join('\n') + '\n')
  pendingBadRows = []
}
export function readWarm() {
  const file = warmPath()
  if (!existsSync(file)) return []
  const out = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.trim() === '') continue
    try {
      const item = JSON.parse(line)
      if (item && typeof item === 'object') out.push(item)
      else collectBadRows([line])
    } catch {
      // 坏行跳过：隔离留存，别在下一次写回时无声抹掉
      collectBadRows([line])
    }
  }
  return out
}

function writeWarm(items) {
  // 目录可能还不存在（第一次写温层）
  mkdirSync(memoryRoot(), { recursive: true })
  writeAtomic(warmPath(), items.map((item) => JSON.stringify(item)).join('\n') + (items.length > 0 ? '\n' : ''))
  flushBadRows()
}

/**
 * 关键锚点保留率：摘要正文里保住了多少原文里的硬锚（数字/版本/路径/日期/否定词）。
 * 纯函数、无 IO，供 writeSummary 注入使用。分母为 0（原文无锚）时返回 1，不误伤。
 * 只做形状抽取比对，语义保真仍由人负责。
 */
export function anchorRetention(text, pointers = [], deps = {}) {
  const body = String(text ?? '')
  const readRecord = deps.readRecord
  if (typeof readRecord !== 'function') return 1
  const ANCHOR = /(\d+(?:\.\d+)*)|(?:v?\d+\.\d+(?:\.\d+)?)|([A-Za-z]:\\[^\s]+|\/[^\s]+)|(\d{4}-\d{2}-\d{2})|(不|没|无|非|禁止|拒绝)/g
  const extract = (s) => [...new Set(String(s ?? '').match(ANCHOR) ?? [])]
  const original = []
  for (const p of Array.isArray(pointers) ? pointers : []) {
    const rec = readRecord({ sessionId: p.sessionId, index: p.index })
    if (rec && typeof rec.text === 'string') original.push(...extract(rec.text))
  }
  const anchors = [...new Set(original)]
  if (anchors.length === 0) return 1
  const kept = extract(body)
  return anchors.filter((a) => kept.includes(a)).length / anchors.length
}

function validPointer(pointer) {
  return (
    pointer &&
    typeof pointer === 'object' &&
    String(pointer.sessionId ?? '').trim() !== '' &&
    Number.isSafeInteger(Number(pointer.index)) &&
    Number(pointer.index) >= 0
  )
}

/** 写一条摘要。没指针直接拒 —— 这条规矩是温层唯一的护栏。
 *  deps 可选注入：checkCitation 核回指针原文、anchorRetention 算关键锚点保留率。
 *  不传 deps 时退化为只查指针形状，保持既有调用方契约不变。 */
export function writeSummary(input = {}, deps = {}) {
  const text = String(input.text ?? '').trim()
  if (text === '') return { ok: false, error: 'text 不能为空' }
  if (countChars(text) > MAX_TEXT) return { ok: false, error: `一条摘要最多 ${MAX_TEXT} 字，拆成两条` }

  const raw = Array.isArray(input.pointers) ? input.pointers : []
  const pointers = raw
    .filter(validPointer)
    .filter((pointer) => {
      if (typeof deps.checkCitation !== 'function') return true
      const check = deps.checkCitation({
        sessionId: String(pointer.sessionId).trim(),
        index: Number(pointer.index),
        ...(typeof pointer.quote === 'string' && pointer.quote !== '' ? { quote: pointer.quote } : {}),
      })
      return Boolean(check && check.ok === true)
    })
    .map((pointer) => ({ sessionId: String(pointer.sessionId).trim(), index: Number(pointer.index) }))
    .slice(0, MAX_POINTERS)
  if (pointers.length === 0) {
    return { ok: false, error: '摘要必须带指针（sessionId + 行号）—— 核不到原文的摘要，就是一段无法证伪的自述' }
  }
  // 锚点保留率：注入校验器后，关键锚点（数字/版本/路径/日期/否定词）丢太多就拒写
  if (typeof deps.anchorRetention === 'function' && Number(deps.anchorRetention(text, pointers)) < 0.5) {
    return { ok: false, error: '摘要把原文的关键锚点丢了，请重写' }
  }

  const items = readWarm()
  const at = new Date().toISOString()
  const item = {
    id: 'w' + Math.random().toString(36).slice(2, 10),
    text,
    tags: Array.isArray(input.tags) ? input.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 6) : [],
    pointers,
    status: 'active',
    created: at,
  }
  items.push(item)
  writeWarm(items)
  return { ok: true, item, total: items.length }
}

/** 吊销：不删，只标 void —— 以后还能查到「当时是这么以为的」。 */
export function voidSummary(id, reason = '') {
  const items = readWarm()
  const item = items.find((entry) => entry.id === id)
  if (!item) return { ok: false, error: '没有这条摘要' }
  item.status = 'void'
  item.voidedAt = new Date().toISOString()
  item.voidReason = String(reason ?? '')
  writeWarm(items)
  return { ok: true, item }
}

function score(text, terms) {
  const lower = String(text ?? '').toLowerCase()
  let matched = 0
  let total = 0
  for (const term of terms) {
    if (lower.includes(term)) {
      matched += 1
      total += 3
    }
  }
  return { matched, total }
}

/**
 * 温层检索：摘要 + 事实（含环境事实的 detail 段落）。
 * 返回的每条都带指针，能顺着回原文核对 —— 这是它跟「让模型凭印象说」的区别。
 */
export function searchWarm(query, options = {}) {
  const terms = tokenize(query)
  if (terms.length === 0) return { mode: 'warm', total: 0, terms, hits: [] }
  const limit = Math.max(1, Math.min(Number(options.limit ?? 8) || 8, 20))

  const hits = []
  for (const item of readWarm()) {
    if (item.status === 'void') continue
    const hit = score(item.text + ' ' + (item.tags ?? []).join(' '), terms)
    if (hit.matched === 0) continue
    hits.push({ kind: 'summary', id: item.id, text: item.text, tags: item.tags ?? [], pointers: item.pointers ?? [], matched: hit.matched, scaled: hit.total })
  }

  for (const fact of readFacts()) {
    const hit = score(fact.text + ' ' + (fact.detail ?? '') + ' ' + (fact.tags ?? []).join(' '), terms)
    if (hit.matched === 0) continue
    hits.push({
      kind: 'fact',
      id: fact.id,
      text: fact.text,
      detail: fact.detail ?? '',
      status: fact.status,
      channel: fact.channel ?? 'rel',
      pointers: fact.citation ? [{ sessionId: fact.citation.sessionId, index: fact.citation.index }] : [],
      matched: hit.matched,
      scaled: hit.total,
    })
  }

  // 全词命中优先，其次分数
  hits.sort((a, b) => b.matched - a.matched || b.scaled - a.scaled)
  return { mode: 'warm', total: hits.length, terms, hits: hits.slice(0, limit) }
}

export function warmStats() {
  const items = readWarm()
  return {
    total: items.length,
    active: items.filter((item) => item.status !== 'void').length,
    voided: items.filter((item) => item.status === 'void').length,
    withPointers: items.filter((item) => Array.isArray(item.pointers) && item.pointers.length > 0).length,
  }
}
