/**
 * tests/daily-sync.mjs — tools/daily-sync.mjs 的隔离子进程测试。
 *
 * 每个用例都造独立 tmp 目录，只通过环境变量告诉子进程去哪儿读源、写产物，
 * 绝不碰真实 ~/.dsh，也绝不在代码里写死任何本机路径。
 * 运行：node tests/daily-sync.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TOOL = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'daily-sync.mjs')

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'daily-sync-'))
  const selfnoteDir = join(root, 'selfnote')
  const memoryDir = join(root, 'memory')
  mkdirSync(selfnoteDir, { recursive: true })
  mkdirSync(memoryDir, { recursive: true })
  return { root, selfnoteDir, memoryDir }
}

function envFor(s) {
  const env = { ...process.env }
  env.DSH_SELFNOTE_DIR = s.selfnoteDir
  env.DSH_MEMORY_DIR = s.memoryDir
  delete env.DSH_HOME
  return env
}

function seed(s) {
  writeFileSync(join(s.selfnoteDir, 'notes.md'),
    '- 2026-01-01 [稳定] 涉及不可逆操作时必须先问一次\n', 'utf8')
  writeFileSync(join(s.selfnoteDir, 'persona.md'),
    '## L0 核心身份\n一尾鲸鱼\n## L1 行为规则\n先结论后过程\n', 'utf8')
  writeFileSync(join(s.memoryDir, 'facts.jsonl'),
    JSON.stringify({ id: 'f1', text: '对外文本一律只写中性内容', status: 'approved' }) + '\n', 'utf8')
}

function run(s, args = []) {
  const r = spawnSync(process.execPath, [TOOL, ...args], {
    env: envFor(s),
    encoding: 'utf8',
    windowsHide: true,
  })
  const lines = String(r.stdout ?? '').split('\n').filter((line) => line.trim() !== '')
  let json = null
  try { json = JSON.parse(lines[0] ?? '') } catch { /* 留给断言报错 */ }
  return { status: r.status, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? ''), lines, json }
}

test('成功路径：stdout 单行 ok:true，规则与快照都落盘，counts 齐全', () => {
  const s = sandbox()
  seed(s)
  const r = run(s)
  assert.equal(r.status, 0, 'stderr=' + r.stderr)
  assert.equal(r.lines.length, 1, 'stdout 必须只有一行 JSON')
  assert.equal(r.json.ok, true)
  assert.ok(r.json.compiled >= 2, 'notes + facts 应至少编译出 2 条')
  assert.ok(r.json.added >= 2)
  assert.equal(r.json.rulesTotal, r.json.added)
  assert.ok(r.json.outDir)
  assert.ok(r.json.stamp)
  assert.ok(r.json.counts && typeof r.json.counts === 'object')
  assert.ok(r.json.snapshot && r.json.snapshot.ok === true)

  assert.ok(existsSync(join(s.selfnoteDir, 'rules.jsonl')), 'rules.jsonl 没生成')
  assert.ok(existsSync(join(s.selfnoteDir, 'snapshot', 'README.md')), '默认快照目录没生成')
  const rules = readFileSync(join(s.selfnoteDir, 'rules.jsonl'), 'utf8').trim().split('\n')
  assert.equal(rules.length, r.json.added)
})

test('幂等：第二次编译 added=0，规则总数不变', () => {
  const s = sandbox()
  seed(s)
  const first = run(s)
  const second = run(s)
  assert.equal(second.status, 0)
  assert.equal(second.json.ok, true)
  assert.equal(second.json.compiled, first.json.compiled)
  assert.equal(second.json.added, 0)
  assert.equal(second.json.rulesTotal, first.json.rulesTotal)
})

test('--snapshot-dir 覆盖 config.snapshotDir 与默认路径', () => {
  const s = sandbox()
  seed(s)
  const configDir = join(s.root, 'from-config')
  mkdirSync(configDir, { recursive: true })
  writeFileSync(join(s.selfnoteDir, 'config.json'), JSON.stringify({ snapshotDir: configDir }) + '\n', 'utf8')

  const byConfig = run(s)
  assert.equal(byConfig.json.ok, true)
  assert.equal(byConfig.json.outDir, resolve(configDir))
  assert.ok(existsSync(join(configDir, 'README.md')))

  const cliDir = join(s.root, 'from-cli')
  const byCli = run(s, ['--snapshot-dir', cliDir])
  assert.equal(byCli.status, 0)
  assert.equal(byCli.json.ok, true)
  assert.equal(byCli.json.outDir, resolve(cliDir))
  assert.ok(existsSync(join(cliDir, 'README.md')))

  const eqDir = join(s.root, 'from-eq')
  const byEq = run(s, [`--snapshot-dir=${eqDir}`])
  assert.equal(byEq.json.ok, true)
  assert.equal(byEq.json.outDir, resolve(eqDir))
})

test('--snapshot-dir 缺参数：exit 1 且 stdout 单行 ok:false', () => {
  const s = sandbox()
  seed(s)
  const r = run(s, ['--snapshot-dir'])
  assert.equal(r.status, 1)
  assert.equal(r.lines.length, 1)
  assert.equal(r.json.ok, false)
  assert.match(r.json.error, /--snapshot-dir/)
})

test('输出目录被文件占用（坏源）：exit 1 且 stdout 单行 ok:false', () => {
  const s = sandbox()
  seed(s)
  const blocker = join(s.root, 'blocker.txt')
  writeFileSync(blocker, '占住这个路径，让它不是目录\n', 'utf8')
  const r = run(s, ['--snapshot-dir', blocker])
  assert.equal(r.status, 1)
  assert.equal(r.lines.length, 1)
  assert.equal(r.json.ok, false)
  assert.ok(typeof r.json.error === 'string' && r.json.error !== '')
})
