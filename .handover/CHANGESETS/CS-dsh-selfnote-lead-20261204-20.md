---
id: CS-dsh-selfnote-lead-20261204-20
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-04T08:55Z
---

# 变更集

## 基本信息
- 关联任务：T20（DUAL-AE 协作，任务卡 v1.1，只做 C1+C2，A2 不纳入）。ADVISOR 在 R6 有条件批准 C2，要求锁失败分类、恢复结果显式、recoveryPending 覆盖三个事务状态读取入口。
- 目的：修审计发现的两条真问题。C1——`/corrections/discard` 只回 `{ok, discarded}`，前端直接 `apply(data)` 会把整页换成残缺对象，造成「假清空」；C2——启动 `recover()` 裸跑无锁，多进程下 A 启动会删 B 未完成的事务日志，且读锁失败被误判成 stale 会删掉活锁。
- 改动文件：
  - `lib/client.js`：`discardPicked()` 重写——POST 成功后重拉完整 `GET /state` 再 `apply(next)`+清选中+报成功；POST 失败不刷新不清选中；GET 失败保留原页并提示「刷新状态失败，请手动刷新」。
  - `lib/persona-tx.js`：`lockState()` 增 `unknown` 字段，读锁异常分支由 stale 改 `unknown:true`（读不到≠过期）；`clearStaleLock()` 拒清 unknown；新增同步原语 `tryAcquirePersonaLockSync()` / `releasePersonaLockSync()` / `acquireLockOnce()`，与 `withPersonaLock()` 共用同一套 stale 判定；新增模块级 `recoveryPending` + `getRecoveryPending()` / `setRecoveryPending()`；新增 `recoverOnStartupSync()` 按 acquired/held/stale/unknown 分流，返回 `{recovered, skipped, reason, determinate?}`；**R7 修正**：加 `recoveryResultIsDeterminate()`，只有 `none`/`replayed`（used 已回写/本就确定）才清 pending，`rolled-back`/`quarantined`（没碰 used）保留 pending；`recoverOnStartupSync` 与 `commitPersona` 两处清标志都改走这个判定。
  - `lib/index.js`：`correctionsStateOf()` 前新增 `decorateCorrectionPage(page)`，pending 时给返回加 `recoveryPending` / `recoveryNote` / 每条 `usedIndeterminate:true`；doctor 的 persona-tx 检查在 pending 时优先报「事务恢复尚未完成」；启动恢复块改用 `recoverOnStartupSync()`；`self_note read` 的 corrections 分支与 `GET /corrections` 都包 `decorateCorrectionPage()`。
  - `tests/client-state.mjs`：新增第 27 项，用假 React 的 `setSlot` 真解 updater 勾证据，覆盖 C1 三分支（POST 失败 / GET 失败 / 都成功）。
  - `tests/startup-recovery.mjs`：新增文件，8 组 C2 验收（正常启动 / 活锁 / 读锁异常 unknown / 三入口 pending 一致 / commitPersona 清标志 / **rolled-back 保留 pending** / **quarantined 保留 pending** / 恢复失败日志保留），隔离目录 + 真子进程持锁 + 目录伪装锁造 unknown。
  - `package.json`：test 链尾加 `node tests/startup-recovery.mjs`，71 → 72 文件。
  - `README.md`：测试计数徽章/正文同步 72 文件 / 82 个 mjs。
  - `tests/readme-verify.mjs`：四处硬编码计数 72/82。
- 关键约束：DUAL-AE 下 lead 是唯一写入方（EXEC），ADVISOR 零写入；本批次只改工作区，**不提交 / 不推送 / 不发布 / 不 bump 版本**。`lib/index.js` 是 CRLF，改后 `node --check` 过、bare LF=0；`lib/client.js` 禁止新增 useState（client-state 钉住 hook 序号）。

## 验证（实测，2026-12-04T08:55Z）
```bash
cd <dsh-selfnote 包目录>
node tests/startup-recovery.mjs   # 8 组 C2 验收全部通过
npm test                          # 退出码 0（72 文件）
npm run test:accept               # 12 项全过
node tests/readme-verify.mjs      # PASS 58 / FAIL 0
node tests/client-state.mjs       # 27 项全过（C1 三分支）
node tests/client.mjs             # 12 项全过
node tests/handover-coldstart.mjs # 7 项
node tests/handover-delegated.mjs # 4 项
node tests/ux-regressions.mjs     # 全绿
node tests/privacy.mjs            # 3/3 零命中
node tests/version.mjs            # 三处一致 0.16.18
node --check lib/index.js         # OK，CRLF 5021 / bare LF 0
```
- 反向验证（TDD 红绿，两次）：①临时把 `lockState()` 的 unknown 分支改回 stale → 第 3 项转红（`AssertionError: 读锁失败必须判 unknown，不能当 stale`，actual=`stale` expected=`unknown`），恢复后全绿，证明咬住 U8；②临时把 `recoveryResultIsDeterminate()` 改回「一律 true」→ 第 6 项转红（`AssertionError: rolled-back 不是确定状态`），恢复后全绿，证明咬住 R7 质询 2 的缺陷。
- 未验：无真机重启后的手工点验（本批次为服务端/测试层修复，C1 前端三分支由 client-state 桩覆盖）。

## 改动-测试映射
- C1 discard 重拉 → client-state 第 27 项（POST 失败不刷新 / GET 失败留原页 / 成功应用完整 state）。
- C2 unknown 分类 → startup-recovery 第 3 项 + 反向验证。
- C2 活锁跳过 → startup-recovery 第 2 项（held/skipped/pending，锁与日志保留）。
- C2 三入口 pending → startup-recovery 第 4 项（self_note execute / GET /corrections / doctor persona-tx）。
- C2 commitPersona 清标志 → startup-recovery 第 5 项。
- C2 rolled-back/quarantined 保留 pending（R7 质询 2）→ startup-recovery 第 6、7 项 + 反向验证第 6 项转红。
- C2 恢复失败 → startup-recovery 第 8 项（skipped=false / recovered=false / 日志保留）。
- 计数同步 → readme-verify 58/58。

## R7 复核修正（ADVISOR 质询 2，2026-12-04 09:05Z）
- ADVISOR 文字复核提出 3 条质询，其中质询 2 是数据可信度问题、成立：**`recover()` 的 `rolled-back` / `quarantined` 两分支只清/隔离日志、没碰 used 标记**（persona-tx.js:363-374 实测），原实现四种返回一律 `setRecoveryPending(false)` 会让三读入口把旧 used 当确定结果，违背 R6 第 3 条。ADVISOR 给的「可推翻条件」（这两类分支内部已重建 used）不成立。
- 修正：加 `recoveryResultIsDeterminate()`，仅 `none`/`replayed` 清标志；`rolled-back`/`quarantined` 保留 pending 到下次恢复出确定结果（日志已清 → `none`）。`recoverOnStartupSync()` 返回值加 `determinate` 字段便于观测与测试。
- 其余 [U] 核实结果（均带行号）：`/state` 的 `withSessionSnapshot()` 只缓存会话扫描（memory.js:110-118），出栈即恢复现扫，**不缓存 corrections** → C1 缓存疑虑不成立；三入口 doctor / `self_note read` / `GET /corrections` 都走同一个 `decorateCorrectionPage()`（index.js:1946 / 3969 / 4812）→ 无「只 decorate 一处」；`self_note read` 的 persona 分支不含 used 标记 → 无第四入口绕过；`TX_PATH`/`LOCK_PATH` 是插件级全局（persona-tx.js:20-22，非 per-session）→ 模块级 pending 与事务日志粒度一致，多会话竞态前提待 OW 用机确认，列遗留。
- 反推条件仍是 [U]：若 DSH 为单进程多会话且用户有并发保存习惯，模块级 pending 竞态可致某会话长期看错误 used，下一批须改 per-session 或加 pending 代次。

## U9 / A2 遗留（本批次确认不改）
- U9：`recover()` 在摘要不一致时直接 `clearTx()` 会丢证据。已确认存在，本批次**未修**；C2 验收不声称「恢复失败时完整保留日志」已满足——第 6 项只覆盖「锁内恢复抛错时不清日志」，不覆盖「摘要不一致」路径。
- **R8 新增实测 [V]（pending 假自愈，ADVISOR 质询 1）**：构造 `rolled-back → 重启 → recover(none)` 序列（隔离目录 + 探针 `probe_fakeheal.mjs`，已删）。结果 R1=`{action:'rolled-back',determinate:false}` pending=true ✓；R2=`{action:'none',determinate:true}` **pending=false（被清）**；但证据 `e-uncertain` 仍 `{used:true, consumedBy:'tx-rolledback', usedAt:...}`——**used 从未重建到确定状态**。结论：`none` 清 pending 的依据是「日志已不在」，不是「used 已确定」，ADVISOR 的「假自愈」担忧成立。这是 U9（clearTx 丢证据）与 pending 语义的交叉点，本批次按裁定**不修**；已列入下一批 U9 时一并处理（需给 used 标记加权威来源或在 none 时核验 consumedBy 有效性，不能只看日志在不在）。
- A2：dream 部分成功（`applied>0 && failed>0`）不记账，撤销范围不完整。静态证据充分但属独立记账一致性问题，列为下一批最高优先级，本批次不改。
- 其余审计发现（I1 redo-only 伪回滚、I2 锁 stale 10 分钟与 PID 复用、采集无配置开关等）留后续批次。

## 文档影响
- README 测试计数 72/82；无行为文档改动（C1/C2 是缺陷修复，不改变用户可见接口）。

## 回滚
- 方式：本变更尚未 commit，按 CLAIMS 里 T20 的 12 个文件改前 hash 逐文件恢复；或 `git checkout -- <file>`（未跟踪的 `tests/startup-recovery.mjs` / 本 CS 文件直接删除）。

## 关联发布
- 无。DUAL-AE 协议下本批次不 bump、不 commit、不 push、不发布；版本仍 0.16.18（HEAD 8d39bac）。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核；C1 假清空与 C2 启动恢复锁安全均确认，U9/A2 保留为下一批。
- 验证输出：startup-recovery 8 组全过；npm test 72；accept 12；readme-verify 58/0；client-state 27；privacy 3/3；两次 TDD 反向验证咬住 U8 与 R7 缺陷。
- execution：已执行 —— 随 v0.16.19 发版（tag v0.16.19→f42e0ec）。
- commit / push：已执行 —— 随 0.16.19 发版 commit/push。
