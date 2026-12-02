# 侧栏操作整合 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把三类日常记忆操作（没进注入就地改、改已记住正文、恢复已退役）搬进侧栏确认页的常驻折叠区，设置页只留配置项。

**Architecture:** 全部改动在浏览器侧 `lib/client.js` 的 `MemoryConfirmPage`——拆掉空态 early return 改为单一 return 让折叠区常驻；追加一个 `draft` useState 存编辑草稿；新增一个客户端复刻的 `previewOf`/`locateByPreview` 从 skipped 预览精确回指到真实事实；三个动作走现有 `POST /fact`，服务端零改动。

**Tech Stack:** JS（浏览器 bundle，React 替身测试）、node:assert 冒烟测试、Intl.Segmenter。

**Spec:** `docs/superpowers/specs/2026-11-27-sidebar-operations-design.md`（已批准 m07250）

## Global Constraints

- 版本保持 0.16.3，不 push / 不 tag / 不发版；发版升 0.16.4 待 OW 点头。
- commit 与文档不写任何来源痕迹（出处/口语/UP主/视频/借鉴来源）。
- 服务端零改动：`lib/index.js`（CRLF=3922）与 `tests/client-state.mjs`（CRLF=776）本次**不碰**。
- 行尾：`lib/client.js`、`tests/client.mjs`、`tests/ux-regressions.mjs` 均纯 LF，改动保持。
- 不静默改错条目：精确回指唯一命中才直改；多条列候选让人选；零命中提示去设置页。
- 判断权留给人：只提供按钮，不自动改/恢复/退役。
- 确认页 hook 序号：现有 2 个 useState（i=0 state / i=1 notice），`draft` 追加为 i=2，不动前两个。

## Review Focus

- 两条事实前 60 字素完全相同 → 折叠区 A 必须列出候选让人点，不能静默取第一条（Task 2 测多命中）。
- skipped 是旧格式（纯字符串、未经 previewOf）或 notes 段 core 固定文案 → 零命中必须提示「没找到对应的记忆，去设置页改」且不发请求（Task 2 测零命中）。
- 草稿输入框为空或只有空白 → 提交必须被拦（复用 saveFactText 的 trim 空校验），不发 `POST /fact`（Task 2 测空草稿）。
- 无候选、无作废卡时 → 折叠区仍常驻渲染，不能整页空（Task 1 测空态）。
- 恢复已退役条目 → 发 `status:'approved'`，服务端自动清 retiredAt，下一回合进注入；成功后 notice 文本正确（Task 2 测恢复）。

---

### Task 1: 确认页单一 return + 草稿 hook + 三折叠区骨架

**Files:**
- Modify: `lib/client.js:3025-3179`（MemoryConfirmPage 整体重构）
- Modify: `lib/client.js`（新增 .sn-ops-* CSS，追加到样式串）
- Test: `tests/client.mjs`

**Interfaces:**
- Consumes: `state.facts.approved[]`（`{id,text,...}`）、`state.facts.retired[]`、`state.injection.segments[].skippedDetail`（`{id,preview,reason}`）、`skippedItems` 收集逻辑（:2405-2424）。
- Produces: `draft` hook（i=2，形如 `{id,text}` 或 null）供 Task 2 的提交按钮读取；三个折叠区容器与按钮的 className 供 Task 2 测试定位。

- [ ] **Step 1: 写失败测试——折叠区常驻 + 默认收起**

在 `tests/client.mjs` 有效性卡测试之后追加一组。用 `renderConfirmFresh(...)` 渲染空态（它返回 `Confirm({})` 的树），断言：
```
const root = await renderConfirmFresh(
  { facts: { candidates: [], approved: [], retired: [] }, validity: { cards: [] }, injection: { segments: [] } }, '')
assert.ok(treeText(root).includes('没进注入的'), '空态也要有折叠区A')
assert.ok(treeText(root).includes('已记住的'), '空态也要有折叠区B')
assert.ok(treeText(root).includes('已退役的'), '空态也要有折叠区C')
const details = []
walkTree(root, function(n){ if (n.type === 'details') details.push(n) })
assert.ok(details.length >= 3, '三个折叠区都是原生 details')
assert.ok(details.every(function(d){ return !d.props || !d.props.open }), '折叠区默认收起')
assert.ok(!treeText(root).includes('左下角齿轮 → AI 记忆 → 记忆'), '旧空态指引已删')
```
运行 `node tests/client.mjs`，确认 EXIT=1 且失败信息含「空态也要有折叠区A」。

- [ ] **Step 2: 重构 MemoryConfirmPage 为单一 return**

改 `lib/client.js:3025-3179`：
- 在 `noticeTuple` 之后追加 `var draftTuple = useState(null)` / `var draft = draftTuple[0]` / `var setDraft = draftTuple[1]`（这是 i=2，不动 i=0/1）。
- 删掉 :3084-3096 的 early return（`if (candidates.length === 0 && validityCards.length === 0) return ...`），把空态那句 `h('div',{className:'sn-confirm-hint'},'想改已经记住的 → 左下角齿轮 → AI 记忆 → 记忆')` 从代码中移除。
- 主 return 里，在有效性卡之后追加三个 `h('details', ...)`：
  - A：`<details className="sn-ops sn-ops-skipped"><summary>没进注入的，点开改（N）</summary>...条目...</details>`
  - B：`<details className="sn-ops sn-ops-approved"><summary>已记住的，改文字（N）</summary>...条目...</details>`
  - C：`<details className="sn-ops sn-ops-retired"><summary>已退役的，恢复（N）</summary>...条目...</details>`
  - N 分别是可精确回指的 skipped 数、approved 数、retired 数（本 Task 先渲染标题+数量，条目内容 Task 2 填）。
  - 有效性卡底 :3174 `'自己选：左下角齿轮 → AI 记忆 → 记忆'` 改为 `'更多操作在下方'`。
- 注意：主 return 是 `h('div',{className:'sn-root sn-confirm'}, ...)`，三个 details 作为其 children 追加在有效性卡之后。

- [ ] **Step 3: 加折叠区 CSS**

在 `lib/client.js` 样式串（.sn-confirm-* 附近）追加 `.sn-ops{...}` / `.sn-ops > summary{cursor:pointer;...}` 等基础样式，值沿用现有主题 token + 深色兜底，不硬编码新色。

- [ ] **Step 4: 重跑测试转绿**

运行 `node tests/client.mjs`，确认 Step 1 的断言全过、原有 13 组不回归（注意 client.mjs:433-435 空态不含「这几条都不处理」仍成立）。

- [ ] **Step 5: Commit**

```bash
git add lib/client.js tests/client.mjs
git commit -m "feat: keep sidebar memory operations always reachable in collapsible sections"
```

---

### Task 2: 精确回指 + 三个动作接线

**Files:**
- Modify: `lib/client.js`（MemoryConfirmPage 内新增 `previewOf`/`locateByPreview`/`patchTextById`/`restoreFact`；填充三折叠区条目）
- Test: `tests/client.mjs`
- Modify: `tests/ux-regressions.mjs:27`（同步文案 pin）

**Interfaces:**
- Consumes: Task 1 的 `draft`/`setDraft`（i=2）、三折叠区容器。
- Produces: 三个 POST 动作（改正文 `{id,text}`、恢复 `{id,status:'approved'}`），供实机验证。

- [ ] **Step 1: 写失败测试——三个动作 + 消歧 + 空草稿**

在 `tests/client.mjs` 追加断言，用 `renderConfirmFresh` 注入构造 state：

```
// A 区唯一命中：skipped preview 精确等于某 approved 事实的 previewOf
stateA = { facts:{ candidates:[], approved:[{id:'f1',text:'中文正常说，不硬缩'}], retired:[] },
           validity:{cards:[]}, injection:{ segments:[{key:'facts',label:'结论',
             skippedDetail:[{id:'facts:xxx',preview:'中文正常说，不硬缩',reason:'budget'}]}] } }
```
- 点击 A 区「改这条」→ 展开输入框 → 用 input 的 onChange 写草稿（替身里调用 `input.props.onChange({target:{value:'中文照常说'}})` 或设计稿约定的取法）→ `rerender()` → 点提交 → 断言 `fetchCalls` 含 `{url:'/api/selfnote/fact', init.method:'POST'}` 且 body 含 `{id:'f1',text:'中文照常说'}`。
- A 区多命中：两条 approved 事实 text 前 60 字素相同，skipped preview 等于该前缀 → 断言渲染出「选一条」候选、且点击后**不**自动发 POST。
- A 区零命中：skippedDetail 是旧格式纯字符串 / 不匹配的 preview → 断言提示含「没找到对应的记忆」且无 POST。
- B 区：approved 有 f2 → 点「改文字」→ onChange 写空值 → 点提交 → 断言**无** POST（空草稿被拦）；再写非空值 → 提交 → 断言 POST body `{id:'f2',text:...}`。
- C 区：retired 有 f3 → 点「恢复」→ 断言 POST body `{id:'f3',status:'approved'}`。

运行 `node tests/client.mjs`，确认 EXIT=1（这些按钮/handler 尚未实现）。

- [ ] **Step 2: 实现精确定位纯函数**

在 `lib/client.js` MemoryConfirmPage 内（或工厂顶层）新增：
```
function previewOf(text, max)  // 复刻 lib/explain.js:40-45：Intl.Segmenter('und',{granularity:'grapheme'})，超长截 max 字素 + '…'，max 默认 60。不做 NFKC 归一（previewOf 本身不归一）。
function locateByPreview(preview, facts) // 返回 {id} | {candidates:[...]} | {id:-1}
```
`locateByPreview`：`facts.filter(f => previewOf(f.text) === preview)`；length===1 → `{id:hit[0].id}`；>1 → `{candidates:hit}`；0 → `{id:-1}`。

**回指前提（已核实，别怀疑）**：`seg.skipped` 存的是被挤掉的原文（`packFacts` 里 `skipped.push(text)`，lib/index.js:885），`describeSkipped` 对它做 `previewOf`（lib/index.js:1171-1178 + lib/explain.js:60-68），而 `state.facts.approved[].text` 是同一份原文——所以两边 `previewOf` 必然相等。previewOf 复刻必须逐字对齐 lib/explain.js:40-45（Intl.Segmenter grapheme、超长截 60 字素 + `…`、不归一）。

- [ ] **Step 3: 实现三个动作**

- `patchTextById(id, text)`：`var clean=String(text||'').trim(); if(clean===''){setNotice('内容不能为空。');return}`；`apiPost('/fact',{id:id,text:clean}).then(function(data){setState(data);setNotice('记忆正文改好了，下一回合生效。')}).catch(...'没改成：'+err)`。
- `restoreFact(id)`：`apiPost('/fact',{id:id,status:'approved'}).then(function(data){setState(data);setNotice('恢复了，下一回合进注入。')}).catch(...)`。
- A 区「改这条」：`locateByPreview(item.preview, approved)`——唯一命中记 `setDraft({id,text:hit.text})` 并展开该条目输入框；多命中渲染候选列表让人点（点某候选记 `setDraft({id,text:该候选.text})`）；零命中 `setNotice('没找到对应的记忆，去设置页改')` 且不发请求。
- B 区「改文字」：`setDraft({id:fact.id,text:fact.text})` 展开输入框；输入框 `onChange` 写 `setDraft({id:draft.id,text:e.target.value})`；提交按钮 `onClick: function(){ patchTextById(draft.id, draft.text) }`。
- 共用 draft 的展开判定：三区列表都按 `draft && draft.id === item.id` 决定是否在该条下渲染输入框（事实 id 全局唯一，A/B 区共用同一 draft 不会串；点开新条目自然替换旧草稿，天然满足"同一时刻只展开一个"）。输入框 `value` 用 `draft.text`，`onChange` 回写 draft，不依赖 DOM 取值。
- C 区「恢复」：`onClick: function(){ restoreFact(fact.id) }`。

- [ ] **Step 4: 同步改 ux-regressions 文案 pin**

`tests/ux-regressions.mjs:27` 原断言 `assert.match(src, /左下角齿轮 → AI 记忆 → 记忆/, ...)` 正向 pin 了已删的旧文案，会红。改成断言新文案存在：`assert.match(src, /更多操作在下方/, '有效性卡底提示改成侧栏内指引')`。

- [ ] **Step 5: 重跑测试转绿**

`node tests/client.mjs` 与 `node tests/ux-regressions.mjs` 均 EXIT=0；Step 1 全部断言通过。

- [ ] **Step 6: 全量验证**

`npm test` EXIT=0 且失败标记 0；`npm run test:accept` 12/12。行尾终检：`lib/client.js`/`tests/client.mjs`/`tests/ux-regressions.mjs` CRLF=0；`lib/index.js` CRLF=3922、`tests/client-state.mjs` CRLF=776 未变（sha256 比对 BASE）。

- [ ] **Step 7: Commit**

```bash
git add lib/client.js tests/client.mjs tests/ux-regressions.mjs
git commit -m "feat: wire sidebar memory operations with precise skipped-item locating"
```

---

### Task 3: 独立复审 + 交付

**Files:** 无产品代码改动（仅复审与记账）

- [ ] **Step 1: 派独立复审**

派只读子代理审整分支（BASE..HEAD），重点：spec D1-D8 边界、previewOf 复刻是否与 lib/explain.js 一致、多命中/零命中/空草稿三分支、hook 序号 i=2、服务端零改动（lib/index.js sha256 不变）、CRLF 保真、测试非自证、无来源痕迹。

- [ ] **Step 2: 处理 Critical/Important**

复审若报 Critical/Important，按 TDD 先写失败测试再修，逐条回复；Minor 记录后判断。

- [ ] **Step 3: 账本与交付**

手工更新账本 `.superpowers/sdd/2026-11-27-sidebar-operations/progress.md`（helper 脚本历史坏，照旧手工），记 Final COMPLETE + commit 列表。向 OW 交付：本地改动笔数、全量绿、复审结论、不 push/不 tag/不发版、需重启实机验三个折叠区动作。
