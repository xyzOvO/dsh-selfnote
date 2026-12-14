/**
 * dsh-selfnote · 记忆层（P1）
 *
 * 只做两件事：
 *   1. 把 DSH 自己的会话记录（session.v4.jsonl.zstd）解出来，按需缓存，供检索；
 *   2. 提供一个带出处的检索：返回原文片段 + citation（会话 id / 日期 / 第几条）。
 *
 * 不写会话文件，不改会话文件，只读。
 * facts.jsonl 是给 P2 的提炼结果留的位子，本版只读不写。
 */

import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'

import { writeAtomic, writeJsonAtomic } from './atomic.js'
import { normalizeForId } from './explain.js'
import { readEpisodes, readTopics, syncEpisodeNodes } from './relation.js'
import { countChars } from './store.js'

// 生产日志桥：apply(ctx) 把 ctx.logger 注进来，readState 降级时留痕。
// 同时兼容 globalThis.__dshSelfnoteLogger（测试桩/外部注入）。
let moduleLogger = null
export function setLogger(logger) { moduleLogger = logger ?? null }

const SESSION_FILE = 'session.v4.jsonl.zstd'
/** 缓存格式版本：解析规则变了就 +1，旧缓存自动作废。 */
// v7：记录里多了 seq。旧缓存没有这个字段，而缓存是按「文件没变就直接用」命中的，
// 不升版本就会一直读到「没有 seq」的旧记录 —— 线上实测就是这样：28 条只有 2 条核得回。
const CACHE_VERSION = 7
const SNIPPET_CHARS = 180
// 缓存一个会话是十 KB 左右，300 个会话也就三兆多。原来只留 60 个，
// 结果全量扫描时「读一个 → 写一个 → 淘汰掉下一个」，300 次 fsync 换几乎零命中。
const CACHE_LIMIT = 400

export function dshHome() {
  const env = String(process.env.DSH_HOME ?? '').trim()
  return env === '' ? join(homedir(), '.dsh') : env
}

export function memoryRoot() {
  const env = String(process.env.DSH_MEMORY_DIR ?? '').trim()
  return env === '' ? join(dshHome(), 'memory') : env
}

export const factsPath = () => join(memoryRoot(), 'facts.jsonl')
export const statePath = () => join(memoryRoot(), 'state.json')
export const cacheDir = () => join(memoryRoot(), 'cache')

export function sessionsRoot() {
  const env = String(process.env.DSH_SESSIONS_DIR ?? '').trim()
  return env === '' ? join(dshHome(), 'sessions') : env
}

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

/* ------------------------------ 状态 ------------------------------ */

export function readState() {
  try {
    const raw = readFileSync(statePath(), 'utf8')
    const data = JSON.parse(raw)
    return data !== null && typeof data === 'object' ? data : {}
  } catch {
    // state.json 只放尽力而为的观测状态，核心记忆走 jsonl + writeAtomic + bad 旁路；
    // 坏了一份状态不回滚、不动核心数据，按空状态降级即可，但必须留日志供排障。
    // 生产走 setLogger 注入的 moduleLogger；外部/测试桩没注入时回退 globalThis，只发一条不重复。
    var log = moduleLogger || (function () { try { return globalThis.__dshSelfnoteLogger } catch { return null } })()
    try { log?.warn?.('[selfnote] state.json 解析失败，按空状态降级') } catch {}
    return {}
  }
}

export function writeState(next) {
  ensureDir(memoryRoot())
  writeJsonAtomic(statePath(), next)
}

/* ------------------------------ 会话索引 ------------------------------ */

/**
 * 一次 stat 三百多个会话文件要 80ms 左右。
 * 设置页刷一次会问好几遍（检索统计、索引覆盖、文件区），
 * 所以在这层做一个「本次调用栈内共用一份」的快照：
 * 只在 withSessionSnapshot() 里面生效，出了这个门就恢复每次现扫，
 * 免得测试改了文件却读到旧列表。
 */
let snapshot = null

export function listSessions() {
  if (snapshot !== null) return snapshot
  return scanSessions()
}

/** 在这段同步代码里，listSessions() 只扫一次。 */
export function withSessionSnapshot(fn) {
  const previous = snapshot
  snapshot = scanSessions()
  try {
    return fn()
  } finally {
    snapshot = previous
  }
}

function scanSessions() {
  const root = sessionsRoot()
  if (!existsSync(root)) return []
  const out = []
  for (const project of readdirSync(root, { withFileTypes: true })) {
    if (!project.isDirectory()) continue
    const projectDir = join(root, project.name)
    for (const session of readdirSync(projectDir, { withFileTypes: true })) {
      if (!session.isDirectory()) continue
      const file = join(projectDir, session.name, SESSION_FILE)
      if (!existsSync(file)) continue
      const info = statSync(file)
      out.push({ id: session.name, project: project.name, file, mtime: info.mtimeMs })
    }
  }
  // mtime 是「最近活动」的近似：Windows 上同毫秒写入会撞在一起，
  // 只按它排会让「最新会话排前面」变成随机 —— 撞了就按 id 降序定序，
  // 会话 id 本身是时间序生成的，降序与 mtime 的意图一致且可复现。
  out.sort((a, b) => (b.mtime - a.mtime) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
  return out
}

function blocksToText(blocks) {
  if (!Array.isArray(blocks)) return ''
  const parts = []
  for (const block of blocks) {
    // 只取正文：reasoning 和 tool-call 不进记忆，避免把思考噪声当事实
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    }
  }
  return parts.join('\n').trim()
}

/** 解压一个会话，抽出可检索的轮次。失败返回空数组（格式变了解不开就跳过，不报错）。 */
/**
 * 解 zstd。Electron 自带的 zlib 只解**第一个 frame**（真机实测：881KB 的会话只出来 189 字节），
 * 而 DSH 的会话文件是逐条追加的多 frame。所以这里先按 magic 切帧逐帧解，
 * 切分失败（magic 出现在压缩数据里）就退回整块解。
 */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

/**
 * 从 from（必须是帧边界）开始往后解，返回解出来的文本和「最后一帧的结束偏移」。
 *
 * 增量解析的关键：**只解新追加的那段字节**。`end` 让下次知道从哪继续；
 * 尾部那帧还没写完（写会话时被打断）时不报错，就地停下，下次接着解 ——
 * 这样「半个会话突然解不开」就不会再变成「整个会话从检索里消失」。
 */
function decodeFrom(buf, from = 0) {
  const cuts = []
  let at = buf.indexOf(ZSTD_MAGIC, Math.max(0, from))
  while (at !== -1) {
    cuts.push(at)
    at = buf.indexOf(ZSTD_MAGIC, at + 4)
  }
  if (cuts.length === 0) return { text: '', end: buf.length, frames: 0 }
  // 单帧文件（或整块能解）：老路径，不切
  if (from === 0 && cuts.length < 2) {
    return { text: zstdDecompressSync(buf).toString('utf8'), end: buf.length, frames: 1 }
  }
  const parts = []
  let start = from === 0 ? cuts[0] : from
  let end = start
  let frames = 0
  for (let i = 0; i < cuts.length; i += 1) {
    const segmentEnd = i + 1 < cuts.length ? cuts[i + 1] : buf.length
    if (segmentEnd <= start) continue
    try {
      parts.push(zstdDecompressSync(buf.subarray(start, segmentEnd)))
      start = segmentEnd
      end = segmentEnd
      frames += 1
    } catch {
      // 这一刀切错了（magic 落在压缩数据里），或者尾巴那帧还没写完 —— 停在上一帧结尾
      break
    }
  }
  return { text: Buffer.concat(parts).toString('utf8'), end, frames }
}

/**
 * 解析一段文本（全量解析和增量解析共用）。
 *
 * linesBefore：这段文本在整份会话里的起始行号。增量解析时行号必须接上，
 * 否则两批记录共用同一个 index，「会话#行号」这个出处就指错了。
 * carry：文本末尾如果是一条没写完的行，留到下次拼在前面再解析，不丢也不报错。
 */
function parseText(text, options = {}) {
  const linesBefore = options.linesBefore ?? 0
  const knownDelegated = options.delegated === true
  const complete = text === '' || text.endsWith('\n')
  const pieces = text.split('\n')
  const carry = complete ? '' : pieces.pop() ?? ''

  // 先认委派会话：子代理会话里那些「user」是委派方的任务书，不是这个人本人说的话
  let delegated = knownDelegated
  if (!delegated) {
    for (const raw of pieces) {
      if (!raw.includes('subagent/descriptor')) continue
      try {
        if (JSON.parse(raw).type === 'subagent/descriptor') {
          delegated = true
          break
        }
      } catch {
        /* 半截行，忽略 */
      }
    }
  }

  const records = []
  for (let i = 0; i < pieces.length; i += 1) {
    const line = pieces[i].trim()
    if (line === '') continue
    let record = null
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    const index = linesBefore + i
    // seq 是事件自带的编号：会话头那行没有 seq，所以第一条事件 seq=0 落在物理第 1 行。
    // 两个数差头行数，混用就会「引用永远核不回去」—— 两个都留着，各自标明身份。
    const seq = Number.isInteger(record.seq) ? record.seq : undefined
    if (record.type === 'user/message') {
      // 只留真人说的话：source.kind 不是 user 的都是插件/运行时注入的
      // （运行时快照、系统提醒、skill 正文），那不是他的原话，进了记忆会污染出处。
      const kind = record.data?.source?.kind
      if (kind !== undefined && kind !== 'user') continue
      const body = blocksToText(record.data?.content)
      if (body !== '') {
        records.push({ index, seq, role: delegated ? 'delegated' : 'user', text: body, time: record.time ?? 0 })
      }
    } else if (record.type === 'assistant/message') {
      const body = blocksToText(record.data?.message?.content)
      if (body !== '') records.push({ index, seq, role: 'assistant', text: body, time: record.time ?? 0 })
    }
  }
  // 结尾那个换行不代表多了一行：不算进去，否则下一批的行号会整体错开一格
  const lineCount = complete ? Math.max(0, pieces.length - 1) : pieces.length
  return { records, delegated, lines: linesBefore + lineCount, carry }
}

function parseSession(file) {
  let decoded
  let size = 0
  try {
    size = statSync(file).size
    decoded = decodeFrom(readFileSync(file), 0)
  } catch {
    // 解不开就如实报告：别让它装作「这个会话是空的」，否则索引会以为自己收全了
    return { records: [], delegated: false, ok: false, end: 0, lines: 0, carry: '' }
  }
  // 文件有内容却一帧都没解出来 = 真的坏了，不能当成「空会话」放过去
  if (size > 0 && decoded.frames === 0) {
    return { records: [], delegated: false, ok: false, end: 0, lines: 0, carry: '' }
  }
  const parsed = parseText(decoded.text)
  return {
    records: parsed.records,
    delegated: parsed.delegated,
    lines: parsed.lines,
    carry: parsed.carry,
    end: decoded.end,
    ok: true,
  }
}

/** 文件开头 64 字节的指纹：用来判断「这份会话是被追写了，还是被重写过」。 */
function headOf(file) {
  try {
    const fd = openSync(file, 'r')
    try {
      const buf = Buffer.alloc(64)
      const n = readSync(fd, buf, 0, 64, 0)
      return buf.subarray(0, Math.max(0, n)).toString('hex')
    } finally {
      closeSync(fd)
    }
  } catch {
    return ''
  }
}

function tailFrom(file, offset) {
  const fd = openSync(file, 'r')
  try {
    const size = statSync(file).size
    const length = size - offset
    if (length <= 0) return Buffer.alloc(0)
    const buf = Buffer.alloc(length)
    readSync(fd, buf, 0, length, offset)
    return buf
  } finally {
    closeSync(fd)
  }
}

/**
 * 增量：只在「文件被追写」时走这条路 —— 前缀指纹没变、上次停在帧边界、文件变长了。
 * 只读新增的字节再解压，长会话不必每回合把整份历史重新解一遍。
 * 任何一条对不上（重写、截断、换了文件）就返回 null，退回全量解析 —— 慢一点，但不会读错。
 */
function appendToCache(session, cached, size) {
  try {
    if (cached.failed === true) return null
    if (typeof cached.end !== 'number' || cached.end <= 0 || cached.end > size) return null
    if (cached.head !== headOf(session.file)) return null
    const tail = tailFrom(session.file, cached.end)
    if (tail.length === 0) return null
    // 上次停的位置必须是帧边界，否则从中间切开只会解出一堆垃圾
    if (tail.length >= 4 && !tail.subarray(0, 4).equals(ZSTD_MAGIC)) return null
    const decoded = decodeFrom(tail, 0)
    if (decoded.text === '') return null
    const parsed = parseText((cached.carry ?? '') + decoded.text, {
      delegated: cached.delegated === true,
      linesBefore: cached.lines ?? 0,
    })
    return {
      ...cached,
      v: CACHE_VERSION,
      project: session.project,
      mtime: session.mtime,
      date: new Date(session.mtime).toISOString().slice(0, 10),
      delegated: parsed.delegated,
      records: cached.records.concat(parsed.records),
      failed: false,
      bytes: size,
      end: cached.end + decoded.end,
      lines: parsed.lines,
      carry: parsed.carry,
    }
  } catch {
    return null
  }
}

/** 读会话（带磁盘缓存 + 增量解析）。 */
export function readSession(session) {
  const dir = cacheDir()
  const cacheFile = join(dir, session.id + '.json')
  let cached = null
  try {
    const raw = JSON.parse(readFileSync(cacheFile, 'utf8'))
    if (raw?.v === CACHE_VERSION && raw.id === session.id && Array.isArray(raw.records)) cached = raw
  } catch {
    /* 没缓存或坏了，重建 */
  }

  let size = -1
  try {
    size = statSync(session.file).size
  } catch {
    size = -1
  }

  // 没变过：直接用缓存，一次解压都不做
  if (cached !== null && cached.bytes === size && cached.mtime === session.mtime) return cached

  // 只追加：只解新加的那几帧
  let payload = null
  if (cached !== null && size > cached.bytes && cached.bytes >= 0) {
    payload = appendToCache(session, cached, size)
  }

  if (payload === null) {
    const parsed = parseSession(session.file)
    const failed = parsed.ok === false
    payload = {
      v: CACHE_VERSION,
      id: session.id,
      project: session.project,
      mtime: session.mtime,
      date: new Date(session.mtime).toISOString().slice(0, 10),
      delegated: parsed.delegated,
      records: parsed.records,
      failed,
      bytes: failed ? -1 : size,
      end: failed ? 0 : parsed.end,
      lines: parsed.lines,
      carry: parsed.carry,
      head: failed ? '' : headOf(session.file),
    }
  }
  const failed = payload.failed === true
  // 解不开的不要进缓存：缓存一写，下次就照着「空会话」返回，永久看不见问题
  if (failed === false) {
    try {
      ensureDir(dir)
      writeAtomic(cacheFile, JSON.stringify(payload))
      pruneCache()
    } catch {
      /* 写不了缓存不影响检索 */
    }
  }
  return payload
}

let lastPrune = 0
const PRUNE_MS = 30 * 1000

/**
 * 清缓存要节流：全量扫描时每读一个会话就写一次缓存，如果每次写完都 readdir + stat 一遍缓存目录，
 * 300 个会话就是 300 × 300 次 stat，而此刻缓存里大多还是「马上要读的下一个」。
 * 半分钟扫一次足够。
 */
function pruneCache() {
  const now = Date.now()
  if (now - lastPrune < PRUNE_MS) return
  lastPrune = now
  try {
    const dir = cacheDir()
    const files = readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => {
        const file = join(dir, name)
        return { file, mtime: statSync(file).mtimeMs }
      })
      .sort((a, b) => b.mtime - a.mtime)
    for (const stale of files.slice(CACHE_LIMIT)) {
      try {
        unlinkSync(stale.file)
      } catch {
        /* Windows 上偶发占用，删不掉就留着 */
      }
    }
  } catch {
    /* 清缓存失败无所谓 */
  }
}

/* ------------------------------ 检索 ------------------------------ */

const CJK = /[\u4e00-\u9fff]/

function expandTerm(term) {
  if (!CJK.test(term)) return [term]
  const grams = []
  for (let i = 0; i + 1 < term.length; i += 1) grams.push(term.slice(i, i + 2))
  if (grams.length === 0) grams.push(term)
  return grams
}

export function tokenize(query) {
  return String(query ?? '')
    .toLowerCase()
    .split(/[\s,，.。;；:：!！?？、|/\\()[\]{}"'“”‘’<>《》]+/)
    .map((term) => term.trim())
    .filter((term) => term !== '')
    .flatMap(expandTerm)
}

function countOccurrences(haystack, needle) {
  if (needle === '') return 0
  let count = 0
  let from = 0
  for (;;) {
    const at = haystack.indexOf(needle, from)
    if (at < 0) break
    count += 1
    from = at + needle.length
    if (count > 20) break
  }
  return count
}

function snippetAround(text, terms) {
  const lower = text.toLowerCase()
  let at = -1
  for (const term of terms) {
    const found = lower.indexOf(term)
    if (found >= 0 && (at < 0 || found < at)) at = found
  }
  const flat = text.replace(/\s+/g, ' ').trim()
  if (at < 0) return flat.slice(0, SNIPPET_CHARS)
  const start = Math.max(0, at - Math.floor(SNIPPET_CHARS / 3))
  const piece = flat.slice(start, start + SNIPPET_CHARS)
  return (start > 0 ? '…' : '') + piece + (start + SNIPPET_CHARS < flat.length ? '…' : '')
}

/** 在一个会话里打分。AND 语义：每个词都要出现。 */
function scoreRecords(records, terms) {
  const hits = []
  for (const record of records) {
    const lower = record.text.toLowerCase()
    let matched = 0
    let score = 0
    for (const term of terms) {
      const count = countOccurrences(lower, term)
      if (count > 0) {
        matched += 1
        // 他本人说的话权重最高；委派提示是机器写的，和我的转述同权
        score += Math.min(count, 6) * (record.role === 'user' ? 3 : 1)
      }
    }
    if (matched > 0) hits.push({ record, matched, score })
  }
  return hits
}


/** 3 = 他本人说的；2 = 我说的；1 = 委派提示（机器写的任务书）。 */
function roleTier(role) {
  if (role === 'user') return 3
  if (role === 'delegated') return 1
  return 2
}

function rankHits(hits) {
  return hits.sort(
    (a, b) =>
      roleTier(b.role) - roleTier(a.role) ||
      b.score - a.score ||
      (a.date < b.date ? 1 : a.date > b.date ? -1 : 0),
  )
}

/** 线性扫描的时间预算：超了就停，并如实报告没扫完。 */
export const SCAN_BUDGET_MS = 1200

function emptyResult(extra = {}) {
  return { mode: 'raw', total: 0, degraded: false, hits: [], ms: 0, ...extra }
}

/**
 * 线性扫描：从最新的会话往回扫，直到扫完或超时。
 * 关键约定：limit 只砍「返回条数」，不影响「搜索范围」；范围没扫全就标 complete:false。
 */
export function searchRaw(query, options = {}) {
  const started = Date.now()
  const budget = clampInt(options.budgetMs, SCAN_BUDGET_MS, 200, 10000)
  const terms = tokenize(query)
  const total = listSessions().length
  if (terms.length === 0) {
    return emptyResult({ complete: true, sessions_total: total, sessions_scanned: 0, sessions_failed: 0 })
  }

  const limit = clampInt(options.limit, 5, 1, 20)
  const since = String(options.since ?? '').trim()
  const pool = listSessions().filter((session) => {
    if (since === '') return true
    return new Date(session.mtime).toISOString().slice(0, 10) >= since
  })

  const strict = []
  const loose = []
  let scanned = 0
  let failed = 0
  let complete = true

  for (const session of pool) {
    if (Date.now() - started > budget) {
      complete = false
      break
    }
    scanned += 1
    let parsed = null
    try {
      parsed = readSession(session)
    } catch {
      failed += 1
      continue
    }
    for (const hit of scoreRecords(parsed.records, terms)) {
      const item = {
        session: session.id,
        project: session.project,
        date: parsed.date,
        index: hit.record.index,
        role: hit.record.role,
        matched: hit.matched,
        score: hit.score,
        snippet: snippetAround(hit.record.text, terms),
      }
      if (hit.matched === terms.length) strict.push(item)
      else loose.push(item)
    }
  }

  const degraded = strict.length === 0 && loose.length > 0
  const chosen = rankHits(degraded ? loose : strict)

  return {
    mode: 'raw',
    total: chosen.length,
    degraded,
    terms,
    hits: chosen.slice(0, limit),
    ms: Date.now() - started,
    sessions: scanned,
    complete: complete && failed === 0,
    sessions_total: pool.length,
    sessions_scanned: scanned,
    sessions_failed: failed,
    partial: !complete,
    budget_ms: budget,
  }
}

/** 索引给出的候选 id（"会话#行号"）→ 打分 + 片段。只读命中的那些会话。 */
export function searchByIds(ids, query, options = {}) {
  const started = Date.now()
  const terms = tokenize(query)
  const limit = clampInt(options.limit, 5, 1, 20)
  // 索引路径也要认 since：否则带筛选的检索会悄悄返回更早的记录。
  const since = String(options.since ?? '').trim()
  const bySession = new Map()
  for (const id of ids) {
    const cut = id.lastIndexOf('#')
    const sid = id.slice(0, cut)
    const index = Number(id.slice(cut + 1))
    if (!bySession.has(sid)) bySession.set(sid, new Set())
    bySession.get(sid).add(index)
  }
  const sessions = new Map(listSessions().map((session) => [session.id, session]))
  const hits = []
  let failed = 0
  for (const [sid, wanted] of bySession) {
    const session = sessions.get(sid)
    if (session === undefined) {
      failed += 1
      continue
    }
    let parsed = null
    try {
      parsed = readSession(session)
    } catch {
      failed += 1
      continue
    }
    if (since !== '' && parsed.date < since) continue
    for (const record of parsed.records) {
      if (!wanted.has(record.index)) continue
      const scored = scoreRecords([record], terms)[0]
      hits.push({
        session: sid,
        project: session.project,
        date: parsed.date,
        index: record.index,
        role: record.role,
        matched: scored?.matched ?? 0,
        score: scored?.score ?? 0,
        snippet: snippetAround(record.text, terms),
      })
    }
  }
  rankHits(hits)
  return {
    mode: 'raw',
    source: 'index',
    total: hits.length,
    // 索引那边没有严格命中时会退回「词的并集」并置 degraded；这个信息得透传出来，
    // 不然界面会说「没放宽词」，用户以为结果本来就该这么少。
    degraded: options.degraded === true,
    terms,
    hits: hits.slice(0, limit),
    ms: Date.now() - started,
    complete: failed === 0,
    sessions_total: sessions.size,
    sessions_scanned: bySession.size,
    sessions_failed: failed,
  }
}

/* ------------------------------ 事实（P2 的位子） ------------------------------ */

export function readFacts() {
  const file = factsPath()
  if (!existsSync(file)) return []
  const out = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const text = line.trim()
    if (text === '') continue
    try {
      const fact = JSON.parse(text)
      if (fact !== null && typeof fact === 'object') out.push(fact)
    } catch {
      /* 坏行跳过 */
    }
  }
  return out
}

export function writeFacts(facts) {
  ensureDir(memoryRoot())
  writeAtomic(factsPath(), facts.map((fact) => JSON.stringify(fact)).join('\n') + (facts.length > 0 ? '\n' : ''))
}

const BACKOFF = new Int32Array(new SharedArrayBuffer(4))

/** 同步等一会儿再重试：mutate 里不能有 await，靠这个让出窗口给别的写入。 */
function pause(ms) {
  try {
    Atomics.wait(BACKOFF, 0, 0, ms)
  } catch {
    /* 部分环境不支持就退化成不让 */
  }
}

/**
 * 跨进程互斥：拿锁靠「独占创建」这一个原子动作（open 'wx'），不是先查后写 ——
 * 先查再写那一步本身就不是原子的（两个进程会同时看到"没人占"）。
 * 锁里记 pid 便于诊断；崩溃残留的锁仍按 STALE_LOCK_MS (2 秒) mtime 自愈。
 */
const STALE_LOCK_MS = 2000

function lockPath() {
  return factsPath() + '.lock'
}

function acquireLock(deadlineMs = 150) {
  ensureDir(memoryRoot())
  const file = lockPath()
  const start = Date.now()
  for (;;) {
    let created = false
    try {
      const fd = openSync(file, 'wx')
      created = true
      try {
        writeSync(fd, String(process.pid))
      } finally {
        closeSync(fd)
      }
      return true
    } catch (error) {
      if (created) {
        // 锁是我建的，但写 pid / 关 fd 失败：清掉，别把后续请求卡在 EEXIST 上
        try { unlinkSync(file) } catch {}
        return false
      }
      if (error?.code !== 'EEXIST') return false
      try {
        if (Date.now() - statSync(file).mtimeMs > STALE_LOCK_MS) {
          unlinkSync(file)
          continue
        }
      } catch {
        // 锁文件刚被别人删掉：直接重试
      }
      if (Date.now() - start >= deadlineMs) return false
      pause(1)
    }
  }
}

function releaseLock() {
  try {
    unlinkSync(lockPath())
  } catch {
    /* 已经没了就算了 */
  }
}

/**
 * facts.jsonl 的唯一写入入口：拿锁 → 读 → 改 → 写 → 放锁，全在一段同步代码里。
 *
 * 为什么需要这一层：
 *   1. 注入时记热度（touchFacts）和自动采集写候选，都是「读整份 → 改 → 整份写回」。
 *      谁最后写，谁的内容就赢；先写的那次改动会被静默覆盖（热度回滚、候选丢失）。
 *   2. mutate() 里绝不能出现 await —— 整段同步执行，本进程内别的写入插不进来。
 *   3. 跨进程（比如又开了一个窗口）靠锁文件互斥；拿不到锁就重试，几次都拿不到就放弃并返回 error，
 *      绝不写半份。热度那种软数据下回合再来就行，候选这种别当成功。
 */
export function mutateFacts(mutate, attempts = 5, deadlineMs = 150) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) pause(1)
    if (!acquireLock(deadlineMs)) continue
    try {
      const facts = readFacts()
      const outcome = mutate(facts) ?? { changed: false }
      if (outcome.changed === true) writeFacts(facts)
      return outcome
    } finally {
      releaseLock()
    }
  }
  return { changed: false, error: 'facts 一直被别的进程占着，这次没有写入' }
}

/* ------------------------------ 字段级出处 ------------------------------ */

// 关键语义字段：这些字段决定一条事实「说了什么、属于哪类、记在哪」，改了就得留字段级痕迹。
const LINEAGE_FIELDS = ['text', 'kind', 'scope']

/** 稳定序列化：对象键排序，避免同值不同写入顺序造成假哈希变化。 */
function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value).sort()) out[key] = stableValue(value[key])
    return out
  }
  return value
}

/**
 * 计算某个语义字段的值哈希。sha256 截 16 位：同一字段的内容变化够灵敏，
 * 又不会把整段正文塞进 history。
 */
export function hashFieldValue(field, value) {
  const payload = JSON.stringify([String(field), stableValue(value ?? null)])
  return createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16)
}

function normalizedScope(fact) {
  return fact.channel === 'env' ? 'env' : 'rel'
}

/** 取字段当前参与哈希的值；scope 由 channel 推导，兼容老事实没有 scope 字段的情况。 */
export function lineageFieldValue(fact, field) {
  if (field === 'scope') return normalizedScope(fact)
  return fact?.[field]
}

function rootsFromCitation(citation) {
  if (citation === null || typeof citation !== 'object') return []
  const sessionId = String(citation.sessionId ?? '').trim()
  if (sessionId === '') return []
  const roots = [{ sessionId }]
  const index = Number(citation.index)
  if (Number.isInteger(index) && index >= 0) roots[0].index = index
  return roots
}

/**
 * 给事实的关键字段挂上字段级出处。roots 始终来自现有 citation 或显式传入的出处，
 * 不复制正文：正文改了 hash 会变，roots 仍指回原话。
 * 只对传入事实做原地补齐，不在这里写盘；写入路径自己放进事务。
 */
export function attachFieldLineage(fact, rootsInput) {
  if (fact === null || typeof fact !== 'object') return { ok: false, error: '事实不存在' }
  const roots = Array.isArray(rootsInput)
    ? rootsInput
    : rootsInput && typeof rootsInput === 'object'
      ? [rootsInput]
      : rootsFromCitation(fact.citation)
  if (roots.length === 0) return { ok: false, error: '缺少可挂的出处 roots' }
  const cleanRoots = roots
    .filter((root) => root !== null && typeof root === 'object' && String(root.sessionId ?? '').trim() !== '')
    .map((root) => {
      const out = { sessionId: String(root.sessionId).trim() }
      if (Number.isInteger(Number(root.index)) && Number(root.index) >= 0) out.index = Number(root.index)
      return out
    })
  if (cleanRoots.length === 0) return { ok: false, error: 'roots 里没有有效出处' }

  const byField = new Map(
    (Array.isArray(fact.lineage) ? fact.lineage : [])
      .filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.field === 'string')
      .map((entry) => [entry.field, entry]),
  )
  for (const field of LINEAGE_FIELDS) {
    const current = byField.get(field)
    const valueHash = hashFieldValue(field, lineageFieldValue(fact, field))
    if (current && current.valueHash === valueHash) {
      byField.set(field, { ...current, roots: cleanRoots })
    } else {
      byField.set(field, { field, valueHash, roots: cleanRoots })
    }
  }
  const lineage = LINEAGE_FIELDS.map((field) => byField.get(field))
  const factHasLineage = Array.isArray(fact.lineage)
  const changed = !factHasLineage || JSON.stringify(fact.lineage) !== JSON.stringify(lineage)
  fact.lineage = lineage
  return { ok: true, fact, lineage, changed }
}

/** 读某个字段的 lineage；老事实没有 lineage 时返回 undefined，保持静默兼容。 */
export function getFieldLineage(fact, field) {
  const wanted = String(field ?? '')
  if (!Array.isArray(fact?.lineage)) return undefined
  return fact.lineage.find((entry) => entry !== null && typeof entry === 'object' && entry.field === wanted)
}

/** 字段当前值是否与 lineage 里的 hash 一致；老事实/缺字段都返回 false。 */
export function verifyFieldLineage(fact, field) {
  const entry = getFieldLineage(fact, field)
  if (!entry || typeof entry.valueHash !== 'string') return false
  const wanted = String(field ?? '')
  if (!LINEAGE_FIELDS.includes(wanted)) return false
  return entry.valueHash === hashFieldValue(wanted, lineageFieldValue(fact, wanted))
}

/**
 * 更新一个字段的 hash：hash 变了才写 history，且 structured 记录只进 history，
 * 不改 citation / roots。history 原有纯文本条目原样保留。
 */
function refreshFieldLineage(fact, field, at) {
  const entry = getFieldLineage(fact, field)
  if (!entry || typeof entry.valueHash !== 'string') return null
  const beforeHash = entry.valueHash
  const afterHash = hashFieldValue(field, lineageFieldValue(fact, field))
  if (beforeHash === afterHash) return null
  const records = Array.isArray(fact.lineage) ? fact.lineage : []
  fact.lineage = records.map((item) => item === entry ? { ...entry, valueHash: afterHash } : item)
  const record = { at, from: 'field-hash-sync', to: 'field-hash-sync', via: 'field-hash-sync', field, before: beforeHash, after: afterHash }
  fact.history = [...(Array.isArray(fact.history) ? fact.history : []), record]
  return record
}

/** 写一条候选事实。没有可核对的出处就不许进库。 */
/**
 * 挂点变了就顺手把 episode.nodes 对齐。
 *
 * nodes 是「这段关系里有哪些结论」的缓存，权威是事实本身。以前只在建 episode 时写成 []，
 * 之后没有任何地方更新它 —— 结果是只要挂上一条事实，体检的关系对账就永远报不一致。
 * 失败不阻断主操作：记忆本身已经落盘了，nodes 只是索引，体检还会再兜一次。
 */
function syncNodesQuietly() {
  try {
    return syncEpisodeNodes(readFacts())
  } catch (error) {
    return { fixed: [], error: `nodes 没同步上（不影响这条记忆本身）：${error?.message ?? error}` }
  }
}

/**
 * 候选自动升级：同一条值得提取的东西在不同会话里反复出现，说明它是稳定的规则，
 * 不是一次性的临时信息。所以只在「跨两个及以上会话」时才升级——
 * 同一次对话里反复提取，只能说明当时说了两遍，不能证明它值得长期留着。
 */
export function promotionState({ existing = null, sessionId = '', now = Date.now() } = {}) {
  const prev = existing && typeof existing === 'object' ? existing : null
  const hitCount = (Number(prev?.hitCount) || 0) + 1
  const seen = Array.isArray(prev?.seenSessions) ? prev.seenSessions.map((id) => String(id)) : []
  const sid = String(sessionId ?? '')
  const seenSessions = sid === '' || seen.includes(sid) ? seen : [...seen, sid]
  const alreadyApproved = String(prev?.status ?? '') === 'approved'
  return {
    hitCount,
    seenSessions,
    lastSeen: new Date(now).toISOString(),
    promote: !alreadyApproved && hitCount >= 2 && seenSessions.length >= 2,
  }
}

/**
 * 给一条已经存在的候选加一次命中；跨会话达标就自动转正。
 * 只在发现「这条其实已经记过了」时用，别的地方不该调它。
 */
export function bumpRepeatedCandidate({ text = '', sessionId = '', now = Date.now() } = {}) {
  const key = normalizeForId(String(text ?? ''))
  if (key === '') return { ok: false, promoted: false, reason: 'empty' }
  // promoted 恒定是布尔：调用方拿 undefined 去判断，会静默走错分支
  let result = { ok: false, promoted: false, reason: 'not-found' }
  mutateFacts((facts) => {
    // 已退役的行不参与「重复」判定：用户主动退掉的东西，不能靠再被提一次就复活
    const at = facts.findIndex((row) => String(row?.status ?? '') !== 'retired' && normalizeForId(String(row?.text ?? '')) === key)
    if (at === -1) return { changed: false }
    const next = promotionState({ existing: facts[at], sessionId, now })
    const row = {
      ...facts[at],
      hitCount: next.hitCount,
      seenSessions: next.seenSessions,
      lastSeen: next.lastSeen,
    }
    if (next.promote) {
      row.status = 'approved'
      row.promotedAt = next.lastSeen
    }
    facts[at] = row
    result = { ok: true, promoted: next.promote, fact: row }
    return { changed: true }
  })
  return result
}

export function stageFact(input = {}) {
  const text = String(input.text ?? '').trim()
  if (text === '') return { ok: false, error: 'text 不能为空' }
  if (countChars(text) > 240) return { ok: false, error: '一条事实最多 240 字，拆成两条' }

  // 关系记忆外键：一条记忆只能挂一个挂点（Episode 或 Topic），二选一。
  // 校验放 checkCitation 之前，这样「外键互斥」这类输入错误不会被出处校验先拦截。
  const episodeId = String(input.episodeId ?? '').trim()
  const topicId = String(input.topicId ?? '').trim()
  if (episodeId !== '' && topicId !== '') return { ok: false, error: 'episodeId 和 topicId 二选一' }

  const check = checkCitation(input.citation)
  if (!check.ok) return { ok: false, error: check.error }

  const fact = {
    id: 'f' + Math.random().toString(36).slice(2, 10),
    text,
    kind: String(input.kind ?? 'fact').trim() || 'fact',
    // channel 决定注入到哪一段：rel=关于这个人，env=本机环境。默认 rel，老数据没有这个字段也按 rel 算。
    channel: input.channel === 'env' ? 'env' : 'rel',
    tags: Array.isArray(input.tags) ? input.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 6) : [],
    citation: {
      sessionId: check.session.id,
      // 落库统一写行号：调用方给的是 seq 还是行号都不影响，存的永远是它能核回来的那个数
      index: check.record.index,
      date: check.date,
    },
    status: 'candidate',
    created: new Date().toISOString().slice(0, 10),
    // 版本号从 1 起：每次人工采纳（setFactStatus→approved）+1，用于 Memory/Decision 的修订追踪。
    version: 1,
  }
  // 只写其一，另一个不落库（避免留空串的键造成「明明没挂却占了挂点」的歧义）
  if (episodeId !== '') fact.episodeId = episodeId
  else if (topicId !== '') fact.topicId = topicId
  // 新事实才自带字段级出处；老事实不会被迁移，仍按原格式读写。
  attachFieldLineage(fact)
  // 必须走事务：appendFileSync 绕开锁，而并发的「读整份 → rename 整份写」会拿没有这条的快照覆盖回去，
  // 刚提交的候选就静默消失了。判重也放进锁里 —— 锁外那次只是省事，拦不住并发。
  const sessionId = String(check.session?.id ?? '')
  let repeated = null
  const outcome = mutateFacts((facts) => {
    const key = normalizeForId(text)
    // 同上：退役过的那条不认，命中的话新建一条候选，人能自己决定要不要再收
    const at = facts.findIndex((item) => String(item?.status ?? '') !== 'retired' && normalizeForId(String(item?.text ?? '')) === key)
    if (at === -1) {
      fact.hitCount = 1
      fact.seenSessions = sessionId === '' ? [] : [sessionId]
      fact.lastSeen = new Date().toISOString()
      facts.push(fact)
      return { changed: true }
    }
    // 同一件事又被提了一次。这不是「记过了」的错误，是它确实反复出现——
    // 跨会话够次数就自动升级成长期记忆，省掉一轮人工点头。
    const next = promotionState({ existing: facts[at], sessionId })
    const row = {
      ...facts[at],
      hitCount: next.hitCount,
      seenSessions: next.seenSessions,
      lastSeen: next.lastSeen,
    }
    if (next.promote) {
      row.status = 'approved'
      row.promotedAt = next.lastSeen
    }
    facts[at] = row
    repeated = { promoted: next.promote, fact: row }
    return { changed: true }
  })
  if (outcome?.changed !== true) {
    return { ok: false, error: outcome?.error ?? '这条已经记过了' }
  }
  if (repeated) {
    return { ok: true, fact: repeated.fact, repeated: true, promoted: repeated.promoted }
  }
  // 挂在 Episode 上时把 nodes 补齐：不然议题里看不见这条刚刚记下的结论
  const sync = episodeId === '' ? { fixed: [] } : syncNodesQuietly()
  return {
    ok: true,
    fact,
    ...(sync.fixed.length > 0 ? { nodesFixed: sync.fixed } : {}),
    ...(sync.error ? { nodesError: sync.error } : {}),
  }
}

/**
 * 改一条事实的正文。状态不动、id 不动、出处照旧 —— 改的是措辞，不是换了一条结论。
 * 和改状态一样走事务：并发写整份文件时不能拿旧快照覆盖回去。
 */
export function setFactText(id, text, meta = {}) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (clean === '') return { ok: false, error: '内容不能为空' }
  if (countChars(clean) > 240) return { ok: false, error: '一条事实最多 240 字，拆成两条' }
  let before = ''
  let updated = null
  const outcome = mutateFacts((facts) => {
    const fact = facts.find((item) => item.id === id)
    if (fact === undefined) return { changed: false, error: '没有这条记忆（可能刚被改过），刷新一下' }
    if (String(fact.text ?? '') === clean) return { changed: false, unchanged: true }
    before = String(fact.text ?? '')
    const at = new Date().toISOString()
    fact.text = clean
    fact.updated = at.slice(0, 10)
    // 改正文不动 fact.citation；lineage.roots 也保持原出处，只刷新字段 hash。
    refreshFieldLineage(fact, 'text', at)
    // 和状态变更同一条留痕规则：谁、什么时候、从哪、改了什么
    fact.history = [...(fact.history ?? []), { at, from: 'text', to: 'text', via: meta.via ?? 'unknown', before }]
    updated = fact
    return { changed: true }
  })
  if (outcome?.error) return { ok: false, error: outcome.error }
  return { ok: true, fact: updated, unchanged: outcome?.unchanged === true }
}

/** 候选 → 采纳 / 丢弃；已采纳的还能退役。退役保留条目，只是不再注入和检索。 */
export function setFactStatus(id, status, meta = {}) {
  const wanted = String(status ?? '')
  if (!['approved', 'retired', 'candidate'].includes(wanted)) {
    return { ok: false, error: `status 只能是 approved / retired / candidate` }
  }
  let updated = null
  const outcome = mutateFacts((facts) => {
    const fact = facts.find((item) => item.id === id)
    if (fact === undefined) return { changed: false }
    const from = fact.status
    const at = new Date().toISOString()
    fact.status = wanted
    // 每次人工采纳都 +1：这是 Memory/Decision 的修订计数，不是热度。老数据没 version 时按 0 起步。
    if (wanted === 'approved') fact.version = (Number(fact.version) || 0) + 1
    fact.updated = at.slice(0, 10)
    fact.reviewedAt = at
    if (wanted === 'retired') {
      fact.retiredAt = fact.updated
      // 审核合并（dream merge）：被并条 retire 时写入取代指针，让 explain/transfer 的取代链认出来。
      // 常规 validity/settings 退役不传 supersededBy，行为不变。
      if (typeof meta.supersededBy === 'string' && meta.supersededBy !== '') {
        fact.supersededBy = meta.supersededBy
        fact.history = [...(fact.history ?? []), {
          at, from, to: 'retired', via: 'superseded', supersededBy: meta.supersededBy,
        }]
      }
    } else {
      // 从 retired 改回 approved / candidate 时，退役日期必须清掉。
      // 否则会留下「status=approved 却带 retiredAt」的自相矛盾记录，
      // 而且这个残留在后续任何一次改状态时都不会被清，属于永久脏数据。
      delete fact.retiredAt
      // 同理清掉被取代标记：已恢复却仍标「被取代」自相矛盾；双向 history 仍在可追溯。
      delete fact.supersededBy
    }
    // 审核要留痕：谁在什么时候、从哪、把状态从什么改成了什么
    const history = { at, from: meta.from ?? null, to: wanted, via: meta.via ?? 'unknown' }
    if (meta.signal !== undefined) history.signal = meta.signal
    fact.history = [...(fact.history ?? []), history]

    // 采纳一条「重复」候选：若它 mergeSuggestion 指向仍 approved 的旧条目，让旧条目让位。
    // 只认重复关系（mergeSuggestion）；冲突（conflictWith）并存不动。同一次事务写完，无中间态。
    // 放在状态 history 之后，保证新条目的 history 顺序为「采纳记录 → 取代记录」。
    if (wanted === 'approved' && from === 'candidate' && fact.mergeSuggestion) {
      const target = facts.find((item) => item.id === fact.mergeSuggestion)
      // 自指防御：mergeSuggestion 指向自己时不能把刚采纳的条目取代掉。
      if (target && target.id !== fact.id && target.status === 'approved') {
        target.status = 'retired'
        target.retiredAt = at.slice(0, 10)
        target.supersededBy = fact.id
        target.history = [...(target.history ?? []), {
          at, from: 'approved', to: 'retired', via: 'superseded', supersededBy: fact.id,
        }]
        fact.history = [...(fact.history ?? []), {
          at, from: null, to: null, via: 'supersede-adopted', superseded: target.id,
        }]
      }
    }
    updated = fact
    return { changed: true }
  })
  if (outcome?.error) return { ok: false, error: outcome.error }
  if (updated === null) return { ok: false, error: `找不到事实 ${id}` }
  return { ok: true, fact: updated }
}

/**
 * 「保留」某条作废信号：只在关联 fact 的 history 留痕，不改状态、版本或日期。
 * 同一句信号只处理这一句；新的作废原话应当重新生成卡。
 */
export function markSignalHandled(id, signal, via = 'validity-kept') {
  const outcome = mutateFacts((facts) => {
    const fact = facts.find((item) => item.id === id)
    if (fact === undefined) return { changed: false }
    const at = new Date().toISOString()
    fact.history = [
      ...(fact.history ?? []),
      { at, from: null, to: null, via, signal },
    ]
    return { changed: true }
  })
  if (outcome?.error) return { ok: false, error: outcome.error }
  const fact = readFacts().find((item) => item.id === id)
  if (!fact || outcome?.changed === false) return { ok: false, error: `找不到事实 ${id}` }
  return { ok: true, fact }
}

/**
 * 给一条记忆挂上 / 改挂 Episode 或 Topic（二选一互斥）。
 * 挂点切换只动外键，不动正文与出处；从一种挂点挪到另一种时，旧挂点字段会被清掉，
 * 保证一条记忆永远只有一个挂点（单挂点，doctor 对账靠它）。
 */
export function attachFact(id, target = {}) {
  const episodeId = String(target.episodeId ?? '').trim()
  const topicId = String(target.topicId ?? '').trim()
  if (episodeId !== '' && topicId !== '') return { ok: false, error: 'episodeId 和 topicId 二选一' }
  if (episodeId === '' && topicId === '') return { ok: false, error: '要给一个 episodeId 或 topicId' }

  let updated = null
  const outcome = mutateFacts((facts) => {
    const fact = facts.find((item) => item.id === id)
    if (fact === undefined) return { changed: false, error: '没有这条记忆（可能刚被改过），刷新一下' }
    const at = new Date().toISOString()
    if (episodeId !== '') {
      fact.episodeId = episodeId
      delete fact.topicId
    } else {
      fact.topicId = topicId
      delete fact.episodeId
    }
    refreshFieldLineage(fact, 'scope', at)
    fact.updated = at.slice(0, 10)
    updated = fact
    return { changed: true }
  })
  if (outcome?.error) return { ok: false, error: outcome.error }
  if (updated === null) return { ok: false, error: `找不到事实 ${id}` }
  // 改挂点会让「旧 episode 少一条、新 episode 多一条」，两边都要重算
  const sync = syncNodesQuietly()
  return {
    ok: true,
    fact: updated,
    ...(sync.fixed.length > 0 ? { nodesFixed: sync.fixed } : {}),
    ...(sync.error ? { nodesError: sync.error } : {}),
  }
}


/* ------------------------------ 热度（P0：遗忘曲线） ------------------------------ */

export const DEFAULT_HALF_LIFE_DAYS = 30

const TOUCH_INTERVAL_MS = 60 * 60 * 1000

/**
 * 一条事实现在还有多"热"：用得越多越高，越久没用越低。
 * 只影响激活优先级，不改可信度 —— 冷下去的记忆照样在库里，随时能被检索捞回来。
 */
export function factHeat(fact, now = Date.now(), halfLifeDays = DEFAULT_HALF_LIFE_DAYS) {
  const hits = Number(fact.hitCount ?? 0) || 0
  const importance = clampInt(fact.importance, 1, 0, 3)
  const stamp = fact.lastHit ?? fact.updated ?? fact.created ?? ''
  const parsed = Date.parse(stamp)
  const base = Number.isNaN(parsed) ? now : parsed
  const ageDays = Math.max(0, (now - base) / 86400000)
  const decay = Math.pow(0.5, ageDays / Math.max(1, halfLifeDays))
  const usage = 1 + Math.log1p(hits)
  return Math.round(usage * (1 + importance * 0.5) * decay * 100) / 100
}

/**
 * 记录"这条事实真的进了注入"。
 * 注意：检索命中不调用它 —— 只被搜到、没进上下文的记忆不该因此保持活跃。
 * 一小时内的重复注入只算一次，避免同一天里每回合都往上涨。
 */
export function touchFacts(ids, now = Date.now()) {
  const wanted = new Set(ids ?? [])
  if (wanted.size === 0) return 0
  // 必须存完整时刻，不能只存日期：下面用 now - Date.parse(lastHit) < 1h 去重，
  // 而 'YYYY-MM-DD' 解析出来是当天 00:00 —— 过了午夜那一小时窗口就永远失效，
  // 每装配一次都会 +1（实测 25 分钟能连涨 3 次，把「进过几次」记成「算过几次」）。
  const stamp = new Date(now).toISOString()
  // 热度是软数据：抢不到锁就这回合先不记（lastHit 没变，下一回合还会再试）。
  // 机会比硬写少（2 次 vs 5 次），但每次等锁的窗口给足：20ms 在 16 并发下几乎必输，
  // test:accept 曾因此偶发「热度没落下：t2（返回 0）」。
  const outcome = mutateFacts((facts) => {
    let changed = 0
    for (const fact of facts) {
      if (!wanted.has(fact.id)) continue
      const last = Date.parse(fact.lastHit ?? '')
      if (!Number.isNaN(last) && now - last < TOUCH_INTERVAL_MS) continue
      fact.hitCount = (Number(fact.hitCount ?? 0) || 0) + 1
      fact.lastHit = stamp
      changed += 1
    }
    return { changed: changed > 0, count: changed }
  }, 2, 150)
  return outcome.count ?? 0
}

/**
 * 记录"这条事实被检索翻到过"。
 *
 * 与 touchFacts 的区别：这是**弱证据** —— 搜到不等于进了上下文，所以不动 hitCount
 * （热度是"占了多少位置"），单独记 seenCount / lastSeen。
 * 用途：归属统计不该把"被搜到过很多次"的记忆说成"从没进过"。
 */
export const SEEN_INTERVAL_MS = 10 * 60 * 1000

export function seenFacts(ids, now = Date.now()) {
  const wanted = new Set(ids ?? [])
  if (wanted.size === 0) return 0
  const stamp = new Date(now).toISOString()
  // 和 touchFacts 一样是软写入：2 次机会、每次等锁 150ms，抢不到就这次先不记。
  const outcome = mutateFacts((facts) => {
    let changed = 0
    for (const fact of facts) {
      if (!wanted.has(fact.id)) continue
      const last = Date.parse(fact.lastSeen ?? '')
      if (!Number.isNaN(last) && now - last < SEEN_INTERVAL_MS) continue
      fact.seenCount = (Number(fact.seenCount ?? 0) || 0) + 1
      fact.lastSeen = stamp
      changed += 1
    }
    return { changed: changed > 0, count: changed }
  }, 2, 150)
  return outcome.count ?? 0
}

/** 按热度排序：热在前；同热度时新的在前。 */
export function rankByHeat(facts, options = {}) {
  const now = Number(options.now ?? Date.now())
  const halfLife = Number(options.halfLifeDays ?? DEFAULT_HALF_LIFE_DAYS)
  return facts
    .map((fact) => ({ fact, heat: factHeat(fact, now, halfLife) }))
    .sort((a, b) => b.heat - a.heat || String(b.fact.updated ?? '').localeCompare(String(a.fact.updated ?? '')))
}

export function listFacts(status) {
  const facts = readFacts()
  return status === undefined ? facts : facts.filter((fact) => fact.status === status)
}

/* ------------------------------ 习惯 ------------------------------ */

export const habitsPath = () => join(memoryRoot(), 'habits.jsonl')

export function readHabits() {
  const file = habitsPath()
  if (!existsSync(file)) return []
  const out = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const text = line.trim()
    if (text === '') continue
    try {
      const habit = JSON.parse(text)
      if (habit !== null && typeof habit === 'object') out.push(habit)
    } catch {
      /* 坏行跳过 */
    }
  }
  return out
}

function writeHabits(habits) {
  ensureDir(memoryRoot())
  writeAtomic(habitsPath(), habits.map((habit) => JSON.stringify(habit)).join('\n') + (habits.length > 0 ? '\n' : ''))
}
export { writeHabits }

export function acquireHabitLock(deadlineMs = 3000) {
  const file = habitsPath() + '.lock'
  ensureDir(memoryRoot())
  const start = Date.now()
  for (;;) {
    let created = false
    try {
      const fd = openSync(file, 'wx')
      created = true
      try {
        writeSync(fd, String(process.pid))
      } finally {
        closeSync(fd)
      }
      return file
    } catch (error) {
      if (created) {
        // 锁是我建的，但写 pid / 关 fd 失败：清掉，别把后续请求卡在 EEXIST 上
        try { unlinkSync(file) } catch {}
        return null
      }
      if (error?.code !== 'EEXIST') return null
      try {
        if (Date.now() - statSync(file).mtimeMs > STALE_LOCK_MS) {
          unlinkSync(file)
          continue
        }
      } catch {
        // 锁刚被别人放掉：直接重试
      }
      if (Date.now() - start >= deadlineMs) return null
      pause(1)
    }
  }
}

/** 升一条习惯（只能由人点，模型没有这个工具）。 */
export function setHabit(text, status, tag) {
  const wanted = String(status ?? '')
  const clean = String(text ?? '').trim()
  if (clean === '') return { ok: false, error: 'text 不能为空' }
  if (countChars(clean) > 80) return { ok: false, error: '一条习惯最多 80 字' }
  if (!['active', 'retired'].includes(wanted)) return { ok: false, error: 'status 只能是 active / retired' }

  // 和 facts 一样：读整份 → 改 → 整份写回必须抱着同一把锁。
  // 多进程同时点「升成习惯」时，无锁会让后写的人把前一个覆盖掉。
  const lockFile = acquireHabitLock()
  if (lockFile === null) return { ok: false, error: '习惯正在被别处修改，请稍后再试' }
  try {
    const habits = readHabits()
    const existing = habits.find((habit) => habit.text === clean)
    if (existing !== undefined) {
      existing.status = wanted
      if (tag !== undefined) existing.tag = String(tag)
    } else {
      habits.push({ text: clean, tag: String(tag ?? ''), status: wanted, created: new Date().toISOString().slice(0, 10) })
    }
    writeHabits(habits)
    return { ok: true, habits: habits.filter((habit) => habit.status === 'active') }
  } finally {
    try {
      unlinkSync(lockFile)
    } catch {
      /* 已经没了就算了 */
    }
  }
}

/**
 * 习惯建议：同一个标签在已采纳事实里出现 ≥3 次，就提示可以升成习惯。
 * 不自动升 —— 模型对自己下判断这件事，得人点头。
 */
export function habitSuggestions(threshold = 3) {
  const counts = new Map()
  for (const fact of listFacts('approved')) {
    for (const tag of Array.isArray(fact.tags) ? fact.tags : []) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  const active = new Set(
    readHabits()
      .filter((habit) => habit.status === 'active')
      .flatMap((habit) => [String(habit.tag ?? ''), String(habit.text ?? '')]),
  )
  return [...counts.entries()]
    .filter(([, count]) => count >= threshold)
    .sort((a, b) => b[1] - a[1])
    .map(([tag, count]) => ({ tag, count, active: active.has(tag) }))
}

/**
 * 比引文时把空白整体抹掉：换行、缩进这类差异不该算「对不上」。
 * 中文句子被切行过、英文句子换行折过，抹空白都能对上；比的是字，不是排版。
 */
function squashSpace(value) {
  return String(value ?? '').replace(/\s+/g, '')
}

/**
 * citation 必须能落到真实的一轮上，否则这条事实不许存在。
 *
 * 两个入口：
 *   - { sessionId, seq }    —— 事件编号，纠偏记录存的就是它；
 *   - { sessionId, index }  —— 物理行号，存量 facts 与 memory_recall 报的「第 N 条」。
 * 给了 seq 就按 seq 找，否则按行号找；回来的 record 两个数都带着，调用方各取所需。
 * 带 quote 时再核一遍正文：核到一条消息 ≠ 这条消息说了这句话。
 */
export function checkCitation(citation) {
  if (citation === null || typeof citation !== 'object') return { ok: false, error: '缺少 citation' }
  const sessionId = String(citation.sessionId ?? '')
  if (sessionId === '') return { ok: false, error: 'citation.sessionId 为空' }
  const hasSeq = citation.seq !== undefined && citation.seq !== null
  const seq = Number(citation.seq)
  const index = Number(citation.index)
  if (hasSeq) {
    if (!Number.isInteger(seq) || seq < 0) return { ok: false, error: 'citation.seq 不是有效编号' }
  } else if (!Number.isInteger(index) || index < 0) {
    return { ok: false, error: 'citation.index 不是有效行号' }
  }
  const session = listSessions().find((item) => item.id === sessionId)
  if (session === undefined) return { ok: false, error: `找不到会话 ${sessionId}` }
  const parsed = readSession(session)
  const record = hasSeq
    ? parsed.records.find((item) => item.seq === seq)
    : parsed.records.find((item) => item.index === index)
  if (record === undefined) {
    return {
      ok: false,
      error: hasSeq
        ? `会话 ${sessionId} 编号 ${seq} 不是可检索的消息`
        : `会话 ${sessionId} 第 ${index} 条不是可检索的消息`,
    }
  }
  const quote = typeof citation.quote === 'string' ? squashSpace(citation.quote) : ''
  if (quote !== '' && !squashSpace(record.text).includes(quote)) {
    return { ok: false, error: `会话 ${sessionId} 第 ${record.index} 条原话与引文对不上` }
  }
  // 日期优先用这条消息自己的时间；没有就退回会话文件时间
  const date = record.time > 0 ? new Date(record.time).toISOString().slice(0, 10) : parsed.date
  return { ok: true, session, record, date }
}

export function searchFacts(query, options = {}) {
  const terms = tokenize(query)
  const facts = readFacts().filter((fact) => fact.status === 'approved' || fact.status === 'retired')
  const scored = []
  for (const fact of facts) {
    const lower = (String(fact.text ?? '') + ' ' + String(fact.detail ?? '')).toLowerCase()
    let matched = 0
    let score = 0
    for (const term of terms) {
      const count = countOccurrences(lower, term)
      if (count > 0) {
        matched += 1
        score += Math.min(count, 6) * 3
      }
    }
    if (matched > 0) scored.push({ fact, matched, score })
  }
  const strict = scored.filter((item) => item.matched === terms.length)
  const pool = strict.length > 0 ? strict : scored
  pool.sort((a, b) => b.score - a.score)
  return {
    mode: 'facts',
    total: pool.length,
    hits: pool.slice(0, clampInt(options.limit, 5, 1, 20)).map((item) => item.fact),
  }
}

/* ------------------------------ 关系召回 ------------------------------ */

/** 召回 topic（title/summary 命中）与 open 的 episode（附 status）。纯读，不记账。 */
function searchRelations(query, options = {}) {
  const terms = tokenize(query)
  if (terms.length === 0) return []
  const limit = clampInt(options.limit, 5, 1, 20)
  const topics = readTopics().filter((topic) => topic.archivedAt === undefined || topic.archivedAt === null)
  const episodes = readEpisodes().filter((episode) => episode.status === 'open')
  const scored = []
  const scoreOne = (title, summary) => {
    const ti = String(title ?? '').toLowerCase()
    const su = String(summary ?? '').toLowerCase()
    let matched = 0
    let score = 0
    for (const term of terms) {
      if (ti.includes(term)) {
        matched += 1
        score += 5
      } else if (su.includes(term)) {
        matched += 1
        score += 1
      }
    }
    return { matched, score }
  }
  for (const topic of topics) {
    const { matched, score } = scoreOne(topic.title, topic.summary)
    if (matched > 0) scored.push({ item: { id: topic.id, title: topic.title, summary: topic.summary }, score })
  }
  for (const episode of episodes) {
    const { matched, score } = scoreOne(episode.title, episode.summary)
    if (matched > 0) scored.push({ item: { id: episode.id, title: episode.title, summary: episode.summary, status: episode.status }, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit).map((x) => x.item)
}

/* ------------------------------ 对外 ------------------------------ */

export function recall(query, options = {}) {
  const mode = String(options.mode ?? 'all')
  const limit = clampInt(options.limit, 5, 1, 20)
  const since = String(options.since ?? '').trim()
  const parts = {}
  if (mode === 'all' || mode === 'facts') parts.facts = searchFacts(query, { limit })
  if (mode === 'all' || mode === 'raw') {
    parts.raw = Array.isArray(options.ids)
      ? searchByIds(options.ids, query, { limit, since })
      : searchRaw(query, { limit, since })
  }
  if (mode === 'all' || mode === 'topics') parts.topics = searchRelations(query, { limit })
  return { query, mode, since, ...parts }
}

export function memoryStats() {
  const facts = readFacts()
  const cache = existsSync(cacheDir()) ? readdirSync(cacheDir()).filter((n) => n.endsWith('.json')).length : 0
  const sessions = listSessions().length
  const state = readState()
  return {
    facts: facts.length,
    approved: facts.filter((fact) => fact.status === 'approved').length,
    candidates: facts.filter((fact) => fact.status === 'candidate').length,
    retired: facts.filter((fact) => fact.status === 'retired').length,
    habits: readHabits().filter((habit) => habit.status === 'active').length,
    sessions,
    cache,
    lastDigest: state.lastDigest ?? null,
    root: memoryRoot(),
  }
}

function clampInt(value, fallback, lo, hi) {
  const num = Number(value ?? fallback)
  const safe = Number.isFinite(num) ? Math.trunc(num) : fallback
  return Math.max(lo, Math.min(safe, hi))
}
