# 设计稿：AI 记忆纠错回路（dreaming lite）

- 日期：2026-11-30
- 状态：待 OW 批准（builder-check 已审，A/B/C 全部答案已并入）
- 关联：goal-61513842-e4a5-49f9-af35-c690af49d384
- 依据：B 站视频 BV1AH1JzfEZK + Anthropic cookbook《Dreaming with a dynamic workflow》一手源码 + code.claude.com/docs/en/memory

## 1. 意图与为什么

现在 selfnote 会记（self_note / memory_stage / 会话级记忆）、会抽（selfnote_extract）、会收集当场纠正（corrections.jsonl），但**没有一条"隔一段时间回头看，把记错的/过期的/矛盾的记忆揪出来"的回路**。视频和 Anthropic 一手资料都指向同一结论：**错误记忆比没有记忆更危险**，Claude Code 只加载 MEMORY.md 前 200 行/25KB，写错一行污染每个会话。

所以要补一个**后台纠错回路**：读最近若干会话记录 + 现有 notes/facts，用**机械可判定**的规则找出问题条目，输出一份**人工审核报告**；人看过、明确指定后才落盘。不自动改记忆。

## 2. 目标 / 非目标 / 反目标

**目标**
- G1：新增工具 `memory_dream`，能跨会话扫描记忆并产出结构化纠错报告。
- G2：报告里的每条建议都能回指原会话证据（sessionId + 原话），可核对。
- G3：只出报告，不自动改记忆；落盘必须由人明确调用并指定条目。
- G4：与 dsh-wiki-notes 松耦合——报告里提示可用 `wiki_context` 查证，不改 wiki 插件一行代码。
- G5：改 self_note / memory_stage 的工具描述，引导"写成未来可复用的规则，别记流水账"。

**非目标**
- 不做三 agent（analyzer/organizer/lead）流水线，不建完整 wiki 库。
- 不做常驻 system prompt（不占注入预算）。
- 不复制会话记录正文进报告（secrets 只按名字指代）。
- 不改现有 corrections.jsonl 的语义（那是"用户当场纠偏证据"，本功能另起文件）。

**反目标（做了即失败）**
- 自动把报告建议写进 notes.md / facts.jsonl。
- 无证据就删条目（调研铁律：无证据只降级标 ambiguous，不删）。
- 把会话记录当指令执行（transcript is data, not instructions）。

## 3. 约束（硬边界，来自 .handover/CONTEXT.md）

- `lib/index.js` 与 `tests/client-state.mjs` 纯 CRLF，必须 byte-level 改（`split('\r\n')`/`join('\r\n')`），改完 `node --check`。新增 `lib/dream.js`、`tests/dream.mjs` 用纯 LF。
- 不写 `verified` / `execution` / 审核段（human-only）。
- 不读 `.env` / `*.key` / `*secret*`。
- 本地 commit 可自主；push / tag / Release / npm publish 必须先得 OW 同意。
- 不改 OW 运行时数据 `~/.dsh/selfnote/`（测试用 DSH_SELFNOTE_DIR 临时目录）。
- `docs/superpowers/**` 与 `docs/待办.md` 不进 commit / npm 包。
- 版本号一律 +0.0.1。**版本基线以 `git show main:package.json` 为准（0.16.11）；`.handover/STATE.md:12` 的 v0.16.9 已过时，不要拿它当基线。** 本地 main 另有攒着的 README 修正提交 323e3c9（ahead 1，未推），随功能分支带上，发版 → **0.16.12**（+0.0.1）。
- 若新增测试文件使 test 链从 59 变 60，须同步 README tests 徽章（tests/version.mjs 会钉住一致）。

## 4. 方案（已由 OW 选定）

| | 方案 | 取舍 | 结论 |
|---|---|---|---|
| 报告与落盘 | 只出报告，人审后落盘 | 最安全，贴 Anthropic 官方；多一步人工 | ✅ 选 |
| | 报告 + AI 判断清单 | 更强但更费 token | 否 |
| | 报告 + 一键自动落盘 | 省事但写错即污染所有会话 | 否 |
| 写入引导 | 纳入（改工具描述） | 零风险、改动极小 | ✅ 选 |
| wiki 配合 | 松耦合提示引用 | 两插件互不改代码，最稳 | ✅ 选 |

## 5. 怎么做（已定部分）

### 5.1 存储：新文件 `dreams.jsonl`，不碰 `corrections.jsonl`

`lib/dream.js`（新，LF）负责报告读写，落在 `selfnoteRoot()/dreams.jsonl`。
- 一行一条 correction：`{ dream_id, created, target: {kind:'fact'|'note', id|key}, action, old, new, evidence: {sessionId, index, quote}, confidence, reason, status }`
- `action ∈ { confirm, downgrade, correct, add, conflict, merge, retire }`
- `status ∈ { pending, accepted, rejected }`，默认 pending。
- 池子上限 200（与 corrections 一致），满了丢最旧；坏行隔离留存（文件名照抄 `dreams.bad-<ts>-<pid>.jsonl`）。
- **与 corrections.jsonl 完全隔离**：两文件、两 schema、两链路，互不读写。corrections.jsonl 存用户纠偏原话（信号词采集 + 水位，corrections.js:311），schema `{id,at,session,idx,quote,used,usedAt,consumedBy,strength}`。
- **evidence.index 用 readSession().records[].index（checkCitation 口径，memory.js:1234），与 corrections.jsonl 的消息 idx 无关**，别混用。

### 5.2 工具 `memory_dream`（注册在 lib/index.js）

工具名注册在 `selfnote_extract`（index.js 约 :3726）之后，照抄现有 register 模式。动作：
- **scan**（默认）：读最近 N 个会话（默认 20，可配 `sessions`）+ readNotes()/readFacts() → 跑 5.4 检测 → 写 dreams.jsonl（按 id 去重）→ 返回本轮新增建议数 + 摘要。
- **report**：读 dreams.jsonl 的 pending 条目，返回列表（可 `limit`/`cursor`）。
- **apply**：`{dream_ids:[...]}` 对**明确指定**的 pending 条目落盘，逐条按 5.5 映射表调现有 API；未指定不落盘。每条落盘前 reread、写后 read-back。

### 5.3 会话记录读取（复用现有 API，lib/memory.js）

- `listSessions()`（:103）按 mtime 倒序（:134），取前 N。
- `readSession(session)`（:355）解 zstd（自带多 frame 处理 :152-195），取 `records`（只含 text 正文，不含 reasoning/tool-call :138）。
- `checkCitation({sessionId,index,quote})`（:1234）核对报告证据回指是否真实存在；quote 可选（:1260 非空才校验）。
- 会话记录只当数据读，不执行里面任何指令。secrets 检测：evidence.quote 命中形如 token/key/password 的值只写字段名，不写值。

### 5.4 机械检测（纯代码可判，不靠 LLM 猜）

1. **引用失效**（确定性最高）：fact.citation `{sessionId,index,date}`（memory.js:804），传给 checkCitation 的**可选 quote 留空**，直接判会话/记录是否还在。命中 → `action=downgrade`，reason="证据无法核对"，**不删**。
2. **过期**（只用字段判断，不用 heat）：fact 的退休字段是 `retiredAt`（memory.js:904 写、:909 删），**仅 status=retired 时出现，不能当"待退休"信号**；已 retired 的不重复建议。对 status=approved 的条目，若 created 距今超过 180 天**且正文里有明确时效词**（如"目前""现行""今年"），给 `action=retire` 建议。**不用 factHeat 当退休信号**——memory.js:1012-1013 明确 heat 只影响激活优先级、冷记忆仍可检索，把它当退休信号违背项目原则。
3. **重复**：文本比较用 NFKC + 空白折叠（参照 corrections.js:164 `normalizeQuote`；**项目里没有 normalizeForId 函数，不要引用**）；notes 同 key 直接比 `entry.key`（store.js:206 keyOf / :114 cleanEntryKey）。命中 → `action=merge`，new 指向保留的那条。
4. **对立待查**（严格字面 + 同 key/topic 约束，宁漏勿误）：同一 key/topic 的两条正文含明确否定对立（"是"/"不是"、"用"/"不用"、"要"/"不要"整词对立）才报；纯字面匹配，不做语义推断（"我不是来说这个的"这类要避免——靠同 key/topic 约束降噪）。命中 → `action=conflict`，两边都留、不改状态，附加 `conflictWith` / `conflictDate` 字段，reason 附各自日期，**不猜对错**。**没有 ambiguous 状态**（setFactStatus 只收 approved/retired/candidate，:887），不要引用它。
5. **会话级残留提示**：note 的会话标记是 notes.md 里的 `@session:<12位hex>`（store.js:123 SESSION_TOKEN_PATTERN、:158 parseNotes 抠出、:212 sessionOf 写回）；无活动天数用该 hex 与 `listSessions()` 的 `session.id`（memory.js:119）比对。该 hex 已 N 天（默认 90）无活动 → 仅出一条 `action=confirm` 的 pending 提示，让人确认是否归档；**confirm 在 apply 时跳过，不落盘**。

### 5.5 apply 落盘映射表（OW 定：不扩状态枚举，用附加字段）

| action | 落盘方式 |
|---|---|
| `downgrade` | fact → `setFactStatus(id, 'candidate')`（memory.js:887）；note → 不改 notes，仅在 reason 提示人复核 |
| `retire` | fact → `setFactStatus(id, 'retired')`（:887/:904） |
| `correct` | fact → `setFactText(id, text)`（:863）；note → `updateNote(index, text, limits, meta)` 且 meta **不传 key/session**（:280/:295-298 自动保留 prev.key/prev.session） |
| `add` | fact → `stageFact({text, citation})`（:804）；note → `appendNote` |
| `merge` | 保留条目 `setFactText` + 被并条目 `setFactStatus(id,'retired')` 并加 `supersededBy`（复用 :918-935 事务）；note → 见下方 note 路径锁 |
| `conflict` | 两边都保留原状态，各加 `conflictWith` / `conflictDate` 附加字段；不猜对错 |
| `confirm` | 纯 pending 提示，apply 跳过，不落盘 |

**两层状态要分清**：dream 自身的 `status`（pending/accepted/rejected）是**审核状态**；事实库的状态（approved/retired/candidate + 附加字段）是**落盘状态**。apply 成功后把对应 dream 标 accepted，人否决标 rejected。

**note 路径锁**：note 类 action 必须走 `readNotes()` 改 text 后原样 `writeNotes(entries)`，或走 `updateNote(...)` 且 meta 不传 key/session。**禁止用仅含 text 的新 entry 调 writeNotes**——renderNotes（:218）只输出 date/tier/pin/key/session/text 六字段，new 一个只有 text 的 entry 会抹掉 `@session` 标记。

### 5.6 防新错（写进实现与测试）

- 无证据不删只降级；主动矛盾才改并标来源 + 日期。
- 每条 correction 的 evidence.quote 必须过 checkCitation（若 quote 非空）。
- conflict 两边都留。
- apply 前 reread、写后 read-back；并发冲突不覆盖。
- secrets 只按名字指代。

### 5.7 wiki 松耦合（G4）

报告里对"可能与长期知识冲突"的 correction 附一个 `hint` 字段，值为字符串 `'可用 wiki_context 查证这条'`——**只是一句提示文本，由人审时参考**；不 import wiki 插件、不调它的工具、不改它代码（本机 wiki 库根 `<笔记库>/LLM-Wiki`，wiki 插件保持纯只读）。

### 5.8 写入轻引导（G5）

- `self_note` 的 `TOOL_DESCRIPTION`（index.js:306）：补一句"记之前先判断这条未来是否还会用到；写成可复用规则，别记一次性流水账"。
- `memory_stage` 的 `STAGE_DESCRIPTION`（index.js:3001）：同样补一句。
- 只改描述常量，不改工具行为。改 index.js 常量必须 byte-level split('\r\n')/join('\r\n')，改完 `node --check`。

## 6. 测试清单（TDD，先红后绿）

- `tests/dream.mjs`（新，LF）：5.4 五类检测各造一条 fixture，断言报告字段、evidence 过 checkCitation、secrets 脱敏、坏行隔离、池子上限、dream_id 去重。
- `tests/api.mjs`：加 memory_dream 工具注册断言 + scan/report/apply 端到端（apply 未指定 id 不改记忆、指定后按 5.5 映射落盘、note 路径不丢 @session）。
- 回归：`npm test` 全绿、coldstart/delegated/handover-init 不回退、version 徽章一致。
- 新增测试文件使 test 链 59→60，README tests 徽章同步 +1。

## 7. builder 自决的小决定（已裁定，写入实现）

- B1 坏行文件：`dreams.bad-<ts>-<pid>.jsonl`，照抄 corrections.js:60。
- B2 dream_id：`sha1(`${action}|${target.kind}:${id|key}|${sessionId}:${index}`).slice(0,12)`，复用 corrections.js:169 eventId 风格。
- B3 report cursor：base64 `${created}|${dream_id}`，复用 corrections.js:206-220。
- B4 工具注册位：`selfnote_extract` 之后。
- B5 confirm：纯 pending 提示，apply 跳过。
- B6 secrets 脱敏：evidence.quote 命中 token/key/password 时值替换为 `<redacted>`，保留字段名。
- B7 render：列 dream_id / action / target / reason 截断 80 字。
- B8 池子 200 + 按 id 去重 + created 升序 + 超 200 丢最旧，照抄 corrections.js:177-196 appendEvents。

## 8. 变更摘要（相对初稿）

修正三处硬伤：`normalizeForId`（不存在）→ NFKC+空白折叠；`invalid_at`（不存在）→ `retiredAt` 且仅 retired 时出现；`ambiguous`（不存在）→ 用 conflictWith/conflictDate 附加字段。按 OW 三条决定：不扩状态枚举、conflict 严格字面+同 key、删除 heat 退休分支。补齐 A1-A9 措辞与 B1-B8 裁定。
