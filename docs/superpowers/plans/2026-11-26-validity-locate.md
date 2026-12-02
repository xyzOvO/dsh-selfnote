# 作废定位（眼前选）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把有效性卡的候选来源从"作废句字面撞记忆正文"改成"本轮真实注入进上下文的已采纳事实"，让人在侧栏就地点退役；普通用户日常只用侧栏，详细配置留设置栏。

**Architecture:** 三处小改：①注入记账 `noteInjection` 把本轮 `factIds` 落进 `state.json`（不进注入缓存键）；②有效性卡 `buildValidityCards` 的候选改为从这批"眼前事实"里选，字面匹配逻辑下线；③强信号词表补三个日常作废词，让"不算数了"能触发。判断权始终在人，退役只改状态、数据仍可查可恢复。

**Tech Stack:** Node.js ESM、原生 fs、JSONL/JSON atomic write、现有测试替身（无新依赖）。

**Spec:** `docs/superpowers/specs/2026-11-26-validity-locate-design.md`（已批准，推荐口径：眼前=本轮注入事实；补三词进强信号表）。

## Global Constraints

- 版本保持当前（不升版本），不 push / 不 tag / 不发版；这是本地提交。
- commit 信息与文档不写任何来源指向性内容。
- **行尾硬约束**：`lib/index.js` 是纯 CRLF，含中文，必须 byte-level 按 UTF-8 行数组改（`b.toString('utf8').split('\r\n')` 逐行替换、`Buffer.from(lines.join('\r\n'),'utf8')` 写回），不可用 latin1、不可用普通 edit（会把 CRLF 冲成 LF）。`lib/validity.js`/`lib/corrections.js`/`tests/*.mjs` 是纯 LF，正常编辑即可。改完用 node Buffer 数行尾核对：`lib/index.js` CRLF 保持、LF-only=0；其余文件 CRLF=0。
- `state.json` 不参与 `injectionKey()`（index.js:1246 注释已确认），往里加字段不会让注入缓存失效。
- 注入热路径不许抛异常：所有新写盘沿用 `noteInjection` 的 try/catch 静默语义。
- TDD：每步先红后绿，单步 commit，最后派独立复审。

## Review Focus

1. **作废句里没有任何原文词**（如"那条不算数了"）：候选仍应列出本轮注入的事实，不因字面零匹配而出空卡 —— Task1 的端到端用例 + Task2 的 pickCandidates 用例钉死。
2. **本轮没有注入过任何事实**：不生成有效性卡、不硬凑候选 —— Task2 的 validity 用例钉死（facts 为空 → candidates 为空）。
3. **退役/保留仍只作用于点中的那一条**：点一条不移除整张卡、"都不是"才整卡处理完 —— 保留既有 case64/case61 断言，Task2 不改这条链。
4. **旧值不静默丢**：退役只改 status，数据仍能被 `memory_search` 查到、能恢复 —— 保留 case60 的检索断言与恢复断言。
5. **注入缓存与行尾不受影响**：新增记账不进缓存键、不把 CRLF 文件冲成 LF —— Task1 验证步骤 + 全量步骤钉死。

---

### Task 1: 本轮注入事实 id 落盘

**Files:**
- Modify: `lib/index.js:1318-1342`（模块变量 + `composeInjection` 记 factIds）、`lib/index.js:1244-1258`（`noteInjection` 写字段）、`lib/index.js:2307,2347-2355`（`stateOfInner` 读字段并下发）
- Test: `tests/api.mjs`（注入后 `/state` 带本轮事实 id）

**Interfaces:**
- Consumes: `assembleInjection(cfg, options)` 返回对象含 `factIds: string[]`（`lib/index.js:1142`）；`readState()` / `writeState()`（`lib/memory.js:72,87`）。
- Produces: `state.json.injectedFactIds: string[]`（最近一次真实注入的事实 id，空数组表示本轮无注入）；`/state` 的 `validity.injectedFactIds: string[]`（供前端与测试读取）。Task2 消费这两个字段。

- [ ] **Step 1: 写失败测试**（tests/api.mjs 末尾，case66）

  造两条 approved 事实（`loc-a`：文本"甲地办公"、`loc-b`："乙地办公"），置 `cfg.enabled=true`、`profileEnabled=false`（避免画像吸收），调一次 `injectionDef.text()` 触发真实注入，再 `GET /api/selfnote/state`，断言 `state.validity.injectedFactIds` 是数组且包含这次注入的事实 id（至少 `loc-a`）。另起一个场景：把两条事实都退役到没有可注入的，再触发注入，断言 `injectedFactIds` 为 `[]`。

- [ ] **Step 2: 跑测试确认失败**

  Run: `node tests/api.mjs`
  Expected: FAIL —— `state.validity.injectedFactIds` 为 `undefined`，断言"是数组"不通过。

  > 注意（self-review）：`composeInjection` 命中缓存时直接 return（`lib/index.js:1334`），此时 `lastInjectedFactIds` 不更新，沿用上次真注入的值。Task1 case66 的"全部退役"场景里 facts 变化会让 `injectionKey` 的 factsFile stamp 变化 → 缓存 miss → 走到 `composeInjection` 重算并写入 `[]`，所以测试仍成立。实施时若发现缓存没 miss，需在测试里显式改 factsFile mtime 触发。

- [ ] **Step 3: 实现落盘**（lib/index.js，CRLF byte-level）

  ①在 `lastInjectedBySession` 定义处（`lib/index.js:1318` 附近）新增模块变量 `let lastInjectedFactIds = []`。
  ②在 `composeInjection` 里、`const built = assembleInjection(...)`（`lib/index.js:1336`）**之后无条件**加 `lastInjectedFactIds = [...built.factIds]`——不要放进 `if (sessionId !== '')` 分支（那个判断是给按会话记账用的，factIds 本身不按会话分；测试里没有 sessionId 时也必须更新）。命中缓存的早退分支（`lib/index.js:1334`）不更新，沿用上次真注入的值，与复用的缓存文本一致。
  ③`noteInjection`（`lib/index.js:1250`）：**去掉 `text===''` 的早退**（`lib/index.js:1251`）——本轮没注入任何事实时必须把 `injectedFactIds` 写成 `[]`，否则有效性卡会拿上一轮的旧事实（Task1 case66 的"全部退役→空数组"用例钉死这个）。改为：`text === ''` 时 `injectedFactIds: []`；非空时 `injectedFactIds: [...lastInjectedFactIds]`。`injectionCount` 的计数语义保持——空文本仍不 +1（这与注入计数口径一致，不混改），所以计数分支仍放在 `text!==''` 的条件里，但 `injectedFactIds` 字段无论空否都写。
  ④`stateOfInner`（`lib/index.js:2307` 已是 `const injectionStats = readState()`）在其后新增局部 `const injectedFactIds = Array.isArray(injectionStats.injectedFactIds) ? injectionStats.injectedFactIds.filter((id) => typeof id === 'string') : []`。把这个局部量既放进返回对象 `validity.injectedFactIds`（`lib/index.js:2347-2355` 的 validity 块），又供 Task2 过滤 `facts` 用（Task2 改同函数的 `buildValidityCards` 调用，直接用这个局部量，不要再读一遍 state）。

- [ ] **Step 4: 跑测试确认通过并核对行尾**

  Run: `node tests/api.mjs`
  Expected: PASS（含新增 case66）。再用 node Buffer 数 `lib/index.js`：CRLF > 0 且 LF-only=0。

- [ ] **Step 5: Commit**

```bash
git add lib/index.js tests/api.mjs
git commit -m "feat: persist injected fact ids for validity card locality"
```

---

### Task 2: 有效性卡候选改为眼前事实 + 补强信号词

**Files:**
- Modify: `lib/corrections.js:24`（强信号词表）、`lib/validity.js:38-99,101-120`（候选选择逻辑）、`tests/validity.mjs`（第2/3/7组）、`tests/api.mjs`（case59 setup + 端到端 case67）
- Test: `tests/validity.mjs`、`tests/api.mjs`

**Interfaces:**
- Consumes: Task1 的 `state.json.injectedFactIds` 与 `/state` 的 `validity.injectedFactIds`；`keptForSignal(fact, signal)`（`lib/validity.js:72` 现有私有函数）、`signalKey(event)`（`:26`）。
- Produces: `buildValidityCards({events, facts, check, provenance, processedKeys})` 的 `facts` 参数语义改为"本轮眼前事实"（调用方只传注入过的 approved 事实）；卡上 `candidates: {id,text}[]` 来自这批事实，与作废句字面无关。新增导出 `pickCandidates(facts, signal, limit=5)`；删除导出 `findCandidates` 及其字面打分函数。

- [ ] **Step 1: 写失败测试**（tests/validity.mjs + tests/corrections.mjs + tests/api.mjs）

  ①`tests/corrections.mjs`：`extractSignals({text:'这条不算数了', isReply:false})` 应返回一条 `strength:'strong'` 的命中（当前词表无此词 → 红）。
  ②`tests/validity.mjs` 第2组改用新导出 `pickCandidates(facts, signal, limit)`：断言——去重、限 5 条、带 `via:'validity-kept'` 且同 signal 的被剔除、换 signal 后重现；**关键断言**：`pickCandidates` 的签名不接收任何"作废句文本"（函数只吃 facts/signal/limit），证明候选不再依赖字面——旧的 `findCandidates(quote, facts)` 导入应在此组移除。
  ③`tests/validity.mjs` 第3组 `buildValidityCards` 的 `facts` 传"眼前事实"两条，断言 `cards[0].candidates` 等于这两条（id 集合），不再等于 `findCandidates(quote, ...)`。本轮无眼前事实（传 `[]`）时断言 `buildValidityCards(...)` 返回 `[]`——不是"出一张空卡"，是根本不出卡（spec §5 兜底）。
  ④`tests/api.mjs` case59/60：新语义下"候选=本轮注入的全部事实、与字面无关"，所以 setup 必须用 `writeState` 预置 `injectedFactIds: ['validity-b', 'validity-free-a', 'validity-free-b']` 指向本轮注入的事实，并**改写原 :1248/:1249 断言**——不再是"哪条字面匹配进候选、零分无关项不进"，而是"候选恰为注入的三条、没注入的第三条不进"（把 `validity-free-a` 的断言从"不在"改为"在"，另加一条构造一个未注入事实断言其不在）。case59 的降权重排断言（:1261-1266）依赖 `assembleInjection` 本身，不受候选来源改变影响，保留。
  ⑤`tests/api.mjs` case67 端到端：预置 injectedFactIds 指向两条事实 + 写一条作废强信号事件（quote 用"这条不算数了"，与事实正文零重合）→ `/state` 有效性卡候选恰为这两条、不含没注入的第三条 → 点 `validity-retire` 其中一条后，该条从 approved 消失、另一条仍在卡上、数据仍可被 `memory.searchFacts` 查到。这条同时钉死 Review Focus 1/2/3/4。

- [ ] **Step 2: 跑测试确认失败**

  Run: `node tests/corrections.mjs && node tests/validity.mjs && node tests/api.mjs`
  Expected: 三处分别红在"不算数"未识别、`pickCandidates is not a function`、候选不等于眼前事实。

- [ ] **Step 3: 实现**

  ①`lib/corrections.js:24`：`STRONG_SIGNALS` 末尾加 `'不算数', '作废', '失效'`（只加这三词，不动弱信号表与采集逻辑）。
  ②`lib/validity.js`：删除 `stripSignals`/`scoringTerms`/`scoreFact`/`findCandidates`（:38-70,77-99）；新增导出 `pickCandidates(facts, signal, limit=5)`——按 id 去重、跳过 `keptForSignal(fact, signal)`、取前 limit、返回 `{id, text}`，不接收 quote、不做任何字面打分。`buildValidityCards`（:101-120）在循环开头加 `if (!Array.isArray(facts) || facts.length === 0) break`（本轮无眼前事实 → 根本不出卡，spec §5 兜底），`candidates` 改为 `pickCandidates(facts, key, 5)`，`quote`/`source` 字段保持原样展示。保留 `signalKey`/`validityWeight`/台账函数不动。
  ③`lib/index.js:2350`：把传给 `buildValidityCards` 的 `facts` 从 `factsNow.filter(f=>f.status==='approved')` 改为"id 在 `injectedFactIds` 中且 status==='approved'"的子集（用 Task1 已读出的 `injectedFactIds`），即眼前事实。CRLF byte-level 改。

- [ ] **Step 4: 跑测试确认通过并核对行尾**

  Run: `node tests/corrections.mjs && node tests/validity.mjs && node tests/api.mjs`
  Expected: 三个文件全绿。再数行尾：`lib/index.js` CRLF 保持 / LF-only=0；`lib/validity.js`、`lib/corrections.js`、`tests/*.mjs` CRLF=0。

- [ ] **Step 5: Commit**

```bash
git add lib/corrections.js lib/validity.js lib/index.js tests/corrections.mjs tests/validity.mjs tests/api.mjs
git commit -m "feat: select validity candidates from injected facts, not wording"
```

---

### Task 3: 全量验证与独立复审

**Files:** 无产品代码改动；账本 `/.superpowers/sdd/2026-11-26-validity-locate/progress.md`（新建，手工写，helper 脚本历史坏）。

- [ ] **Step 1: 全量测试**

  Run: `npm test`（记录 exit code 与失败标记数）；`npm run test:accept`（12/12）。
  Expected: `npm test` exit=0、失败标记 0；accept 12/12。

- [ ] **Step 2: 行尾与 diff 核对**

  用 node Buffer 数行尾（同上）；`git diff --check` 干净；`git status` 确认只有预期文件与既有未跟踪 docs。

- [ ] **Step 3: 派独立只读复审**

  派一个只读子代理复审整个分支（BASE..HEAD），检查：候选确实来自眼前事实而非字面 / 无注入不出卡 / 保留与粒度逻辑未被破坏 / 旧值仍可查可恢复 / 强信号词只加三词无夹带 / CRLF 保真 / 测试非自证。Critical/Important 按 TDD 修，Minor 视情况。

- [ ] **Step 4: 交付 handoff（本地，不推送）**

  人话总结改了什么、怎么试（重启 → 说一条作废句 → 侧栏有效性卡列出本轮注入的那几条 → 点退役；确认旧条不进注入但能搜到）；明确未 push / 未 tag / 未发版。
