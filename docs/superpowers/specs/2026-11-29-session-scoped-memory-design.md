# 会话级记忆（session-scoped self_note）设计

日期：2026-11-29
状态：待 OW 批准（已完成 builder-check 修订，A/B/C 全部定案，无待定项）

## 意图 / 为什么

OW 要插件能记一条「本会话需要、跨会话不用」的记忆。跨会话后**不注入、不污染长期画像、不影响新会话**即可，**不要求物理删除**（文件里留着没关系）。

OW 已确认的语义：
1. 删除 = 跨会话不再注入，不是抹掉文件。
2. 默认跨会话，会话级是显式例外（「不是每个会话都要主动跨会话」——但为避免老记忆集体降级，默认保持 persistent，要「只本会话」时显式标）。
3. builder-check 提出的 3 个语义分叉，OW 于 2026-11-29 全部按推荐拍板（见「OW 补充决定」节）。

## 目标

- `self_note` 增加作用域：默认 `persistent`（跨会话，等同现状）；`session`（只当前会话注入）。
- 会话级条目：写入时绑当前会话 id；注入时只在本会话放出；换会话自动不注入。
- 文件保留、不物理删除；存量无标记条目行为逐字节不变。

## 非目标

- 不物理删除 / 清理 notes.md 条目。
- 不改 core/stable/temp 三型的语义、TTL、预算。
- 不改 `memory_stage` / facts.jsonl / 对话记录。
- 本轮不给设置页加 UI 开关，作用域通过 `self_note` 工具参数表达。
- 不改导入导出的其他字段。

## 反目标（做了即失败）

- 默认作用域改成 session → 老记忆集体降级为用完即弃。
- 缓存串会话 → A 会话的会话级记忆出现在 B 会话首回合。
- notes.md 手写条目因新标记解析错乱或内容被吞。
- 会话级条目从 `presetsSegment` / 设置页 / doctor 等旁路漏出到别的会话。

## 约束

- `lib/index.js` 与 `tests/client-state.mjs` 纯 CRLF：byte-level 改（按 `\r\n` split/join），改后 `node --check`。
- 版本 +0.0.1（当前 main 0.16.10 → 0.16.11）。注意：工作区当前 checkout 在 `handover-review-local`（0.16.9），功能从 main 开，版本基点是 main 的 0.16.10。
- TDD：先写失败测试再写实现，看红转绿。
- 不改 `~/.dsh/selfnote/` 运行时数据（测试一律在临时目录用 `DSH_SELFNOTE_DIR` 隔离）。
- 设计批准前不写产品代码。

## 方案（OW 已选：方案一）

方案一：给 self_note 加作用域标记 + 注入按会话过滤。改动集中在 notes.md 读写格式、注入过滤、缓存键；贴现有结构，不新建存储。
- 否决方案二（把 `[临时]` 改成会话级）：会改掉 temp 现有的「14 天、跨会话可见」语义，且所有临时记忆一刀切不能跨会话。
- 否决方案三（独立会话记忆文件）：要新建一套存储/预算/导入导出对接，最重。

## 决定怎么做（builder 可直接照此实现，无待定项）

### 会话 id 取值与短化（固定，写入/注入/缓存共用一套）

- 会话 id **统一**取 `currentSessionId(ctx)`（`lib/index.js:2331-2339`）：`header.id` 优先、`session.id` 兜底，拿不到返回 `''`。
- 短化函数固定为 `sha1(normalizeForId(id)).slice(0, 12)`（`node:crypto` + `lib/explain.js:12 normalizeForId`，与 `contentId` 同风格，12 位十六进制）；空 id 返回 `''`（不哈希空串）。
- 写入打标、注入比对、缓存键三处**必须调用同一个短化函数与同一取值优先级**，不得各自取 `session.id` / `header.sessionId`。压缩补偿端 `sessionKeysOf`（index.js:1606-1610）登记多个键是另一回事，本功能不依赖它。

### 数据格式（语法定死）

- 行内各段**固定顺序**：`- <日期> [tier标记] {key} @session:<token> 正文`
  - 例：`- 2026-11-29 [临时] {k3x} @session:abc123def456 这条只本会话用`
- 标记段放 `{key}` 之后、正文之前；`@session:` 与 token 之间无空格，token 后一个空格接正文。
- `parseNotes`（lib/store.js:134/140）：主正则吃 date 与 `[tag]` → rest；二次匹配抠出 `{key}`；再从剩余文本开头匹配 `@session:(\S+)\s*` 得 `session`，剩下的才是正文 `text`。无该段则 `session` 为空。
- `renderNotes`（lib/store.js:191-192）：按同顺序拼回，仅在 `session` 非空时输出 `@session:<token> ` 段。
- `entry` 增加 `session` 字段（空串 = persistent）。无标记条目解析结果与改造前逐字节一致。

### 写入路径

- `self_note` 的 `PARAMETERS` 增加 `scope: 'persistent' | 'session'`，默认 `persistent`；`TOOL_DESCRIPTION` 同步说明。
- `scope` 参数**仅对 `action='write'` 生效**，其他 action 传了忽略。
- `execute(args)` 在 `scope === 'session'` 时取短化后的会话 token（`ctx` 在 `apply()` 注册工具的闭包里可见，index.js:3361），传给 `appendNote` 的 `meta.session`。
- 拿不到会话 id（token 为空）时：降级为 persistent 并在返回值里给 `warning`，宁可多留，不可静默错绑。

### store 写路径：编辑/归档保留标记（A 类）

- `appendNote`（lib/store.js:233-237）、`updateNote`（:253，next 重建 263-271）、`setNoteMeta`（:286，next 重建 293-299）重建 entry 时**均须保留 `session` 字段**；`deleteNote` 归档时保留标记。
- 理由：改个错别字、改 tier/pin/key、归档都不能让会话级条目悄悄变成跨会话（OW 决定：编辑后保持会话作用域）。

### 子代理写入（OW 决定）

- 子代理会话（delegated，`lib/index.js:2346-2353` 注入被跳过）里用 `scope=session` 写的条目，**算子会话自己**：按写入时拿到的 sessionId 打标，忠实记录。
- 写入端不识别 delegated、不做降级；子代理本就不注入记忆，它写的东西不会污染主线。

### 注入路径：过滤点在源头（A 类）

- `composeInjection` 把 `sessionId` 传给 `assembleInjection`（当前 index.js:1656 未传）。
- `assembleInjection` 增加 `options.sessionId`，**在内部 `readNotes()` 之后、所有下游段之前**按 session 一次性过滤，得到同一份已过滤数组。
- `presetsSegment`（index.js:1291）、`notesSegment`（:1276）、`packNotes` 全部吃这份已过滤数组——杜绝会话级带 key 的条目从协作默认段漏出。
- 过滤规则：`entry.session` 非空且不等于当前会话短 token → 排除。跳过原因复用 `scope`（explain.js:4 的 SKIP_REASONS 已有 'scope'）。
- **被会话过滤跳过的条目不进 skipped 门牌、不计入 tiers 计数**，保持注入文本与计数一致。
- 无当前会话 id 的装配路径（doctor index.js:1907、state :2655、budgetOf :2789、capacity :2836/:2847、设置页、离线渲染）：会话级条目**一律不显示/不注入**（OW 决定：所有装配路径统一过滤）。

### 缓存键（必须项）

- 注入文本现在依赖 sessionId，而 `composeInjection` 的 key 当前只在压缩补偿时带 sessionId（index.js:1643）。
- 改：key **总是**带会话维度 `|sid` + 短 token，保证两个会话各自一份缓存，否则 A 会话的会话级记忆会被缓存粘给 B 会话。
- `keyAfter` 重算（index.js:1681）也必须带新 `|sid`，否则 touchFacts/touchTopics 后把会话维度洗掉。
- handover marker 命中分支（index.js:1649-1653）依赖 key 里的 `|hv`，新维度不得覆盖它。
- spotlight suffix（index.js:1643）已带原始 sessionId，新增短 token 与之同源（同一 `currentSessionId` 取值），两者并存于一个 key 时不可混用/不可来自不同取值。

### 导出 / 导入（A 类）

- `buildBundle`（transfer.js:50/60）导出时**先过滤掉会话级条目**，再构造 notes；`counts.notes`（transfer.js:59）取**过滤后数组长度**，保证审计与 bundle 内容同源（只改 map 不改 counts 会虚报）。
- `mergeBundle`（transfer.js:186）重建 note 对象时只保留 `date/text/tier/pin`，天然剥离 session 字段；**不新增剥离分支、不改 `validateBundle`**（transfer.js:90-107 不校验 note 字段，手工塞进来的 session 会被静默忽略，行为正确），带 session 的 bundle 不计 skipped。存量 bundle 本就无 session 字段，行为不变。

### 测试（先红后绿，并入现有文件）

- 并入 `tests/store.mjs` 与 `tests/api.mjs`，**不新建测试文件**。
- store：`parseNotes`/`renderNotes` 往返含 session 段；存量无标记条目解析不变；`appendNote`/`updateNote`/`setNoteMeta`/`deleteNote` 编辑后 session 保留。
- 工具：`scope=session` 写入带会话标记；注入同会话放出、换会话不放；拿不到 id 时降级 persistent 且有 warning；子代理写入算子会话。
- 缓存：两会话交替注入互不串记忆；keyAfter 重算后会话维度不丢。
- 旁路：`presetsSegment` / 设置页 / doctor 离线装配不漏会话级条目。
- 兼容：存量条目行为不变；导出不含会话级条目且 counts 同源；导入天然剥离。
- 全部用 `DSH_SELFNOTE_DIR` 临时目录隔离，不碰 OW 运行时数据。

## OW 补充决定（builder-check 的三条 C 类，2026-11-29）

| # | 问题 | OW 决定 | 影响 |
|---|---|---|---|
| 1 | 设置页/doctor/离线渲染等无会话路径是否显示会话级条目 | **一律不显示**，所有装配路径统一按会话过滤 | 过滤放在源头（assembleInjection 内 readNotes 后），覆盖所有调用点 |
| 2 | 子代理会话里 scope=session 写的条目算哪个会话 | **算子会话自己**，按写入时 sessionId 打标，不降级不拒绝 | 写入端不识别 delegated |
| 3 | 会话级条目被编辑/改 meta/归档后是否保持作用域 | **保持会话作用域**，编辑只改内容或标记，不改身份 | store.js 四个写路径都要保留 session 字段 |

## builder-check 反馈处理记录（fresh subagent 审后）

- **版本问题**：builder 读的是当前 checkout 的 `handover-review-local`（0.16.9），判定「0.16.10→0.16.11」为错。已用 `git show main:package.json` 核实 main=0.16.10，功能从 main 开，版本正确，非缺陷。
- **A 类（已答没写清）**：会话 id 与短化固定措辞、过滤范围定源头、导出 counts 同源、导入天然剥离不改 validateBundle、store 四写路径保留 session —— 已全部写入本文对应小节。
- **B 类（builder 自决）**：token = sha1 前 12 位十六进制；语法 `@session:<token>` 放 `{key}` 后正文前；测试并入 tests/store.mjs 与 tests/api.mjs；scope 仅对 write 生效 —— 已全部定死写入本文。
- **C 类（需 OW 定）**：三条已由 OW 拍板，见「OW 补充决定」节。
- 至此文档无待定项，可直接进入 writing-plans。
