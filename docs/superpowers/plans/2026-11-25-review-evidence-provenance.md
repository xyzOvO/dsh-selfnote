# 复盘证据来源分级 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `selfnote_review propose` 只把"本人原话"证据计入候选门槛，转述与粘贴文本留在报告里但不算数，修掉 collect 有证据、propose 零候选的短板。

**Architecture:** 在复盘冷路径加一个纯函数 `provenanceOf({role,text})` 分三档（own/quoted/pasted），collect 用它给证据包打标，propose 用同一函数独立核回后只认 own 计数；采集热路径 `corrections.js` 与证据池结构不动。

**Tech Stack:** Node.js ESM、`node:assert`、零运行时依赖；文件读写沿用 `lib/review.js` 现有的 `writeAtomic`/`writeJsonAtomic`。

**Spec:** `docs/superpowers/specs/2026-11-25-review-evidence-provenance-design.md`

## Global Constraints

- 主改 `lib/review.js`（纯 LF，CRLF=0）；`tests/review.mjs`（纯 LF）。如需同步工具描述文字，`lib/index.js` 是纯 CRLF（CRLF=3813/LF=0），必须走 byte-level（`b.toString('utf8').split('\r\n')` 按行替换、`Buffer.from(lines.join('\r\n'),'utf8')` 写回），不得用 edit 工具写它。
- 不改 `lib/corrections.js`、`lib/memory.js`、注入装配与缓存键、候选采纳/退役流程、证据池 `corrections.jsonl` 结构与 retention。
- 三档固定字符串：`own` / `quoted` / `pasted`。
- commit message、代码注释、测试名只用"证据来源分级 / provenance / 本人原话"，不出现任何外部来源或视频措辞。
- TDD：每步先红后绿，每 Task 单 commit；本地全绿 + 独立复审后交付；不 push / tag / Release / npm publish。
- 老证据无 `provenance` 字段一律按 `own` 处理（向后兼容）。

## Review Focus

- `checkCitation` 失败时只返回 `{ok,error}`，未判 ok 读 `record.role` 会崩 —— Task 1 Step 1 加坏引文用例，断言进 rejected 且不抛。
- `checkCitation` 不传 quote 时只核到消息、不核这句话在不在原文 —— Task 1 Step 1 加"引文与正文对不上"用例，断言被拒。
- `record.role === 'delegated'`（子代理任务书）必须判 `quoted`，不能算 own —— Task 1 Step 1 加 delegated 用例。
- agent 外层塞 `provenance:'own'` 但原文 role 是 assistant —— 必须不采信，判 `quoted` —— Task 2 Step 1 加"外层标签不可信"用例。
- 一条 evidence 全非 own（只有 quoted/pasted）—— 必须单列原因"没有可核对的本人原话证据"，不与"样本量不足"混 —— Task 2 Step 1 加该用例。

---

### Task 1: 来源判据与证据包打标

**Files:**
- Modify: `lib/review.js:117-196`（`collectEvidence`）并新增顶层纯函数
- Test: `tests/review.mjs`（扩展现有替身）

**Interfaces:**
- Produces: `export function provenanceOf({ role, text }) -> 'own' | 'quoted' | 'pasted'`。`role` 取自 `checkCitation` 命中的 `record.role`；`text` 是抽出的引文句子。判据：`role !== 'user'` → `quoted`；`role === 'user'` 且 `text` 命中外部文本形态 → `pasted`；其余 → `own`。
- Produces: `collectEvidence` 输出的每条 evidence 新增 `provenance` 字段（值为上述三档）。

- [ ] **Step 1: 写失败测试**

在 `tests/review.mjs` 加一组：直接断言 `provenanceOf({role:'user',text:'我说过要用中文'})==='own'`、`provenanceOf({role:'assistant',text:'...'})==='quoted'`、`provenanceOf({role:'delegated',text:'...'})==='quoted'`、`provenanceOf({role:'user',text:'[Important] 文件:12 — 问题'})==='pasted'`；再写一条 evidence 采集用例，断言 evidence 项带 `provenance` 字段。覆盖 Review Focus 前三条：坏引文进 rejected 不抛、引文与正文对不上被拒、delegated 判 quoted。

- [ ] **Step 2: 跑测试确认红灯**

Run: `node tests/review.mjs`
Expected: FAIL，`provenanceOf is not a function`（或等价的未导出报错）。

- [ ] **Step 3: 实现判据与打标**

在 `lib/review.js` 顶层加 `export function provenanceOf({ role, text } = {})`。外部文本形态按 spec §5.1 五种特征（级别标签、文件:行号、代码围栏、引用块、复审字样），用 `String(text)` 的 `includes`/正则命中，宁可少认。`collectEvidence` 已持有 `check.record`，在 push 的 evidence 项里加 `provenance: provenanceOf({ role: check.record?.role, text: quote })`；判 ok 之前不读 `record`。坏引文/对不上保持现有 rejected 路径，不改。

- [ ] **Step 4: 跑测试确认绿灯**

Run: `node tests/review.mjs`
Expected: PASS，全部断言通过。

- [ ] **Step 5: 提交**

```bash
git add lib/review.js tests/review.mjs
git commit -m "feat: classify review evidence by source and tag evidence packs"
```

---

### Task 2: propose 只认 own 计数、门槛调整与报告分布

**Files:**
- Modify: `lib/review.js:210-299`（`rejectReasonFor` / `proposeCandidates`）
- Modify: `lib/index.js:195,197`（工具说明文字，byte-level 保 CRLF）
- Test: `tests/review.mjs`（扩展）

**Interfaces:**
- Consumes: `provenanceOf({role,text})` 与 collect 的 evidence `provenance` 字段（Task 1）。
- Produces: `proposeCandidates` 的 `saved` / `rejected` 条目及 `report-*.json` 各带 `provenance` 分布；门槛改为 behavior/permission 需 own ≥2 且会话 ≥2 且带边界，procedure 需 own ≥1（verified 不再豁免来源）。

- [ ] **Step 1: 写失败测试**

在 `tests/review.mjs` 加：①外层塞 `provenance:'own'` 但 record.role 是 assistant 的候选应被拒（Review Focus 四）；②一条 candidate 的 evidence 全是 quoted/pasted 时应以"没有可核对的本人原话证据"被拒（Review Focus 五）；③own 2 条、2 会话、带 boundary 的 behavior 候选应 saved（原 ≥3 门槛会拒）；④procedure + verified=true 但只有 1 条 quoted 应被拒；⑤propose 报告与 saved/rejected 带 provenance 分布。覆盖 spec §5.3 全部规则。

- [ ] **Step 2: 跑测试确认红灯**

Run: `node tests/review.mjs`
Expected: FAIL，新门槛/新拒绝原因/分布字段断言不通过。

- [ ] **Step 3: 实现计数与门槛**

`proposeCandidates` 对每条 evidence 自己调 `checkCitation({ sessionId: row.sessionId, index: row.index, quote: row.quote })`（`row` 是 `uniqueEvidence` 的产出，只有 `sessionId`/`index`/`quote` 三字段；用 `index` 即 collect 报告里的物理行号，不是 corrections 的 seq；必须传 quote 以核正文，沿用 Task 1 的陷阱约束），判 ok 后用 `provenanceOf({ role: check.record.role, text: row.quote })` 独立算档，不采信 item 外层 provenance。统计 `ownRows = unique.filter(e => e.provenance === 'own')`，用 ownRows 算样本数与会话数喂给 `rejectReasonFor`；`rejectReasonFor` 的 behavior/permission 门槛由 3 改 2，procedure 分支在 ownRows 为 0 时直接拒（verified 不再豁免来源），boundary 仍读外层标记不强制核回。saved/rejected 与报告各加 `provenance` 分布（对象 `{own:n,quoted:n,pasted:n}`，三处同构）。老 evidence 无 provenance 字段按 own。

- [ ] **Step 4: 同步工具说明文字（byte-level）**

用 node 脚本按 CRLF 逐行替换 `lib/index.js:195,197`：把"behavior/permission 孤例打回；procedure 单次样本必须有 verified"改为反映新门槛的话（只认本人原话、行为/权限需 2 条 2 会话带边界、procedure 需 1 条本人原话）。写回后确认 CRLF=3813/LF=0 不变。

- [ ] **Step 5: 跑测试确认绿灯**

```bash
node tests/review.mjs && npm test && npm run test:accept
```
Expected: 全绿，失败标记 0，accept 12/12。

- [ ] **Step 6: 换行符终检**

确认 `lib/review.js`、`lib/index.js` 以外改动文件均纯 LF；`lib/index.js` CRLF=3813/LF=0；`tests/review.mjs` 纯 LF。

- [ ] **Step 7: 提交**

```bash
git add lib/review.js lib/index.js tests/review.mjs
git commit -m "fix: review proposal counts only first-hand evidence"
```

---

### Task 3: 独立复审与交付（不改产品代码，除非复审发现 Critical/Important）

**Files:** 无（复审只读；若发现 Critical/Important 回到对应 Task 按 TDD 修）

- [ ] **Step 1: 派独立复审**

派只读 reviewer 审 `HEAD~2..HEAD` 合并 diff，重点：三档判据是否可能被外层标签绕过、checkCitation 失败路径、CRLF 保真、测试是否非自证、旧 `≥3` 断言是否同步、报告分布三处一致、有无夹带。

- [ ] **Step 2: 处理 Critical/Important**

按 `receiving-code-review`：验证后采纳，含糊或站不住脚的有依据反驳；需要修的回对应 Task 走 TDD，追加 commit。

- [ ] **Step 3: 全量终验与 handoff**

`npm test` + `test:accept` 全绿、换行终检、git log 与 status 干净（除刻意未跟踪的 5 个 docs）。向 OW 交付：本地验收通过，未 push/tag/Release/npm，另行授权才发版。
