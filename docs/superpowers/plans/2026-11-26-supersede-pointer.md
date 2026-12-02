# 取代指针 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 采纳「重复/高度相似」的新记忆时，让被指向的旧记忆自动让位——退出注入/画像/正式列表，但数据留着、能查、能撤销，前端不主动提示。

**Architecture:** 全部逻辑落在 `lib/memory.js` 的 `setFactStatus`：候选 `candidate → approved` 时，若该候选带 `mergeSuggestion` 且目标仍是 `approved`，就在同一事务里把目标改 `retired` 并写 `supersededBy` 双向留痕。注入/画像/设置页本就按 `status === 'approved'` 过滤，旧值自动消失，无需改这些消费方；`index.js` 不改。

**Tech Stack:** Node.js ESM，原生 `node:assert/strict` 测试，facts.jsonl + 跨进程锁 `mutateFacts`。

**Spec:** `docs/superpowers/specs/2026-11-26-supersede-pointer-design.md`

## Global Constraints

- 版本保持 0.16.2；本地实现与提交，不 push / 不 tag / 不发版。
- commit 信息、spec、文档不写任何来源指向性内容。
- 行尾按文件现状保真：`lib/memory.js` / `tests/memory.mjs` / `tests/api.mjs` 为纯 LF；`lib/index.js` / `tests/client-state.mjs` 为纯 CRLF（本计划不改这两个，若确需改必须 byte-level，用 node Buffer 读写，禁止 edit 写 LF）。
- 验证行尾以 node Buffer 计数为准（`b.count(b'\r\n')` / `b.count(b'\n')`），不用 `git diff --check` 判 CRLF（对 CRLF 文件报 trailing whitespace 是假阳性）。
- 不物理删除任何事实；只改状态与字段。
- 每个 task TDD：先写失败测试、确认 FAIL、再实现、确认 PASS、单 task 单 commit。

## Review Focus

- 冲突类候选（只有 `conflictWith`、没有 `mergeSuggestion`）采纳后两条并存，旧值不能被动。
- 让位目标已 `retired` / 已 `candidate` / 不存在时：跳过、不报错、不重复写 history。
- 从 `retired` 恢复为 `approved`（undo）时不连锁让位别人，且自身的 `supersededBy` 与 `retiredAt` 都清掉。
- 被顶替的旧值 `memory_search` 能查到（`searchFacts` 放宽到 retired），但 `candidate` 仍不进检索。
- 前端零提示：`supersededBy` 只在已退役条目随 `/state` 下发，正常「已采纳」列表不显示也不渲染「已被取代」字样（本计划不改 client.js，用 API 测试断言 approved 列表字段未受影响）。

---

### Task 1: 让位逻辑与检索放宽（memory 层）

**Files:**
- Modify: `lib/memory.js:887-920`（`setFactStatus`）、`lib/memory.js:1247-1272`（`searchFacts`）
- Test: `tests/memory.mjs`（追加第 15 组，放在现有 13b 之后、14 组习惯测试之前或文件末尾均可，只要编号连续）

**Interfaces:**
- Consumes: `stageFact(input)` 产候选（带 `mergeSuggestion` / `conflictWith` 由调用方写入 fact 对象）；`mutateFacts(fn)` 同事务读写 facts；`readFacts()` / `listFacts(status)` 读。
- Produces: `setFactStatus(id,'approved',meta)` 在 `from === 'candidate'` 且有有效 `mergeSuggestion` 时，连带把目标置 `retired` 并写 `supersededBy`；返回 `{ok, fact}` 不变。`searchFacts(query,options)` 对 `retired` 事实也参与评分。

- [ ] **Step 1: 写失败测试（tests/memory.mjs 追加第 15 组）**

在文件末尾（现有 console.log 之后、`process.exit` 之前，若没有则文件末尾）追加：

```js
/* ---------- 15. 采纳重复候选：旧值让位、可恢复；冲突并存 ---------- */
const oldFact = memory.stageFact({ text: '旧说法：先给结论。', citation: { sessionId: 'session-aaaa', index: 1 } })
assert.equal(oldFact.ok, true)
const oldId = oldFact.fact.id
assert.equal(memory.setFactStatus(oldId, 'approved').ok, true)

// 重复候选：带 mergeSuggestion 指向旧条目
const dup = memory.stageFact({ text: '新说法：先举例再下结论。', citation: { sessionId: 'session-aaaa', index: 2 } })
assert.equal(dup.ok, true)
const dupId = dup.fact.id
// 直接把关系写到落库记录上（模拟采集阶段打标），再采纳
const withMerge = memory.readFacts().map((f) => f.id === dupId ? { ...f, mergeSuggestion: oldId } : f)
memory.writeFacts(withMerge)
assert.equal(memory.setFactStatus(dupId, 'approved').ok, true)
const oldAfter = memory.readFacts().find((f) => f.id === oldId)
assert.equal(oldAfter.status, 'retired', '重复候选采纳后旧值必须让位')
assert.equal(oldAfter.supersededBy, dupId, '旧值须记下被谁取代')
assert.ok(oldAfter.history.some((h) => h.via === 'superseded' && h.supersededBy === dupId), '旧值须留取代痕迹')
const dupAfter = memory.readFacts().find((f) => f.id === dupId)
assert.ok(dupAfter.history.some((h) => h.via === 'supersede-adopted' && h.superseded === oldId), '新值须留双向痕迹')
console.log('15a. 采纳重复候选 → 旧值 retired 且双向留痕')

// 恢复旧值：连带清掉 supersededBy / retiredAt，不连锁让位别人
assert.equal(memory.setFactStatus(oldId, 'approved').ok, true)
const revivedAgain = memory.readFacts().find((f) => f.id === oldId)
assert.equal('retiredAt' in revivedAgain, false)
assert.equal('supersededBy' in revivedAgain, false, '恢复后不该残留 replaced 标记')
assert.equal(memory.listFacts('approved').some((f) => f.id === dupId), true, '恢复旧值不影响新值')
console.log('15b. 恢复旧值清标记、不连锁')

// 冲突候选：只带 conflictWith，旧值并存
const confOld = memory.stageFact({ text: '冲突旧条：用 A 方案。', citation: { sessionId: 'session-aaaa', index: 1 } })
const confOldId = confOld.fact.id
memory.setFactStatus(confOldId, 'approved')
const conf = memory.stageFact({ text: '冲突新条：用 B 方案。', citation: { sessionId: 'session-aaaa', index: 2 } })
const confId = conf.fact.id
memory.writeFacts(memory.readFacts().map((f) => f.id === confId ? { ...f, conflictWith: confOldId } : f))
memory.setFactStatus(confId, 'approved')
assert.equal(memory.readFacts().find((f) => f.id === confOldId).status, 'approved', '冲突类不触发让位')
console.log('15c. 冲突候选采纳后两条并存')

// 目标已 retired：采纳指向它的重复候选，不重复让位、不追加取代痕迹
const deadOld = memory.stageFact({ text: '一个已退役的旧条 QQQ。', citation: { sessionId: 'session-aaaa', index: 1 } })
const deadOldId = deadOld.fact.id
memory.setFactStatus(deadOldId, 'retired')
const histBefore = memory.readFacts().find((f) => f.id === deadOldId).history.length
const deadNew = memory.stageFact({ text: '指向已退役旧条的新说法。', citation: { sessionId: 'session-aaaa', index: 2 } })
const deadNewId = deadNew.fact.id
memory.writeFacts(memory.readFacts().map((f) => f.id === deadNewId ? { ...f, mergeSuggestion: deadOldId } : f))
assert.equal(memory.setFactStatus(deadNewId, 'approved').ok, true)
assert.equal(memory.readFacts().find((f) => f.id === deadOldId).history.length, histBefore, '目标已退役时不重复写取代痕迹')
console.log('15c2. 目标已退役 → 跳过让位，不重复留痕')

// 检索放宽：retired 能被 memory_search 查到，candidate 仍排除
const retiredOnly = memory.stageFact({ text: '一个被退役的独有词 ZQX。', citation: { sessionId: 'session-aaaa', index: 1 } })
memory.setFactStatus(retiredOnly.fact.id, 'retired')
assert.equal(memory.searchFacts('ZQX').hits.some((f) => f.id === retiredOnly.fact.id), true, 'retired 应可检索')
const cand = memory.stageFact({ text: '一个候选的独有词 YYY。', citation: { sessionId: 'session-aaaa', index: 1 } })
assert.equal(memory.searchFacts('YYY').hits.some((f) => f.id === cand.fact.id), false, 'candidate 不应进检索')
console.log('15d. retired 可查、candidate 不进检索')
```

若 `writeFacts` 未导出，测试改用 `mutateFacts((facts)=>{...})` 的同事务写法实现同样的打标，断言不变。

- [ ] **Step 2: 确认失败**

Run: `node tests/memory.mjs`
Expected: FAIL，首条为「重复候选采纳后旧值必须让位」（旧值仍 approved）；后续 retired 检索断言也会 FAIL。

- [ ] **Step 3: 实现 `setFactStatus` 让位分支与 `searchFacts` 放宽**

`lib/memory.js` 的 `setFactStatus(id, status, meta = {})`：保持签名和返回不变，在现有 `mutateFacts` 回调内，读完 `from = fact.status` 之后，按以下确定值扩展：

- `wanted === 'approved'` 时继续 `delete fact.retiredAt`（现有逻辑），并追加 `delete fact.supersededBy`（恢复要干净）。
- 现有状态变更 history 追加照旧（先追加这条）。
- 若 `wanted === 'approved' && from === 'candidate'`，读 `fact.mergeSuggestion`（仅当为非空字符串）：
  - `target = facts.find(id === mergeSuggestion)`；仅当 `target && target.status === 'approved'` 时：置 `target.status='retired'`、`target.retiredAt=at.slice(0,10)`、`target.supersededBy=id`，并给 `target.history` 追加 `{ at, from:'approved', to:'retired', via:'superseded', supersededBy:id }`；
  - 给 `fact.history` 追加 `{ at, from:null, to:null, via:'supersede-adopted', superseded:targetId }`（在步骤 history 之后）；
  - 目标已是 retired/candidate、或找不到 → 什么都不做，不抛错。

`searchFacts(query, options)`：`readFacts().filter((fact) => fact.status === 'approved')` 改为只排除 `candidate`（即 `fact.status !== 'candidate'`，其余状态含 `retired` 都参与）；其余评分/排序/`limit` 不变。

- [ ] **Step 4: 确认通过**

Run: `node tests/memory.mjs`
Expected: PASS，新增 15a/15b/15c/15d 全部打印，原有 1–13b/14 不回归。

- [ ] **Step 5: 提交**

```bash
git add lib/memory.js tests/memory.mjs
git commit -m "feat: supersede replaced facts on duplicate adoption"
```

---

### Task 2: API 层端到端验证

**Files:**
- Test: `tests/api.mjs`（追加新 case，放在现有最后一组之后、最终 console.log 之前）
- 不修改产品代码（让位逻辑经 Task 1 的 `setFactStatus` 自动贯通所有采纳入口）。

**Interfaces:**
- Consumes: Task 1 的 `setFactStatus` 行为；`POST /api/selfnote/fact` 的 `{id,status:'approved'}` 采纳分支（`lib/index.js:3523-3527`）；`GET /api/selfnote/state` 的 `facts.approved` / `facts.retired`；`memory_search` 工具或 `searchFacts`（Task 1 放宽）。
- Produces: 端到端断言，证明「采纳重复候选 → 旧值退出 approved、进 retired 并带 supersededBy → 检索可查 → 恢复回到 approved」。

- [ ] **Step 1: 写失败集成测试**

沿用 `tests/api.mjs` 已有的 `call()` / `factsFile` / `writeFileSync(factsFile, rows.map(...))` 造数方式（见 :1225-1227），造两条事实：

```js
// 旧值 approved + 新候选带 mergeSuggestion 指向旧值
writeFileSync(factsFile, [
  { id: 'sup-old', text: '旧位置在老地址', status: 'approved', channel: 'rel', version: 1 },
  { id: 'sup-new', text: '新位置在新地址', status: 'candidate', channel: 'rel', version: 1, mergeSuggestion: 'sup-old' },
].map((r) => JSON.stringify(r)).join('\n') + '\n')
let res = await call('POST', '/api/selfnote/fact', { id: 'sup-new', status: 'approved' })
assert.equal(res.status, 200)
const st = (await call('GET', '/api/selfnote/state')).body
assert.ok(!st.facts.approved.some((f) => f.id === 'sup-old'), '旧值退出已采纳')
assert.ok(st.facts.retired.some((f) => f.id === 'sup-old' && f.supersededBy === 'sup-new'), '旧值进已退役且带取代标记')
assert.ok(st.facts.approved.some((f) => f.id === 'sup-new'), '新值在已采纳')
// 检索可查到退役值：用已注册的 memory_search 工具（同 tests/api.mjs:500-502 的用法）
const searchTool = toolHold.find((tool) => tool.name === 'memory_search')
const search = await searchTool.execute({ query: '老地址' })
assert.ok(JSON.stringify(search).includes('sup-old'), '退役值可被检索')
// 恢复
res = await call('POST', '/api/selfnote/fact', { id: 'sup-old', status: 'approved' })
assert.equal(res.status, 200)
const st2 = (await call('GET', '/api/selfnote/state')).body
assert.ok(st2.facts.approved.some((f) => f.id === 'sup-old'), '恢复后旧值回到已采纳')
assert.equal(st2.facts.approved.find((f) => f.id === 'sup-old').supersededBy, undefined, '恢复后无取代标记')
```

检索端点若实际路径/形状不同（用 `memory_search` 工具走 `/api/selfnote/tools/call` 或既有 helper），改用该文件已有的检索调用方式，断言「结果含 sup-old」不变。

- [ ] **Step 2: 确认失败**

Run: `node tests/api.mjs`
Expected: FAIL 于「旧值退出已采纳」（旧代码采纳不触发让位）。

- [ ] **Step 3: 无需产品代码改动**

若上述测试全 PASS（Task 1 已让逻辑贯通），直接进入 Step 4。若某个断言暴露 Task 1 未覆盖的路径（例如某采纳入口没走 `setFactStatus`），在该入口最小接线后重跑；不得借机重构。

- [ ] **Step 4: 确认通过 + 全量**

Run: `node tests/api.mjs && npm test && node tests/acceptance-runtime.mjs`（或仓库既有的 `test:accept` 命令）
Expected: api 全项 PASS；`npm test` 全绿、fail markers 0；验收 12/12。

- [ ] **Step 5: 提交**

```bash
git add tests/api.mjs
git commit -m "test: verify supersede flow through public API"
```

---

## Final Gate

- 独立复审整条分支（git diff 自 spec 批准基线起）：Review Focus 五条逐条核；行尾保真（memory.js / memory.mjs / api.mjs 纯 LF，index.js / client-state.mjs 未碰仍纯 CRLF）；禁用词扫描 0；无夹带。
- 复审若发现 Critical/Important，按 TDD 修后重跑全量，再做一次 scoped re-review。
- 本地交付试用：不 push / 不 tag / 不发版，版本保持 0.16.2。
