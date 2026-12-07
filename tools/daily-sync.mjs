#!/usr/bin/env node
/**
 * tools/daily-sync.mjs — 每日记忆同步 CLI（供定时任务调用）。
 *
 * 用法：node tools/daily-sync.mjs [--snapshot-dir <dir>]
 *
 * 做两件事：
 *   1. 从自述 / approved 结论 / persona(L0+L1) 编译规则，按 id 幂等写回 rules.jsonl；
 *   2. 生成一份只读记忆快照到 snapshotDir。
 *
 * 目录优先级：--snapshot-dir > config.json 的 snapshotDir > <selfnoteRoot()>/snapshot。
 * stdout 永远只有一行 JSON：
 *   成功 {"ok":true,...,"snapshot":{...}}
 *   失败 {"ok":false,"error":"..."} 且退出码 1。
 *
 * 所有路径都来自运行期（selfnoteRoot / memoryRoot / 参数），代码里不写死任何本机路径。
 */

import { compileFromMemory, readRules, writeRules, backupRulesBeforeCompile } from '../lib/rules.js'
import { readNotes, readConfig } from '../lib/store.js'
import { listFacts } from '../lib/memory.js'
import { readPersona } from '../lib/persona.js'
import { generateSnapshot, snapshotOutDir } from '../lib/snapshot.js'

/** 解析 --snapshot-dir <dir> / --snapshot-dir=<dir>；没给返回空串。 */
function parseSnapshotDir(argv) {
  const list = Array.isArray(argv) ? argv : []
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i]
    if (arg === '--snapshot-dir') {
      const value = list[i + 1]
      if (typeof value === 'string' && value.trim() !== '' && !value.startsWith('--')) return value.trim()
      throw new Error('--snapshot-dir 需要一个非空目录参数')
    }
    if (typeof arg === 'string' && arg.startsWith('--snapshot-dir=')) {
      const value = arg.slice('--snapshot-dir='.length).trim()
      if (value !== '') return value
      throw new Error('--snapshot-dir 需要一个非空目录参数')
    }
  }
  return ''
}

function main() {
  const cliDir = parseSnapshotDir(process.argv.slice(2))
  const config = readConfig()
  const configDir = config && typeof config.snapshotDir === 'string' ? config.snapshotDir : ''
  // CLI 优先于配置；两者都没有时 snapshotOutDir() 走中性默认。
  const outDir = snapshotOutDir({ snapshotDir: cliDir !== '' ? cliDir : configDir })

  // 步骤 1：编译规则。与 lib/rules-http.js 的 compile 分支同一口径。
  const persona = readPersona()
  const compiled = compileFromMemory({
    notes: readNotes(),
    facts: listFacts('approved'),
    persona: [persona.l0, persona.l1].filter(Boolean).join('\n'),
  })
  const all = readRules()
  const byId = new Set(all.map((rule) => rule && rule.id))
  let added = 0
  for (const row of compiled) {
    if (!row || byId.has(row.id)) continue
    all.push(row)
    byId.add(row.id)
    added += 1
  }
  if (added > 0) { backupRulesBeforeCompile(); writeRules(all) }

  // 步骤 2：快照。
  const snapshot = generateSnapshot({ outDir })

  return {
    ok: true,
    compiled: compiled.length,
    added,
    rulesTotal: all.length,
    outDir: snapshot.outDir,
    stamp: snapshot.stamp,
    counts: snapshot.counts,
    snapshot,
  }
}

try {
  process.stdout.write(JSON.stringify(main()) + '\n')
} catch (error) {
  // 用 exitCode 而非 process.exit()：保证这一行 JSON 刷干净再退。
  process.stdout.write(JSON.stringify({ ok: false, error: String(error?.message ?? error) }) + '\n')
  process.exitCode = 1
}
