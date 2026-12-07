/**
 * lib/snapshot.js — 只读记忆快照生成器。
 *
 * 设计约束：
 *   1. 只读源、只写输出目录；源目录一个字节都不改。
 *   2. 可重复执行：每次以当前源为准覆盖，不累积、不合并。
 *   3. 只清理「上次生成过、这次没生成」的页；用户手放的文件永不触碰。
 *   4. 源读取失败不抛，记进 counts.notes，其它页照常生成。
 *   5. 所有输出正文里的 `|` 转义、换行折成 `<br>`；文件统一 LF。
 *
 * 页面与源的对应（首选源不存在时回退到括号里的源）：
 *   自述.md     ← selfnoteRoot()/notes.md
 *   人格.md     ← selfnoteRoot()/persona.md
 *   结论.md     ← memoryRoot()/facts.jsonl
 *   习惯.md     ← memoryRoot()/habits.jsonl
 *   纠错建议.md ← selfnoteRoot()/dreams.jsonl
 *   复盘候选.md ← selfnoteRoot()/review/candidates/candidates.jsonl（回退 corrections.jsonl）
 *   温层.md     ← memoryRoot()/warm.jsonl（回退 selfnoteRoot()/episode.jsonl）
 *   规则.md     ← selfnoteRoot()/rules.jsonl（源不存在也生成空态说明）
 *   README.md / 原始/* / .snapshot-manifest.json 总是生成。
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

import { selfnoteRoot } from './store.js'
import { memoryRoot } from './memory.js'

/**
 * 快照输出目录。
 * config.snapshotDir 是非空字符串 → resolve(它)；否则 <selfnoteRoot()>/snapshot（中性默认）。
 */
export function snapshotOutDir(config = {}) {
  const raw = config && typeof config.snapshotDir === 'string' ? config.snapshotDir.trim() : ''
  return raw !== '' ? resolve(raw) : join(selfnoteRoot(), 'snapshot')
}

function stampOf(now) {
  const parsed = now instanceof Date ? now : new Date(now ?? Date.now())
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function cell(v) {
  const s = String(v ?? '').replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|').trim()
  return s === '' ? '—' : s
}

function day(v) {
  if (v === undefined || v === null || v === '') return '—'
  if (typeof v === 'string') {
    const m = v.match(/^(\d{4}-\d{2}-\d{2})/)
    return m ? m[1] : v.slice(0, 10)
  }
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function table(headers, rows) {
  return [
    '| ' + headers.join(' | ') + ' |',
    '|' + headers.map(() => ' --- ').join('|') + '|',
    ...rows.map((r) => '| ' + r.join(' | ') + ' |'),
  ].join('\n')
}

function head(title, count, stamp) {
  return `# ${title}\n\n> 快照 ${stamp} · 共 ${count} 条 · **只读副本**：手机上改这里不会回写电脑端。\n`
}

function isFile(file) {
  try {
    return existsSync(file) && statSync(file).isFile()
  } catch {
    return false
  }
}

function readText(file, label, counts) {
  try {
    return { text: readFileSync(file, 'utf8'), missing: false, bad: 0 }
  } catch (e) {
    counts.notes.push(`${label}：读取失败（${e.code || e.message}）`)
    return { text: '', missing: true, bad: 0 }
  }
}

function readJsonl(file, label, counts) {
  let raw
  try {
    raw = readFileSync(file, 'utf8')
  } catch (e) {
    counts.notes.push(`${label}：读取失败（${e.code || e.message}）`)
    return { missing: true, rows: [], bad: 0 }
  }
  const rows = []
  let bad = 0
  for (const line of raw.split(/\r?\n/)) {
    const text = line.trim()
    if (text === '') continue
    try {
      const obj = JSON.parse(text)
      if (obj !== null && typeof obj === 'object') rows.push(obj)
      else bad += 1
    } catch {
      bad += 1
    }
  }
  return { missing: false, rows, bad }
}

/** notes.md 的行解析，口径与 lib/store.js:parseNotes 一致。 */
function parseNotesText(raw) {
  const rows = []
  let skipped = 0
  for (const line of String(raw ?? '').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const m = trimmed.match(/^[-*]\s+(\d{4}-\d{2}-\d{2})?\s*(?:\[([^\]]{1,8})\]\s*)?(.*)$/)
    if (!m) { skipped += 1; continue }
    let text = (m[3] ?? '').trim()
    let key = ''
    const km = text.match(/^\{([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)*)\}\s*(.*)$/)
    if (km) { key = km[1]; text = km[2].trim() }
    let session = ''
    const sm = text.match(/^@session:(\S+)\s*(.*)$/)
    if (sm) { session = sm[1]; text = sm[2].trim() }
    rows.push([m[1] ?? '—', m[2] ?? '—', cell(text), cell(key), cell(session)])
  }
  return { rows, skipped }
}

function genericRow(o) {
  return [
    cell(String(o.id ?? o.dream_id ?? '').slice(0, 20)),
    cell(o.text ?? o.summary ?? o.title ?? o.action ?? ''),
    cell(o.kind ?? o.type ?? o.risk ?? ''),
    cell(o.status ?? ''),
    cell(o.source ?? o.citation ?? o.channel ?? ''),
    day(o.created ?? o.createdAt ?? o.at ?? o.updated ?? o.updatedAt),
  ]
}

/**
 * 生成一份只读快照。
 *
 * @param {{outDir?: string, now?: Date|number|string}} options
 * @returns {{ok: true, outDir: string, stamp: string, files: string[], counts: object, removed: string[]}}
 */
export function generateSnapshot(options = {}) {
  const opts = options && typeof options === 'object' ? options : {}
  const outDir = resolve(opts.outDir || snapshotOutDir())
  const stamp = stampOf(opts.now)
  const stRoot = selfnoteRoot()
  const memRoot = memoryRoot()

  const generated = new Set()
  const counts = {
    自述: 0, 人格: 0, 结论: 0, 习惯: 0, 复盘候选: 0, 纠错建议: 0, 温层: 0, 规则: 0,
    notes: [],
  }
  const stats = []

  const writePage = (rel, content) => {
    const target = join(outDir, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content, 'utf8')
    generated.add(rel.replace(/\\/g, '/'))
  }
  const copyInto = (rel, from) => {
    if (!isFile(from)) return false
    try {
      const target = join(outDir, rel)
      mkdirSync(dirname(target), { recursive: true })
      copyFileSync(from, target)
      generated.add(rel.replace(/\\/g, '/'))
      return true
    } catch (e) {
      counts.notes.push(`${rel}：原始备份失败（${e.code || e.message}）`)
      return false
    }
  }

  mkdirSync(join(outDir, '原始'), { recursive: true })

  const SRC = {
    notes: join(stRoot, 'notes.md'),
    persona: join(stRoot, 'persona.md'),
    corrections: join(stRoot, 'corrections.jsonl'),
    dreams: join(stRoot, 'dreams.jsonl'),
    episode: join(stRoot, 'episode.jsonl'),
    rules: join(stRoot, 'rules.jsonl'),
    candidates: join(stRoot, 'review', 'candidates', 'candidates.jsonl'),
    facts: join(memRoot, 'facts.jsonl'),
    habits: join(memRoot, 'habits.jsonl'),
    warm: join(memRoot, 'warm.jsonl'),
  }

  // ── 自述 ───────────────────────────────────────────────────────
  const notes = readText(SRC.notes, '自述 notes.md', counts)
  if (!notes.missing) {
    copyInto('原始/notes.md', SRC.notes)
    const parsed = parseNotesText(notes.text)
    counts['自述'] = parsed.rows.length
    writePage('自述.md', [
      head('自述', parsed.rows.length, stamp),
      '\n' + table(['日期', '类型', '正文', '键', '会话'], parsed.rows) + '\n',
      '\n> 类型为空表示普通自述；core 类型只当提炼素材，不进注入。\n',
      parsed.skipped ? `\n> 有 ${parsed.skipped} 行格式不匹配，未进表格。\n` : '',
    ].join(''))
    stats.push(['自述 `notes.md`', parsed.rows.length, parsed.skipped ? `跳过 ${parsed.skipped} 行` : ''])
  }

  // ── 人格 ───────────────────────────────────────────────────────
  const persona = readText(SRC.persona, '人格 persona.md', counts)
  if (!persona.missing) {
    copyInto('原始/persona.md', SRC.persona)
    const sections = persona.text.split(/^##\s+/m).filter((s) => s.trim() !== '')
    counts['人格'] = sections.length
    writePage('人格.md', [
      head('人格', sections.length, stamp),
      '\n' + persona.text.trim() + '\n',
      '\n> 原文照抄，未改写。L0 上限 80 字、L0+L1 上限 320 字，超了运行期会截。\n',
    ].join(''))
    stats.push(['人格 `persona.md`', sections.length, `${sections.length} 段`])
  }

  // ── 结论 facts.jsonl ──────────────────────────────────────────
  const facts = readJsonl(SRC.facts, '结论 facts.jsonl', counts)
  if (!facts.missing) {
    copyInto('原始/facts.jsonl', SRC.facts)
    const rows = facts.rows.map((f) => {
      const h = Array.isArray(f.history) ? f.history : []
      const last = h.length
        ? `${h[h.length - 1].from ?? '—'} → ${h[h.length - 1].to ?? '—'}（${h[h.length - 1].via ?? '—'}）`
        : '—'
      return [cell(String(f.id ?? '').slice(0, 8)), cell(f.text), cell(f.status), cell(f.kind), cell(f.channel), day(f.created), cell(last), day(f.retiredAt)]
    })
    counts['结论'] = rows.length
    writePage('结论.md', [
      head('结论', rows.length, stamp),
      '\n' + table(['id', '正文', '状态', '类型', '通道', '建立', '最近变更', '退役于'], rows) + '\n',
      facts.bad ? `\n> 有 ${facts.bad} 行解析失败（源文件里就有坏行，未计入上表）。\n` : '',
    ].join(''))
    stats.push(['结论 `facts.jsonl`', rows.length, facts.bad ? `坏行 ${facts.bad}` : ''])
  }

  // ── 习惯 habits.jsonl ─────────────────────────────────────────
  const habits = readJsonl(SRC.habits, '习惯 habits.jsonl', counts)
  if (!habits.missing) {
    copyInto('原始/habits.jsonl', SRC.habits)
    const rows = habits.rows.map((h) => [cell(h.text), cell(h.tag), cell(h.status), day(h.created)])
    counts['习惯'] = rows.length
    writePage('习惯.md', [
      head('习惯', rows.length, stamp),
      '\n' + table(['正文', '标签', '状态', '建立'], rows) + '\n',
      habits.bad ? `\n> 有 ${habits.bad} 行解析失败。\n` : '',
    ].join(''))
    stats.push(['习惯 `habits.jsonl`', rows.length, habits.bad ? `坏行 ${habits.bad}` : ''])
  }

  // ── 复盘候选：优先 review/candidates/candidates.jsonl，回退 corrections.jsonl ──
  const hasCandidates = isFile(SRC.candidates)
  const candFile = hasCandidates ? SRC.candidates : SRC.corrections
  const cand = readJsonl(candFile, '复盘候选 ' + basename(candFile), counts)
  if (!cand.missing) {
    copyInto('原始/' + basename(candFile), candFile)
    const rows = hasCandidates
      ? cand.rows.map((c) => {
          const ev = Array.isArray(c.evidence) ? c.evidence : []
          return [
            cell(String(c.id ?? '').slice(0, 20)),
            cell(c.text),
            cell(c.risk),
            cell(c.target),
            cell(c.status),
            String(ev.length),
            cell(ev[0]?.quote),
            day(c.updatedAt ?? c.createdAt),
          ]
        })
      : cand.rows.map(genericRow)
    counts['复盘候选'] = rows.length
    writePage('复盘候选.md', [
      head('复盘候选', rows.length, stamp),
      '\n' + (hasCandidates
        ? table(['id', '摘要', '风险', '落点', '状态', '证据条数', '首条原话', '更新'], rows)
        : table(['id', '摘要', '类型', '状态', '出处', '时间'], rows)) + '\n',
      '\n> 候选只是提议，仍需在设置页采纳。本次来源：`' + basename(candFile) + '`。\n',
    ].join(''))
    stats.push([`复盘候选 \`${basename(candFile)}\``, rows.length, ''])
  }

  // ── 纠错建议 dreams.jsonl ────────────────────────────────────
  const dreams = readJsonl(SRC.dreams, '纠错建议 dreams.jsonl', counts)
  if (!dreams.missing) {
    copyInto('原始/dreams.jsonl', SRC.dreams)
    const rows = dreams.rows.map((d) => [
      cell(String(d.dream_id ?? d.id ?? '').slice(0, 24)),
      cell(d.kind ?? d.type),
      cell(d.text ?? d.summary),
      cell(d.action),
      cell(d.status),
      day(d.created ?? d.at),
    ])
    counts['纠错建议'] = rows.length
    writePage('纠错建议.md', [
      head('纠错建议', rows.length, stamp),
      '\n' + table(['id', '类型', '内容', '建议动作', '状态', '时间'], rows) + '\n',
    ].join(''))
    stats.push(['纠错建议 `dreams.jsonl`', rows.length, ''])
  }

  // ── 温层：优先 memory/warm.jsonl，回退 episode.jsonl ──────────
  const warmFallback = !isFile(SRC.warm) && isFile(SRC.episode)
  const warmFile = warmFallback ? SRC.episode : SRC.warm
  const warmLabel = warmFallback ? '温层 episode.jsonl' : '温层 warm.jsonl'
  const warm = readJsonl(warmFile, warmLabel, counts)
  if (!warm.missing) {
    copyInto('原始/' + basename(warmFile), warmFile)
    const rows = warm.rows.map((w) => [
      cell(String(w.id ?? '').slice(0, 24)),
      cell(w.text ?? w.summary ?? w.title),
      cell(w.status),
      day(w.created ?? w.at),
      String(Array.isArray(w.pointers) ? w.pointers.length : 0),
    ])
    counts['温层'] = rows.length
    writePage('温层.md', [
      head('温层摘要', rows.length, stamp),
      '\n' + table(['id', '摘要', '状态', '建立', '指针数'], rows) + '\n',
      '\n> 温层可吊销不可删，指针指向原始会话。本次来源：`' + basename(warmFile) + '`。\n',
    ].join(''))
    stats.push([`温层 \`${basename(warmFile)}\``, rows.length, ''])
  }

  // ── 规则 rules.jsonl：源不存在也生成空态说明 ──────────────────
  const rules = readJsonl(SRC.rules, '规则 rules.jsonl', counts)
  if (!rules.missing) copyInto('原始/rules.jsonl', SRC.rules)
  const ruleRows = rules.rows.map((r) => [
    cell(String(r.id ?? '').slice(0, 24)),
    cell(Array.isArray(r.trigger) ? r.trigger.join('、') : r.trigger),
    cell(r.action),
    cell(r.boundary),
    cell(r.status),
    cell(r.hitCount ?? r.hits ?? 0),
    cell(r.source ?? r.citation ?? r.origin),
    day(r.updated ?? r.updatedAt ?? r.created),
  ])
  counts['规则'] = ruleRows.length
  writePage('规则.md', [
    head('规则', ruleRows.length, stamp),
    '\n' + (rules.missing
      ? '> 源文件 `rules.jsonl` 不存在，暂无规则。在设置页用 `memory_rules compile` 从记忆编译候选。\n'
      : table(['id', 'trigger', 'action', 'boundary', '状态', '命中数', '出处', '更新'], ruleRows) + '\n') + '\n',
    rules.bad ? `\n> 有 ${rules.bad} 行解析失败（源文件里就有坏行，未计入上表）。\n` : '',
    '\n> 字段口径：trigger 为触发条件，action 为命中动作，boundary 为边界，出处为可核对的会话/序号。\n',
  ].join(''))
  stats.push(['规则 `rules.jsonl`', ruleRows.length, rules.missing ? '源不存在（空态）' : ''])

  // ── 总览 README ───────────────────────────────────────────────
  const coverageTable = table(['文件', '条数', '备注'], stats.map(([a, b, c]) => [a, String(b), cell(c)]))
  const missingList = counts.notes.length ? counts.notes.map((n) => '- ' + n).join('\n') : '- 无'
  writePage('README.md', [
    '# dsh-selfnote 记忆快照\n\n',
    `> 生成时间 **${stamp}**\n`,
    '> 来源：本机 `~/.dsh/selfnote/` 与 `~/.dsh/memory/`（占位路径）\n',
    '> 性质：**只读副本**。手机上改这里不会回写电脑端；要改记忆请在电脑端的设置页或侧栏操作。\n\n',
    '## 这一份包含什么\n\n',
    coverageTable + '\n\n',
    '## 不包含什么（有意排除）\n\n',
    '运行状态与增量记录不同步，同步了会互相打架：\n\n',
    '- `state.json` / `heartbeat.json`：注入计数与心跳\n',
    '- `capture-cursor.json` / `corrections.watermark.json`：采集水位\n',
    '- `undo.jsonl`：自动改动账本\n',
    '- `config.json`：本机配置，不往外带\n\n',
    '## 本次没有的\n\n',
    missingList + '\n\n',
    '## 这个目录的文件归属\n\n',
    '本脚本只写自己生成的那几页，并用 `.snapshot-manifest.json` 记住上次生成了什么：\n\n',
    '- 你手动放进这个目录的笔记，一律不碰。\n',
    '- 某个源文件消失后，对应的旧页面会被删掉，避免留下过期视图。\n',
    '- 每行正文里的 `|` 已转义、换行折成 `<br>`，不影响原意。\n\n',
    '---\n由 `lib/snapshot.js` 生成，可重复执行，结果始终以电脑端当前数据为准。\n',
  ].join(''))

  // ── manifest 归属：删「上次生成过、这次没生成」的文件 ────────
  const manifestFile = join(outDir, '.snapshot-manifest.json')
  let previous = []
  try {
    const raw = JSON.parse(readFileSync(manifestFile, 'utf8'))
    previous = Array.isArray(raw.files) ? raw.files : []
  } catch {
    previous = []
  }
  const removed = []
  for (const rel of previous) {
    if (generated.has(rel)) continue
    const target = join(outDir, rel)
    try {
      if (existsSync(target)) { unlinkSync(target); removed.push(rel) }
    } catch {
      /* 删不掉就留着，不误伤用户文件 */
    }
  }
  writeFileSync(manifestFile, JSON.stringify({ stamp, files: [...generated].sort() }, null, 2) + '\n', 'utf8')
  generated.add('.snapshot-manifest.json')

  return {
    ok: true,
    outDir,
    stamp,
    files: [...generated].sort(),
    counts,
    removed,
  }
}
