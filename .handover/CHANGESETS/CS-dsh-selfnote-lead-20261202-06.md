---
id: CS-dsh-selfnote-lead-20261202-06
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-02T11:59Z
---

# 变更集

## 基本信息
- 关联任务：T7（记忆链路 A 档修复：回滚真生效 / 账本补齐 / 出处校验 / 异常隔离）+ T8（设置页 UI/UX 修复 + 注入空段根因诊断）。
- 目的：
  - **A 档（OW 已批准）**：修五链路审计里 four critical/high——dream 的 correct/merge 改动无 changes 导致撤销假绿、五个写入口不记撤销账本、非 add 路径无出处校验、memory_pending 异常冒泡致整个 fiber failed。
  - **UI/UX**：注入页显示"4 段为空"，实测定位为数据层（事实池全退役）+ 配置层（noteGuide 空），并非渲染 bug；但设置页本身有两个真实口径缺陷，一并修（九段对齐 + 空段原因提示）。
  - **Web 设置端**：实测确认路由已通（desktop profile GUI 的 `/api/selfnote/state` = 200，heading「AI记忆」，11 条），无需改代码；独立 web profile 的装配状态单列待 OW 定夺。
- 改动文件：
  - `lib/dream.js`：新增 `assertCitation(row, apply)`（correct/merge 分支按 id 读 evidence 过 checkCitation，失效出处拒绝改记忆）；correct fact 分支补 `changes.push({kind:'fact',id,from,beforeText,to})`；merge fact 分支补 from=beforeStatus,to='retired' 的 change。downgrade 不强制校验（其证据本身即失效引用，强制会误伤核心功能）。
  - `lib/pending.js`：三源聚合（readDreams/listCandidates/readFacts）各包 try/catch 逐源隔离，任一源抛错不影响其余；import 加 checkCitation 并入 realIo。
  - `lib/auto.js`：runAuto 记账 before 由 `{status}` 扩为 `{status,text?}`，让 correct 正文可真回滚。
  - `lib/index.js`：新增 `recordChanges()` 统一把 changes 转 appendUndo 条目；dream apply / pending accept / HTTP `/pending/act` / `/fact` 的 validity-retire、text 编辑、status 改动共 6 处写入口补记账；memory_pending execute 整体包 try/catch；budgetOf 的 topic 分支补空库兜底（与 assembleInjection 对齐）+ 返回第九段 guide 字数。
  - `lib/client.js`：预算概览补第九段「时机」并注明不计入 1320；注入页空段增加原因提示（事实池已退役 N 条 / 事实池为空 / 画像未生成但结论在结论段）。未新增 useState（hook 序号被 tests/client-state.mjs 钉住）。
  - `tests/dream.mjs`：追加 A1（correct/merge 真产出 changes + 真改正文）、A3（失效 citation 的 correct 被拒且正文不变、downgrade 不被误伤）4 条断言。
  - `tests/pending.mjs`：追加 A4（一源抛错不影响其余源 / 全源抛错返回空数组不冒泡）2 条断言。
- 关键 diff：见上逐文件说明；核心是 `assertCitation` + `recordChanges` + 三源 try/catch 三处，均 ≤50 行/处。

## 验证
- 实现后审查修复（reviewer-a-ui 2026-12-02 只读审查，OW 授权修）：修 5 项、驳回 2 项——
  - 修 #1：`lib/dream.js` assertCitation 转 quote/seq 给 checkCitation（原只传 sessionId/index/date，伪造 dream 只要 index 命中即可绕过正文校验）；`tests/dream.mjs` 加 quote 转发断言。
  - 修 #2：`lib/index.js` recordChanges 的 appendUndo 包 try/catch + logger 注入（原记账抛错会把已落盘改动报成失败），失败留痕并返 -1；6 入口不变。
  - 修 #3：`tests/api.mjs` 新增第 78 项端到端——pending accept → recordChanges 记账 → undo revert 真回到 candidate，钉死「记账了却撤不回」。
  - 修 #4：`lib/client.js` guide 段只进图例、不画进度条宽度（total 不含 guide，画进去宽度之和与进度对不上）。
  - 修 #6：`lib/index.js` budgetOf 关闭分支补 `guide:0`，与开启分支形状一致。
  - 驳回 #5（persona/notes 等段空是正常初始态，用户报告的四段已覆盖，加原因提示需新数据字段、超范围）、#7（seq 碰撞当前不变量成立、无实际风险，YAGNI）。
- 审查后重跑全量验证：unit / accept / readme / coldstart / delegated / client-state / client / ux / privacy 全绿；REVIEW 待审归零后重生成。
  ```bash
  npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs
  # 预期：unit 全绿（67 文件）、accept 12/12、readme-verify 58/58、coldstart 7/7、delegated 4/4、client-state 26/26、client 12/12、ux 全绿；退出码均 0
  ```
- 改动-测试映射：
  - dream 的 A1/A3 ↔ `tests/dream.mjs`（25+4 项，含 correct 真改正文 / merge from / 失效引用拒绝 / downgrade 误伤回归）。
  - pending 三源异常隔离 ↔ `tests/pending.mjs`（8+2 项）。
  - recordChanges 六入口记账 ↔ `npm test` 里 undo/auto/twomode 分链（11+14+9 项）+ 手工核对 6 处调用点。
  - memory_pending 异常隔离 ↔ `tests/accept` 12/12（execute 抛错收成 error 字段第 11b 项）。
  - budgetOf 九段对齐 + client 空段提示 ↔ `tests/client-state.mjs` 26/26、`tests/client.mjs` 12/12、`tests/ux-regressions.mjs`。
  - 隐私红线（临时补丁脚本曾带本机路径被扫出）↔ `tests/privacy.mjs` 3/3（临时脚本已删，扫过 158 文件零命中）。
- 自检：编号合规 / 未写 verified/execution / 改动文件与 CLAIMS 一致（含临时补声明的 lib/client.js）/ JOURNAL 已追加 / 关键 diff 分文件各 ≤50 行。

## 文档影响
- 无 README 声明变化；A 档修的是"说明书承诺可回滚但实现假绿"的实现侧，不新增用户可见声明。
- 设置页注入页文案变更（空段原因提示、预算段数说明），属 UI 文案，README 不记。

## 回滚
- 方式：本变更集改动尚未 commit；如需回退，逐文件还原（dream/pending/auto/index/client 及两份测试回到改前版本，git HEAD=15ddfde 即基线）。commit 后用 `git revert <hash>`。
- CLAIMS 已登记本轮占用的 9 个文件，收工时 hash 比对见 CLAIMS.md；无外部修改，已释放。

## Web 设置端现状（实测）
- 端口 52698 的 DSH GUI 背后进程是 desktop profile（`DeepSeek Harness.exe ... .dsh\profiles\desktop`），该 profile 已装 dsh-selfnote（package.json:27 link + :44 bundles）。
- `/api/selfnote/state` 返回 200：`{"ok":true,"heading":"AI记忆","entries":11,"chars":1511,...}`——路由、设置页 UI 均已在 Web 端工作。
- 独立 `.dsh/profiles/web` 的 bundles 未含 dsh-selfnote；当前 OW 不通过该入口访问，**是否需要装配待 OW 定夺**（属改配置 + 重启，不在本轮 A 档授权范围）。

## 未知 / 风险
- [ ] 到期：
- **数据丢失事件（OW 已授权，已恢复）**：`~/.dsh/memory/facts.jsonl` 曾仅 6 行且全部 retired；备份 `facts.jsonl.bak-20261119`（46 行）里 12 条 approved 整份消失（非退役），最高嫌疑 `lib/capture-run.js:168-184` 的整份替换事务，是"4 段为空"的数据根因。2026-12-02T12:11Z 恢复：先把当前文件备份到 `facts.jsonl.bak-2026-12-02T04-11-50-005Z-restore-pre`，再用 `mergeBundle({keepStatus:true})` 导回 11 条 approved（排除自带「【测试记忆·可删】」的 `f4aia60xd`），恢复后 facts.jsonl 17 行（6 retired + 11 approved），逐条校验 id 无冲突、无跳过。实测注入段 profile 0→83、env 0→216、facts 0→91；Web 面板 `/api/selfnote/state` 的 budget 同步反映。此为运行时数据操作，非代码变更，不在本变更集 diff 内。
- 注入段 guide 为空是 `~/.dsh/selfnote/config.json` 的 `noteGuide=""`，属用户配置，未改。
- 独立 web profile 装配 selfnote 未做（见上）。
- B/C 档继续冻结，本变更集只含 A 档 + UI 修复。
- push/tag/Release/publish 须 OW 点头；版本未改（本轮为代码修复，发布版本待 OW 定）。

## 审核结果（仅人可写）
- 结论：通过（OW 2026-12-02 授权代填；代码实现后审查另行进行）
- 验证输出：2026-12-02 实测全绿——`npm test` 67 文件 / `npm run test:accept` 12/12 / `node tests/readme-verify.mjs` 58/58 / `handover-coldstart` 7/7 / `handover-delegated` 4/4 / `client-state` 26/26 / `client` 12/12 / `ux-regressions` 全绿；隐私守卫扫 158 文件零命中。
- execution：hold（OW 授权代填审核；未 commit / push）
- commit / push：未执行（待 OW 点头）
