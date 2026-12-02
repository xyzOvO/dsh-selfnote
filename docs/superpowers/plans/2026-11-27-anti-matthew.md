# 防马太效应（通用规则归位 + 结论段冷门兜底）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让新采集的通用行为规则自动进画像层常驻，并让结论段 90 字为最久没进注入的事实留出周期性露脸的份额，打破热度自增强的马太效应；存量事实一条不改，不动配额、不让 DSH 崩。

**Architecture:** 两半独立机制。（1）采集侧：新 fact 生成时按 `triggersOf` 的类目白名单生成标签，标签即画像分组 key，通用规则随画像常驻、不再挤结论段。（2）注入侧：新增 `packFactsFair`，照环境段 `packEnvFair` 的「热 3/4 + 冷 1/4 + 队首保底」给结论段排队列，返回形状与 `packFacts` 完全一致（kept 带 id），门牌收敛通过给 `factsSegment` 传打包函数复用。两半都不迁移存量数据。

**Tech Stack:** Node.js ESM，原生 `node:test`/assert，无新依赖。

**Spec:** `docs/superpowers/specs/2026-11-27-anti-matthew-design.md`（已批准 m06586）

## Global Constraints

- 版本保持 0.16.2（v0.16.3 已发布）；**不 push / 不 tag / 不发版**；commit 与文档不写任何来源痕迹。
- 行尾：`lib/index.js`、`tests/client-state.mjs` 为纯 CRLF，字节不得变 LF（改它们必须 byte-level：`buf.toString('utf8').split('\r\n')` 按行替换再 `Buffer.from(lines.join('\r\n'),'utf8')` 写回，含中文不能用 latin1）；其余 `lib/*.js`、新建 `tests/*.mjs`、`package.json` 为纯 LF。
- 不改 `BUDGET`、`profileMaxChars` 上限、命中数公式、`hitCount` 语义；不改环境段 `packEnv`/`packEnvFair` 本体；不改 skipReason 枚举；不新增 UI。
- 存量事实（含 approved 的 tags）、merge/conflict 分支的目标事实：一概不回写。只改新 fact 生成处。
- 注入装配若在热路径抛错会被 `buildInjection` 的 try/catch 吞掉、当「没有记忆」——虽不崩 DSH，但等于记忆失效，必须避免。

## Review Focus

- 空池 / `limit≤0` 的冷门预留：不抛错、不除零、等价于纯热度排序 —— 测试挂 Task2。
- `packFactsFair` 返回形状：`kept` 必须是带 id 的对象数组、`text` 用 `\n` join、逐条 `ids` 绑定；若退化成纯文本数组，`factIds`/placements/有效性卡/touchFacts 会静默变 undefined —— 形状断言挂 Task2。
- 新采集 vs 存量的边界：新规则句带类目标签、非规则句 `tags:[]`、存量 fact 与 approved 目标 tags 原样不动 —— 测试挂 Task1。
- 退役/候选不进预留池：`factsForInjection` 已滤 `status!=='approved'` 与 `channel==='env'`，冷门预留不得让退役残余回升 —— 断言挂 Task2。
- 缓存版本串：升级后同日同数据必须重算，否则旧缓存挡住新机制 —— `injectionKey`/`algorithmKeyForCache` 断言挂 Task2。

---

### Task 1: 采集侧自动打标签（新事实归位）

**Files:**
- Modify: `lib/capture.js`（在 `triggersOf` 之后加常量与纯函数）
- Modify: `lib/capture-run.js:73-88`（新 fact 字面量 tags 赋值）
- Test: `tests/capture-tags.mjs`（新建）

**Interfaces:**
- Consumes: `triggersOf(text)`（`lib/capture.js:64`）返回 `standing|prohibit|prefer|correct` 数组，顺序即 TRIGGERS 表顺序。
- Produces: `tagsForTriggers(triggers: string[]): string[]`（`lib/capture.js` 导出）——白名单映射到中文类目标签、去重、保持输入顺序；新 fact 的 `tags[0]` 即画像分组 key。

- [ ] **Step 1: 写失败测试 `tests/capture-tags.mjs`**
  断言纯函数：`tagsForTriggers(['standing'])` → `['长期约定']`；`['prohibit','prefer']` → `['禁止事项','偏好']`（tags[0]='禁止事项'）；`[]` → `[]`；`['standing','standing']` → `['长期约定']`（去重）；`['unknown']` → `[]`（未知类目过滤）。标签词表固定为 standing→长期约定 / prohibit→禁止事项 / prefer→偏好 / correct→纠正要求。
- [ ] **Step 2: 跑 `node tests/capture-tags.mjs`，确认 RED**（`tagsForTriggers is not a function`）
- [ ] **Step 3: 在 `lib/capture.js` 实现 `tagsForTriggers`**
  常量 `TRIGGER_TAGS` 对象做白名单映射；遍历入参、只取映射存在的、防重复、返回字符串数组。空/未知一律不产标签，不默认全打。
- [ ] **Step 4: 在 `lib/capture-run.js:73-88` 新 fact 字面量处接线**
  新建 fact 前取 `const triggers = triggersOf(text)`；字面量改为 `tags: tagsForTriggers(triggers), triggers,`。**merge 分支（:65-70）与 conflict 分支（:90-104）不动**——它们改的是已存在事实的 occurrences/evidence/similarTo/conflictWith，不回写 tags。
- [ ] **Step 5: 补集成断言到 `tests/capture-tags.mjs`**
  用 capture-run 造一条 Standing 规则句 → 新 fact.tags[0]='长期约定'；再造一条指向该 approved fact 的 merge 候选 → 断言目标 approved.tags 未被改写；造一条非规则句 → 断言不产新 fact（沿用现有 candidatesOf 守卫，不强行打标签）。
- [ ] **Step 6: 跑 `node tests/capture-tags.mjs` 转 GREEN；再跑 `node tests/capture.mjs`、`node tests/capture-p1b.mjs` 确认无回归**
- [ ] **Step 7: commit**
  `git add lib/capture.js lib/capture-run.js tests/capture-tags.mjs && git commit -m "feat: auto-tag new general rules for profile placement"`

---

### Task 2: 结论段冷门兜底 + 缓存版本串

**Files:**
- Modify: `lib/index.js`（CRLF byte-level）：`factsForInjection:2410-2418` 补 lastHit；新增 `packFactsFair`；`factsSegment:848-863` 加可选 packFn 参数；调用点 `:1073` 传 fair 版；`injectionKey:932` 与 `algorithmKeyForCache:941` 加 `|fpack1`
- Test: `tests/facts-fair.mjs`（新建）

**Interfaces:**
- Consumes: `lastHitOf(item)`（`lib/index.js:466`，已导出作用域内可用）、`packFacts(ranked,limit)`（:829，返回 `{text,kept(对象[]),skipped,used}`）、`rankByHeat`、`validityWeight`。
- Produces: `packFactsFair(items, limit): {text, kept: object[], skipped: string[], used: number, ids: string[]}`——形状与 `packFacts` 同构；`factsSegment(ranked, limit, packFn = packFacts)` 第三参可选，默认行为不变。

- [ ] **Step 1: 写失败测试 `tests/facts-fair.mjs`**
  夹具：3 条高热 facts（`hitCount` 高、`lastHit` 近期，正文长到几乎吃满 90 字）+ 2 条从没进过的冷 facts（短正文）。起真 `apply()`（`profileEnabled:false`，照 `tests/fair.mjs:30-47` 的 ctx 桩），取注入文本。断言：①冷门至少一条进入注入（这条同时覆盖 spec D8——被画像挤出/超长的规则靠冷门兜底露脸）；②热条目仍在注入；③`assembleInjection` 返回的 facts 段 `kept` 每项 `id` 为非空字符串、`segments` 里 facts.kept 与正文可回指；④退役一条冷事实后它不再进注入（残余=0）。再断言退化：`packFactsFair([], 90)` 与 `packFactsFair(items, 0)` 不抛错。最后断言缓存串：`algorithmKeyForCache()` 与 `injectionKey(cfg)` 都包含 `fpack1`（抓住"忘了加算法版本串导致旧缓存挡住新机制"）。
- [ ] **Step 2: 跑 `node tests/facts-fair.mjs`，确认 RED**（`packFactsFair`/冷门未进）
- [ ] **Step 3: byte-level 改 `lib/index.js`——补 lastHit**
  `factsForInjection` 的 map 里加 `lastHit: fact.lastHit ?? null`（照 `envForInjection:2428`）。CRLF 保真。
- [ ] **Step 4: byte-level 新增 `packFactsFair`**
  照 `packEnvFair:484-520` 的 reserve 算法（热装 `cap-reserve`、其余按 `lastHitOf` 升序排冷队、队首超 reserve 则抬到 `min(cap/2, floor)`、冷门余量还给热的），但：`kept` 存 item 对象、`text` 用 `\n` join、返回 `ids`；独立 reserve 常量（不复用 `ENV_RESERVE_RATIO`），钳在 `[0, floor(limit/2)]`；空池或 `limit≤0` 退化成 `packFacts` 的结果。CRLF 保真。
- [ ] **Step 5: byte-level 让门牌收敛支持 fair 版**
  `factsSegment(ranked, limit, packFn = packFacts)`：函数体内两处 `packFacts(...)` 改为 `packFn(...)`；三轮收敛上限、`pointer` 取最终 `current.skipped` 保持不变。调用点 `:1073` 改为 `factsSegment(ranked, BUDGET.facts, packFactsFair)`。CRLF 保真。
- [ ] **Step 6: byte-level 加缓存版本串**
  `injectionKey` 的 `algorithmKey` 末尾加 `|fpack1`（:932）；`algorithmKeyForCache` 返回值同步加（:941），两处保持一致。
- [ ] **Step 7: 跑 `node tests/facts-fair.mjs` 转 GREEN；核 `lib/index.js` CRLF 数不变、LF-only=0**
- [ ] **Step 8: commit**
  `git add lib/index.js tests/facts-fair.mjs && git commit -m "feat: reserve cold-share slots in facts injection"`

---

### Task 3: 修复转红断言 + 全量验证 + 复审

**Files:**
- 可能 Modify: `tests/heat.mjs:97-98/104`、`tests/skipped.mjs:23/30-31`、`tests/api.mjs`（有效性降权重排、injectedFactIds 相关断言）
- 不改产品代码（本任务只让测试跟上新语义）

**Interfaces:** 无新增；消费 Task1/Task2 的行为。

- [ ] **Step 1: 跑 `npm test`，收集所有转红断言**
- [ ] **Step 2: 逐条按新语义修正（只改测试，不改产品代码）**
  - `heat.mjs`：若原本断言「冷条目因预算不够让位」转红，改为「热条目仍在 + 冷条目拿到预留位仍进」；`hitCount` 断言保持「进注入才涨」不变。
  - `skipped.mjs`：若注入文本字节基线转红，更新基线到新文本；段序断言（结论段仍在画像/环境之后）保持不变。
  - `api.mjs`：有效性降权/injectedFactIds 断言若因冷门重排变化，按「进了注入的 id 集合」重新断言，不得放宽成恒真。
  每条修正都要说明「旧断言固化了旧行为」，保留断言强度。
- [ ] **Step 3: 全量验证**
  `npm test`（exit=0、失败标记 0）、`node tests/facts-fair.mjs`、`node tests/capture-tags.mjs`、`npm run test:accept`（12/12）。
- [ ] **Step 4: 行尾与痕迹终检**
  `lib/index.js` CRLF 数与基线一致、LF-only=0；`tests/client-state.mjs` 未变；新文件/改动文件纯 LF；`git diff --check`；来源痕迹扫描 0 命中；`git status` 确认未跟踪 docs 未进包。
- [ ] **Step 5: 派独立复审（整分支）**
  只读复审三件事：形状同构真被测到、存量/approved 未被回写、缓存串两处一致；无 Critical/Important 方可交付。有问题按 TDD 修。
- [ ] **Step 6: 交付本地试用，不 push/tag/发版**（版本仍 0.16.2；后续发版另立 0.16.4 并待 OW 点头）
