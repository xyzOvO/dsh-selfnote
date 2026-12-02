# 关系记忆三级结构（Topic / Episode / Memory-Decision）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 selfnote 加三级关系记忆——Topic（大主题）→ Episode（议题）→ Memory/Decision（复用 facts），让「记得聊过什么 / 知道在做什么」有素材可依。

**Architecture:** 新建 `lib/relation.js` 管 `topic.jsonl` / `episode.jsonl` 两份 jsonl（读写、判重、锁、热度记账都镜像 `lib/memory.js` 对 facts 的做法）；facts 复用现有 `facts.jsonl`，只加 `episodeId` / `topicId` / `version` 三个字段当 Decision 外键。注入走纯函数 `assembleInjection`（只读排序），真记账在 `buildInjection`；抽取走新增工具 `selfnote_extract`（冷路径，模型调）。决策采纳门槛沿用 `lib/review.js` 的 `rejectReasonFor`，Topic/Episode 建立门槛只判重。

**Tech Stack:** Node（零第三方依赖），`node --run test`（`node --test` 跑 `tests/*.mjs`），jsonl + `writeAtomic` 原子写。

**Spec:** `docs/superpowers/specs/2026-11-19-relationship-memory-design.md`

## Global Constraints

- 零第三方依赖。
- 被动注入：不主动说话、不建定时任务。
- 不自动写自述、不改 `AGENTS.md`、不写正式 skill。
- 不把 facts 改成 `approved`——自动采集到 `candidate` 为止，人工闸保留（`setFactStatus` 只在人工 review 时被调用）。
- 改 `lib/*.js` 后必须重启 DSH 才生效（计划里的改动都落在 `lib/`，测试不必重启）。
- 仓库写入已是 danger-full-access，执行时不得再申请提权。
- `assembleInjection` 是纯函数（设置页照镜子用），**不得在其中写盘**；所有计数（useCount/readCount/heat）只在 `buildInjection` 或工具 `execute` 里发生。
- Topic/Episode 落 `selfnoteRoot()`（`~/.dsh/selfnote/`，可被 `DSH_SELFNOTE_DIR` 覆盖），facts 落 `memoryRoot()`（`~/.dsh/memory/`，可被 `DSH_MEMORY_DIR` 覆盖）——两者分属不同目录，跨文件写序靠 `writeAtomic` 单文件原子 + doctor 对账兜底，不靠跨目录事务。

## Review Focus

1. **单挂点互斥被绕过**：一条 fact 同时给 `episodeId` 又给 `topicId`（设计 §4.3 说互斥）。合理行为：`attachFact` / `stageFact` 拒绝，报「episodeId 和 topicId 二选一」。→ Task 2。
2. **孤儿外键**：`fact.episodeId` 指向不存在的 episode、`episode.topicId` 指向不存在的 topic。合理行为：检索/注入照常跑不崩，doctor「关系对账」项把孤儿列出来，`nodes` 按 `episodeId` 权威重建。→ Task 6。
3. **topic 段把预算撑爆**：几十个 topic 时 topic 段必须止于 160 字 / 最多 4 个，其余进 `skipped` 并给门牌指针。→ Task 3。
4. **宁拆勿并的反面**：两个 title 只差一个空格/大小写应判重 merge；两个不同 title 绝不合并。合理行为：`upsertTopic` 用归一化 title（trim + 空白折叠，保留大小写差异）判重，title 不同一律新建。→ Task 1。
5. **纯函数里偷偷写盘**：`assembleInjection` 若递增 useCount，设置页每照一次镜子就污染计数。合理行为：`assembleInjection` 读 topic 后不改任何文件；useCount 只在 `buildInjection` 递增。→ Task 3。

---

## File Structure

| 文件 | 动作 | 职责 |
|---|---|---|
| `lib/relation.js` | 新建 | Topic/Episode 的路径、jsonl 读写、判重 upsert、`rankTopics` 排序、`touchTopics`/`seenTopics` 记账 |
| `lib/memory.js` | 改 | facts 加 `episodeId`/`topicId`/`version`：`stageFact` 收外键、`setFactStatus` 采纳时 version+1、新增 `attachFact` |
| `lib/index.js` | 改 | `BUDGET` 加 `topic:160`、`assembleInjection` 加 topic 段、`buildInjection` 记 useCount、`SEGMENTS_EXPECT` 加 topic、`recall`/`searchFacts` 召回 topic/episode、注册 `selfnote_extract` 工具、doctor 加「关系对账」 |
| `tests/relation.mjs` | 新建 | Task 1 数据层测试 |
| `tests/relation-facts.mjs` | 新建 | Task 2 facts 外键测试 |
| `tests/relation-inject.mjs` | 新建 | Task 3 注入段测试 |
| `tests/relation-recall.mjs` | 新建 | Task 4 检索召回测试 |
| `tests/relation-extract.mjs` | 新建 | Task 5 抽取工具测试 |
| `tests/api.mjs` | 改 | 契约段（第 52 项）与 SEGMENTS_EXPECT 相关断言更新到八段 |
| `package.json` | 改 | test 链插入 5 个新测试文件 |

---

### Task 1: `lib/relation.js` 数据层（Topic/Episode 读写、判重、排序、记账）

**Files:**
- Create: `lib/relation.js`
- Test: `tests/relation.mjs`

**Interfaces:**
- Consumes: `writeAtomic`（`lib/atomic.js`）、`selfnoteRoot`（`lib/store.js`）。
- Produces（后续任务消费的精确签名）：
  - `topicPath(): string`、`episodePath(): string`（`join(selfnoteRoot(), 'topic.jsonl')` / `'episode.jsonl'`）
  - `readTopics(): Topic[]`、`readEpisodes(): Episode[]`
  - `writeTopics(topics: Topic[]): void`、`writeEpisodes(episodes: Episode[]): void`
  - `mutateTopics(mutate, attempts = 5, deadlineMs = 150): outcome`、`mutateEpisodes(...)` —— 镜像 `mutateFacts`：`mutate(items)` 同步返回 `{changed:boolean, ...}`，抢不到锁返回 `{changed:false, error}`。
  - `upsertTopic(input): {ok:true, topic, merged?:true} | {ok:false, error}`
  - `upsertEpisode(input): {ok:true, episode, merged?:true} | {ok:false, error}`
  - `rankTopics(topics, now = Date.now()): Topic[]`（纯函数，排序后返回新数组，**过滤掉带 `archivedAt` 的已归档 topic**）
  - `renameTopic(id, title): {ok:true, topic} | {ok:false, error}`（改 title 并重新判重，镜像 `upsertTopic` 的判重键）
  - `archiveTopic(id): {ok:true, topic} | {ok:false, error}`（设 `archivedAt = ISO 时间戳`，软删不删行）
  - `touchTopics(ids: string[], now = Date.now()): number`（useCount+1、写 lastTouched，1 小时去重，镜像 `touchFacts`）
  - `seenTopics(ids: string[], now = Date.now()): number`（readCount+1，10 分钟去重，镜像 `seenFacts`）
- Topic 字段：`id`（`'t' + Math.random().toString(36).slice(2,10)`）/ `title` / `summary` / `boost`（数字，默认 0，Task 5 boost 动作的落点）/ `archivedAt`（可选，缺省无 = 未归档）/ `lastTouched` / `useCount` / `readCount` / `created` / `updated`。
- Episode 字段：`id`（`'e' + …`）/ `topicId` / `title` / `status`（`open|closed|archived`，默认 `open`）/ `summary` / `lastTouched` / `nodes`（factId 数组，默认 `[]`）/ `created` / `updated`。

- [ ] **Step 1: 写失败测试 `tests/relation.mjs`**

覆盖：空文件读回 `[]`；`writeTopics` 后 `readTopics` 逐条还原且坏行被跳过；`upsertTopic` 新建返回 `ok` 且带 `id`；同 title（trim + 空白折叠后相等）二次 upsert 返回 `merged:true` 且不新增；title 仅大小写不同**不**判重（新建）；`upsertEpisode` 挂 `topicId`；`rankTopics` 把 `lastTouched` 近的排前、用量高的在 lastTouched 相同时靠前、且**不返回带 `archivedAt` 的 topic**；`renameTopic` 改 title 后同 title 再 upsert 判重命中；`archiveTopic` 设 `archivedAt` 后 `rankTopics` 不再返回它、但 `readTopics()` 里仍在（软删）；`touchTopics` 首次 +1 且一小时内同 id 不重复 +1；`seenTopics` 同 id 10 分钟内不重复 +1。断言样式：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
// 顶部先设 DSH_SELFNOTE_DIR 到临时目录，再动态 import '../lib/relation.js'
test('upsertTopic 判重只认归一化 title', () => {
  const a = upsertTopic({ title: ' 申论  备考 ', summary: '国考' })
  const b = upsertTopic({ title: '申论 备考', summary: '国考' })
  assert.equal(a.ok, true)
  assert.equal(b.ok, true)
  assert.equal(b.merged, true)
  assert.equal(readTopics().length, 1)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/relation.mjs`
Expected: FAIL（`Cannot find module '../lib/relation.js'` 或 `upsertTopic is not a function`）

- [ ] **Step 3: 实现 `lib/relation.js`**

按 Interfaces 的签名实现。锁逻辑镜像 `lib/memory.js` 的 `acquireLock/releaseLock/pause`，但锁文件参数化（`topicPath()+'.lock'` / `episodePath()+'.lock'`），写成内部通用 `withFileLock(lockFile, fn)`；不要复用 facts 的锁（那是 facts 专属路径）。`readTopics`/`readEpisodes` 镜像 `readFacts`（逐行 `JSON.parse`、坏行跳过）。`upsertTopic` 判重键 = `String(title).trim().replace(/\s+/g,' ')`，命中则更新 `summary`/`lastTouched`/`updated` 返回 `merged:true`，不命中 push 新对象（`useCount:0, readCount:0, boost:0`）。`upsertEpisode` 判重键 = `topicId + '\0' + 归一化 title` 且仅 `status==='open'` 时 merge，否则新建。`renameTopic(id, title)` 走 `mutateTopics`，改 title 前用同判重键查「改完会不会撞已存在的其它 topic」，撞则报错；`archiveTopic(id)` 走 `mutateTopics`，设 `archivedAt = new Date().toISOString()`。`rankTopics` 用下面的算法（签名和测试不唯一确定，故写死）：

```js
export function rankTopics(topics, now = Date.now()) {
  const usage = (t) => 1 + Math.log1p((Number(t.useCount) || 0) + (Number(t.readCount) || 0))
  const ageDays = (t) => {
    const at = Date.parse(t.lastTouched ?? t.updated ?? t.created ?? '')
    return Number.isFinite(at) ? Math.max(0, (now - at) / 86400000) : 365
  }
  return topics
    .filter((t) => t.archivedAt === undefined || t.archivedAt === null)
    .map((topic) => ({ topic, score: usage(topic) * Math.pow(0.5, ageDays(topic) / 7) + (Number(topic.boost) || 0) }))
    .sort((a, b) => b.score - a.score || String(b.topic.lastTouched ?? '').localeCompare(String(a.topic.lastTouched ?? '')))
    .map((x) => x.topic)
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/relation.mjs`
Expected: PASS（全部项）

- [ ] **Step 5: 提交**

```bash
git add lib/relation.js tests/relation.mjs
git commit -m "feat(relation): topic/episode 数据层（读写、判重、排序、记账）"
```

---

### Task 2: facts 加外键 `episodeId`/`topicId`/`version` + 单挂点 `attachFact`

**Files:**
- Modify: `lib/memory.js`（`stageFact`、`setFactStatus`、新增 `attachFact`）
- Test: `tests/relation-facts.mjs`

**Interfaces:**
- Consumes: Task 1 的 `readTopics`/`readEpisodes`（`import { readTopics, readEpisodes } from './relation.js'`——若循环依赖则改为在 `attachFact` 内部 `await`？不可：`mutateFacts` 同步。改用「不校验目标存在、只校验互斥」，目标存在性交给 doctor 对账，见 Review Focus 2）。
- Produces:
  - `stageFact(input)` 的 `input` 新增可选 `episodeId`/`topicId`（互斥校验：同时非空报错）；落库字段加 `episodeId`/`topicId`（只写其一）、`version: 1`。
  - `setFactStatus(id, status, meta)`：`wanted === 'approved'` 时 `fact.version = (Number(fact.version)||0) + 1`（从 1 起，首次采纳 1→2？——不，初始 version 由 stageFact 置 1，采纳时 1→2 表「第一次人工确认」）。
  - `attachFact(id, target): {ok:true, fact} | {ok:false, error}`，`target = {episodeId?} | {topicId?}`：互斥校验（`episodeId` 与 `topicId` 同时非空 → 报错）、`fact.id` 不存在 → 报错；只设其一，另一字段 `delete` 掉（改挂靠方向时清掉旧外键）。

- [ ] **Step 1: 写失败测试 `tests/relation-facts.mjs`**

覆盖：`stageFact` 同时给 `episodeId`+`topicId` 返回 `ok:false` 且 error 含「二选一」；只给 `episodeId` 落库后 `readFacts()[0].episodeId` 等于给定值且无 `topicId` 键、`version === 1`；`setFactStatus(id,'approved')` 后 `version === 2`；再次 approve 同 id `version === 3`；`attachFact` 把 `topicId` 改挂 `episodeId` 后 `topicId` 被删除、`episodeId` 存在；`attachFact` 同时给两者返回 `ok:false`。用临时 `DSH_MEMORY_DIR`。断言样式：

```js
test('stageFact 外键互斥', () => {
  const r = stageFact({ text: 'x', kind: 'fact', citation: { sessionId: 's', seq: 0 }, episodeId: 'e1', topicId: 't1' })
  assert.equal(r.ok, false)
  assert.match(r.error, /二选一/)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/relation-facts.mjs`
Expected: FAIL（`stageFact` 未校验互斥，或 `version` 为 `undefined`）

- [ ] **Step 3: 实现 `lib/memory.js` 的三处改动**

`stageFact`：`fact` 对象构造时加入外键——先做互斥校验（`input.episodeId` 与 `input.topicId` 同时非空 → `{ok:false,error:'episodeId 和 topicId 二选一'}`），再在 `fact` 上 `if (input.episodeId) fact.episodeId = String(input.episodeId)` / `else if (input.topicId) fact.topicId = String(input.topicId)`，并 `fact.version = 1`。`setFactStatus`：在 `fact.status = wanted` 那行之后，`if (wanted === 'approved') fact.version = (Number(fact.version)||0) + 1`。新增 `attachFact(id, target)` 走 `mutateFacts`，先互斥校验再找 id 改字段。

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/relation-facts.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add lib/memory.js tests/relation-facts.mjs
git commit -m "feat(relation): facts 加 episodeId/topicId/version 与单挂点 attachFact"
```

---

### Task 3: topic 段进注入 + useCount 记账

**Files:**
- Modify: `lib/index.js`（`BUDGET`、`assembleInjection`、`buildInjection`、`SEGMENTS_EXPECT`、`doctorState` 文案）
- Modify: `tests/api.mjs`（契约段与七段→八段断言）
- Test: `tests/relation-inject.mjs`
- Modify: `package.json`（test 链）

**Interfaces:**
- Consumes: Task 1 的 `readTopics`/`rankTopics`/`touchTopics`。
- Produces:
  - `BUDGET` 加 `topic: 160`（`TOTAL_BUDGET` 随之 1000 → 1160）。
  - `assembleInjection(cfg, options)` 返回值新增 `topicIds: string[]`（进注入的 topic id 列表，供 `buildInjection` 记账）。
  - 新增内部 `topicsSegment(rankedTopics, limit): {text, chars, kept: Topic[], skipped: Topic[], pointer}`（kept/skipped 保留 id；截断镜像 facts 段的 pack 逻辑，塞不下的进 skipped，`pointer` 报 `另有 N 个话题（memory_recall 查）`）。
  - `buildInjection` 在 `touchFacts(built.factIds)` 同处加 `touchTopics(built.topicIds)`（同样 try/catch 吞错、写盘前后处理缓存键）。
  - `SEGMENTS_EXPECT` 改为八段：`['persona','notes','guide','profile','env','topic','facts','habits']`（topic 在 facts 前）。

- [ ] **Step 1: 写失败测试 `tests/relation-inject.mjs`**

覆盖（直接 `import` 出 `assembleInjection` 前先设 `DSH_SELFNOTE_DIR`/`DSH_MEMORY_DIR` 临时目录并写好一条 topic + 一条 fact）：`assembleInjection` 的 `segments` 里出现 `key==='topic'`、`limit===160`；`topicIds` 数组含该 topic id；`text` 里出现「主题名：一句话现状」格式行；topic 段 `chars` 不超过 160 且 `kept.length <= 4`；`assembleInjection` 跑完后 `readTopics()[0].useCount` **仍是 0**（纯函数不写盘，Review Focus 5）；`rankTopics` 用「新 topic（lastTouched 近）排老 topic 前」的断言。断言样式：

```js
test('assembleInjection 出 topic 段且纯函数不记账', () => {
  const built = assembleInjection(currentConfig())
  const seg = built.segments.find((s) => s.key === 'topic')
  assert.equal(seg.limit, 160)
  assert.ok(built.topicIds.length >= 1)
  assert.equal(readTopics()[0].useCount, 0)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/relation-inject.mjs`
Expected: FAIL（无 topic 段 / `topicIds` undefined）

- [ ] **Step 3: 实现 `lib/index.js` 的注入改动**

`BUDGET` 加 `topic: 160`。`assembleInjection` 在 facts 段（现 `:836`）之前插入：`const rankedTopics = rankTopics(readTopics())` → `const topicFit = topicsSegment(rankedTopics, BUDGET.topic)` → `segments.push({key:'topic', label:'话题', limit:BUDGET.topic, chars:countChars(topicFit.text), kept:topicFit.kept.map(t=>t.text), skipped:topicFit.skipped, pointer:topicFit.pointer??''})` → `if (topicFit.text!=='') parts.push(topicFit.text)` → 在 return 的 `factIds` 旁加 `topicIds: topicFit.kept.map(t=>t.id)`。`topicsSegment` 逐行 `t.title + '：' + t.summary`，从高分往下塞，装不下进 skipped。`buildInjection` 在 `touchFacts` 那段的 try 内加 `if (built.topicIds.length>0) touchTopics(built.topicIds)`。`SEGMENTS_EXPECT` 加 `['topic','话题']`（`env` 与 `facts` 之间）。`doctorState` 里「上限合计 ${total} 字（六段预算 ${TOTAL_BUDGET} + 时机 ${GUIDE_LIMIT}）」这句的「六段预算」改「七段预算」（数字随 `TOTAL_BUDGET` 自动变 1160+80=1240）。

- [ ] **Step 4: 更新 `tests/api.mjs` 契约断言**

第 52 项的固定项 13 个列表加 `topic`（变 14 个，`index-failed` 仍按需追加）；`GROUPS` 顺序断言不变（六组不变）；`SEGMENTS_EXPECT` 相关断言从七段改八段（若测试里写死了 `['persona',…,'habits']` 顺序，同步插入 `topic`）；`segments` 项 detail 含「七段齐全」的断言若在，改「八段齐全」或仅匹配「上限合计」。

- [ ] **Step 5: 跑全部测试确认通过**

Run: `node --run test`
Expected: 全绿（33 个文件 + 新增 `tests/relation.mjs`、`tests/relation-facts.mjs`、`tests/relation-inject.mjs`）

- [ ] **Step 6: 提交**

```bash
git add lib/index.js tests/api.mjs tests/relation-inject.mjs package.json
git commit -m "feat(relation): topic 段进注入并记 useCount"
```

---

### Task 4: 检索召回 Topic/Episode + readCount 记账

**Files:**
- Modify: `lib/index.js`（`memory_recall`/`memory_search` 工具的 `execute`，及 `recall`/`searchFacts` 的召回路径）
- Test: `tests/relation-recall.mjs`

**Interfaces:**
- Consumes: Task 1 的 `readTopics`/`readEpisodes`/`seenTopics`；`lib/memory.js` 的 `recall(query, options)` / `searchFacts(query, options)` / `searchByIds`。
- Produces:
  - `memory_recall` 与 `memory_search` 的返回结果里，命中 topic/episode 时多带 `topics: [{id,title,summary,status?}]` 段（或并入 `hits`，二者择一——选**新增独立字段 `topics`**，不改 `hits` 结构，避免动现有命中渲染）。
  - 命中后调 `seenTopics(topicIds)`（弱证据，镜像 `seenFacts`）。

- [ ] **Step 1: 写失败测试 `tests/relation-recall.mjs`**

覆盖：临时目录写好一条 topic（title 含「知识库」）+ 一条挂它下面的 episode；调 `memory_recall` 同款执行路径（直接 import 出 `recall`，或起伪 ctx 调工具 execute——选直接测 `recall`/`searchFacts` 的扩展函数更稳）后，返回里能按「知识库」召回该 topic 与 episode；命中后 `readTopics()[0].readCount === 1`；10 分钟内再查一次 `readCount` 不涨。断言样式：

```js
test('recall 命中 topic 并记 readCount', () => {
  const r = recall('知识库', { mode: 'all' })
  assert.ok((r.topics ?? []).some((t) => t.title.includes('知识库')))
  assert.equal(readTopics().find((t) => t.title.includes('知识库')).readCount, 1)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/relation-recall.mjs`
Expected: FAIL（无 `topics` 字段 / readCount 为 0）

- [ ] **Step 3: 实现召回与记账**

在 `lib/memory.js` 的 `recall` 里加 topic/episode 召回：把查询 token 与 `topic.title`/`topic.summary`/`episode.title`/`episode.summary` 做子串/`tokenize` 命中，命中项附进返回的 `topics` 字段（含 `id/title/summary`，episode 附 `status`）。`lib/index.js` 的 `memory_recall` 与 `memory_search` 工具 `execute` 里，在现有 `seenFacts(factIds)` 旁加：从返回结果取命中的 topic id 列表调 `seenTopics(ids)`。注意 `recall` 是同步函数（无 await），保持同步。

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/relation-recall.mjs && node --run test`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add lib/memory.js lib/index.js tests/relation-recall.mjs package.json
git commit -m "feat(relation): 检索召回 topic/episode 并记 readCount"
```

---

### Task 5: 抽取工具 `selfnote_extract`（propose / list / boost）

**Files:**
- Modify: `lib/index.js`（注册工具，照 `self_note` 的注册模式）
- Test: `tests/relation-extract.mjs`

**Interfaces:**
- Consumes: Task 1 的 `upsertTopic`/`upsertEpisode`/`readTopics`/`readEpisodes`/`mutateTopics`；Task 2 的 `stageFact`；`lib/memory.js` 的 `checkCitation`。
- Produces:
  - 工具名 `selfnote_extract`，动作：
    - `propose`：input `{topics:[{title,summary}], episodes:[{topicId,title,summary,status}], facts:[{text,kind,tags,channel,citation,episodeId?}]}`。Topic 逐个 `upsertTopic`；Episode 逐个 `upsertEpisode`（`topicId` 不存在 → 该项报 error 但继续处理其余）；facts 逐个 `stageFact`（无 `citation` 或 `checkCitation` 不过 → 该项报 error，不落库——Topic/Episode 不需要 citation，Decision 必须有）。返回 `{action, topics:[…], episodes:[…], facts:[…]}`，每项带 `ok` 与结果或 error。
    - `list`：返回 `{action, topics, episodes}`（`readTopics()` / `readEpisodes()` 原样）。
    - `boost`：input `{topicId, delta}`，`mutateTopics` 里 `topic.boost = (Number(topic.boost)||0) + Number(delta)`，找不到返回 error。
  - `boost` 只是人为加权（改 `boost` 字段），**不是记账入口**（不碰 useCount/readCount）。

- [ ] **Step 1: 写失败测试 `tests/relation-extract.mjs`**

覆盖：`propose` 交 1 topic + 1 episode + 1 条带 citation 的 fact，落库后 `readTopics().length===1`、`readEpisodes().length===1`、`readFacts()` 里多一条且带 `episodeId`；fact 无 citation 时该项 `ok:false` 且 facts 数量不变；episode 的 `topicId` 不存在时该项报 error 但 topic 仍已落库；`boost` 后 `readTopics()[0].boost === 5`（delta 5）且 `useCount` 仍 0；`list` 返回 `topics`/`episodes` 两键。断言样式（起伪 ctx 注册工具后直接调 `execute`，或导出内部 handler——选**把 handler 抽成可导出的纯函数 `extractHandler(args)`** 供测试直调，工具注册只包一层）：

```js
test('propose 落三层且 Decision 必须有出处', async () => {
  const out = await extractHandler({ action: 'propose',
    topics: [{ title: '知识库', summary: '在搭' }],
    episodes: [{ topicId: null, title: '架构', summary: '进行中' }],
    facts: [{ text: '教训', kind: 'fact', citation: { sessionId: 's', seq: 0 } }] })
  assert.equal(out.topics[0].ok, true)
  assert.equal(out.facts[0].ok, true)
  assert.equal(readFacts().length, 1)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/relation-extract.mjs`
Expected: FAIL（`extractHandler is not a function`）

- [ ] **Step 3: 实现 `extractHandler(args)` 并注册工具**

在 `lib/index.js` 加 `async function extractHandler(args)`（按动作分发），再 `ctx.tools.register({ name:'selfnote_extract', description:…, parameters:…, output:{schema:{type:'object',additionalProperties:true}}, execute: (args)=>extractHandler(args) })`。描述写清：这是复盘/continuation 回合才调用的冷路径批量抽取工具，propose 只判重落盘不采信，Decision 必须带可核对的 citation。`episodes` 的 `topicId` 允许 `null`（暂未挂 Topic 的议题，后续 `attachFact`/人工补）。

- [ ] **Step 4: 跑测试确认通过**

Run: `node tests/relation-extract.mjs && node --run test`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add lib/index.js tests/relation-extract.mjs package.json
git commit -m "feat(relation): selfnote_extract 抽取工具（propose/list/boost）"
```

---

### Task 6: doctor「关系对账」项

**Files:**
- Modify: `lib/index.js`（`doctorState` 的 `files` 组加 `relation` 项）
- Test: `tests/api.mjs`（第 52 项固定项列表加 `relation`，或单独断言）

**Interfaces:**
- Consumes: Task 1 的 `readTopics`/`readEpisodes`；`lib/memory.js` 的 `readFacts`。
- Produces: doctor `checks` 里多一项 `key==='relation'`（group `files`），判定：
  - 孤儿 `fact.episodeId`（指向不存在的 episode）→ warn，detail 报条数，fix「重建索引 / 补挂靠」。
  - 孤儿 `episode.topicId`（指向不存在的 topic）→ warn。
  - `episode.nodes` 与 `fact.episodeId` 反查不一致（`nodes` 缺了某个 fact 或多出不存在 id）→ warn，fix「以 episodeId 为权威重建 nodes」（**只报不自动改**，避免 doctor 变成写盘入口；对账动作留给后续人工或明确的重建命令）。
  - 全部一致 → ok，detail 报「N 个 Topic / M 个 Episode / K 条挂靠 fact，外键一致」。

- [ ] **Step 1: 写失败测试**

在 `tests/api.mjs` 第 52 项（或新测试）断言：临时目录写好 1 topic + 1 episode + 1 条 `episodeId` 指向不存在 id 的 fact，调 doctor 后 `checks` 里 `key==='relation'` 的 `level==='warn'` 且 `detail` 含「孤儿」；把 fact 的 `episodeId` 改成存在的 id 且 `nodes` 一致后，再调 doctor 该项 `level==='ok'`。断言样式：

```js
test('doctor 报孤儿外键', () => {
  const doc = doctorState()
  const rel = doc.checks.find((c) => c.key === 'relation')
  assert.equal(rel.level, 'warn')
  assert.match(rel.detail, /孤儿/)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/api.mjs`
Expected: FAIL（无 `relation` 项）

- [ ] **Step 3: 实现对账判定**

在 `doctorState` 的 `files` 组（`group = 'files'` 之后）加：读 `readTopics()`/`readEpisodes()`/`readFacts()`，算三组孤儿 + `nodes` 反查差异，按 Interfaces 的判定 push `relation` 项。`nodes` 反查：对每个 episode 收集「应该有的 factId 集合」（`readFacts().filter(f=>f.episodeId===ep.id).map(f=>f.id)`）与 `ep.nodes` 比集合差。

- [ ] **Step 4: 跑测试确认通过**

Run: `node --run test`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add lib/index.js tests/api.mjs
git commit -m "feat(relation): doctor 关系对账项"
```

---

### Task 7: 人工 rename/archive 入口（HTTP 路由）

**Files:**
- Modify: `lib/index.js`（在 `POST /note/update` 等既有路由旁，加 `/topics/rename` 与 `/topics/archive` 两个分支）
- Test: `tests/api.mjs`（照现有路由测试起伪 req/res，带 `x-selfnote` 头）

**Interfaces:**
- Consumes: Task 1 的 `renameTopic`/`archiveTopic`。
- Produces: `POST /api/selfnote/topics/rename`（body `{id, title}`）→ `{ok:true, topic} | {ok:false, error}`；`POST /api/selfnote/topics/archive`（body `{id}`）→ `{ok:true, topic} | {ok:false, error}`。鉴权与读 body 复用 `authorized(req)` / `readBody(req)`。

- [ ] **Step 1: 写失败测试**

在 `tests/api.mjs` 加两条：`POST /topics/rename` 改 title 后 `stateOf`/后续读 `readTopics()` 里 title 已变、重复 title 返回 `ok:false`；`POST /topics/archive` 后该 topic 带 `archivedAt` 且 `rankTopics` 不含它。断言样式照 `tests/api.mjs` 现有路由测试（伪 req `{method:'POST', url:'/api/selfnote/topics/rename', headers:{'x-selfnote':…}}` + `sendJson` 捕获）。

- [ ] **Step 2: 跑测试确认失败**

Run: `node tests/api.mjs`
Expected: FAIL（路由未命中，404 或 `ok:false`）

- [ ] **Step 3: 实现两个路由分支**

在 `lib/index.js` 的 `handler` 里（`POST /note/update` 附近）加：
`if (req.method === 'POST' && route === '/topics/rename')` → `readBody` → `renameTopic(body?.id, body?.title)` → `sendJson(res, result.ok ? 200 : 400, result)`；
`if (req.method === 'POST' && route === '/topics/archive')` → `archiveTopic(body?.id)` 同理。标题空 / id 缺失由 `renameTopic`/`archiveTopic` 内部报 error，路由只透传结果。

- [ ] **Step 4: 跑测试确认通过**

Run: `node --run test`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add lib/index.js tests/api.mjs
git commit -m "feat(relation): 人工 rename/archive 的 HTTP 入口"
```

> 说明：设计 §八.5 的 `merge` 未纳入本期——用户拍板口径（§九.1）只保留 rename/archive 兜底；merge 涉及外键批量改挂（episode.topicId + fact.topicId 迁移），风险高于收益，挂账到下期。设置页 UI 按钮本期也不做，入口即 HTTP API（脚本 / 后续 UI 都能接）。

---

## 收尾

- [ ] `node --run test` 全绿（33 + 5 = 38 个测试文件）；`node --run test:accept` 12/12（danger-full-access 下跑）。
- [ ] `git log --oneline -8` 确认 6 个 commit 依次落位，`origin/main...HEAD` 列出未推送的 commit 数。
- [ ] 更新快照 `<笔记库>/dsh-selfnote 插件 · 上下文快照.md`（§13 第 8 条：改版本行、测试行 38 文件、挂账表加「关系记忆三级结构」）。
- [ ] 提醒用户重启 DSH（改 `lib/*.js` 后必须重启才生效）；发布与否另议，不在本计划内。
