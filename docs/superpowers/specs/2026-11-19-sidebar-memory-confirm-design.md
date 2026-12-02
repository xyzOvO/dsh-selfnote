# 侧栏「记忆确认页」设计（dsh-selfnote）

> 状态：已批准 · 2026-11-19（OW 批准，四个 my call 全部维持）· 基于 0.15.0（HEAD `4319f79`，另外 3 commit 已 push 未发版）
> 作者：基于与 OW 的讨论（m00037 提出、m00150 定案选 A）
> 落盘位置：本仓库 `docs/superpowers/specs/2026-11-19-sidebar-memory-confirm-design.md`

## 0. 一句话

在 DSH 左侧栏加一个图标，点开是一张**只做「这几条要不要记住」的极简确认页**——把小白唯一需要动手的动作（采纳候选）从设置页六层深处，提到眼前。

## 1. 意图与为什么

dsh-selfnote 会往 AI 的长期记忆里攒「候选」（自动采集/模型提交的待确认条目），但**人工采纳闸**是硬约束：候选不点采纳就永远不进注入。现在唯一的闸在「设置 → 人格（自述）→ 记忆页签 → 待确认卡片」。对小白来说这条路太深——他甚至不知道有东西在等他确认。

左侧栏是 DSH 的持久导航列（每个会话都在），适合放一个「有需要确认的就点这里」的入口。入口打开的是**独立主区页**，所以不做"浮在对话旁的小挂件"（那是 `conversation.composer.dock` 的位置，不是侧栏）。

判断这个Feature是否值得做的唯一标准：**能不能让"点采纳"这个动作比现在少点三下、少懂三个词。**

## 2. 目标 / 非目标 / 反目标

### 目标

1. 侧栏出现一个持久图标（`记忆确认`），点开进入主区一个独立极简页。
2. 页面只列 `state.facts.candidates`，每条提供「记住」和「不记」两个动作，均走现有 `POST /api/selfnote/fact`。
3. 大白话文案 + 出处小字 + 空态指引，不要求用户理解 candidate / approved / retired 这些词。
4. 与设置页「记忆」页签读同一份数据；任一边改完，另一边下次刷新看到一致结果。
5. 服务端接口与数据结构零改动；复用现有 `/state` 和 `/fact`。

### 非目标

- 不做"与对话同屏的浮动小面板"——那不是左侧栏，本次明确排除（对应方案 C）。
- 不在确认页里做改正文 / 退役管理 / 画像 / 人格 / 注入 / 体检 / 迁移——那些留在设置页原样不动。
- 不自动采纳、不自动裁决冲突（硬约束）。
- 不建定时任务、不主动推送消息、不在每回合注入里加引导（被动注入原则不变）。
- 不做多语言字典（详见 §8 my call 3）。

### 反目标（做出来就算失败）

1. 图标点开是空页，或者只是把设置页整块搬过来——小白照样迷路。
2. 页面塞满六页签/高级设置——认知门槛没降，等于换了个地方重演老问题。
3. 两个入口状态打架：这边点完采纳，设置页还显示"待审"。
4. 侧栏图标和目标面板注册不成对：图标点了没反应，或面板存在但没法从 UI 打开。

## 3. 现状事实（写文档时已核对，路径精确到行）

- `dsh-selfnote/lib/client.js:2703-2719`：目前只有一处注册 `ctx.slots.inject('settings.section', ...)` → `register({name:'settings.section', id:'selfnote', order:48, label:'人格（自述）'}, props => h(SelfNoteSection, props))`；CSS 在 `:2695-2701` 用 `ctx.effect` 注入并 cleanup；`:2722-2728` 导出 `{name:'selfnote', inject:['slots'], apply}`。
- `dsh-selfnote/package.json:40-48`：`dsh.client = { platform:'web', inject:[] }`，`./client` 已导出，`files` 含 `lib`。
- `dsh-selfnote/lib/client.js:20-58`：`API='/api/selfnote'`，同源 token `window.__DSH_SELFNOTE_TOKEN__` + `x-selfnote` 头，`apiGet/apiPost` 已是工厂顶层函数。
- `dsh-selfnote/lib/client.js:64-77`：`citeOf(fact)` 生成出处串（会话/序号/日期或自动采集、出现次数、冲突/相似）。
- `dsh-selfnote/lib/client.js:747-768, 828-832`：候选/采纳/退役三数组来自 `state.facts.{candidates,approved,retired}`；`setFact(id,status)` 是 `SelfNoteSection` 内部函数（依赖它的 `apply/setBusy/setNotice`），新页需要自己的简版。
- `dsh-selfnote/lib/index.js:3294-3311`：`POST /fact` 接受 `{id,status}`（或 `{id,text}`），`setFactStatus` 落盘后返回整份 `stateOf(inline)`；`lib/memory.js:842-873` 状态三态 `approved/retired/candidate`，采纳 +1 version，退役记 `retiredAt`，恢复时清理。
- `dsh-selfnote/tests/client.mjs:60, 66-91`：`inject` 断言 `['slots']`；`slots.inject` 桩只接 `settings.section`，`register` 后断言 `registered.length===1`。新增注册必须同步改这个桩。
- 项目无 locale 目录，UI 文案全部硬编码中文。仓库 `lib/client.js`、`tests/client.mjs` 是纯 LF（已核：CRLF 0 / LF 2729 与 128）；但**快照记载 `lib/index.js`、`tests/client-state.mjs` 是纯 CRLF**——本次不碰这两个文件。
- DSH 侧栏机制（安装版文档，已提取到 `D:/AiMod/02/.dsh-*` 工作副本）：
  - `sidebar.panellist` 是 root list，`list id` 直接对应 main panel 的 key；侧栏自己画按钮、label、选中态，注册方只提供图标组件（`PropsRuntime<'sidebar.panellist'>` 给 `size`/`active`）。
  - 主区页注册到 root keyed `main`，`key` 为该页唯一 id；`ctx.layout.selectPanel(id)` 选中，`null` 回对话；页面替换对话区，不渲染 Chat/Trajectory tab。
  - 入口与目标必须**分别** `ctx.slots.inject` 注册、分别返回 disposer；disposer 丢了热重载会重复注册并失联（现有 client.js:2704-2705 注释就是这个坑）。
  - 真实范例：`dsh-client-ui-plugin-manager/src/client/index.ts:129-173`——`inject('main')` 注册 `key:PANEL_ID` 的页面，`inject('sidebar.panellist')` 注册 `id:PANEL_ID` 的图标，两者同 id。
  - 图标**不能** `require('@deepseek-ai/dsh-client-ui-primitives')` 或其他宿主 Client 包（practices.md:35）；手写 SVG（`templates/decoration/client.js` 是手写 `h('svg',...)` 的现成范式）。
  - 样式走 `--dsw-alias-*` 主题 token（practices.md:34），具体 token 名以运行时 Theme 列表为准。
  - 可见 UI 文本按规则应走 `ctx.locale`（ui-plugin.md 末段），本项目当前未接（见 §8 my call 3）。

## 4. 硬约束

- 零第三方依赖；不引入 React 之外的包（React 由宿主 `__ModuleLoader__` 提供）。
- 不 require 宿主 Client 模块、不写 `document.body`、不用 iframe、不另建 app root。
- 改 `lib/*.js` 后必须重启 DSH 才生效——本地验收必须重启。
- 每任务 TDD 先红后绿、单 commit；六道交付关照旧（独立复审 → Critical/Important 按 TDD 修 → 本地验收 → 用户验收 → 只推 main 需明确授权 → tag+Release+npm 另行确认）。
- 发版 minor 只升一位；推 main / 打 tag / 建 Release / 发 npm 都是**另行确认**，本次不触碰。

## 5. Approaches（已选 A，记录取舍）

| 方案 | 做法 | 取舍 |
|---|---|---|
| A（已选） | 侧栏图标 → 主区极简「记忆确认页」，只做待确认条目的采纳/不记 | 认知门槛最低；代价是页面与对话互斥，点开时看不到聊天 |
| B | 侧栏图标 → 直接把设置页切到「记忆」页签 | 零新 UI、最快；但六页签和术语原封不动，小白门槛没降——只是换皮 |
| C | 不用侧栏，在输入框旁 `conversation.composer.dock` 放常驻徽标「记忆 2」+ 小卡片 | 不离开对话；空间小、卡片塞不下出处与说明，且**不是用户要的左侧栏** |

选 A 的理由：小白全程只有一个动作要做，那就把这个动作单独做成一个页面，别让他先学会用设置页。

### 页内已定的子取舍

- **「不记」= 一键 `retired`**（不是硬删）：服务端 `setFactStatus(id,'retired')` 保留条目、只是不再注入、可恢复；确认页文案必须说清"不记 = 不再进 AI 脑子，没删除，随时能在设置页找回"。不沿用设置页的"两步退役"——那个两步是防误触高级操作，审核页语境就是一次点决。（my call，见 §8）
- **不做侧栏红点徽标**（第一版）：图标 label 固定「记忆确认」，条数在页面里显示。侧栏入口自己 fetch 状态+维护订阅会放大生命周期与清理面，第一版不值当。（my call，见 §8；如果用户要，作为后续独立小任务）

## 6. 设计详述

### 6.1 侧栏入口

- 注册：`ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name:'sidebar.panellist', id:'selfnote-memory-confirm', order:10, label: () => '记忆确认' }, SelfNotePanelIcon))`。
- `id` 必须与主区面板 `key` **完全相同**（宿主靠这个 id 把图标连到面板；参照 plugin-manager 的 `PANEL_ID` 共用）。
- `order:10`：插件管理器占 0，不抢它的位置（my call）。
- 图标组件：手写 SVG，如一个"便签 + 对勾"的简笔；按传入的 `size` 画，颜色用 `currentColor`（继承侧栏文字色），不写死品牌色；`aria-hidden`；不 require 宿主图标包。
- 把 `register` 的返回值（disposer）直接 `return` 给 `inject` 调用者，不自己存。

### 6.2 主区确认页

- 注册：`ctx.slots.inject('main', () => ctx.slots.register({ name:'main', key:'selfnote-memory-confirm', ... }, MemoryConfirmPage))`。
- 页面是 React 组件，自己 `useEffect` 里 `apiGet('/state')` 读 `state.facts.candidates`；加载中/失败/空态三分支。
- 文案与结构（大白话，全部中文硬编码，同现有策略）：
  - 标题：`AI 想记住这些，你点一下就行。`
  - 副标题：`记住 = 下次对话它还会想起来；不记 = 不再提，但没删除。`
  - 待确认条数：如 `还有 2 条等你确认`。
  - 每条卡片：
    - 正文：`fact.text`（原样）。
    - 小字：`citeOf(fact)` 的出处（"← 会话 xxx 第 n 条 · 日期"，或"← 自动采集"）。小字可折行，不折叠（小白不该需要点开才看到依据）。
    - 触发类型徽标沿用 `triggerLabel(fact)` 的中文映射（长期约定/禁止/偏好/纠正/自动采集/手动提交），放在正文上方或下方，与小字同级。
    - 两个按钮：主按钮「记住」→ `setFact(id,'approved')`；次按钮「不记」→ `setFact(id,'retired')`。
  - 每行操作成功后：本地重取 `/state`（服务端返回整份 state），这条从列表消失并显示一行提示（`已记住，下次对话生效。` / `不记了，随时能在设置页找回。`）。
  - 空态：`现在没有需要你确认的记忆。AI 想到新的，会出现在这里。` + 一行次级入口（见下）。
  - 底部次级入口：`想改已经记住的、或者看更多 → 设置页`。优先调用宿主公开的设置入口；第一版若无法可靠调用，降级为**纯文案指引**（`去左下角齿轮 → 人格（自述）→ 记忆`），不写死未验证的 API。（builder 可自行查证后定，查不到就走降级）
  - 返回对话：复用宿主面板自己的返回/关闭控件；若需要代码触发，用 `ctx.layout.selectPanel(null)`。**不**自己造一个"关闭"按钮强行跳走，`main` 页不渲染 Chat tab 是宿主行为。

### 6.3 数据流与状态同步

- 读：`apiGet('/state')` → 取 `facts.candidates`（新字段如 `relations` 不影响本页，忽略即可）。
- 写：按钮 → `apiPost('/fact',{id,status})` → 成功后用返回数据刷新本地视图（重取 `/state` 或直接用返回值，二选一，builder 定；两者都读同一份 facts）。
- 不跨页做实时推送/事件总线；设置页下次打开或刷新看到一致状态即可（都读 `facts.jsonl`）。
- 不改服务端、不改 facts 结构、不改注入账本；本页操作产生的 `via:'settings'` 留痕沿用现有 `/fact` 处理（若希望区分来源可加 `via`，但那要动服务端——第一版不做，见非目标）。

### 6.4 注册与生命周期

- `module.exports` 从 `inject:['slots']` 改为 `inject:['slots','layout']`（`ctx.layout.selectPanel` 需要 layout 注入，参照 plugin-manager 的 inject 列表）。连带 `tests/client.mjs:60` 的断言要改。
- 现有 `settings.section` 注册**原样保留**，不迁移、不删。
- 两个新注册都把 disposer 交还注入器；`ctx.effect` 只用于必要的资源；组件卸载时 `[AbortController]` 或等价方式取消在途 fetch，避免卸载后 setState。
- CSS：复用现有 `.sn-*` 体系（同一份 `dsh-selfnote-styles`）；新增规则加 `.sn-confirm-*` 前缀；容器/按钮颜色优先用 `--dsw-alias-*`，找不到对应 token 时退回现有 `sn-*` 样式变量，禁止硬编码品牌色。

### 6.5 测试策略（TDD，先红后绿）

- 扩展 `tests/client.mjs`：
  - `mod.inject` 断言改为含 `layout`；
  - `slots.inject` 桩改为按 name 分派（接收 `settings.section`、`sidebar.panellist`、`main` 三个），`register` 记录全部；
  - 断言：侧栏 entry 的 `meta.name/id/label`、图标是函数组件；main 页 `meta.name==='main'` 且 `key` 与 entry `id` 相同；两个注入的 disposer 都被交还（桩里验证返回值为函数或被调用）；现有设置页断言保持绿。
- 新增 `tests/client-memory-panel.mjs`（或并入 client.mjs，builder 定）：用现有 React 替身渲染确认页组件，断言：
  - 空候选 → 出现空态文案；
  - 有候选 → 每条有「记住」「不记」按钮和出处文本；
  - 点「记住」→ `fetch` 收到 `POST /fact` 且 body 为 `{id,status:'approved'}`；点「不记」→ `status:'retired'`；
  - 卸载时取消在途请求（若实现用了 AbortController）。
- 不新增服务端测试（接口未改）；`tests/api.mjs` 等保持绿。
- 全量 `npm test` + `npm run test:accept` 绿才算本地验收通过；改过 lib 后重启 DSH，在真实 Web 页面验证：图标出现 → 点开 → 有/无候选两态 → 采纳后设置页刷新一致 → 返回对话 → 刷新后入口仍在。

## 7. 规模

小项目：2 个 slot 注册 + 1 个页面组件 + 1 个图标组件 + 测试扩展；服务端零改动。设计文档按 full 写（覆盖意图/边界/机制/取舍/测试/交付），便于 builder 直接出计划。

## 8. 我的 call（你没定、我替你定的；审文档时可推翻）

1. **「不记」一键退役**，不做二次确认；靠提示语和可恢复性兜底（理由：审核页语境一次点决，设置页的两步是给高级操作防误触的）。
2. **侧栏第一版不做红点徽标**；条数只在页面里显示（理由：避免侧栏入口自己订阅数据、放大清理面）。
3. **不接 `ctx.locale`，沿用硬编码中文**——与插件现有 UI 一致，省一套字典维护；代价是与 DSH 的"可见文本走 locale"规则有偏差。若 OW 要严格合规，则改为 `inject` 加 `'locale'` + 内置 zh 词典（en 可 fallback 到 zh 或另补），这是一笔明确的新增工作量。
4. **面板 id 用 `selfnote-memory-confirm`**、`order:10`、不跨页实时同步——都是不影响功能语义的实现选择。
5. **改测试数据后不 commit 设计文档本身**，等 OW 批准 spec、进入实现阶段再按仓库 commit 纪律处理（本地落盘 ≠ 产品代码）。

## 9. 待决（只有 OW 能定 / builder 也答不了的，集中在这里）

- 上面 §8 的 3 条 my call 是否推翻（尤其 locale 合规与红点徽标）。
- 空态/次级入口的文案是否照抄本文案（"AI 想记住这些…"），或 OW 有更顺口的说法。
- 设置页次级入口：走宿主 API 直开，还是第一版就用文案指引？（builder 先查，查不到走文案；这条 OW 可指定"必须能点开"）

## 10. 交付纪律（不变）

- 设计文档批准 → `writing-plans` 出计划 → 计划内 TDD 实现，单 commit。
- 六道交付关：独立复审 → Critical/Important 按 TDD 修 → 本地验收（含重启 DSH + 真实页面） → 用户验收 → 只推 main 需明确授权 → tag + Release + npm 另行确认。
- 发版 minor 只升一位；当前 0.15.0，本功能若发版应为 0.16.0（除非 OW 另有口径）。
