# 侧栏记忆确认页 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 DSH 左侧栏加一个「记忆确认」入口，点开是一张只列待确认候选、可「记住 / 不记」的极简主区页，把人工采纳闸从设置页深处提到眼前。

**Architecture:** 在现有手写 `__ModuleLoader__` bundle（`lib/client.js`）里新增两个 slot 注册——`sidebar.panellist` 的图标入口与 root keyed `main` 的确认页，二者共用 panel id `selfnote-memory-confirm`；页面直接复用工厂顶层的 `apiGet('/state')` / `apiPost('/fact', {id,status})` / `citeOf` / `triggerLabel`。服务端零改动；设置页原注册原样保留。

**Tech Stack:** Node ≥20.13、零第三方依赖、React 18（宿主 `__ModuleLoader__` 提供）、手写 `h()` 渲染与原生 fetch、同源 `x-selfnote` token。

**Spec:** `docs/superpowers/specs/2026-11-19-sidebar-memory-confirm-design.md`（已批准，四个 my call 全部维持）

## Global Constraints

- 零第三方依赖；React 由宿主提供，不 `require('@deepseek-ai/dsh-client-ui-primitives')` 或任何宿主 Client 包。
- 不写 `document.body`、不用 iframe、不另建 app root；可见 UI 文本硬编码中文（本次不接 `ctx.locale`，已批准）。
- panel id 固定 `selfnote-memory-confirm`；侧栏 entry 的 `id` 与 main panel 的 `key` 必须完全相同。
- 侧栏 `order:10`，`label: () => '记忆确认'`；不抢 plugin-manager（`order:0`）位置。
- 「记住」= `POST /fact {id,status:'approved'}`；「不记」= `status:'retired'`（一键，无二次确认）；不硬删。
- 第一版不做侧栏红点/条数徽标；底部次级入口用纯文案指引，不调用未验证的宿主 API。
- 两个新注册的 disposer 必须直接 `return` 给 `ctx.slots.inject`（丢失会热重载重复注册、宿主判失联，见 `lib/client.js:2704-2705` 注释）。
- `lib/client.js` 与 `tests/client.mjs` 是纯 LF（已核 CRLF=0），保持 LF，勿整文件重写引入 CRLF。
- `lib/index.js` 与 `tests/client-state.mjs` 是纯 CRLF——**本次不碰**。
- 每任务 TDD 先红后绿、单 commit；改 `lib/*.js` 后必须重启 DSH 才生效。
- 六道交付关：独立复审 → Critical/Important 按 TDD 修 → 本地验收 → 用户验收 → 只推 main 需明确授权 → tag+Release+npm 另行确认。
- 发版 minor 只升一位；当前 0.15.0，本功能若发版为 0.16.0（推 main / tag / Release / npm 均需另行确认，本计划不执行）。

## Review Focus

spec 隐含但任务测试之外、最容易咬使用者的输入与失败模式，每条已挂到 Task 2 的测试步骤：

1. 候选为空 → 显示空态文案，无「记住 / 不记」按钮、不抛错。→ Task 2 Step 1。
2. `/state` 读失败（403/404/网络错）→ 显示错误提示，不白屏、不卡在"读取中…"。→ Task 2 Step 1。
3. 出处缺失的候选（无 `citation` 也无 `source`）→ `citeOf` 显示"出处未知"，不崩。→ Task 2 Step 1。
4. 「记住」「不记」的 status 映射必须精确（approved / retired），不得串。→ Task 2 Step 1。
5. 写操作 `POST /fact` 失败 → 显示失败提示，不假装成功。→ Task 2 Step 1。

---

### Task 1: 侧栏入口 + 主区面板的注册骨架

**Files:**
- Modify: `dsh-selfnote/lib/client.js:8-19`（顶部 hooks 区，如需 `useEffect`/`useCallback` 已在；本任务不改）、`:2692-2726`（apply 尾部与 module.exports）
- Modify: `dsh-selfnote/tests/client.mjs:58-102`（factory 断言与 ctx/slots 桩、`apply` 后断言）

**Interfaces:**
- Consumes: 工厂顶层已有 `React` / `h`（`lib/client.js:14-15`）、`apiGet`/`apiPost`/`citeOf`（同文件 `:48-77`）、`dsh-selfnote-styles` 的 ctx.effect（`:2695-2701`）。`triggerLabel` 目前在 `SelfNoteSection` 内部（`:842-847`），Task 2 才会上提到工厂顶层，本任务不依赖它。
- Produces:
  - `SelfNotePanelIcon(props)` — 侧栏图标函数组件，入参含 `size`，返回 SVG 元素；不 require 宿主图标包。
  - `MemoryConfirmPage(props)` — 主区确认页函数组件；Task 1 里只做骨架（返回容器 + "读取中…"），Task 2 填真实内容。
  - 导出 `module.exports = { name:'selfnote', inject:['slots','layout'], apply }`。

- [ ] **Step 1: 改 `tests/client.mjs` 的桩与断言，先写失败测试**

  把 `mod.inject` 断言从 `['slots']` 改为 `['slots','layout']`。把 `slots.inject` 桩改成按 name 分派并记录：维护 `const registered = []` 与 `const injected = {}`；`inject(name, fn)` 里 `const d = fn(); injected[name] = d`；`register(meta, Component)` 里 `registered.push({meta, Component})` 并**返回一个 disposer 函数**（如 `() => {}`），供 `inject` 桩验证交还。ctx 补 `layout: { selectPanel(){} }`。保留 CSS 的 `ctx.effect` 桩断言不变。

  在 `mod.apply(ctx)` 之后新增断言：
  - `registered.length === 3`（settings.section + sidebar.panellist + main）。
  - 找到 `meta.name === 'sidebar.panellist'` 的项：断言 `meta.id === 'selfnote-memory-confirm'`、`meta.order === 10`、`meta.label() === '记忆确认'`、`typeof Component === 'function'`。
  - 找到 `meta.name === 'main'` 的项：断言 `meta.name === 'main'`、`meta.key === 'selfnote-memory-confirm'`，且 `meta.key ===` 侧栏项的 `meta.id`。
  - 断言 `typeof injected['sidebar.panellist'] === 'function'` 且 `typeof injected['main'] === 'function'`（disposer 已交还）。
  - 原设置页断言（`slot.meta.id==='selfnote'`、`order===48`、`label()==='人格（自述）'`）保持绿。

- [ ] **Step 2: 跑测试确认失败**

  Run: `node tests/client.mjs`
  Expected: FAIL，`mod.inject` 断言报 `['slots']` ≠ `['slots','layout']`（或 registered.length ≠ 3）。

- [ ] **Step 3: 在 `lib/client.js` 实现两个注册与骨架组件**

  在 `apply` 内、现有 `settings.section` 注册之后，新增：
  - `ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name:'sidebar.panellist', id:'selfnote-memory-confirm', order:10, label: () => '记忆确认' }, SelfNotePanelIcon))` —— 直接 `return`。
  - `ctx.slots.inject('main', () => ctx.slots.register({ name:'main', key:'selfnote-memory-confirm' }, MemoryConfirmPage))` —— 直接 `return`。
  - `SelfNotePanelIcon(props)`：用 `h('svg', { viewBox:'0 0 24 24', width:props.size, height:props.size, 'aria-hidden':true, style:{display:'block',color:'currentColor'} }, ...)` 画一个便签+对勾的简笔（两三个 `h('path'|'rect', {...})` 即可），颜色只用 `currentColor`，不写死品牌色。
  - `MemoryConfirmPage()`：先返回 `h('div', { className:'sn-root sn-confirm' }, h('div', { className:'sn-loading' }, '读取中…'))` 骨架；Task 2 再替换内容。
  - `inject` 回调写成 `function(){ return ctx.slots.register(...) }`（不用箭头，与 `lib/client.js:2703` 现有风格一致）；两个新注册的 disposer 直接交还。
  - 把 `triggerLabel(fact)` 从 `SelfNoteSection` 内部（`lib/client.js:842-847`）上提到工厂顶层（与 `citeOf` 同级）：同名同逻辑（`standing:'长期约定', prohibit:'禁止', prefer:'偏好', correct:'纠正'`，无 triggers 时 `captureSource==='auto'?'自动采集':'手动提交'`）；原内部函数删除，调用处保持 `triggerLabel(fact)` 不变。此改动并入 Task 1 提交。
  - `module.exports` 的 `inject` 改为 `['slots','layout']`（在 `lib/client.js:2722-2726`）。

- [ ] **Step 4: 跑测试确认通过**

  Run: `node tests/client.mjs`
  Expected: PASS，输出含注册/CSS 那行且无 assertion 错误。

- [ ] **Step 5: Commit**

  ```bash
  git add lib/client.js tests/client.mjs
  git commit -m "feat: register sidebar memory-confirm entry and main panel"
  ```

---

### Task 2: 确认页内容、出处与「记住 / 不记」交互

**Files:**
- Modify: `dsh-selfnote/lib/client.js`（`MemoryConfirmPage` 骨架 → 完整实现；新增 `.sn-confirm-*` 样式规则到现有 `CSS` 字符串）
- Modify: `dsh-selfnote/tests/client.mjs`（扩展 React 替身与 fetch 桩，新增确认页交互断言）

**Interfaces:**
- Consumes: Task 1 产出的 `MemoryConfirmPage`（从 `registered` 里取 `meta.name === 'main'` 的 `Component`）；工厂顶层 `apiGet`/`apiPost`/`citeOf`（`lib/client.js:48-77`）与 Task 1 已上提的工厂顶层 `triggerLabel`。
- Produces: `MemoryConfirmPage()` 完整版；无新导出符号。

- [ ] **Step 1: 在 `tests/client.mjs` 先写失败断言（覆盖 Review Focus 五条）**

  扩展测试桩：把 React 替身的 `useEffect(fn)` 改成立即执行 `fn()`（使首屏 `apiGet('/state')` 触发）；保留 `useState(initial) => [initial, ()=>{}]` 与 `useCallback(fn) => fn`。新增全局 `globalThis.fetch` 桩，返回可配置的 `Promise.resolve({ ok:true, status:200, text: () => Promise.resolve(JSON.stringify(state)) })`，并用一个数组记录每次调用：`{ url, init }`。

  从 `registered` 里取 `const Confirm = registered.find(r => r.meta.name === 'main').Component`，用 `Confirm({})` 得到树。用递归 helper `findAll(node, pred)` 在树里找节点（组件树是 `{type, props, children}`，函数组件需先调用 `node.type(node.props)` 展开一层再找）。断言：

  - **空态**：`fetch` 返回 `state = { facts:{ candidates:[] } }` → 树里出现文本 `现在没有需要你确认的记忆`，且找不到文案为「记住」「不记」的 button。
  - **读失败**：`fetch` 返回 rejected promise（或 `{ok:false,status:403}`）→ 出现错误提示文本（含"读取失败"或错误 message），不出现"读取中…"作为最终态。
  - **出处缺失**：`candidates = [{id:'x',text:'t'}]`（无 citation/source）→ 出现 `出处未知`。
  - **status 映射**：`candidates = [{id:'a',text:'A',citation:{sessionId:'s',index:1},triggers:['prefer']}, {id:'b',text:'B'}]` → 找到分别属于两条的「记住」「不记」button；调第一条「记住」的 `props.onClick()`，断言最后一次 fetch 的 `init.method === 'POST'`、`init.headers['x-selfnote']` 存在、`JSON.parse(init.body)` 深等于 `{id:'a',status:'approved'}`；调「不记」，断言 body 为 `{id:'b',status:'retired'}`。出处串应含 `← s 第 1 条`。
  - **写失败**：让写请求返回 `{ok:false}`（readJson 会抛）→ 出现失败提示文本（含"没改成"或错误 message），不出现成功提示。

  每写一组断言后跑 `node tests/client.mjs` 确认 FAIL（骨架只返回"读取中…"，找不到目标文本/button）。

- [ ] **Step 2: 跑测试确认失败**

  Run: `node tests/client.mjs`
  Expected: FAIL，报找不到空态文案 / button / 出处文本等。

- [ ] **Step 3: 实现 `MemoryConfirmPage()` 完整版**

  在工厂内实现：
  - `useState(null)` 存 state、`useState('')` 存提示；`useEffect(() => { apiGet('/state').then(setState).catch(e => setNotice('读取失败：'+e.message)) }, [])`。
  - `function decide(id, status) { apiPost('/fact', {id,status}).then(data => { setState(data); setNotice(status==='approved' ? '已记住，下次对话生效。' : '不记了，随时能在设置页找回。') }).catch(e => setNotice('没改成：'+e.message)) }`。
  - state 为 null → `h('div',{className:'sn-root sn-confirm'}, 加载/失败分支)`；有值 → `candidates = (state.facts && state.facts.candidates) || []`。
  - 空 candidates → 空态：`h('div',{className:'sn-confirm-empty'}, '现在没有需要你确认的记忆。AI 想到新的，会出现在这里。', h('div',{className:'sn-confirm-hint'}, '想改已经记住的 → 左下角齿轮 → 人格（自述）→ 记忆'))`。
  - 非空 → 标题 `AI 想记住这些，你点一下就行。`、副标题 `记住 = 下次对话它还会想起来；不记 = 不再提，但没删除。`、条数 `还有 N 条等你确认`，然后 `candidates.map(fact => h('div',{key:fact.id,className:'sn-confirm-item'}, h('div',{className:'sn-fact-text'},fact.text), h('div',{className:'sn-fact-meta'}, h('span',{className:'sn-badge'},triggerLabel(fact)), h('span',{className:'sn-fact-cite'},citeOf(fact))), h('div',{className:'sn-actions'}, h('button',{type:'button',className:'sn-btn',onClick:()=>decide(fact.id,'approved')},'记住'), h('button',{type:'button',className:'sn-btn sn-btn-ghost',onClick:()=>decide(fact.id,'retired')},'不记'))))`。
  - `notice` 非空 → 顶部 `h(Notice, {text:notice, tone: notice.indexOf('失败')>=0 || notice.indexOf('没改成')>=0 ? 'warn':'ok'})`（`Notice` 是工厂内已有组件，`lib/client.js:79-88`）。
  - 样式：在 `CSS` 字符串里加 `.sn-confirm{...}.sn-confirm-item{...}.sn-confirm-empty{...}.sn-confirm-hint{...}.sn-btn{...}` 等最小规则；容器/按钮色优先用 `var(--dsw-alias-*)`（HSL 三元组 token 需包 `hsl(...)`），找不到对应 token 时退回现有 `sn-*` 已有配色，不硬编码品牌色。
  - 第一版不做 AbortController（spec §6.4 的"或等价方式取消在途请求"在测试替身里无法验证，设为非目标）：`apiGet`/`apiPost` 返回的 promise 链按现有写法不取消；若实机发现卸载后 setState 警告，作为后续独立小任务处理。
  - 不新增 `ctx.effect`（沿用 `dsh-selfnote-styles` 那一个），不调用 `ctx.layout.selectPanel`（第一版不造返回按钮）。

- [ ] **Step 4: 跑测试确认通过**

  Run: `node tests/client.mjs`
  Expected: PASS，五条 Review Focus 断言全绿。

- [ ] **Step 5: 全量测试 + 提交**

  Run:
  ```bash
  npm test && npm run test:accept
  ```
  Expected: 全绿（38 文件 / 408 项、test:accept 12/12 基线不回退）。

  ```bash
  git add lib/client.js tests/client.mjs
  git commit -m "feat: memory confirm page lists candidates with remember/skip actions"
  ```

---

## 交付前人工验收（不在 commit 内）

- 重启 DSH（`lib/*.js` 改动必需），打开 Web GUI `http://127.0.0.1:58859`。
- 左侧栏出现「记忆确认」图标 → 点开进入确认页 → 有候选/无候选两态都正确。
- 点「记住」后候选从列表消失；回到设置页「人格（自述）→ 记忆」刷新，该条进入已采纳。
- 点「不记」后同样消失；设置页「已退役」区能看到，可恢复。
- 宿主返回/关闭导航能回到原对话；刷新页面入口仍在。
- 卸载插件（或热重载）后侧栏入口与 main 面板都消失，不残留。
- 六道交付关照旧；推 main / tag / Release / npm 另行确认。
