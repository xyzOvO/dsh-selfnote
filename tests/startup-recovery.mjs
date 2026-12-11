/**
 * DUAL-AE R6 / C2 验收：启动恢复的同步锁原语与 recoveryPending。
 *
 * 覆盖：
 *   1. 正常启动：拿到锁、恢复执行、pending 清除
 *   2. 活进程持锁：跳过、pending 生效、事务日志不动（真子进程持锁）
 *   3. 锁文件读不了（unknown）：不删锁、不恢复、不清日志、pending 生效
 *   4. pending 时三个读入口（doctor / self_note read / GET /corrections）不把旧 used 当确定结果
 *   5. 下次保存经 commitPersona 在锁内恢复，none/replayed 才清 pending
 *   6. rolled-back：没碰 used，pending 保留（R7 质询 2）
 *   7. quarantined：没碰 used，pending 保留（R7 质询 2）
 *   8. 取得锁后恢复本身失败：skipped=false / recovered=false，日志保留
 *
 * 全部用隔离目录，不碰真实 ~/.dsh。
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'selfnote-startup-recovery-'))
process.env.DSH_SELFNOTE_DIR = dir
process.env.DSH_MEMORY_DIR = join(dir, 'memory')
process.env.DSH_SESSIONS_DIR = join(dir, 'sessions')
process.env.DSH_SELFNOTE_NO_OPEN = '1'
for (const d of [process.env.DSH_SELFNOTE_DIR, process.env.DSH_MEMORY_DIR, process.env.DSH_SESSIONS_DIR]) {
  mkdirSync(d, { recursive: true })
}

const tx = await import('../lib/persona-tx.js')
const corrections = await import('../lib/corrections.js')
const { apply, currentAuthToken } = await import('../lib/index.js')

const lockPath = join(dir, 'persona.lock')
const txPath = join(dir, 'persona.pending.json')
const evidencePath = join(dir, 'persona.evidence.json')

function clear() {
  rmSync(lockPath, { recursive: true, force: true })
  rmSync(txPath, { force: true })
  rmSync(evidencePath, { recursive: true, force: true })
  for (const f of readdirSync(dir)) {
    if (f.startsWith('persona.pending.mismatch-')) rmSync(join(dir, f), { force: true })
  }
  tx.setRecoveryPending(false)
}

function makeTx() {
  tx.beginTx({
    txId: 'tx-test-0001',
    at: new Date().toISOString(),
    personaSha256: tx.sha256OfCurrentPersona(),
    consume: [],
    evidenceAfter: { v: 1, algo: tx.RULE_ALGO, rules: {} },
  })
}

let n = 0
async function ok(name, fn) {
  await fn()
  n += 1
  console.log(n + '. ' + name)
}

/* 公共：起插件，拿 HTTP handler + 工具定义 */
let handler = null
const tools = []
const ctx = {
  logger: { info() {}, warn() {}, error() {} },
  on() { return () => {} },
  agents: { currentInitiator: () => 'startup-recovery-test' },
  systemPrompt: { context() { return () => {} } },
  tools: { register(def) { tools.push(def); return () => {} } },
  webServer: { register(route) { handler = route.handler; return () => {} }, tapIndex() { return () => {} } },
}
apply(ctx, {})
assert.ok(handler, '路由要注册上')
const selfNote = tools.find((t) => t.name === 'self_note')

const call = (url) => new Promise((resolve, reject) => {
  const req = new EventEmitter()
  req.method = 'GET'
  req.url = url
  req.socket = { localPort: 52698, localAddress: '127.0.0.1' }
  req.headers = { 'x-selfnote': currentAuthToken(), host: '127.0.0.1:52698' }
  const res = {
    writeHead() {},
    end(text) { try { resolve(JSON.parse(text)) } catch (e) { reject(e) } },
  }
  handler(req, res).catch(reject)
  req.emit('end')
})

await ok('1. 正常启动：同步恢复执行、pending 清除、锁释放', async () => {
  clear()
  tx.setRecoveryPending(true) // 先置起，验证真的会被恢复结果清掉
  const r = tx.recoverOnStartupSync()
  assert.equal(r.recovered, true)
  assert.equal(r.skipped, false)
  assert.equal(r.action, 'none')
  assert.equal(tx.getRecoveryPending(), false, '恢复执行了就必须清 pending')
  assert.equal(existsSync(lockPath), false, '同步恢复要放锁')
})

await ok('2. 双进程活锁：跳过恢复、pending 生效、日志与锁都保留', async () => {
  clear()
  const sleeper = spawn(process.execPath, ['-e', 'setTimeout(()=>{},8000)'], { stdio: 'ignore' })
  try {
    makeTx()
    writeFileSync(lockPath, String(sleeper.pid))
    const r = tx.recoverOnStartupSync()
    assert.equal(r.recovered, false)
    assert.equal(r.skipped, true)
    assert.equal(r.reason, 'held', '活进程持锁必须判 held：' + JSON.stringify(r))
    assert.equal(tx.getRecoveryPending(), true, '跳过恢复必须置 pending')
    assert.equal(existsSync(txPath), true, '跳过恢复绝不能清事务日志')
    assert.equal(existsSync(lockPath), true, '活锁不能被删')
  } finally {
    sleeper.kill()
  }
})

await ok('3. 锁文件读异常：判 unknown、不删锁不清日志、pending 生效', async () => {
  clear()
  makeTx()
  mkdirSync(lockPath) // readFileSync 会 EISDIR → lockState 归 unknown
  const r = tx.recoverOnStartupSync()
  assert.equal(r.recovered, false)
  assert.equal(r.skipped, true)
  assert.equal(r.reason, 'unknown', '读锁失败必须判 unknown，不能当 stale：' + JSON.stringify(r))
  assert.equal(tx.getRecoveryPending(), true)
  assert.equal(existsSync(txPath), true, 'unknown 时绝不能清日志')
  assert.equal(existsSync(lockPath), true, 'unknown 时绝不能删锁')
})

await ok('4. pending 状态：self_note read / GET /corrections / doctor 三入口一致表达', async () => {
  clear()
  corrections.writeEvents([
    { id: 'e-used', session: 's', idx: 1, quote: '测试旧标记', at: '2026-01-01T00:00:00.000Z', used: true, consumedBy: 'tx-old', usedAt: '2026-01-01T00:00:01.000Z' },
    { id: 'e-new', session: 's', idx: 2, quote: '测试新证据', at: '2026-01-02T00:00:00.000Z' },
  ])
  // pending=false 时不带标记
  tx.setRecoveryPending(false)
  const clean = await selfNote.execute({ action: 'corrections' })
  assert.equal(clean.recoveryPending, false)
  assert.equal(clean.items[0].usedIndeterminate, undefined)

  // pending=true：三入口都要带出来
  tx.setRecoveryPending(true)
  const viaTool = await selfNote.execute({ action: 'corrections' })
  assert.equal(viaTool.recoveryPending, true, 'self_note read 要报 pending')
  assert.ok(viaTool.recoveryNote && /暂不可判定/.test(viaTool.recoveryNote))
  assert.ok(viaTool.items.length > 0)
  assert.equal(viaTool.items[0].usedIndeterminate, true, 'self_note read 每条要标 usedIndeterminate')

  const viaHttp = await call('/api/selfnote/corrections')
  assert.equal(viaHttp.recoveryPending, true, 'GET /corrections 要报 pending')
  assert.equal(viaHttp.items[0].usedIndeterminate, true)

  const viaDoctor = await call('/api/selfnote/doctor')
  const txCheck = viaDoctor.checks.find((c) => c.key === 'persona-tx')
  assert.ok(txCheck, 'doctor 要有 persona-tx 组')
  assert.match(txCheck.detail, /恢复尚未完成/, 'doctor 不能只给普通警告：' + txCheck.detail)
})

await ok('5. 下次保存：锁内恢复成功后清 pending', async () => {
  clear()
  tx.setRecoveryPending(true)
  const r = await tx.commitPersona({ l0: '我是样例鱼。', l1: '- 先说结论。', l2: '', consume: [] })
  assert.equal(r.ok, true, '保存要成功：' + JSON.stringify(r))
  assert.equal(tx.getRecoveryPending(), false, 'commitPersona 在锁内恢复成功必须清 pending')
  assert.equal(existsSync(lockPath), false, '保存完要放锁')
})

await ok('6. rolled-back：摘要不一致日志归档保留、TX 清空、没碰 used、pending 保留', async () => {
  clear()
  // 日志写的是错的 persona 摘要 → recover() 走 rolled-back 分支（persona-tx.js:386-389）
  tx.beginTx({
    txId: 'tx-rolled-back',
    at: new Date().toISOString(),
    personaSha256: 'deadbeef-not-the-real-sha',
    consume: [],
    evidenceAfter: { v: 1, algo: tx.RULE_ALGO, rules: {} },
  })
  tx.setRecoveryPending(true)
  const r = tx.recoverOnStartupSync()
  assert.equal(r.recovered, true, '恢复确实执行了')
  assert.equal(r.action, 'rolled-back')
  assert.equal(r.determinate, false, 'rolled-back 不是确定状态')
  assert.equal(tx.getRecoveryPending(), true, 'used 没被重放，pending 必须保留')
  assert.equal(existsSync(txPath), false, '归档后 TX_PATH 必须清空（不能无限重放）')
  const archived = readdirSync(dir).filter((f) => f.startsWith('persona.pending.mismatch-'))
  assert.equal(archived.length, 1, '摘要不一致的日志必须归档保留，不能删证据')
  const saved = readFileSync(join(dir, archived[0]), 'utf8')
  assert.ok(saved.includes('deadbeef-not-the-real-sha'), '归档内容必须是原始日志，不能是空壳')
  const again = tx.recoverOnStartupSync()
  assert.equal(again.action, 'none', '归档后 TX_PATH 已清空，重复恢复不重放')
  assert.equal(readdirSync(dir).filter((f) => f.startsWith('persona.pending.mismatch-')).length, 1, '重复恢复不重复归档')
  clear()
})

await ok('7. quarantined：坏日志被隔离、没碰 used，pending 保留', async () => {
  clear()
  writeFileSync(txPath, '{ this is not valid json', 'utf8') // readTxRaw → bad → quarantined
  tx.setRecoveryPending(true)
  const r = tx.recoverOnStartupSync()
  assert.equal(r.recovered, true)
  assert.equal(r.action, 'quarantined')
  assert.equal(r.determinate, false, 'quarantined 不是确定状态')
  assert.equal(tx.getRecoveryPending(), true, '坏日志没回写 used，pending 必须保留')
  assert.equal(existsSync(txPath), false, '坏日志被改名隔离')
  clear()
})

await ok('8. 恢复失败：skipped=false / recovered=false、pending 保留、日志保留', async () => {
  clear()
  makeTx()
  mkdirSync(evidencePath) // writeEvidenceAfter 会失败 → recover() 抛
  const r = tx.recoverOnStartupSync()
  assert.equal(r.skipped, false, '拿到锁就不算 skipped')
  assert.equal(r.recovered, false, '恢复失败不能报 recovered:true')
  assert.equal(r.reason, 'error')
  assert.equal(tx.getRecoveryPending(), true, '恢复失败要保留 pending')
  assert.equal(existsSync(txPath), true, '恢复失败不能清日志')
  assert.equal(existsSync(lockPath), false, '异常也要放锁')
  clear()
})

console.log('\n' + n + ' 组 C2 验收全部通过')
process.exit(0)
