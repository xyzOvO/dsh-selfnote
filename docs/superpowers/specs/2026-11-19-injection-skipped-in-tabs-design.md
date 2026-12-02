# 注入跳过项在对应设置页签内提醒 — 设计稿

> 状态：已批准（m00829 "实施"）· 2026-11-19　作者：本会话　基线：v0.15.1 / HEAD 3e0bd8a

## 1. 意图与 why

用户原话（m00762 / m00781）：「注入跳过的在设置页也要提醒一下，方便用户删改」「例如跳过的自述，我只有在注入页才能看见跳过了，在自述页面没显示，得左右横跳找，太麻烦了」。

当前跳过提醒只活在「注入」页签，且默认折叠、纯展示。用户想在**内容所属的那个页签**里直接看到「这类有 N 条没进注入、为什么」，就地删改，不再横跳。

## 2. 目标 / 非目标 / 反目标

- 目标：在自述 / 记忆 / 人格 / 画像四个页签顶部，显示该类被注入跳过的条目与原因，并提供就地改的入口。
- 非目标：不改服务端；不给跳过项补原记忆 id；不改注入筛选 / 排序 / 预算 / 文本；不动「注入」页签现有折叠块。
- 反目标：把六段内容挤进一个页签；用角标代替提醒（用户明确嫌横跳）；让跳过项自动改数据。

## 3. 现状事实（只读核对）

- `lib/client.js:2280-2298`：`skippedItems` 是注入页签内的**局部变量**，从 `state.injection.segments[].skippedDetail` 汇总成 `{seg: seg.label, text: preview, reason}`，兼容旧 `seg.skipped` 字符串（reason=''）。
- `lib/client.js:2338-2360`：注入页折叠块 `.sn-skipped`，summary「被跳过的 N 条…」，每条 `slice(0,6)`，`reasonLabel={budget:'预算不足',expired:'已过期',scope:'项目不匹配',duplicate:'重复'}`。样式 `.sn-skipped*` 在 `:2771-2775`，深色兜底 `:2817`。
- `lib/explain.js:32-34,60-77`：跳过项 id 是 `key:sha1(文本)`（`contentId`，12 位），**不含原记忆 id**；`previewOf()` 按字素截 60 + '…'；notes 段 core 条目另加 `{preview:'素材层，不注入', reason:'budget'}`。
- 页签（`lib/client.js:902-907`）：overview / notes / persona / memory / profile / injection 六个。
- 就地改能力：
  - 自述：`startEditNote(stored, entry.text)`（`:644-649`）按**存储下标**进编辑态，`notes[]` 里有完整 `entry.text` → 可按文本匹配定位。
  - 记忆：`setFactEdit({id, text})`（`:856-893` / `:2139-2172`）需 `fact.id`；`/state` 有 approved facts 列表 → 可先用文本匹配找到 fact 再取 id。
  - 人格 / 画像：只有整段草稿（personaDraft / profileDraft），跳过项是其中一行，**无法定位到单条**，只能给提示文字。
- `lib/index.js:1093-1103`：9 段注入（persona/notes/preset/guide/profile/env/topics/facts/habits）都产出 `skippedDetail`，但只有 4 段在设置页有可改落点。
- 新增 `useState` 只能追加在 `SelfNoteSection` 末尾（`lib/client.js:136,167,172,177` 多处注释钉着调用序号，`tests/client-state.mjs` 依赖）。

## 4. 约束

- 纯前端，只改 `lib/client.js` + `tests/client.mjs`（均纯 LF，CRLF=0，别写成 CRLF）。服务端 `lib/index.js`（纯 CRLF）本次不碰。
- 沿用现有硬编码中文，不接 ctx.locale（与 v0.15.1 侧栏页同一口径）。
- 零 HTML 拼接，继续走 `h()`；主题 token + 深色兜底。
- TDD 先红后绿、单 commit；本地 `npm test` + `npm run test:accept` 全绿才交付。

## 5. Approaches（已选 A）

- **A（选定）对应页签内提醒 + 文本匹配定位**：按 `seg.key` 把跳过项分投到各页签，顶部提醒卡列条目与原因；自述/记忆用预览文本匹配本页条目进编辑态，人格/画像只提示。零服务端，直击横跳痛点。代价：跳过项无稳定 id，靠文本匹配，重文本/跨段时会认错或找不到（有降级）。
- B 服务端补原记忆 id：定位 100% 准，但要改 `explain.js`/`index.js`+测试+自述加 id，单独发版。本次不做。
- C 角标跳注入页：仍要横跳，用户已明确嫌麻烦。不做。

## 6. 设计详述

### 6.1 范围与映射（my call）

只做 4 个有可改落点的段：

| 注入段 seg.key | 目标页签 | 定位方式 |
| --- | --- | --- |
| `notes` | notes 自述 | 文本匹配 → `startEditNote` |
| `facts` | memory 记忆 | 文本匹配 → `setFactEdit` |
| `persona` | persona 人格 | 仅提示（整段草稿，无法定位单条） |
| `profile` | profile 画像 | 仅提示（整段草稿，无法定位单条） |

`preset / guide / env / topics / habits` 五段在设置页无可改落点，仍只在「注入」页签显示，**不在本轮范围**。

### 6.2 数据上提与投递

- 把 `skippedItems` 的计算从注入页局部（`lib/client.js:2282-2298`）上提到 `SelfNoteSection` 顶层，产出的每项补一个 `segKey: seg.key`（除现有 `seg/text/reason`）。
- 新增纯函数 `skippedForTab(items, tabKey)`：按上表映射筛出该页签的跳过项；注入页签仍用全量（保持现状）。
- 注入页原汇总处改为引用上提后的数组，渲染不变（避免两处逻辑分叉）。

### 6.3 提醒卡组件

- 新增 `SkippedNotice({ items, tabKey })`：
  - 无 items → `null`。
  - 标题「本页有 N 条没进注入 —— 看清为什么，就地删改」。
  - 每条一行：`原因标签` + `预览文本`（复用 `.sn-badge` / `.sn-skipped-reason` / `.sn-skipped-text`，原因 label 沿用现有 map）。
  - `items.length > 6` 时只列 6 条 + 「还有 N 条」，与注入页一致。
  - 自述 / 记忆：命中定位的条目右侧给「去改」按钮；未命中或 `preview === '素材层，不注入'` 不给按钮（只展示）。
- 插入位置：在 `sn-panel`（`lib/client.js:2588-2598`）内、`sn-panel-head` 之后、`panels[activeTab]` 之前，按 `activeTab` 插入 `SkippedNotice`。切到哪个页签就显示哪类。

### 6.4 文本匹配定位

- 纯函数 `findByPreview(preview, texts)`：去掉预览尾部 `…`，trim，然后在 `texts` 里找第一个 `text.includes(core)` 的项；找不到再试 `core.includes(text)`；都找不到返回 -1。
- 自述：从 `notes[]`（`lib/client.js` 顶层 notes）取全文数组，命中下标 `stored` → `startEditNote(stored, entry.text)`，并 `setTab('notes')`（已在页内，保险）。
- 记忆：从 `approvedFacts` 取 `{id,text}`，命中 → `setFactEdit({id: fact.id, text: fact.text})`。
- 命中后不清空提醒卡（改完下一回合才重算注入，提醒卡还在属实）；进入编辑态后用户自己保存/取消。
- 未命中：不给按钮，提醒卡上照常显示预览与原因，用户可自己在列表里找。

### 6.5 文案与样式（硬编码中文，my call）

- 标题：「本页有 N 条没进注入 —— 看清为什么，就地删改」
- 按钮：「去改」
- 未命中不给额外提示文字（避免把「找不到」说成「没这条」）。
- 新样式 `.sn-tabskip*` 少量追加到 `CSS`（`lib/client.js:2602` 起），复用主题 token + 深色兜底（`:2817` 附近）。

## 7. 规模

小到中等：单文件前端改动 + 一份测试。按 brainstorming 规则走 short design，但本稿写全以便 builder 直接产出计划。

## 8. My calls（我定的，用户可在读稿时推翻）

1. 范围只做 4 段（notes/facts/persona/profile），其余 5 段留注入页。
2. 沿用注入页的 6 条截断与原因文案。
3. 提醒卡默认展开（不是折叠）——用户要的就是「一眼看见」，再藏就白做。
4. 人格 / 画像只提示不给「去改」（整段草稿没法定位单条）。
5. 文本匹配取第一个命中，不处理重文本歧义。

## 9. 待用户拍板

无（approach 已选 A，边界已按 my call 收口）。若用户对第 8 节任一 call 有异议，读稿时指出即可。

## 10. 测试与验收

- `tests/client.mjs` 新增断言：
  - `skippedForTab` 映射正确（notes→notes、facts→memory、persona→persona、profile→profile、其他→无）。
  - `findByPreview` 命中 / 去省略号 / 未命中。
  - `SkippedNotice` 渲染条目与原因、6 条截断、命中给「去改」按钮 / 未命中不给。
- 全量 `npm test`、`npm run test:accept 12/12`。
- 人工：重启 DSH → 设置页逐页签看提醒卡；造一条超长自述 → 自述页签应出现「预算不足」并「去改」进编辑态。

## 11. 交付纪律

TDD 先红后绿、单 commit（如 `feat: show injection-skipped items in their own settings tabs`）；本地全绿 + 独立复审后才交用户验收。推 main / tag / Release / npm 另行确认，本次不做。
