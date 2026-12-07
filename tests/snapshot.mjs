/**
 * tests/snapshot.mjs — lib/snapshot.js 的隔离测试。
 *
 * 全部用临时目录 + DSH_SELFNOTE_DIR / DSH_MEMORY_DIR 覆盖，绝不碰真实 ~/.dsh。
 * 运行：node tests/snapshot.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { generateSnapshot, snapshotOutDir } from '../lib/snapshot.js'
import { selfnoteRoot } from '../lib/store.js'
import { memoryRoot } from '../lib/memory.js'

const KEYS = ['DSH_SELFNOTE_DIR', 'DSH_MEMORY_DIR', 'DSH_HOME']

function sandbox() {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]))
  const root = mkdtempSync(join(tmpdir(), 'snap-test-'))
  const selfnoteDir = join(root, 'selfnote')
  const memoryDir = join(root, 'memory')
  const outDir = join(root, 'out')
  mkdirSync(selfnoteDir, { recursive: true })
  mkdirSync(memoryDir, { recursive: true })
  process.env.DSH_SELFNOTE_DIR = selfnoteDir
  process.env.DSH_MEMORY_DIR = memoryDir
  delete process.env.DSH_HOME
  return {
    root, selfnoteDir, memoryDir, outDir,
    restore() {
      for (const k of KEYS) {
        if (saved[k] === undefined) delete process.env[k]
        else process.env[k] = saved[k]
      }
    },
  }
}

function write(file, text) {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text, 'utf8')
}

function seed(s) {
  write(join(s.selfnoteDir, 'notes.md'), [
    '- 2026-01-01 [稳定] 第一条自述',
    '- 2026-01-02 [核心*] {style.length} @session:abc123def456 第二条自述',
  ].join('\n') + '\n')
  write(join(s.selfnoteDir, 'persona.md'), '## L0 核心身份\n一尾鲸鱼\n## L1 行为规则\n先结论后过程\n')
  write(join(s.selfnoteDir, 'dreams.jsonl'), [
    JSON.stringify({ dream_id: 'd1', kind: 'lesson', text: '出错先核原文', status: 'pending', created: '2026-01-03' }),
  ].join('\n') + '\n')
  write(join(s.selfnoteDir, 'corrections.jsonl'), [
    JSON.stringify({ id: 'p1', text: '改代码前先说', risk: 'behavior', status: 'open' }),
  ].join('\n') + '\n')
  write(join(s.selfnoteDir, 'rules.jsonl'), [
    JSON.stringify({ id: 'r-1', trigger: '涉及隐私|先问', action: '占位', status: 'candidate', hits: 0, updatedAt: '2026-01-04' }),
    JSON.stringify({ id: 'r-2', trigger: '发布', action: '人在场', status: 'candidate', hits: 2 }),
  ].join('\n') + '\n')
  write(join(s.memoryDir, 'facts.jsonl'), [
    JSON.stringify({ id: 'f1', text: '甲|乙\n丙', status: 'approved', kind: 'lesson', created: '2026-01-01' }),
    JSON.stringify({ id: 'f2', text: '第二条结论', status: 'approved', kind: 'preference' }),
  ].join('\n') + '\n')
  write(join(s.memoryDir, 'habits.jsonl'), [
    JSON.stringify({ text: '先核原文', tag: 'workflow', status: 'active', created: '2026-01-02' }),
  ].join('\n') + '\n')
  write(join(s.memoryDir, 'warm.jsonl'), [
    JSON.stringify({ id: 'w1', text: '温层摘要', status: 'active', created: '2026-01-02', pointers: [{ sessionId: 's1', index: 1 }] }),
  ].join('\n') + '\n')
}

const SRC_FILES = [
  'notes.md', 'persona.md', 'dreams.jsonl', 'corrections.jsonl', 'rules.jsonl',
  'facts.jsonl', 'habits.jsonl', 'warm.jsonl',
]
function sourceBytes(s) {
  const out = {}
  for (const name of SRC_FILES) {
    const file = name.startsWith('facts') || name.startsWith('habits') || name.startsWith('warm')
      ? join(s.memoryDir, name)
      : join(s.selfnoteDir, name)
    out[name] = existsSync(file) ? readFileSync(file) : null
  }
  return out
}

test('生成文件齐全：九页 + 原始/ + manifest，counts 正确', () => {
  const s = sandbox()
  try {
    seed(s)
    const r = generateSnapshot({ outDir: s.outDir, now: new Date('2026-02-03T04:05:00Z') })
    assert.equal(r.ok, true)
    assert.equal(r.outDir, resolve(s.outDir))
    assert.match(r.stamp, /^2026-02-03 /)
    for (const name of [
      'README.md', '自述.md', '人格.md', '结论.md', '习惯.md', '复盘候选.md',
      '纠错建议.md', '温层.md', '规则.md', '.snapshot-manifest.json',
    ]) {
      assert.ok(existsSync(join(s.outDir, name)), '缺 ' + name)
    }
    assert.ok(existsSync(join(s.outDir, '原始')), '缺 原始/')
    assert.equal(r.counts['自述'], 2)
    assert.equal(r.counts['结论'], 2)
    assert.equal(r.counts['习惯'], 1)
    assert.equal(r.counts['规则'], 2)
    assert.equal(r.counts['纠错建议'], 1)
    assert.equal(r.counts['温层'], 1)
    assert.ok(r.files.includes('.snapshot-manifest.json'))
    const manifest = JSON.parse(readFileSync(join(s.outDir, '.snapshot-manifest.json'), 'utf8'))
    assert.ok(manifest.stamp)
    assert.ok(Array.isArray(manifest.files))
    for (const name of ['自述.md', '规则.md', 'README.md', '原始/notes.md', '原始/rules.jsonl']) {
      assert.ok(manifest.files.includes(name), 'manifest 缺 ' + name)
    }
  } finally {
    s.restore()
  }
})

test('内容正确：自述/结论表格条数、`|` 转义、换行折 <br>、规则空态说明', () => {
  const s = sandbox()
  try {
    seed(s)
    generateSnapshot({ outDir: s.outDir, now: new Date('2026-02-03T04:05:00Z') })
    const notesMd = readFileSync(join(s.outDir, '自述.md'), 'utf8')
    assert.match(notesMd, /共 2 条/)
    assert.match(notesMd, /第一条自述/)
    assert.match(notesMd, /第二条自述/)
    assert.match(notesMd, /abc123def456/)

    const factsMd = readFileSync(join(s.outDir, '结论.md'), 'utf8')
    assert.match(factsMd, /共 2 条/)
    assert.ok(factsMd.includes('甲\\|乙<br>丙'), '竖线未转义或换行未折成 <br>')
    assert.match(factsMd, /第二条结论/)

    const rulesMd = readFileSync(join(s.outDir, '规则.md'), 'utf8')
    assert.match(rulesMd, /涉及隐私\\\|先问/)
    assert.match(rulesMd, /r-2/)
  } finally {
    s.restore()
  }
})

test('规则源不存在时生成空态说明，其它页照常生成', () => {
  const s = sandbox()
  try {
    seed(s)
    unlinkSync(join(s.selfnoteDir, 'rules.jsonl'))
    const before = sourceBytes(s)
    const r = generateSnapshot({ outDir: s.outDir })
    const rulesMd = readFileSync(join(s.outDir, '规则.md'), 'utf8')
    assert.match(rulesMd, /源不存在|暂无规则/)
    assert.equal(r.counts['规则'], 0)
    assert.ok(r.counts.notes.some((n) => n.includes('规则')))
    assert.ok(existsSync(join(s.outDir, '自述.md')))
    assert.deepEqual(sourceBytes(s), before)
  } finally {
    s.restore()
  }
})

test('可重复执行：第二次不累积，产物与 manifest 稳定', () => {
  const s = sandbox()
  try {
    seed(s)
    generateSnapshot({ outDir: s.outDir, now: new Date('2026-02-03T04:05:00Z') })
    const a = {
      notes: readFileSync(join(s.outDir, '自述.md'), 'utf8'),
      rules: readFileSync(join(s.outDir, '规则.md'), 'utf8'),
      manifest: readFileSync(join(s.outDir, '.snapshot-manifest.json'), 'utf8'),
    }
    const r2 = generateSnapshot({ outDir: s.outDir, now: new Date('2026-02-03T04:05:00Z') })
    assert.deepEqual(r2.removed, [])
    assert.equal(readFileSync(join(s.outDir, '自述.md'), 'utf8'), a.notes)
    assert.equal(readFileSync(join(s.outDir, '规则.md'), 'utf8'), a.rules)
    const m2 = JSON.parse(readFileSync(join(s.outDir, '.snapshot-manifest.json'), 'utf8'))
    const m1 = JSON.parse(a.manifest)
    assert.deepEqual([...m2.files].sort(), [...m1.files].sort())
  } finally {
    s.restore()
  }
})

test('manifest 清掉上次生成但本次源消失的页，且绝不碰用户手放文件', () => {
  const s = sandbox()
  try {
    seed(s)
    generateSnapshot({ outDir: s.outDir })
    assert.ok(existsSync(join(s.outDir, '纠错建议.md')))
    assert.ok(existsSync(join(s.outDir, '原始', 'dreams.jsonl')))

    write(join(s.outDir, '用户手写.md'), 'OW 手放，不许删')
    write(join(s.outDir, '原始', '用户备注.md'), '也是手放的')
    unlinkSync(join(s.selfnoteDir, 'dreams.jsonl'))

    const r = generateSnapshot({ outDir: s.outDir })
    assert.ok(r.removed.includes('纠错建议.md'), '旧页没被清掉')
    assert.ok(r.removed.includes('原始/dreams.jsonl'), '旧原始备份没被清掉')
    assert.equal(existsSync(join(s.outDir, '纠错建议.md')), false)
    assert.equal(existsSync(join(s.outDir, '原始', 'dreams.jsonl')), false)
    assert.equal(readFileSync(join(s.outDir, '用户手写.md'), 'utf8'), 'OW 手放，不许删')
    assert.equal(readFileSync(join(s.outDir, '原始', '用户备注.md'), 'utf8'), '也是手放的')
    const manifest = JSON.parse(readFileSync(join(s.outDir, '.snapshot-manifest.json'), 'utf8'))
    assert.ok(!manifest.files.includes('纠错建议.md'))
    assert.ok(!manifest.files.includes('用户手写.md'))
  } finally {
    s.restore()
  }
})

test('不写回源目录：所有源文件字节不变', () => {
  const s = sandbox()
  try {
    seed(s)
    const before = sourceBytes(s)
    generateSnapshot({ outDir: s.outDir })
    generateSnapshot({ outDir: s.outDir })
    assert.deepEqual(sourceBytes(s), before)
  } finally {
    s.restore()
  }
})

test('snapshotOutDir：中性默认与自定义 snapshotDir', () => {
  const s = sandbox()
  try {
    const def = snapshotOutDir({})
    assert.equal(def, resolve(join(s.selfnoteDir, 'snapshot')))
    assert.equal(def, resolve(join(selfnoteRoot(), 'snapshot')))
    assert.ok(!/[/\\](?:Documents|Desktop|Downloads)[/\\]/.test(def), '默认路径带了私人文档目录')
    assert.ok(!def.includes('笔记') && !def.includes('LLM-Wiki') && !def.includes('Obsidian'))
    const custom = join(s.root, 'x')
    assert.equal(snapshotOutDir({ snapshotDir: custom }), resolve(custom))
    assert.equal(snapshotOutDir({ snapshotDir: '  ' }), def)
    assert.equal(snapshotOutDir(), def)
    assert.equal(memoryRoot(), s.memoryDir)
  } finally {
    s.restore()
  }
})
