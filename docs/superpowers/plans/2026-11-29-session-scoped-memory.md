# 会话级记忆（session-scoped self_note）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `self_note` 能写一条只在当前会话注入、跨会话自动不注入/不污染长期画像的记忆；默认仍跨会话，存量条目行为逐字节不变。

**Architecture:** 在 notes.md 行格式加一个可选 `@session:<token>` 段（token = sha1 前 12 位），写入时按 `currentSessionId` 打标；注入在 `assembleInjection` 内 `readNotes()` 后一次性按会话过滤，所有下游段共用过滤后的数组；缓存键叠加会话维度，与现有压缩补偿 `|sn`、交接卡 `|hv` 和平共存。不新建存储、不改三型语义。

**Tech Stack:** Node ESM，`node:crypto` sha1，`node:assert/strict` 测试。

**Spec:** `docs/superpowers/specs/2026-11-29-session-scoped-memory-design.md`（含 OW 三项决定与 builder-check 反馈处理）

## Global Constraints

- `lib/index.js` 与 `tests/client-state.mjs` 纯 CRLF：byte-level 改（按 `\r\n` split/join，split 计数校验唯一匹配），改后 `node --check`。其余待改文件均为纯 LF，可直接 edit。
- 版本 +0.0.1：main `0.16.10` → `0.16.11`；README version 徽章同步（`tests/version.mjs` 钉住 version 徽章 == package.json，tests 徽章 == test 链文件数，两处都要对）。
- TDD：先写失败测试、看红、再实现转绿。
- 不改 `~/.dsh/selfnote/` 运行时数据；测试一律用 `DSH_SELFNOTE_DIR` 临时目录隔离。
- 设计已由 OW 批准（m01373）；OW 附加要求「别让功能相互冲突」。
- 本地 commit 可自主；push / tag / Release / npm publish 需 OW 另行同意。
- 待改文件换行符实测：`lib/store.js`/`lib/transfer.js`/`lib/explain.js`/`tests/notes-tier.mjs`/`tests/api.mjs`/`tests/transfer.mjs`/`package.json`/`README.md` = 纯 LF；`lib/index.js` = 纯 CRLF（4269）。

## Review Focus

规范沉默但这些输入最可能咬人，每条都钉了一个测试：

1. **两会话交替注入串记忆**（A 会话的会话级条目出现在 B 会话首回合）→ Task 3 缓存串会话测试。
2. **旁路漏出**：会话级条目带 `key` 时从 `presetsSegment`（index.js:1291）或 placements（:1416）泄露到注入/审计 → Task 3 旁路测试。
3. **存量手写条目**：无 `@session` 段、`@session` 段放错位置、认不出的方括号标记 → 解析不错乱、不吞正文 → Task 1 解析测试。
4. **编辑抹标记**：`updateNote`/`setNoteMeta`/归档后会话级条目悄悄变跨会话 → Task 1 写路径测试。
5. **导出审计虚报 / 跨机器迁移**：会话级条目进 bundle、或 `counts.notes` 用了未过滤长度 → Task 4 导出测试。

另需覆盖（非 Top5 但有测试）：拿不到 session id 降级 persistent + warning（Task 2）、子代理写入算子会话（Task 2）、无会话装配路径（doctor/state/设置页）一律不显示会话级条目（Task 3）。

---

### Task 1: store.js 数据层——`@session` 段的解析、渲染与写路径保留

**Files:**
- Modify: `lib/store.js:129-161`（parseNotes）、`:174-193`（tagOf/keyOf/renderNotes）、`:233-246`（appendNote）、`:253-280`（updateNote）、`:286-303`（setNoteMeta）；`deleteNote` :306 归档天然保留，无需改
- Test: `tests/notes-tier.mjs`（LF；注意：不是设计文档里写的 `tests/store.mjs`，那个文件不存在）

**Interfaces:**
- Consumes: 无（本任务最底层）。
- Produces: `parseNotes` 返回的 entry 增加 `session: string`（空串 = persistent）；`renderNotes` 在 `session` 非空时渲染 `@session:<token>` 段；`appendNote/updateNote/setNoteMeta` 的 `meta.session` 会写入、`updateNote/setNoteMeta` 未传 meta.session 时保留原值。

- [ ] **Step 1: 写失败测试**（追加到 `tests/notes-tier.mjs` 解析/渲染节）

```js
// 会话段：放在 {key} 后、正文前
assert.deepEqual(store.parseNotes('- 2026-11-29 [临时] {k3x} @session:abc123def456 只本会话用')[0],
  { date: '2026-11-29', text: '只本会话用', tier: 'temp', pin: false, key: 'k3x', session: 'abc123def456' })
// 存量无段：session 空串，其余逐字段不变
assert.deepEqual(store.parseNotes('- 2026-11-04 [核心] 我是谁')[0],
  { date: '2026-11-04', text: '我是谁', tier: 'core', pin: false, key: '', session: '' })
// 渲染往返
assert.equal(store.renderNotes([{ date: '2026-11-29', text: '只本会话用', tier: 'temp', pin: false, key: 'k3x', session: 'abc123def456' }]),
  '- 2026-11-29 [临时] {k3x} @session:abc123def456 只本会话用')
assert.equal(store.renderNotes([{ date: '2026-11-04', text: '旧格式', tier: 'stable', pin: false }]), '- 2026-11-04 旧格式')
```

run: `node tests/notes-tier.mjs` → expected FAIL（entry 无 session 字段）。

- [ ] **Step 2: 写失败测试——写路径保留 session**（追加到同文件）

```js
// 用 DSH_SELFNOTE_DIR 临时目录（文件顶部已设）
store.writeNotes([])
store.appendNote('会话记忆', {}, { tier: 'temp', key: 'sess', session: 'tok111111111' })
store.updateNote(0, '改个错别字')          // 未传 session
store.setNoteMeta(0, { pin: true })       // 未传 session
assert.equal(store.readNotes()[0].session, 'tok111111111', '编辑/改 meta 不能抹掉会话归属')
```

run: `node tests/notes-tier.mjs` → expected FAIL（session 被抹成空）。

- [ ] **Step 3: 实现 parseNotes / renderNotes**

`parseNotes`：在现有 `{key}` 二次匹配（:140）之后，再到 `text` 开头匹配 `@session:(\S+)\s*` 抠出 `session`，剩余为正文；entry（:158）加 `session`。`renderNotes`（:191-192）：在 `keyOf(entry)` 后拼 `session === '' ? '' : '@session:'+entry.session+' '`。顺序固定为 `日期 [tag] {key} @session:<token> 正文`。认不出的标记仍原样留在正文，不改现有容错。

- [ ] **Step 4: 实现写路径保留**

`appendNote` entry（:237）加 `session: cleanSession(meta.session)`（cleanSession：只保留匹配 `/^[a-f0-9]{12}$/` 的 token，否则空串）；`updateNote` next（:263-271）加 `session: meta.session === undefined ? prev.session : cleanSession(meta.session)`，并把 `unchanged` 判定（:272）带上 session 比较；`setNoteMeta` next（:293-299）同样保留。`deleteNote` 不动（dropped 已带 session，归档保留）。

- [ ] **Step 5: 跑测试转绿 + commit**

run: `node tests/notes-tier.mjs` → expected PASS（原有 + 新增全绿）。
`git add lib/store.js tests/notes-tier.mjs && git commit -m "feat(store): add session scope to notes entries"`

---

### Task 2: index.js 写入路径——短化函数 + self_note 的 scope 参数

**Files:**
- Modify: `lib/index.js`（CRLF，byte-level）：import 行 `:61`（加 `contentId`）、`:2331-2339` 附近加 `sessionToken`、`:306` TOOL_DESCRIPTION、`:326-354` PARAMETERS、`:3370-3389` self_note execute write 分支
- Test: `tests/api.mjs`（LF）

**Interfaces:**
- Consumes: Task 1 的 `appendNote(..., { session })` 与 entry.session。
- Produces: `sessionToken(id)`（内部函数）= `id === '' ? '' : contentId(id)`；`self_note` 工具接受 `scope: 'persistent' | 'session'`，write 时按当前会话打标。后续 Task 3 复用 `sessionToken`。

- [ ] **Step 1: 写失败测试**（追加到 `tests/api.mjs`，沿用其 mkdtemp + DSH_SELFNOTE_DIR + ctx mock 风格，见 :14-20/:39）

```js
// scope=session 写入带会话标记
currentAgent = { session: { header: { id: 'sess-A' } } }
await invokeSelfNote({ action: 'write', text: '本会话记住', scope: 'session', tier: 'temp' })
assert.match(readNotesRaw(), /@session:[0-9a-f]{12} 本会话记住/)
// 默认 persistent 不带标记
await invokeSelfNote({ action: 'write', text: '长期记住' })
assert.doesNotMatch(readNotesRaw().split('\n').at(-1), /@session:/)
// 拿不到 session id：降级 persistent 且有 warning
currentAgent = null
const r = await invokeSelfNote({ action: 'write', text: '无会话写入', scope: 'session' })
assert.match(r.warning ?? '', /会话|session/)
assert.doesNotMatch(readNotesRaw().split('\n').at(-1), /@session:/)
```

（`invokeSelfNote` / `readNotesRaw` 按 tests/api.mjs 现有 helper 风格就地取名；run `node tests/api.mjs` → expected FAIL。）

- [ ] **Step 2: 实现 sessionToken + scope 参数**

在 `:61` 的 explain.js import 加 `contentId`；在 `currentSessionId`（:2331）附近加 `function sessionToken(id) { return id === '' ? '' : contentId(id) }`。`TOOL_DESCRIPTION`（:306）补一句「scope=session 写一条只在当前会话注入、跨会话自动不注入；默认 persistent 跨会话」。`PARAMETERS`（:326 properties）加 `scope: { type:'string', enum:['persistent','session'], description:'...' }`。execute write 分支（:3374-3389）：`const scope = String(args?.scope ?? 'persistent')`；`scope === 'session'` 时 `const tok = sessionToken(currentSessionId(ctx))`，`tok === ''` 则 `meta.session=''` 并在返回对象 `warning` 追加降级说明，否则 `meta.session = tok`；传给 `appendNote(text, limits, { tier, pin, key, session: meta.session })`。其他 action 忽略 scope。

- [ ] **Step 3: 子代理写入算子会话测试 + 实现**（追加到 api.mjs）

```js
currentAgent = { session: { header: { id: 'sub-1', origin: 'subagent', delegationDepth: 1 } } }
await invokeSelfNote({ action: 'write', text: '子代理写的', scope: 'session' })
assert.match(readNotesRaw(), /@session:[0-9a-f]{12} 子代理写的/)  // 按子会话 id 打标，不降级
```

写入端不识别 delegated（现有 delegated 只在注入端 :2346 跳过），无需额外实现，测试确认即可。

- [ ] **Step 4: 跑测试转绿 + commit**

run: `node tests/api.mjs`、`node --check lib/index.js`（CRLF 文件 byte-level 改后必查）→ expected PASS。
`git add lib/index.js tests/api.mjs && git commit -m "feat(tool): add scope=session to self_note"`

---

### Task 3: index.js 注入路径——源头过滤 + 缓存键会话维度（冲突防护核心）

**Files:**
- Modify: `lib/index.js`（CRLF，byte-level）：`composeInjection` :1635-1688、`assembleInjection` :1235-1240
- Test: `tests/api.mjs`（LF；串会话 / 旁路 / 无会话装配）

**Interfaces:**
- Consumes: Task 2 的 `sessionToken(id)`；Task 1 的 entry.session。
- Produces: `assembleInjection(cfg, { spotlight, pointer, sessionToken })` 新增 `sessionToken` 选项（已短化，缺省 `''`）；注入文本按会话过滤。缓存键叠加 `|sid<token>`。

- [ ] **Step 1: 写失败测试——同会话放出 / 换会话不放出 / 串会话缓存**（追加到 api.mjs）

```js
// token 必须与注入端短化同源，用 contentId 生成，不手写假 token
// 文件顶部已可 import：import { contentId } from '../lib/explain.js'
const tokA = contentId('A')
writeNotes([entry('A 的会话记忆', tokA), entry('长期记忆', '')])
currentAgent = { session: { header: { id: 'A' } } }
assert.match(injectionText(), /A 的会话记忆/)
assert.match(injectionText(), /长期记忆/)
currentAgent = { session: { header: { id: 'B' } } }
assert.doesNotMatch(injectionText(), /A 的会话记忆/, '换会话不注入 A 的会话记忆')
assert.match(injectionText(), /长期记忆/)
// 交替回 A：缓存不能粘 B 的结果
currentAgent = { session: { header: { id: 'A' } } }
assert.match(injectionText(), /A 的会话记忆/)
```

（`injectionText()` 走 `injectionDef.text()`；run → expected FAIL。）

- [ ] **Step 2: 写失败测试——旁路不漏 + 无会话装配不显示**（追加到 api.mjs）

```js
const tokB = contentId('B')
writeNotes([entry('带 key 的会话记忆 {style.length}', tokB, 'style.length')])
currentAgent = { session: { header: { id: 'C' } } }   // 非 tokB 会话
const built = assembleInjection(currentConfig({}), { sessionToken: contentId('C') })
assert.doesNotMatch(built.text, /带 key 的会话记忆/)
assert.ok(!built.placements.some((p) => (p.notes ?? []).some((n) => n.session === tokB)))
// 无会话装配（doctor/state/设置页路径：不传 sessionToken → 会话级条目一律不显示）
const offline = assembleInjection(currentConfig({}))
assert.doesNotMatch(offline.text, /带 key 的会话记忆/)
```

（run → expected FAIL。）

- [ ] **Step 3: 实现源头过滤**

`assembleInjection`（:1235）签名接受 `options.sessionToken`（缺省 `''`）；`:1240` 改为 `const noteEntries = readNotes().filter((e) => e.session === '' || e.session === (options.sessionToken ?? ''))`。这一处过滤后，`:1276 notesSegment`、`:1291 presetsSegment`、`:1416 placements.notes` 自动共用过滤后的数组，无需各改。被过滤条目不进 skipped、不计 tiers——它们在这一层就不存在。

- [ ] **Step 4: 实现缓存键会话维度（与 |sn / |hv 共存）**

`composeInjection`（:1635）：`const sid = sessionToken(sessionId)`；`:1648` 的 key 改为 `injectionKey(cfg) + '|sid' + sid + suffix + hvSuffix`（`|sid` 放最前，保留现有 `suffix` 的 `|sn` 与 `hvSuffix` 的 `|hv` 原样）；`:1656` 调 `assembleInjection(cfg, { spotlight: new Set(spotlight), pointer, sessionToken: sid })`；`:1681` keyAfter 重算同步带 `'|sid'+sid`。缓存命中分支（:1649-1653）的 `markHandoverShown(marker)` 记账逻辑保持不动。注意 spotlight suffix（:1643）用的是原始 `sessionId`，与 sid 同源（都来自 `currentSessionId`），两者不可混用。

- [ ] **Step 5: 跑测试转绿 + commit**

run: `node tests/api.mjs`、`node --check lib/index.js` → expected PASS（含既有 60 项不回退）。
`git add lib/index.js tests/api.mjs && git commit -m "feat(injection): filter session notes at source and namespace cache"`

---

### Task 4: transfer.js 导出过滤 + counts 同源

**Files:**
- Modify: `lib/transfer.js:50-66`（buildBundle）；`mergeBundle` :186 / `validateBundle` :90-107 不改
- Test: `tests/transfer.mjs`（LF）

**Interfaces:**
- Consumes: Task 1 的 entry.session。
- Produces: `buildBundle({ notes })` 导出时剔除 session 非空的条目，`counts.notes` 等于过滤后长度。

- [ ] **Step 1: 写失败测试**（追加到 `tests/transfer.mjs`）

```js
const bundle = buildBundle({
  notes: [
    { date: '2026-11-29', text: '会话记忆', tier: 'stable', pin: false, session: 'abc123def456' },
    { date: '2026-11-29', text: '长期记忆', tier: 'stable', pin: false, session: '' },
  ],
})
assert.equal(bundle.counts.notes, 1, 'counts 必须等于过滤后长度，不虚报')
assert.deepEqual(bundle.notes.map((n) => n.text), ['长期记忆'])
assert.ok(bundle.notes.every((n) => !('session' in n)), 'bundle 条目不带 session 字段')
```

run: `node tests/transfer.mjs` → expected FAIL。

- [ ] **Step 2: 实现**

`buildBundle`（:50）内：`const exportNotes = notes.filter((entry) => !entry.session)`；`:59` counts.notes 用 `exportNotes.length`；`:60` notes.map 用 `exportNotes`。`mergeBundle`（:186）已只重建 `{date,text,tier,pin}`，天然剥离；`validateBundle` 不改（不校验 note 字段，手工 bundle 带 session 会被静默忽略，行为正确）。

- [ ] **Step 3: 跑测试转绿 + commit**

run: `node tests/transfer.mjs`、`node tests/transfer-roundtrip.mjs` → expected PASS。
`git add lib/transfer.js tests/transfer.mjs && git commit -m "feat(export): exclude session-scoped notes from bundle"`

---

### Task 5: 版本 0.16.11 + 全量验证

**Files:**
- Modify: `package.json:3`（version 0.16.10→0.16.11）、`README.md:14`（version 徽章 0.16.10→0.16.11）；tests 数量本次无新增文件，徽章不动（仍 59）。
- Test: `tests/version.mjs`（钉 version 徽章 == package.json、tests 徽章 == test 链）

- [ ] **Step 1: 改版本两处**（package.json / README.md 均 LF，直接 edit）

- [ ] **Step 2: 全量验证**

```
node tests/version.mjs
npm test                 # EXIT=0，59 文件
npm run test:accept      # EXIT=0，12/12
node --check lib/index.js
```

- [ ] **Step 3: commit**

`git add package.json README.md && git commit -m "chore: bump version to 0.16.11"`

---

## 交付边界

- 本计划产出可运行、可测试的软件；**不含** push / tag / Release / npm publish（需 OW 另行同意）。
- 交接卡收尾（本地分支 CS-06、TASKS/JOURNAL/STATE）在完成实现后按 PROTOCOL 结束序列处理，且不推公开仓库（OW 已定 `ops.push_scope`）。
