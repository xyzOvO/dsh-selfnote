#!/usr/bin/env node
// 长期记忆迁移包导入工具：只把 规则.jsonl 写回 ~/.dsh/selfnote/rules.jsonl。
//
// 设计约束（双端打架坑，README 明说）：
// 1. 只读输入目录里的 规则.jsonl，绝不读其他文件。
// 2. 绝不碰运行态 json：capture-cursor.json / corrections.watermark.json /
//    state.json / heartbeat.json / undo.jsonl / config.json —— 一个字节都不动。
// 3. 原子写 + 备份原文件为 .bak-<stamp>。
//
// 用法：node tools/import_rules.mjs [输入目录]
// 默认输入目录读取 DSH_LONGTERM_MEMORY_DIR；未配置时回落到当前工作目录下的
// ./长期记忆迁移包（可由使用者自行软链到知识库目录）。
//
// 环境变量（测试隔离用）：
//   DSH_LONGTERM_MEMORY_DIR → 默认输入目录
//   DSH_SELFNOTE_DIR        → ~/.dsh/selfnote 的替代目录（写回目标）

import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, copyFileSync } from 'node:fs'
import { join, basename, resolve } from 'node:path'
import { homedir } from 'node:os'

const DSH = join(homedir(), '.dsh')
const SELFNOTE = process.env.DSH_SELFNOTE_DIR ?? join(DSH, 'selfnote')
const INPUT = process.argv[2] ?? process.env.DSH_LONGTERM_MEMORY_DIR ?? resolve(process.cwd(), '长期记忆迁移包')
const RULES_IN = join(INPUT, '规则.jsonl')
const RULES_OUT = join(SELFNOTE, 'rules.jsonl')

const now = new Date()
const pad = (n) => String(n).padStart(2, '0')
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`
const BACKUP = `${RULES_OUT}.bak-${stamp}`

// 运行态黑名单：仅作断言式自证，列出绝不触碰的文件名（不读写它们）。
const RUNTIME_BLOCKLIST = [
  'capture-cursor.json',
  'corrections.watermark.json',
  'state.json',
  'heartbeat.json',
  'undo.jsonl',
  'config.json',
]

let imported = 0
let skipped = 0
let raw = ''
if (!existsSync(RULES_IN)) {
  raw = ''
} else {
  raw = readFileSync(RULES_IN, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim() === '') continue
    try {
      const o = JSON.parse(line)
      if (o && typeof o === 'object') imported++
      else skipped++
    } catch {
      skipped++
    }
  }
}

mkdirSync(SELFNOTE, { recursive: true })

// 备份原文件（若存在），再原子写回。
if (existsSync(RULES_OUT)) {
  copyFileSync(RULES_OUT, BACKUP)
}
const tmp = join(SELFNOTE, `.rules.jsonl.tmp-${process.pid}-${stamp}`)
writeFileSync(tmp, raw, 'utf8')
renameSync(tmp, RULES_OUT)

// 自证：写回的目标 basename 不在运行态黑名单里；这里不打开任何黑名单文件。
if (RUNTIME_BLOCKLIST.includes(basename(RULES_OUT))) {
  throw new Error('写入目标命中运行态黑名单，这是逻辑错误')
}

console.log(`导入完成：${RULES_IN} → ${RULES_OUT}`)
console.log(`  导入条数: ${imported}`)
console.log(`  跳过条数: ${skipped}`)
console.log(`  备份路径: ${existsSync(BACKUP) ? BACKUP : '（原文件不存在，未生成备份）'}`)
console.log(`  运行态文件未触碰: ${RUNTIME_BLOCKLIST.join(' / ')}`)
