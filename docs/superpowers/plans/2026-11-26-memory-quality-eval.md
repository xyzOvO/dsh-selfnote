# 记忆质量评测集 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建一套固定题集 + 离线测试，量召回率与退役残余率，接进 `npm test`，用来防记忆行为回归。

**Architecture:** 纯测试增量，不碰产品代码。题集写成合成数据 fixture；召回率走 `memory.searchFacts()` 纯函数 + 临时沙盘；退役残余率起一套本地注入管线夹具、断言带标记的退役记忆不进注入文本；最后接线 `package.json`。

**Tech Stack:** Node 内置 `node:test` 风格（项目惯例是纯 `assert` + `console.log` + `process.exit(0)`，照抄）、`node:assert/strict`、临时目录 + `process.env.DSH_*` 沙盘。

**Spec:** `docs/superpowers/specs/2026-11-26-memory-quality-eval-design.md`

## Global Constraints

- 版本保持 0.16.2，**不 push / 不 tag / 不发版**。
- commit 与文档**不写任何来源痕迹**，只写通用做法。
- 不读、不写 OW 真实 `~/.dsh/memory` 或 `~/.dsh/selfnote`；全部在 `mkdtempSync` 沙盘里。
- 题集是**人工合成数据**，不抄真实记忆原文、不自动从 `corrections.jsonl` 转换。
- 行尾：新建文件与 `package.json` 一律纯 LF（CRLF=0）；不得改动 `lib/index.js`（CRLF=3863）与 `tests/client-state.mjs`（CRLF=776）。
- 不改任何 `lib/*.js` 产品代码；`tests/fixtures/injection-fixture.mjs`、`tests/skipped.mjs` 不动（字节基线）。

## Review Focus

- 负例误召：查询词与所有事实正文无共享词元时，`searchFacts` 必须返回 0 条——由 Task 1 负例断言锁定。
- 退役记忆进注入：退役一条带独特标记的事实后，注入文本必须不再含该标记——由 Task 2 退役前后对比锁定。
- 测试夹具区分力：退役前必须先断言标记**可见**，否则"退役后不可见"永远为真、测试无意义——由 Task 2 前置断言锁定。
- 自证循环：答案（expect）由人工写死在题集，`searchFacts` 输出不参与标答案——由 Task 1 题集结构锁定。
- 回归接线：新增测试必须真的进 `npm test`，否则防回归落空——由 Task 3 接线 + 全量验证锁定。

---

### Task 1: 题集 fixture + 召回率指标

**Files:**
- Create: `tests/fixtures/memory-quality-cases.mjs`
- Create: `tests/memory-quality.mjs`（本 Task 先写召回率部分，Task 2 追加退役残余率）

**Interfaces:**
- Produces: `tests/fixtures/memory-quality-cases.mjs` 导出 `qualityFacts`（数组，每条 `{id, text, status:'approved'}`）与 `qualityCases`（数组，每条 `{id, query, expect:[factId,...]}`）；`tests/memory-quality.mjs` 顶部有沙盘初始化样板供 Task 2 复用。

- [ ] **Step 1: 写题集 fixture**

`tests/fixtures/memory-quality-cases.mjs`（纯 LF，顶部注释说明"人工合成、参考真实纠正话题但不含原文、加题在此追加"）：
- `qualityFacts`：至少 10 条合成事实，`id` 用 `qf-1`…，`text` 用语义清晰的自造句（如"回答统一用中文"、"解释概念先举例再下结论"），每条 ≤60 字，彼此词元不重叠太多以免互相干扰。
- `qualityCases`：至少 8 个 case，其中至少 2 个负例（`expect: []`，query 与所有 `qualityFacts.text` 无共享词元，例如含生僻组合"蓝鲸烘焙许可证"）。正例的 `query` 必须与其 `expect` 事实正文有明确共享的 2–3 字中文词元（`searchFacts` 用中文 n-gram 匹配），且期望条数 1–2 条。
- 关键：正例/set 由人工判定，`expect` 不来自任何函数输出。

- [ ] **Step 2: 写召回率失败测试**

`tests/memory-quality.mjs`：
- 沙盘样板：`mkdtempSync` 建目录 → 设 `process.env.DSH_SELFNOTE_DIR` / `DSH_MEMORY_DIR` → 把 `qualityFacts` 写成 `facts.jsonl`（每行一个 JSON）→ `await import('../lib/memory.js')`。
- 遍历 `qualityCases`：`const got = memory.searchFacts(c.query, { limit: 5 }).hits.map((f) => f.id)`。
- 正例断言：`expect.every((id) => got.includes(id))`，错误信息带 case.id 与 got/expect。
- 负例断言：`assert.equal(got.length, 0, '负例不该召回任何记忆')`。
- 汇总：算 `命中条数 / expect 总条数`，断言 `>= 0.8`。
- 末尾：`console.log('召回率：' + 比例)`。

- [ ] **Step 3: 跑测试确认通过**

Run: `node tests/memory-quality.mjs`
Expected: 全绿；打印召回率比例。若某正例没召回，优先把 query 改成与事实正文有更明确共享词元——这是题集设计问题，不是产品 bug。

- [ ] **Step 4: 变异验证测试有效性**

临时把一条正例的 `expect` 改成不可能的 id，跑测试应转红；确认后改回。证明断言真的会失败、不是摆设。

- [ ] **Step 5: Commit**

```bash
git add tests/fixtures/memory-quality-cases.mjs tests/memory-quality.mjs
git commit -m "test: add recall metric with synthetic memory-quality cases"
```

---

### Task 2: 退役残余率指标（真实注入管线）

**Files:**
- Modify: `tests/memory-quality.mjs`（追加一节）

**Interfaces:**
- Consumes: Task 1 的沙盘样板与 `qualityFacts`；`lib/memory.js` 的 `writeFacts(facts)`。
- Produces: `tests/memory-quality.mjs` 内新增本地函数 `bootQualityFixture(facts)`，返回 `{ injectionText: () => string, cleanup: () => void }`；5 个来自 spec 的"注入前可见 → 退役后不可见"对比用例。

- [ ] **Step 1: 写本地注入管线夹具**

在 `tests/memory-quality.mjs` 内定义 `bootQualityFixture(facts)`：照抄 `tests/fixtures/injection-fixture.mjs:10-15,57-95` 的骨架——`EventEmitter` + 独立 `mkdtempSync` 三目录（selfnote/memory/sessions）+ 设三个 `process.env.DSH_*` + `config.json` 里 `personaEnabled:false, profileEnabled:false, enabled:true` + 写 `facts.jsonl` + `await import('../../lib/index.js')` 拿 `apply` + `ctx` 用 `systemPrompt.context(def){injectionDef=def}`、`tools.register`、`webServer.register`、`logger`、`on`、`agents` 桩 → `apply(ctx,{})` → 返回 `injectionText: () => injectionDef.text()`、`factsPath: () => join(memoryDir,'facts.jsonl')` 与 `cleanup()`。

- **单夹具约束（关键）**：整节退役残余率只建**一个** fixture、一条 `apply()`，三个哨兵事实放同一个 `facts.jsonl`。原因：`lib/memory.js` 在**调用时**按 `process.env.DSH_*` 解析路径，多建 fixture 会把 env 改到新目录、导致先前写的 facts 读不到；一个 fixture 全程 env 不变最稳。
- **环境顺序**：Task 1 的召回率断言全部跑完、确认不再调用 `memory.*` 之后，才建本节 fixture 并改 env；`lib/index.js` 的 `apply()` 内部 `initAuthToken()` 按当时的 env 落文件，必须在 env 设好之后调。
- `lib/index.js` 与 `lib/memory.js` 在同一进程只各导入一次（模块缓存），靠 env 在两次导入之间切换路径——不要用子进程，保持单一简单。

- [ ] **Step 2: 写退役残余率失败测试**

- 造三条带**不同独特标记**的 approved fact（`qf-res1/2/3`，正文各含 `退役哨兵ABC987` / `退役哨兵XYZ321` / `退役哨兵MNO654`），一次性写进同一个 `facts.jsonl`。
- `const fx = await bootQualityFixture(threeFacts)`；先断言三条标记在 `fx.injectionText()` 里**全部可见**（证明测试有区分力，且 facts 段 90 字容得下三条短标记）。
- **逐条退役，全量写回**：`writeFacts` 是覆盖整个文件，退役第 i 条时必须传**全部三条**、只把第 i 条的 `status` 改成 `'retired'`（其余两条保持 approved），否则另外两条会被抹掉、后续断言失真。
- 每退役一条后 `assert.ok(!fx.injectionText().includes(mark_i), '退役后不得再进注入')`，同时仍断言未退役的两条标记可见（确认只影响目标那条）。
- 残余率 = 退役后仍可见的标记数 / 3，断言为 0。
- 末尾 `console.log('退役残余率：' + 残余数/3)`。

- [ ] **Step 3: 跑测试确认通过**

Run: `node tests/memory-quality.mjs`
Expected: 全绿；打印召回率与退役残余率两行。若"退役前不可见"，缩短标记或确认 `profileEnabled:false` 使事实走 facts 段而非被画像吸收——夹具问题，不是产品 bug。

- [ ] **Step 4: 变异验证**

临时把测试里退役后的事实改回 `status:'approved'`（即不退役），跑测试应转红"退役后仍含标记"；改回。证明这条指标抓得住"退役记忆漏进注入"的回归。

- [ ] **Step 5: Commit**

```bash
git add tests/memory-quality.mjs
git commit -m "test: add retired-residual metric via real injection pipeline"
```

---

### Task 3: 接线 npm test + 全量验证

**Files:**
- Modify: `package.json:30`（`scripts.test` 末尾追加）

**Interfaces:**
- Consumes: Task 1/2 的 `tests/memory-quality.mjs`。

- [ ] **Step 1: 接线**

在 `package.json` 的 `scripts.test` 命令串末尾追加 `&& node tests/memory-quality.mjs`（纯 LF，只改这一行，不重排其他脚本）。

- [ ] **Step 2: 全量验证**

Run: `npm test` 与 `npm run test:accept`
Expected: `npm test` exit=0、失败标记 0；`test:accept` 12/12。

- [ ] **Step 3: 行尾与痕迹终检**

- 行尾：`tests/memory-quality.mjs` / `tests/fixtures/memory-quality-cases.mjs` / `package.json` 均 CRLF=0；`lib/index.js` CRLF=3863、`tests/client-state.mjs` CRLF=776 未变。
- 来源痕迹：`git log BASE..HEAD` 的提交信息里禁用词 0 命中。

- [ ] **Step 4: Commit**

```bash
git add package.json
git commit -m "test: wire memory-quality eval into npm test"
```
