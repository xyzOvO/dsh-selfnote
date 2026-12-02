# 注入跳过项在对应页签提醒 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** 已批准（spec m00829 "实施"）· 计划自审完成 2026-11-19 · 实施基准 HEAD `1d5ee3b`（origin/main；相对写计划时的 3e0bd8a 已多一笔 0.16.0 提交，代码位置已复核一致）

**Goal:** 在设置页自述 / 记忆 / 人格 / 画像四个页签顶部显示该类被注入跳过的条目与原因，自述与记忆可直接「去改」定位到原条目，消除与「注入」页之间的横跳。

**Architecture:** 纯前端、零服务端改动。把注入页局部的 `skippedItems` 上提到 `SelfNoteSection` 顶层并补 `segKey`，用纯函数按页签映射筛选；`SkippedNotice` 组件渲染提醒卡，「去改」回调用预览文本匹配本页条目后进入既有编辑态（`startEditNote` / `setFactEdit`）。

**Tech Stack:** 浏览器端 ES module bundle，手写 `h()`（无 React 运行时依赖），同源 `fetch`；测试为 node 里 stub window/document/React 的冒烟测试。

**Spec:** `docs/superpowers/specs/2026-11-19-injection-skipped-in-tabs-design.md`

## Global Constraints

- 只改 `lib/client.js` 与 `tests/client.mjs`，两文件均纯 LF（CRLF=0）；写入后须复核 CRLF 仍为 0。`lib/index.js`（纯 CRLF）与 `tests/client-state.mjs`（纯 CRLF）本次不碰。
- 服务端零改动：不改 `lib/index.js`、`lib/explain.js`；不改 `/state`  shape；不改注入的筛选 / 排序 / 预算 / 文本。
- 不改「注入」页签现有 `.sn-skipped` 折叠块（保持视觉与文案不变）。
- 文案硬编码中文，不接 ctx.locale；零 HTML 拼接，全走 `h()`；新样式走主题 token + 深色兜底。
- 新增 `useState` 只能追加在 `SelfNoteSection` 末尾（`lib/client.js:136,167,172,177` 注释钉着调用序号，`tests/client-state.mjs` 依赖本文件 useState 顺序）——本计划不新增任何 useState。
- TDD 先红后绿，单 commit；`npm test` 与 `npm run test:accept` 全绿才交付。

## Review Focus

- 无跳过项时卡片不得出现（`skippedForTab` 返回空数组 → `SkippedNotice` 返回 null）。
- 旧 /state 只有 `seg.skipped` 字符串、无 `skippedDetail` 时，`reason=''` 显示「未说明」而非崩溃。
- 跳过项超过 6 条时只列 6 条 + 「还有 N 条」，与注入页一致。
- 文本匹配未命中（或 preview 是 `素材层，不注入`）时不得给「去改」按钮，避免误导。
- `preset / guide / env / topics / habits` 五段的跳过项不得出现在任何设置页签（只在注入页可见）。

以上五条各配一条测试，全部落在 Task 1 Step 1。

---

### Task 1: 页签内跳过提醒与就地定位

**Files:**
- Modify: `lib/client.js:60-97`（工厂顶层加纯函数与组件）、`lib/client.js:98-...`（上提 skippedItems）、`lib/client.js:2588-2598`（插入卡片）、`lib/client.js:2602+`（CSS）
- Test: `tests/client.mjs`（在 `process.exit(0)` 之前追加新 harness 与断言组）

**Interfaces:**
- Consumes: `state.injection.segments[].skippedDetail`（`{id,preview,reason}`）与旧 `seg.skipped`（字符串数组）；`seg.key` / `seg.label`；`notes[]`（`{text,tier,date}`）；`approvedFacts[]`（`{id,text,status}`）；`startEditNote(index, text)`（`lib/client.js:644`）；`setFactEdit({id,text})`（`lib/client.js:159-161`）。
- Produces（均为工厂顶层、不导出，供 `SelfNoteSection` 与测试渲染使用）:
  - `skipReasonLabel`：Object，`{budget:'预算不足',expired:'已过期',scope:'项目不匹配',duplicate:'重复'}`。
  - `skippedForTab(items, tabKey)`：`(Array<{segKey,seg,text,reason}>, string) => Array`，映射 `notes→notes`、`facts→memory`、`persona→persona`、`profile→profile`，其余（含 `injection`）返回 `[]`（注入页已有自己的 `.sn-skipped` 折叠块，不重复显示新卡片）。
  - `findByPreview(preview, texts)`：`(string, string[]) => number`，去尾部 `…` 后 trim，`texts` 中第一个 `text.includes(core)` 的下标；再退 `core.includes(text)`；无则 `-1`。
  - `SkippedNotice(props)`：`({items, onLocate, canLocate}) => Element|null`，`items` 空返回 null。

- [ ] **Step 1: Write the failing tests**

在 `tests/client.mjs` 末尾 `process.exit(0)` 之前追加（复用已有 `createElement/flattenTree/treeText/walkTree/findButtons`）：

```js
/* ---------- 页签内跳过提醒 ---------- */
let sState, sTab, sIdx, sSetters
const ReactSettings = {
  createElement,
  useState(initial) {
    const i = sIdx++
    if (i === 0) return [sState, () => {}]            // state
    if (i === 8) return [sTab, () => {}]              // tabTuple
    if (i === 9) return [true, () => {}]              // pickedTuple
    return [typeof initial === 'function' ? initial() : initial,
            function (v) { sSetters[i] = v }]
  },
  useEffect() {},
  useCallback(fn) { return fn },
}
const registeredSettings = []
const modSettings = loaded.factory((id) => {
  if (id === 'react') return ReactSettings
  throw new Error('未知模块：' + id)
})
modSettings.apply({
  effect() {}, layout: { selectPanel() {} },
  slots: { inject(name, fn) { fn() },
           register(meta, C) { registeredSettings.push({ meta, Component: C }); return () => {} } },
})
const SettingsComp = registeredSettings.find(function (r) { return r.meta.name === 'settings.section' }).Component
function renderSettings(state, tab) {
  sState = state; sTab = tab; sIdx = 0; sSetters = {}
  const wrapper = SettingsComp({})
  return wrapper.type(wrapper.props)
}
function seg(key, label, items, legacy) {
  return { key, label, chars: 10, limit: 100,
           skippedDetail: legacy ? undefined : items,
           skipped: legacy ? items.map(function (i) { return typeof i === 'string' ? i : i.text }) : undefined }
}
const skippedState = {
  injection: { chars: 10, limit: 1000, segments: [
    seg('notes', '自述', [{ preview: '长自述文本…', reason: 'budget' }]),
    seg('facts', '结论', [{ preview: '某结论…', reason: 'scope' }]),
    seg('persona', '人格', [{ preview: '某人格行…', reason: 'budget' }]),
    seg('profile', '画像', [{ preview: '某画像行…', reason: 'duplicate' }]),
    seg('preset', '协作默认', [{ preview: '不该出现…', reason: 'budget' }]),
  ] },
  notes: [{ text: '长自述文本全文写在这里', tier: 'stable', date: '2026-01-01' }],
  facts: { candidates: [], approved: [{ id: 'f1', text: '某结论全文写在这里', status: 'approved' }] },
  persona: {}, profile: {}, attribution: {},
}
// 1) 有跳过项：notes 页签显示卡片 + 原因 + 「去改」，点后 setEditing(0)
let st = renderSettings(skippedState, 'notes')
assert.ok(treeText(st).includes('本页有 1 条没进注入'), 'notes 页签缺提醒卡')
assert.ok(treeText(st).includes('预算不足'), '原因标签缺失')
assert.ok(treeText(st).includes('长自述文本…'), '预览缺失')
const goBtns = findButtons(st).filter(function (b) { return treeText(b).includes('去改') })
assert.equal(goBtns.length, 1, '命中应有「去改」')
goBtns[0].props.onClick()
assert.equal(sSetters[14], 0, '「去改」应把第 0 条自述切进编辑态')
// 2) 无跳过项：空页签不出现卡片
const noSkip = JSON.parse(JSON.stringify(skippedState))
noSkip.injection.segments = []
st = renderSettings(noSkip, 'notes')
assert.ok(!treeText(st).includes('本页有'), '无跳过项不该显示卡片')
// 3) 旧 /state：只有 skipped 字符串，reason 显示「未说明」
const legacy = JSON.parse(JSON.stringify(skippedState))
legacy.injection.segments = [seg('notes', '自述', ['旧格式文本'], true)]
st = renderSettings(legacy, 'notes')
assert.ok(treeText(st).includes('旧格式文本') && treeText(st).includes('未说明'), '旧格式应显示未说明')
// 4) 6 条截断
const many = JSON.parse(JSON.stringify(skippedState))
many.injection.segments = [seg('notes', '自述', Array.from({ length: 8 }, function (_, i) {
  return { preview: '条目' + i, reason: 'budget' }
}))]
st = renderSettings(many, 'notes')
assert.ok(treeText(st).includes('还有 2 条'), '超 6 条要提示剩余')
assert.equal(findButtons(st).filter(function (b) { return treeText(b).includes('去改') }).length, 0, '模糊预览匹配不到不该给按钮')
// 5) 人格/画像只提示不给按钮；preset 不出现
st = renderSettings(skippedState, 'persona')
assert.ok(treeText(st).includes('某人格行…'))
assert.equal(findButtons(st).filter(function (b) { return treeText(b).includes('去改') }).length, 0, '人格不该给定位按钮')
st = renderSettings(skippedState, 'memory')
assert.ok(!treeText(st).includes('不该出现…'), 'preset 跳过项不该出现在设置页签')
// 6) 记忆页命中定位到 fact.id
const memState = JSON.parse(JSON.stringify(skippedState))
memState.injection.segments = [seg('facts', '结论', [{ preview: '某结论全文写在这里…', reason: 'scope' }])]
st = renderSettings(memState, 'memory')
findButtons(st).filter(function (b) { return treeText(b).includes('去改') })[0].props.onClick()
assert.deepEqual(sSetters[17], { id: 'f1', text: '某结论全文写在这里' }, '记忆「去改」应进 factEdit')
console.log('9. 页签内跳过提醒：显示/原因/截断/定位/范围都正常')
```

- [ ] **Step 2: Run tests to verify it fails**

Run: `node tests/client.mjs`
Expected: FAIL —— `treeText(st).includes('本页有 1 条没进注入')` 为 false（提醒卡尚不存在）。

- [ ] **Step 3: Implement in `lib/client.js`**

1. 在 `Notice` 之后（`lib/client.js:96` 之后）加 `skipReasonLabel`、`skippedForTab`、`findByPreview`、`SkippedNotice` 四个顶层定义：
   - `skippedForTab(items, tabKey)`：`tabKey==='injection'` 返回 `[]`（注入页保持自己的折叠块，不重复显示）；`tabKey` 经 `{notes:'notes',facts:'memory',persona:'persona',profile:'profile'}` 映射后筛 `item.segKey===映射值`；未映射的 tabKey 返回 `[]`。
   - `findByPreview` 按 Interfaces 节算法实现（先 `texts[i].includes(core)`，再 `core.includes(texts[i])`，否则 -1）。
   - `SkippedNotice({items, onLocate, canLocate})`：`items.length===0` → null；标题文案 `本页有 N 条没进注入 —— 看清为什么，就地删改`；每条复用 `.sn-badge` / `.sn-skipped-reason` / `.sn-skipped-text`，原因取 `skipReasonLabel[item.reason] || item.reason || '未说明'`；`slice(0,6)` + 超出提示 `还有 N 条`；`canLocate && findByPreview(item.preview, texts) >= 0` 时给「去改」按钮，`onClick: function(){ onLocate(item.preview) }`。
2. 把 `lib/client.js:2282-2298` 的 `skippedItems` 计算移到 `SelfNoteSection` 顶层（拿到 `state` 后即可），每项补 `segKey: seg.key`；原处改为引用上提后的数组，`seg`/`text`/`reason` 兼容逻辑不变，注入页渲染代码（`2338-2360`）保持不动。
3. 在 `lib/client.js:2596-2597` 之间（`sn-panel-head` 之后、`panels[activeTab]` 之前）插入：
   `skippedForTab(skippedItems, activeTab).length > 0 ? h(SkippedNotice, { items: skippedForTab(skippedItems, activeTab), texts: activeTab==='notes' ? notes.map(n=>n.text) : activeTab==='memory' ? approvedFacts.map(f=>f.text) : [], canLocate: activeTab==='notes' || activeTab==='memory', onLocate: function(preview){ ... } }) : null`
   —— `onLocate` 闭包：`notes` 页用 `findByPreview` 在 `notes` 里命中下标 → `startEditNote(stored, notes[stored].text)`；`memory` 页命中 `approvedFacts` 下标 → `setFactEdit({id, text})`；未命中不做操作。
4. CSS 在 `lib/client.js:2602` 起的 `CSS` 数组追加 `.sn-tabskip*` 少量规则（复用 `--dsw-alias-*` token + 深色兜底，样式风格对齐 `.sn-skipped*`）。

注意：`findByPreview` 去尾部 `…` 用 `preview.replace(/…$/,'').trim()`；`preview === '素材层，不注入'` 时 `findByPreview` 自然返回 -1，不给按钮，无需特判。

- [ ] **Step 4: Run tests to verify it passes**

Run: `node tests/client.mjs`
Expected: PASS（原 8 项 + 新增第 9 项）；输出 `9 项全部通过`。

- [ ] **Step 5: Full verification**

Run: `npm test && npm run test:accept`
Expected: 全绿；`test:accept` 12/12。复核换行符：`lib/client.js` CRLF=0、`tests/client.mjs` CRLF=0。

- [ ] **Step 6: Commit**

```bash
git add lib/client.js tests/client.mjs
git commit -m "feat: show injection-skipped items in their own settings tabs"
```

## Handoff / 人工验收

- 重启 DSH → 设置页逐页签看提醒卡；造一条超长自述 → 自述页签出现「预算不足」并「去改」能进入编辑态；记忆页同理。
- 推 main / tag / Release / npm 另行确认，本次不做。
