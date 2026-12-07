/**
 * tests/rules-io.mjs — 长期记忆导出/导入工具的隔离集成测试。
 *
 * 全部使用临时目录 + 环境变量覆盖源/目标，绝不写真实 ~/.dsh 或真实迁移包目录。
 *
 * 运行：node tests/rules-io.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const EXPORT = fileURLToPath(new URL('../tools/export_rules.mjs', import.meta.url))
const IMPORT = fileURLToPath(new URL('../tools/import_rules.mjs', import.meta.url))

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'rules-io-'))
  const selfnoteDir = join(root, 'selfnote')
  const memoryDir = join(root, 'memory')
  const snapshotSrc = join(root, 'snapshot-src')
  const out = join(root, 'out')
  const input = join(root, 'input')
  for (const d of [selfnoteDir, memoryDir, snapshotSrc]) mkdirSync(d, { recursive: true })
  return { root, selfnoteDir, memoryDir, snapshotSrc, out, input }
}

function envFor(s, extra = {}) {
  return {
    ...process.env,
    DSH_SELFNOTE_DIR: s.selfnoteDir,
    DSH_MEMORY_DIR: s.memoryDir,
    DSH_SNAPSHOT_SRC: s.snapshotSrc,
    DSH_HANDOVER_SRC: join(s.root, 'no-handover-here'),
    ...extra,
  }
}

function run(script, args, env) {
  const r = spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' })
  if (r.status !== 0) {
    throw new Error(`脚本退出码 ${r.status}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`)
  }
  return r
}

function rule(id, extra = {}) {
  return JSON.stringify({
    id,
    trigger: `触发-${id}`,
    action: `动作-${id}`,
    boundary: `边界-${id}`,
    status: 'active',
    hitCount: 3,
    source: `session-${id}`,
    updated: '2026-01-02',
    ...extra,
  })
}

function seedRules(s) {
  writeFileSync(join(s.selfnoteDir, 'rules.jsonl'), `${rule('r1')}\n${rule('r2', { status: 'retired', hitCount: 0 })}\n`, 'utf8')
}

function seedSnapshot(s) {
  writeFileSync(join(s.snapshotSrc, 'README.md'), '快照README', 'utf8')
  writeFileSync(join(s.snapshotSrc, '自述.md'), '快照自述', 'utf8')
  writeFileSync(join(s.snapshotSrc, '人格.md'), '快照人格', 'utf8')
  mkdirSync(join(s.snapshotSrc, '原始'), { recursive: true })
  writeFileSync(join(s.snapshotSrc, '原始', 'facts.jsonl'), '{"id":"f1"}\n', 'utf8')
}

test('export 建目录：规则.jsonl 原样、规则.md 表格、记忆快照拷贝、manifest 记录', () => {
  const s = sandbox()
  seedRules(s)
  seedSnapshot(s)
  run(EXPORT, [s.out], envFor(s))
  assert.equal(readFileSync(join(s.out, '规则.jsonl'), 'utf8'), readFileSync(join(s.selfnoteDir, 'rules.jsonl'), 'utf8'))
  const md = readFileSync(join(s.out, '规则.md'), 'utf8')
  assert.match(md, /r1/)
  assert.match(md, /触发-r1/)
  assert.match(md, /动作-r1/)
  assert.match(md, /边界-r1/)
  assert.ok(existsSync(join(s.out, 'README.md')))
  assert.equal(readFileSync(join(s.out, '记忆快照', '自述.md'), 'utf8'), '快照自述')
  assert.equal(readFileSync(join(s.out, '记忆快照', '原始', 'facts.jsonl'), 'utf8'), '{"id":"f1"}\n')
  const manifest = JSON.parse(readFileSync(join(s.out, '.snapshot-manifest.json'), 'utf8'))
  assert.ok(Array.isArray(manifest.files), 'manifest.files 必须是数组')
  assert.ok(manifest.stamp, 'manifest 必须有 stamp')
  for (const f of ['规则.jsonl', '规则.md', 'README.md', '记忆快照/README.md', '记忆快照/自述.md', '记忆快照/人格.md', '记忆快照/原始/facts.jsonl']) {
    assert.ok(manifest.files.includes(f), `manifest 应记录 ${f}`)
  }
  assert.ok(existsSync(join(s.out, '项目交接', 'README.md')), '缺 handover 时应生成占位说明')
  assert.match(readFileSync(join(s.out, '项目交接', 'README.md'), 'utf8'), /\.handover/)
})

test('重复 export 幂等：manifest 清单与产物内容一致', () => {
  const s = sandbox()
  seedRules(s)
  seedSnapshot(s)
  run(EXPORT, [s.out], envFor(s))
  const md1 = readFileSync(join(s.out, '规则.md'), 'utf8')
  const m1 = JSON.parse(readFileSync(join(s.out, '.snapshot-manifest.json'), 'utf8'))
  run(EXPORT, [s.out], envFor(s))
  const md2 = readFileSync(join(s.out, '规则.md'), 'utf8')
  const m2 = JSON.parse(readFileSync(join(s.out, '.snapshot-manifest.json'), 'utf8'))
  assert.equal(md2, md1, '规则.md 重复导出不应变化')
  assert.deepEqual([...m2.files].sort(), [...m1.files].sort(), 'manifest 文件清单不应漂移')
})

test('用户手放文件不删：上次清单内、本次源消失的文件被清理，用户文件保留', () => {
  const s = sandbox()
  seedRules(s)
  seedSnapshot(s)
  run(EXPORT, [s.out], envFor(s))
  writeFileSync(join(s.out, '我的私人笔记.md'), 'OW手放', 'utf8')
  assert.ok(existsSync(join(s.out, '记忆快照', '自述.md')))
  // 让本次导出不再生成 记忆快照/自述.md
  fs.unlinkSync(join(s.snapshotSrc, '自述.md'))
  run(EXPORT, [s.out], envFor(s))
  assert.ok(existsSync(join(s.out, '我的私人笔记.md')), '用户手放文件必须保留')
  assert.equal(readFileSync(join(s.out, '我的私人笔记.md'), 'utf8'), 'OW手放')
  assert.ok(!existsSync(join(s.out, '记忆快照', '自述.md')), '源消失后旧快照应被清理')
  const m = JSON.parse(readFileSync(join(s.out, '.snapshot-manifest.json'), 'utf8'))
  assert.ok(!m.files.includes('记忆快照/自述.md'), 'manifest 不应再记录已清理文件')
})

test('源 rules.jsonl 不存在：产出空文件与带表头的空表', () => {
  const s = sandbox()
  run(EXPORT, [s.out], envFor(s))
  assert.ok(existsSync(join(s.out, '规则.jsonl')))
  assert.equal(readFileSync(join(s.out, '规则.jsonl'), 'utf8'), '')
  const md = readFileSync(join(s.out, '规则.md'), 'utf8')
  assert.match(md, /id/)
  assert.match(md, /trigger|触发/)
  // 数据行只有表头 + 分隔行，没有 r1/r2
  assert.ok(!md.includes('触发-r1'), '空表不应含数据行')
})

test('import 写回 + 备份 + 绝不碰运行态 json', () => {
  const s = sandbox()
  mkdirSync(s.input, { recursive: true })
  // 目标侧预置运行态文件与原 rules
  const runtime = ['capture-cursor.json', 'corrections.watermark.json', 'state.json', 'heartbeat.json', 'undo.jsonl', 'config.json']
  for (const f of runtime) writeFileSync(join(s.selfnoteDir, f), `ORIGINAL-${f}`, 'utf8')
  writeFileSync(join(s.selfnoteDir, 'rules.jsonl'), 'OLD-RULE\n', 'utf8')
  // 输入侧：两条有效 + 一条坏行
  const payload = `${rule('n1')}\n${rule('n2')}\nNOT-JSON\n`
  writeFileSync(join(s.input, '规则.jsonl'), payload, 'utf8')

  const r = run(IMPORT, [s.input], envFor(s))
  assert.equal(readFileSync(join(s.selfnoteDir, 'rules.jsonl'), 'utf8'), payload, 'rules.jsonl 应被输入内容覆盖')
  for (const f of runtime) {
    assert.equal(readFileSync(join(s.selfnoteDir, f), 'utf8'), `ORIGINAL-${f}`, `${f} 是运行态文件，必须原样不动`)
  }
  const backups = readdirSync(s.selfnoteDir).filter((n) => n.startsWith('rules.jsonl.bak-'))
  assert.equal(backups.length, 1, '应生成且仅生成一个备份')
  assert.equal(readFileSync(join(s.selfnoteDir, backups[0]), 'utf8'), 'OLD-RULE\n', '备份应保存原 rules 内容')
  assert.match(r.stdout, /导入条数:\s*2/, 'stdout 应报导入条数 2')
  assert.match(r.stdout, /跳过条数:\s*1/, 'stdout 应报跳过条数 1')
  assert.match(r.stdout, /备份路径:\s*\S+\.bak-/, 'stdout 应报备份路径')
})
