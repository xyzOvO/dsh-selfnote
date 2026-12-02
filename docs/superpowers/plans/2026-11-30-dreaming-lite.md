# Dreaming Lite（AI 记忆纠错回路）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 dsh-selfnote 加一个 `memory_dream` 工具：读最近会话 + notes/facts，用五条机械规则产出人工审核报告 `dreams.jsonl`，人明确勾选后才逐条落盘；配套写入轻引导与 wiki 松耦合提示。

**Architecture:** 新建自包含 `lib/dream.js`（存储层 + 五类检测 + apply 映射，副作用通过注入参数传入，便于测试），`lib/index.js` 只加一个 import、一个工具注册块、两处描述文字。不改 dsh-wiki-notes 一行代码，仅在报告条目里附 `hint` 字符串。

**Tech Stack:** Node ESM，零第三方依赖（复用 `node:crypto` sha1、`node:fs`），沿用项目 `writeAtomic`/`writeJsonAtomic` 与 corrections.js 的模式。

**Spec:** `docs/superpowers/specs/2026-11-30-dreaming-lite-design.md`（OW 已选中全部方案与三条 C 类决定；builder-check 已审）

## Global Constraints

- `lib/index.js` 与 `tests/client-state.mjs` 纯 CRLF：byte-level 改（`split('\r\n')`/`join('\r\n')`），改完 `node --check` + 复核 crlf/loneLF 计数。新文件 `lib/dream.js`、`tests/dream.mjs` 用纯 LF。
- 不写 `verified` / `execution` / 审核段（human-only）；不动 `~/.dsh/selfnote/` 运行时数据（测试用 DSH_SELFNOTE_DIR 临时目录）。
- 版本一律 +0.0.1：本地 main = 0.16.11（攒着的 README 提交 323e3c9 随分支带上），发版 → **0.16.12**。
- test 链新增 `tests/dream.mjs` 后 59→60，README tests 徽章同步 +1（tests/version.mjs 钉住一致）。
- 只做报告不自动落盘；无证据不删只降级；conflict 两边都留；secrets 只按名字指代。
- 本地 commit 可自主；push / tag / Release / npm publish 必须先得 OW 同意。

## Review Focus

- **apply 未指定 id 绝不落盘** —— Task 3 测试：传空 `ids` 断言所有 apply 回调零调用。
- **note 类 apply 不丢 `@session` 标记** —— Task 3 测试：走 updateNote 且 meta 不传 key/session 的路径。
- **无证据（checkCitation 核不回）只降级不删** —— Task 2 引用失效检测测试断言 action=downgrade 且无删除动作。
- **heat 低不作为退休信号** —— Task 2 过期检测测试： Approved + 高热但超期无时效词 → 不产生 retire。
- **conflict 严格字面 + 同 key，两边都留** —— Task 2 对立检测测试：泛泛的"我不是来说这个的"不报；同 key 的"用/不用"才报且不改状态。

---

### Task 1: dream.js 存储层

**Files:**
- Create: `lib/dream.js`
- Test: `tests/dream.mjs`

**Interfaces:**
- Produces: `DREAMS_PATH`, `normalizeDream(raw)`, `dreamId({action,target,sessionId,index})`, `readDreams()`, `writeDreams(list)`, `appendDreams(list)->added`, `listDreams({cursor,limit,status})->{items,nextCursor,total,pending}`, `setDreamStatus(ids,status)->{marked}`。correction 形状 `{dream_id,created,target:{kind,id|key},action,old,new,evidence:{sessionId,index,quote},confidence,reason,hint,status}`；action∈{confirm,downgrade,correct,add,conflict,merge,retire}；status∈{pending,accepted,rejected}。
- Consumes: `selfnoteRoot()`（store.js:82）、`writeAtomic`/`writeJsonAtomic`（atomic.js）、`createHash`（node:crypto）。

- [ ] **Step 1: 写失败测试** `tests/dream.mjs` 存储节：设 `DSH_SELFNOTE_DIR=mkdtemp`；`appendDreams` 两条 → `readDreams()` 长度 2；重复 append 同 id → added=0；`listDreams({status:'pending'})` 只给 pending；`setDreamStatus([id],'accepted')` 后 report 不再给该条；塞一行坏 JSON 进 dreams.md 同级文件 → `readDreams()` 跳过且生成 `dreams.bad-*.jsonl`；构造 205 条 → 上限 200 且保留最新。断言 `dreamId()` 是 12 位 hex、同输入稳定。
- [ ] **Step 2: 跑测试确认 RED** `node tests/dream.mjs` → 因 `lib/dream.js` 不存在报 MODULE_NOT_FOUND。
- [ ] **Step 3: 实现存储层** 照抄 corrections.js：`normalizeDream` 校验字段、坏行隔离（文件名 `dreams.bad-<ts>-<pid>.jsonl`）、`appendDreams` 按 dream_id 去重 + created 升序 + 超 200 丢最旧、`encodeCursor/decodeCursor` 用 `created|dream_id` base64、`dreamId` 用 `sha1(...).slice(0,12)`。
- [ ] **Step 4: GREEN** `node tests/dream.mjs` → 存储节全过。
- [ ] **Step 5: Commit** `git add lib/dream.js tests/dream.mjs && git commit -m "feat(dream): add dreams.jsonl review store"`

### Task 2: 五类机械检测

**Files:**
- Modify: `lib/dream.js`, `tests/dream.mjs`

**Interfaces:**
- Produces: `redactSecrets(text)`, `detectStaleCitations({facts,sessions,checkCitation})`, `detectExpired({facts,now})`, `detectDuplicates({notes,facts})`, `detectConflicts({notes,facts})`, `detectSessionResidue({notes,sessions,now,inactivityDays})`, `scan({sessionCount,now,io})`。每个 detect 返回 correction 数组（不含 dream_id/status，由 scan 补齐）。`io` 默认 `{readNotes,readFacts,listSessions,readSession,checkCitation,contentId}`，可注入。
- Consumes: `readFacts`/`listSessions`/`readSession`/`checkCitation`（memory.js）、`readNotes`（store.js）、`contentId`（explain.js:21）。

- [ ] **Step 1: 写失败测试** `tests/dream.mjs` 检测节，五类各一 fixture：①引用失效——fact.citation 指向不存在的 sessionId，checkCitation 返 ok:false → action=downgrade、reason 含"证据"、无删除。②过期——approved + created 200 天前 + 正文含"目前" → retire；approved + created 200 天前 + 无时效词 → 无建议（heat 不作为信号）。③重复——两条 note 文本 NFKC 归一化后相同 → merge；两条 fact 同正文 → merge。④对立——同 key 的"用"/"不用" → conflict 两边都留、加 conflictWith；不同 key 或"我不是来说这个的" → 不报。⑤会话级残留——note.session=contentId('s1')，sessions 里 s1 的 mtime 100 天前 → confirm；30 天前 → 不报。另测 `redactSecrets('token=abc123')` 值变 `<redacted>`。
- [ ] **Step 2: 跑测试确认 RED** `node tests/dream.mjs` → 检测断言因函数未导出失败。
- [ ] **Step 3: 实现五类检测** 按 design 5.4 + Review Focus：文本归一化用 NFKC+空白折叠（自写 `normalizeText`，不引用不存在的 normalizeForId）；过期只读 `retiredAt`/created/时效词，不碰 factHeat；对立用词对 `[['用','不用'],['是','不是'],['要','不要'],['启用','不启用']]` + 同 key/topic 约束；会话残留用 `contentId(session.id)===note.session` 比对 mtime。secrets 正则匹配 `token|key|password|secret` 后的值替换 `<redacted>`。
- [ ] **Step 4: 实现 scan 编排** `scan({sessionCount=20,now=Date.now(),io=defaultIo})`：取 `io.listSessions().slice(0,sessionCount)`，逐会话 `io.readSession` 不展开全文进报告（只用 checkCitation 核证据）；五类检测汇总 → 每条补 dream_id/created/status='pending'/hint（conflict 类附 `'可用 wiki_context 查证这条'`）→ `appendDreams` → 返回 `{added, summary:{stale,expired,duplicate,conflict,residue}}`。
- [ ] **Step 5: GREEN** `node tests/dream.mjs` → 检测节全过。
- [ ] **Step 6: Commit** `git add lib/dream.js tests/dream.mjs && git commit -m "feat(dream): add five mechanical memory checks"`

### Task 3: apply 落盘映射

**Files:**
- Modify: `lib/dream.js`, `tests/dream.mjs`

**Interfaces:**
- Produces: `applyDreams({ids, apply, now}) -> {applied, failed, results}`。`apply` 是回调对象：`{setFactStatus(id,status),setFactText(id,text,meta),stageFact(input),updateNote(index,text,limits,meta),appendNote(text,limits,meta),readNotes(),writeNotes(list),setDreamStatus(ids,status)}`。
- Consumes: Task 1 的 `readDreams`/`setDreamStatus`；Task 2 的 correction 形状。

- [ ] **Step 1: 写失败测试** `tests/dream.mjs` apply 节：用记录调用的假 apply 回调；①`ids=[]` → 所有回调零调用、applied=0。②按 design 5.5 表逐 action 断言调用：`downgrade`→setFactStatus(id,'candidate')；`retire`→setFactStatus(id,'retired')；`correct` fact→setFactText；`add`→stageFact；`merge`→保留条 setFactText + 被并条 setFactStatus('retired') + supersededBy；`conflict`→两边状态不动、只写附加字段；`confirm`→跳过。③note correct→updateNote 且 meta 不含 key/session。④成功后 setDreamStatus(ids,'accepted')；未知 id 进 failed、不影响其他条。
- [ ] **Step 2: 跑测试确认 RED** → applyDreams 未导出。
- [ ] **Step 3: 实现 applyDreams** 按映射表逐条分发；每条前 `apply.readNotes()` reread、落盘后再次 `readDreams()` read-back 校验（失败记 failed）；try/catch 单条异常不中断其余；全部结束 `apply.setDreamStatus(appliedIds,'accepted')`。
- [ ] **Step 4: GREEN** `node tests/dream.mjs` → apply 节全过。
- [ ] **Step 5: Commit** `git add lib/dream.js tests/dream.mjs && git commit -m "feat(dream): add gated apply mapping with reread/read-back"`

### Task 4: 注册 memory_dream 工具（CRLF）

**Files:**
- Modify: `lib/index.js`（CRLF byte-level）, `tests/api.mjs`

**Interfaces:**
- Consumes: Task 1-3 的 `scan`,`listDreams`,`applyDreams`。
- Produces: 工具 `memory_dream`，actions `{scan,report,apply}`，execute 返回对象。

- [ ] **Step 1: 写失败测试** `tests/api.mjs` 末尾加第 73 项：断言工具清单含 `memory_dream`、`parameters.properties.action.enum===['scan','report','apply']`；在临时 DSH_SELFNOTE_DIR 下 `await dream.execute({action:'scan',sessions:3})` → 返回 `{added,...summary}` 且 dreams.jsonl 存在；`report` → 返回 pending 列表；`apply` 未指定 id → 记忆文件字节不变。
- [ ] **Step 2: 跑测试确认 RED** `node tests/api.mjs` → 工具不存在断言红。
- [ ] **Step 3: byte-level 改 index.js**：store import 块加（无新 store 符号）；新加一行 `import { scan as dreamScan, listDreams as dreamList, applyDreams as dreamApply } from './dream.js'`（放在 corrections.js import 行后）；在 `selfnote_extract` 注册块之后加 `memory_dream` 注册块，description 说明"只出报告、人审后逐条落盘"，parameters `{action, sessions, dream_ids, limit, cursor}`，execute 分发：`scan`→`dreamScan({sessionCount:args.sessions})`，`report`→`dreamList({limit,cursor,status:'pending'})`，`apply`→`dreamApply({ids:args.dream_ids, apply:{setFactStatus,setFactText,stageFact,updateNote,appendNote,readNotes,writeNotes,setDreamStatus:dreamSetStatus}})`；`render` 用简短列表。改完 `node --check` + 复核 crlf/loneLF。
- [ ] **Step 4: GREEN** `node tests/api.mjs` → 第 73 项过。
- [ ] **Step 5: Commit** `git add lib/index.js tests/api.mjs && git commit -m "feat(tool): register memory_dream scan/report/apply"`

### Task 5: 写入轻引导（CRLF 描述常量）

**Files:**
- Modify: `lib/index.js`（CRLF byte-level）, `tests/ux-regressions.mjs` 或 `tests/api.mjs`

**Interfaces:**
- Consumes: `TOOL_DESCRIPTION`（index.js:306）、`STAGE_DESCRIPTION`（:3001）。

- [ ] **Step 1: 写失败测试** 断言 `self_note` 工具 description 含"可复用规则/流水账"语义、`memory_stage` description 同样含引导语。
- [ ] **Step 2: 跑测试确认 RED** → 描述不含新话术。
- [ ] **Step 3: byte-level 改两处描述常量**，各补一句"记之前先判断这条未来是否还会用到；写成可复用规则，别记一次性流水账"。改完 `node --check` + CRLF 复核。
- [ ] **Step 4: GREEN** → 描述断言过。
- [ ] **Step 5: Commit** `git add lib/index.js tests/... && git commit -m "docs(tool): guide writing reusable rules, not logs"`

### Task 6: 版本 0.16.12 + 全量验证

**Files:**
- Modify: `package.json`, `README.md`

- [ ] **Step 1: 改版本与徽章** package.json version 0.16.11→0.16.12；README version 徽章同步；test 链末尾追加 `&& node tests/dream.mjs`（59→60）；README tests 徽章 59→60。
- [ ] **Step 2: 全量验证** `npm test` EXIT=0；`npm run test:accept` EXIT=0；`node tests/dream.mjs`、`node tests/api.mjs`、`node tests/version.mjs`、`node tests/ux-regressions.mjs` 单跑 EXIT=0；`node --check lib/index.js && node --check lib/dream.js` OK；CRLF 计数 lib/index.js loneLF=0。
- [ ] **Step 3: Commit** `git add package.json README.md && git commit -m "chore: bump to 0.16.12 with dreaming lite"`

### Final Review

- `git merge-base main HEAD` → review-package → fresh 子代理按 code-reviewer.md 全分支审；Critical/Important 一轮 TDD 修复；Minor 入 ledger。
- 收尾：交接卡 CS-07（本地 handover-review-local 分支，不 push 公开仓库）；push/tag/Release/npm publish **等 OW 明确同意**。
