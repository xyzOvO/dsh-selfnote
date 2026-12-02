# 记忆有效性·半自动 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在注入前对"这条记忆还作不作数"做确定性判断：结构冲突信号静默降权，本人第一手作废原话静默生成确认卡；真退役永远要人点头，不新增界面。

**Architecture:** 新建纯函数模块 `lib/validity.js`，只读现成数据（纠偏事件、facts、会话原文），不改采集热路径。`factsForInjection` 层乘降权系数并重排；`/state` 下发作废确认卡；侧栏"记忆确认页"复用现有卡位渲染，动作走 POST `/fact` 的新 `action` 分派。

**Tech Stack:** Node ESM，原生 assert 单测，JSONL/JSON 原子写（lib/atomic.js），React 风格 h() 无 JSX 客户端。

**Spec:** `docs/superpowers/specs/2026-11-26-memory-validity-design.md`（已批准，含 2026-11-26 四点裁定）

## Global Constraints

- 三条红线（spec §2）：不静默丢记忆（降权可 recall 捞回、退役要人确认）；只认本人第一手原话（复用 `provenanceOf` 三档，只有 `own` 够格）；不新建界面（复用侧栏 MemoryConfirmPage）。
- 四点裁定（spec §8.6）：B 档剔除 lastHit 与 version，只留 `conflictWith` / `similarTo`；卡生成但不提醒（无红点/弹窗/通知）；作废原话只当信号不落地成事实；"保留"只对当前这句生效，新作废原话重新弹卡。
- 精确值：降权系数 `0.7`/档、下限 `0.25`；候选 `3–5` 条 + "都不是，我自己选"兜底；undo 无时限；作废原话 ≤80 字（`corrections.js:34`）；纠偏池 ≤200 条（`:18`）。
- **换行符硬约束**：`lib/index.js` / `tests/client-state.mjs` 纯 CRLF（CRLF=3813 / 776，LF-only=0）；其余改动文件纯 LF。改 CRLF 文件必须走 node 字节级脚本（`b.toString('utf8').split('\r\n')` → 按行替换 → `Buffer.from(lines.join('\r\n'),'utf8')` 写回），禁止用 edit 工具直接写 CRLF 文件。
- 纠偏事件 `idx` 是事件 seq 不是物理行号（`lib/review.js:151`）；核出处用 `checkCitation({ sessionId, seq: event.idx, quote })`。
- 不额外调用 LLM；判据是确定性的信号词 + provenance + 词匹配 + 人工确认。
- commit / 文档不写任何来源指向性内容（OW 硬要求）。
- 只在本分支本地提交；**不 push / 不 tag / 不发版**。

## Review Focus

1. **非本人/外部文本不得触发弹卡** — assistant/delegated role 或 `provenanceOf` 判为 `pasted`/`quoted` 的作废句，绝不能生成 A 档卡；Task1 `buildValidityCards` 测试 pin。
2. **降权不得把条目踢出 recall** — 降权后 heat 必须 > 0 且下限 0.25，`recall` 仍可捞回；Task2 `factsForInjection` 集成测试 pin。
3. **缓存键必须随算法变化** — `injectionKey` 加版本串，改算法/降权规则后同文件不再命中旧文本（历史坑：键不含算法则改了不生效）；Task2 `tests/api.mjs` pin。
4. **"保留不是免死金牌"** — 同一句作废信号处理后不再弹，但新的一句作废话即使指向同一条 fact 也要重新弹；Task1 信号级去重测试 + Task2 端到端 pin。
5. **退役可 undo、保留不误删** — 点退役走 `setFactStatus(...,'retired')` 且 history 带 signal；undo **复用设置页「已退役」列表现有的「恢复」按钮**（`lib/client.js:2340-2344` 走 `setFact(id,'approved')` → 普通 `status:'approved'` 分支 → `setFactStatus` 自动清 `retiredAt`），无需新建 action；"保留/都不是"只记台账、绝不改 status；Task2 `tests/api.mjs` pin。

---

### Task 1: 有效性纯函数与数据层

**Files:**
- Create: `lib/validity.js`
- Modify: `lib/memory.js:887-918`（`setFactStatus` history 支持 `meta.signal`）+ 新增 `markSignalHandled`（放 `setFactStatus` 之后）
- Create: `tests/validity.mjs`
- Modify: `package.json`（test 脚本追加 `node tests/validity.mjs`）

**Interfaces:**
- Consumes: `eventId(session,idx,quote)` from `lib/corrections.js`；`provenanceOf({role,text})` from `lib/review.js`；`checkCitation({sessionId,seq,quote})` / `listFacts()` / `tokenize()` from `lib/memory.js`；`selfnoteRoot()` / `writeJsonAtomic` from `lib/store.js` / `lib/atomic.js`。
- Produces（后续任务依赖，签名固定）:
  - `STALE_FACTOR = 0.7`, `STALE_FLOOR = 0.25`
  - `signalKey(event) -> string`（= `eventId(event.session, event.idx, event.quote)`）
  - `validityWeight(fact) -> number`（`conflictWith` 非空 +1 档、`similarTo` 非空 +1 档；`max(STALE_FLOOR, STALE_FACTOR ** 档数)`，零档返回 1）
  - `findCandidates(quote, facts, limit = 5) -> [{id, text}]`（`tokenize(quote)` 去信号词后打分排序；纯函数不读盘）
  - `buildValidityCards({ events, facts, check, provenance, processedKeys }) -> [{ key, quote, at, source, candidates }]`（只留 `strength==='strong'` 且 `check({sessionId:event.session, seq:event.idx, quote:event.quote}).ok` 且 `provenance({role: checked.record.role, text: quote})==='own'` 且 key 不在 `processedKeys` 的事件；`source` = `sessionId + '#' + checked.record.index`；`candidates` 用 `findCandidates`；依赖全通过参数注入以便纯测）
  - `readProcessedKeys() -> Set<string>` / `appendProcessedKeys(keys)`（台账 `selfnoteRoot()/validity-processed.json`，`writeJsonAtomic`）
  - `markSignalHandled(id, signal, via)` in `lib/memory.js` → `{ok, fact}`（只往该 fact 的 `history` 追加 `{at, from:null, to:null, via, signal}`，**不改 status / version / updated / retiredAt**）
  - `VALIDITY_VERSION = '1'`（算法版本串，改判据/权重时 +1 让缓存失效）

- [ ] **Step 1: 写失败测试** `tests/validity.mjs`，断言：
  - `validityWeight({}) === 1`；`validityWeight({conflictWith:['x']}) === 0.7`；`validityWeight({conflictWith:['x'],similarTo:['y']}) === 0.49`；`validityWeight(...) >= 0.25`。
  - `findCandidates('别再提那个旧地址了', facts, 3)` 把含"地址"的 fact 排在无关 fact 前，且返回条数 ≤3、去重。
  - `buildValidityCards`：造 3 条事件（own+强信号+核回成功 / pasted / own 但 key 在 processedKeys），断言只第 1 条出卡，卡含 `{key,quote,at,source,candidates}`。
  - `signalKey` 同 `(session,idx,quote)` 两次结果相同。
  - `markSignalHandled`：fact status/version 不变、history 末尾多一条带 `signal` 的记录。

- [ ] **Step 2: 跑 `node tests/validity.mjs`，确认 FAIL**（模块/函数不存在）。

- [ ] **Step 3: 实现 `lib/validity.js` 的上述导出**，并在 `lib/memory.js` 的 `setFactStatus` history 行（`:911`）按 `meta.signal` 存在时附 `signal`，追加 `markSignalHandled`。

- [ ] **Step 4: 跑 `node tests/validity.mjs`，确认全绿**。

- [ ] **Step 5: 全量** `npm test`（exit 0、失败标记 0）与 `npm run test:accept`（12/12）。

- [ ] **Step 6: 换行终检**（`lib/validity.js` / `tests/validity.mjs` 纯 LF；`lib/memory.js` 纯 LF 未被冲成 CRLF），commit：`feat: add memory validity signals and handling primitives`。

---

### Task 2: 服务端注入降权、状态下发与动作分派

**Files:**
- Modify: `lib/index.js:2382-2388`（`factsForInjection` 降权重排）、`:910-930`（`injectionKey` 版本串）、`:2289-2355`（`stateOfInner` 加 `validity` 字段）、`:3472-3489`（POST `/fact` 动作分派）
- Modify: `tests/api.mjs`（集成测试）

**Interfaces:**
- Consumes: Task1 全部导出；`rankByHeat` / `setFactStatus` / `listFacts` / `searchFacts` from `lib/memory.js`；`readEvents` from `lib/corrections.js`。
- Produces:
  - `state.validity = { cards: [...] }`（卡结构同 Task1 `buildValidityCards` 输出，纯只读字段）
  - POST `/fact` 扩展 `action`：
    - `{ action:'validity-retire', id, signal }` → `setFactStatus(id,'retired',{ via:'validity', from:'approved', signal })`
    - `{ action:'validity-keep', id, signal }` → `markSignalHandled(id, signal, 'validity-kept')`（标记记进被关联 fact 的 history，spec §8.4），不改 status
    - `{ action:'validity-any', signal }` → `appendProcessedKeys([signal])`（"都不是，我自己选"，无关联 fact 走极小台账）
  - **undo 不新建 action**：复用现有 `POST /fact { status:'approved' }` 分支（`lib/client.js:2340-2344` 的「恢复」按钮已走此路），`setFactStatus` 自动清 `retiredAt`。确认页的卡退役后消失，用户想恢复去设置页「已退役」列表点「恢复」（现有说明文案已写明）。

- [ ] **Step 1: 写失败测试** `tests/api.mjs`，断言：
  - 造一条 own+强信号作废原话 + 一条带 `conflictWith` 的 approved fact：`GET /state` 的 `state.validity.cards` 含该卡；`assembleInjection` 里带 `conflictWith` 的 fact heat 被乘 0.7（对比无信号时的排序/heat）。
  - `POST /fact {action:'validity-retire', id, signal}` 后：该 fact `status==='retired'`、history 末条 `via==='validity'` 且 `signal` 正确；注入不再含它；`searchFacts` 仍能捞到（recall 可捞）。
  - undo：现有「已退役」列表的「恢复」按钮（`setFact(id,'approved')`）已能改回 approved 并自动清 `retiredAt`，本批不改它；测试断言这条既有路径对 validity 退役的条目同样有效。
  - `POST /fact {action:'validity-keep', id, signal}` 后：该 fact history 末条 `via==='validity-kept'` 且带 `signal`、status 不变；同一 signal 不再出现在 `state.validity.cards`，但**新 signal**（新 quote）仍出卡。`validity-any` 只写台账、不碰任何 fact。
  - `injectionKey`：算法版本串变化时缓存失效（同一份文件、改 `VALIDITY_VERSION` 常量后重算，断言注入文本按新规则变化）。

- [ ] **Step 2: 跑 `node tests/api.mjs`，确认 FAIL**。

- [ ] **Step 3: 实现**（`lib/index.js` **byte-level CRLF 脚本**，勿用 edit）：
  - `factsForInjection(cfg)`：`rankByHeat(pool).map(({fact,heat})=>({... , heat: heat * validityWeight(fact)}))` 后**必须再按 heat 降序 sort**（只乘不排 = 无效降权，这是本步关键点）；零档 `validityWeight` 返回 1 不改变原顺序。
  - `injectionKey` 末尾追加 `+'|vld' + VALIDITY_VERSION`（常量放 `lib/validity.js` 导出，初值 `'1'`）。
  - `stateOfInner`：`validity: { cards: buildValidityCards({ events: readEvents(), facts: factsNow, check: checkCitation, provenance: provenanceOf, processedKeys: new Set([...readProcessedKeys(), ...processedFromHistory(factsNow)]) }) }`；`processedFromHistory(facts)` 扫所有 fact 的 `history` 中 `via` 以 `validity` 开头且带 `signal` 的条目，收集 signal。
  - POST `/fact`：在现有 `text`/`status` 分支前加 `action` 分派（四动作如上），每分支 `return sendJson(res, 200, stateOf(inline))`；非法 action 走 400。

- [ ] **Step 4: 跑 `node tests/api.mjs`，确认全绿**。

- [ ] **Step 5: 全量** `npm test`（exit 0、失败标记 0）、`npm run test:accept`（12/12）。

- [ ] **Step 6: 换行终检**（`lib/index.js` CRLF=3813/LF-only=0 不漂、`tests/api.mjs` 纯 LF），commit：`feat: apply validity weighting and serve retirement cards`。

---

### Task 3: 侧栏确认页渲染作废卡与动作

**Files:**
- Modify: `lib/client.js:3030-3104`（`MemoryConfirmPage` 渲染）、`:3037-3046`（`decide` 旁加 `validityAction`）、CSS 区（复用 `.sn-confirm-*` / `.sn-skipped-*`）
- Modify: `tests/client.mjs`（UI 断言）

**Interfaces:**
- Consumes: `state.validity.cards`（Task2）；POST `/fact` 的 `action` 协议（Task2）。
- Produces: 侧栏"记忆确认页"在现有"记住/不记"卡之外，多渲染"疑似作废"卡；**不新增任何 useState**（数据来自 `/state`，刷新走 `setState(data)`）；无红点/弹窗/通知。

- [ ] **Step 1: 写失败测试** `tests/client.mjs`，断言：
  - 传入含 `validity.cards` 的 state，渲染树出现每张卡：`quote` 原话 + 每个候选的 text + "都不是，我自己选" 兜底文案。
  - 点某候选的"退役"按钮 → `fetch` 到 `/fact` 且 body 含 `{action:'validity-retire', id, signal}`。
  - 点同一候选的"保留" → body 含 `{action:'validity-keep', id, signal}`；点卡上"都不是，我自己选" → `{action:'validity-any', signal}`。
  - 空 `validity.cards` 时不渲染作废卡区（不打扰）。
  - 渲染树中**没有**红点/aria-live alert/通知类节点（卡静默）。

- [ ] **Step 2: 跑 `node tests/client.mjs`，确认 FAIL**。

- [ ] **Step 3: 实现**：`MemoryConfirmPage` 在候选区后追加作废卡区（复用 `.sn-confirm-*` 样式）；每张卡列一句话原话 + 候选（每条带"退役"与"保留"两个按钮，分别调 `validityAction('validity-retire'/'validity-keep', id, card.key)`）+ 卡级"都不是，我自己选"（`validity-any`，纯文案提示去设置页挑，不自动跳）。`validityAction(action, id, signal)` 复用 `apiPost('/fact', {...})` → `setState(data)` → `setNotice(...)`。不新增 hook、不调 `selectPanel`。

- [ ] **Step 4: 跑 `node tests/client.mjs`，确认全绿**。

- [ ] **Step 5: 全量** `npm test`、`npm run test:accept`。

- [ ] **Step 6: 换行终检**（`lib/client.js` / `tests/client.mjs` 纯 LF），commit：`feat: render validity confirmation cards in sidebar`。

---

## 待 OW 拍板的一处收窄（偏离 spec §5）

spec §5 原文写"对带 B 档信号、**或有 A 档卡还没处理的条目**，把 heat 乘衰减系数"。本计划**只对 B 档降权**（`conflictWith` / `similarTo` 这类挂在 fact 上、确定存在的结构信号），**A 档卡不降权、只生成卡**。理由：A 档卡的候选是作废原话的**模糊匹配** 3–5 条（spec §4 明说"不假装能精确命中""判断权留给人"），候选里可能只有一条真是废弃对象；给全部候选降权等于系统在人确认前就替人判了，踩了"只认本人第一手原话 + 判断权留给人"的红线。真要处理 A 档指向的条目，走人点"退役"那条路。

- 若 OW 坚持 A 档未处理也降权：只需把 `buildValidityCards` 产出的候选 id 集合传入 `factsForInjection` 一并乘系数，改动局限在 Task2，不影响其它任务。
- 本计划默认按"收窄"执行（A 档只出卡、不降权），请 OW 审阅时确认或推翻。

---

## Execution Handoff

（写完并 self-review 后填：呈 OW 审阅计划 + 选执行方式）
