#!/usr/bin/env node
// 长期记忆迁移包导出工具：把 rules.jsonl + 现有记忆快照 + 项目交接卡
// 组装成一个只读、可重复执行的输出目录。
//
// 设计约束（与 工具-tools/export_selfnote.mjs 同构）：
// 1. 只复制、只转换，绝不回写源记忆。
// 2. 可重复执行：每次以电脑端当前数据为准覆盖，不累积、不合并。
// 3. 只写自己的输出目录，不碰知识库的其他层（摘要层 / 一手资料层）。
// 4. manifest 归属：只覆盖/清理自己上次生成的文件，用户手放文件永不触碰。
//
// 用法：node tools/export_rules.mjs [输出目录]
// 默认输出目录读取 DSH_LONGTERM_MEMORY_DIR；未配置时回落到当前工作目录下的
// ./长期记忆迁移包（可由使用者自行软链到知识库目录）。
//
// 环境变量（测试隔离 / 自定义路径用）：
//   DSH_LONGTERM_MEMORY_DIR → 默认输出目录
//   DSH_SELFNOTE_DIR        → ~/.dsh/selfnote 的替代目录（里面直接放 rules.jsonl）
//   DSH_MEMORY_DIR          → ~/.dsh/memory 的替代目录（预留）
//   DSH_SNAPSHOT_SRC        → 既有记忆快照源目录（默认当前工作目录下的 ./记忆快照源）
//   DSH_HANDOVER_SRC        → 项目交接卡源目录（不存在则生成占位说明）

import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, unlinkSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'

const HOME = homedir()
const DSH = join(HOME, '.dsh')
const SELFNOTE = process.env.DSH_SELFNOTE_DIR ?? join(DSH, 'selfnote')
const MEMORY = process.env.DSH_MEMORY_DIR ?? join(DSH, 'memory')
const SNAPSHOT_SRC = process.env.DSH_SNAPSHOT_SRC ?? resolve(process.cwd(), '记忆快照源')
const HANDOVER_SRC = process.env.DSH_HANDOVER_SRC ?? join(DSH, '.handover')
const OUT = process.argv[2] ?? process.env.DSH_LONGTERM_MEMORY_DIR ?? resolve(process.cwd(), '长期记忆迁移包')
const OUT_SNAPSHOT = join(OUT, '记忆快照')
const OUT_HANDOVER = join(OUT, '项目交接')

const now = new Date()
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

const generated = new Set()
const notes = []

const cell = (v) => {
  const s = String(v ?? '').replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|').trim()
  return s === '' ? '—' : s
}

const day = (v) => {
  if (v === undefined || v === null || v === '') return '—'
  if (typeof v === 'string') {
    // 已是 YYYY-MM-DD 或 YYYY-MM-DD HH:mm 这类可读形式，直接截日期段
    const m = v.match(/^(\d{4}-\d{2}-\d{2})/)
    return m ? m[1] : v.slice(0, 10)
  }
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const table = (headers, rows) =>
  ['| ' + headers.join(' | ') + ' |', '|' + headers.map(() => ' --- ').join('|') + '|', ...rows.map((r) => '| ' + r.join(' | ') + ' |')].join('\n')

function readJsonl(path) {
  if (!existsSync(path)) return { missing: true, rows: [], bad: 0 }
  const raw = readFileSync(path, 'utf8')
  const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== '')
  const rows = []
  let bad = 0
  for (const line of lines) {
    try {
      const o = JSON.parse(line)
      if (o && typeof o === 'object') rows.push(o)
      else bad++
    } catch {
      bad++
    }
  }
  return { missing: false, rows, bad }
}

/** 拷贝单个文件到输出目录，并登记相对路径。源不存在返回 false。 */
function copyInto(rel, from) {
  if (!existsSync(from)) return false
  const target = join(OUT, rel)
  mkdirSync(join(target, '..'), { recursive: true })
  copyFileSync(from, target)
  generated.add(rel.replace(/\\/g, '/'))
  return true
}

mkdirSync(OUT, { recursive: true })
mkdirSync(OUT_SNAPSHOT, { recursive: true })
mkdirSync(OUT_HANDOVER, { recursive: true })

// ── 规则：原样拷贝 + 人读表格 ───────────────────────────────────
const RULES = join(SELFNOTE, 'rules.jsonl')
const rules = readJsonl(RULES)
if (!rules.missing) {
  copyInto('规则.jsonl', RULES)
} else {
  // 源不存在也产出空文件，保证迁移包结构稳定
  writeFileSync(join(OUT, '规则.jsonl'), '', 'utf8')
  generated.add('规则.jsonl')
  notes.push('规则 `rules.jsonl`：源文件不存在，已生成空文件')
}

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
writeFileSync(join(OUT, '规则.md'), [
  `# 规则\n\n> 快照 ${stamp} · 共 ${ruleRows.length} 条 · **只读副本**：手机上改这里不会回写电脑端。\n`,
  table(['id', 'trigger', 'action', 'boundary', '状态', '命中数', '出处', '更新'], ruleRows),
  rules.bad ? `\n> 有 ${rules.bad} 行解析失败（源文件里就有坏行，未计入上表）。\n` : '',
  '\n> 字段口径：trigger 为触发条件，action 为命中动作，boundary 为边界，出处为可核对的会话/序号。\n',
].join('\n'), 'utf8')
generated.add('规则.md')

// ── 记忆快照：从既有快照目录拷贝页面 ─────────────────────────────
const SNAPSHOT_FILES = ['README.md', '自述.md', '人格.md', '结论.md', '习惯.md', '复盘候选.md', '纠错建议.md']
let snapshotCount = 0
for (const name of SNAPSHOT_FILES) {
  if (copyInto(`记忆快照/${name}`, join(SNAPSHOT_SRC, name))) snapshotCount++
  else notes.push(`记忆快照/${name}：源不存在（${SNAPSHOT_SRC}）`)
}
// 原始/ 整个子目录（原样备份）
const RAW_DIR = join(SNAPSHOT_SRC, '原始')
if (existsSync(RAW_DIR) && statSync(RAW_DIR).isDirectory()) {
  for (const name of readdirSync(RAW_DIR)) {
    const from = join(RAW_DIR, name)
    if (statSync(from).isDirectory()) continue // 只收一层文件，避免递归把收藏夹都搬过来
    copyInto(`记忆快照/原始/${name}`, from)
    snapshotCount++
  }
} else {
  notes.push('记忆快照/原始/：源目录不存在')
}

// ── 项目交接：从 ~/.dsh 找 handover，缺失则占位说明 ─────────────
const handoverCandidates = [HANDOVER_SRC]
let foundHandover = false
for (const src of handoverCandidates) {
  if (!existsSync(src) || !statSync(src).isDirectory()) continue
  for (const name of readdirSync(src)) {
    const from = join(src, name)
    if (statSync(from).isDirectory()) continue
    if (copyInto(`项目交接/${name}`, from)) foundHandover = true
  }
}
writeFileSync(join(OUT_HANDOVER, 'README.md'), [
  '# 项目交接\n\n',
  `> 快照 ${stamp}\n\n`,
  foundHandover
    ? '本目录从电脑端交接卡目录拷贝而来，只读。\n'
    : '项目交接卡在插件 `.handover/`，本次未找到源。\n\n',
  foundHandover ? '' : '> 提示：交接卡在插件项目根的 `.handover/`（CONTEXT.md / STATE.md / PROTOCOL.md）。\n> 原文件不随本迁移包走，需要时回电脑端插件目录查看。\n',
].join(''), 'utf8')
generated.add('项目交接/README.md')

// ── 总览 README ─────────────────────────────────────────────────
writeFileSync(join(OUT, 'README.md'), [
  '# 长期记忆迁移包\n\n',
  `> 生成时间 **${stamp}**\n`,
  `> 来源：本机 \`~/.dsh/selfnote/rules.jsonl\` 与既有记忆快照目录\n`,
  '> 性质：**只读副本**。手机上改这里不会回写电脑端；要改记忆请在电脑端的设置页或侧栏操作。\n\n',
  '## 这一份包含什么\n\n',
  `- 规则：\`规则.jsonl\`（原样）+ \`规则.md\`（人读表格），共 ${ruleRows.length} 条\n`,
  `- 记忆快照：${snapshotCount} 个文件（自述 / 人格 / 结论 / 习惯 / 复盘候选 / 纠错建议 / 原始备份）\n`,
  `- 项目交接：${foundHandover ? '已拷贝交接卡' : '未找到源，已生成占位说明'}\n\n`,
  '## 不包含什么（有意排除）\n\n',
  '运行状态与增量记录不同步，同步了会互相打架：\n\n',
  '- `capture-cursor.json` / `corrections.watermark.json`：采集水位\n',
  '- `state.json` / `heartbeat.json`：注入计数与心跳\n',
  '- `undo.jsonl`：自动改动账本\n',
  '- `config.json`：本机配置，不往外带\n\n',
  '## 本次没有的\n\n',
  notes.length ? notes.map((n) => `- ${n}`).join('\n') : '- 无\n',
  '\n\n## 这个目录的文件归属\n\n',
  '本脚本只写自己生成的那几页，并用一份隐藏清单 `.snapshot-manifest.json` 记住上次生成了什么：\n\n',
  '- 你手动放进这个目录的笔记，一律不碰。\n',
  '- 某个源文件消失后，对应的旧页面会被删掉，避免留下过期视图。\n\n',
  '---\n由 `tools/export_rules.mjs` 生成，可重复执行，结果始终以电脑端当前数据为准。\n',
].join(''), 'utf8')
generated.add('README.md')

// ── manifest 归属：删「上次生成过、这次没生成」的文件 ──────────
const MANIFEST = join(OUT, '.snapshot-manifest.json')
let previous = []
try {
  const raw = JSON.parse(readFileSync(MANIFEST, 'utf8'))
  previous = Array.isArray(raw.files) ? raw.files : []
} catch {
  previous = []
}
const removed = []
for (const rel of previous) {
  if (generated.has(rel)) continue
  const target = join(OUT, rel)
  if (existsSync(target)) { unlinkSync(target); removed.push(rel) }
}
writeFileSync(MANIFEST, JSON.stringify({ stamp, files: [...generated] }, null, 2), 'utf8')

console.log(`迁移包已生成：${OUT}`)
console.log(`时间 ${stamp}`)
console.log(`  规则: ${ruleRows.length} 条${rules.bad ? `（坏行 ${rules.bad}）` : ''}`)
console.log(`  记忆快照: ${snapshotCount} 个文件`)
console.log(`  项目交接: ${foundHandover ? '已拷贝' : '未找到源（占位说明）'}`)
if (notes.length) console.log(`  未包含：${notes.length} 项（见 README）`)
if (removed.length) console.log(`  清掉过期文件：${removed.join('、')}`)
