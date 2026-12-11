---
id: CS-dsh-selfnote-lead-20261211-29
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-11T18:55Z
---

# 变更集

## 基本信息
- 关联任务：T29（U9）
- 目的：修复 2026-12-04 T20 审查时确认、本批按 OW「我同意A」授权处理的 U9 遗留缺陷——`recover()` 摘要不一致分支直接 `clearTx()` 删除事务日志，丢掉唯一的审计证据。改为改名归档保留证据，同时清空 `TX_PATH` 保证不无限重放。
- 本轮性质：1 处恢复语义修复 + 1 处测试断言修正 + 交接卡记账。不改主路径（摘要一致的重放、quarantined 坏日志隔离均不动）、不 bump / 不 commit / 不 push / 不发布；审核栏留空（仅人可写）。
- 授权链：OW m15706「我同意A」→ 方案 A 只做 U9，A2（dream 部分成功不记账）与 P1（记忆来源可信度）本批不做。

## 改动文件
- `lib/persona-tx.js`（纯 LF）：
  - `recover()` 摘要不一致分支（约 :386）`clearTx()` → `renameSync(TX_PATH, join(selfnoteRoot(), 'persona.pending.mismatch-<时间戳>-<pid>.json'))`；归档失败留日志待下次重试，绝不删证据。
  - 同函数顶部注释「摘要对不上 → 不动证据，删日志」改为「日志改名归档（留证据），TX 清空不重放」。
- `tests/startup-recovery.mjs`（纯 LF）：
  - import 补 `readdirSync`、`readFileSync`；`clear()` 追加清理 `persona.pending.mismatch-*` 归档残留（隔离目录内）。
  - 第 6 项断言从「rolled-back 仍会清日志」改为四项：归档文件恰好 1 个、内容是含原始摘要的日志、`TX_PATH` 已清空、重复 `recover()` 得 `none` 且不重复归档；`used` 未重放、`pending` 保留两条原断言不变。

## 验证
```bash
cd <dsh-selfnote 包目录>
node tests/startup-recovery.mjs      # 预期：8 组 C2 验收全部通过；第 6 项验证归档保留、TX 清空、不重复归档
npm test                             # 预期：全量门禁全绿（含 startup-recovery）
node tests/privacy.mjs               # 预期：3/3 通过，215 个待提交文件零命中
node --check lib/persona-tx.js       # 预期：check ok
node --check tests/startup-recovery.mjs  # 预期：check ok
```
- 改动-测试映射：`recover()` 摘要不一致分支 → `tests/startup-recovery.mjs` 第 6 项；其余 7 项回归保护摘要一致重放 / 活锁 / unknown / 三读入口 pending / commitPersona 清标志 / quarantined / 恢复失败。
- TDD 顺序：先改测试断言（旧代码 `archived.length` 实测 0 !== 1，红灯成立）→ 再改 `recover()` → 8 组全绿 → 追加反向验证断言（重复恢复不重放、不重复归档）→ 再跑全绿。
- 自检：编号 CS-dsh-selfnote-lead-20261211-29 合规 / 未写 verified / 改动与 CLAIMS 一致 / JOURNAL 已追加 / 两个改动文件纯 LF、无临时脚本残留。
- 全量门禁实跑输出：npm test 全绿（末段 rules-http 18 项、snapshot 7、daily-sync 5 均 pass 0 fail）；privacy 3/3、215 文件零命中；两个文件 node --check ok；`git diff --stat` 仅 3 文件（含 CLAIMS 占用声明）。

## 文档影响
- 无 README / 对外文档改动。本批纯内部恢复语义修复，不 bump、不进发布包说明。
- 归档文件名前缀 `persona.pending.mismatch-` 只在本变更集与测试中出现，属本地运行产物，发布包白名单（lib/README/LICENSE/assets）不含。

## 回滚
- `git checkout -- lib/persona-tx.js tests/startup-recovery.mjs` 撤销两处改动；交接卡改动按各自 diff 撤销。归档产物为运行时生成，不在版本库内。

## 关联发布
- 当前已发布版本 0.16.24；本轮未 bump、未发版，留待下版统一提交。

## 未知 / 风险
- [ ] U9 仅修「摘要不一致」分支；`recover()` 日志损坏分支仍走 `persona.pending.bad-*` 隔离，不重复改。
- [ ] A2（dream 部分成功不记账）与 P1（记忆来源可信度低风险子集）本批按 OW 决定不做，仍列后续高优先级。
- [ ] 归档文件带时间戳 + pid 防覆盖，但未加压缩/容量上限；极端频繁触发会累积本地文件（罕见路径，未实现清理策略）。
- [ ] 归档失败时保留日志、下次启动重试：此期间 `recoveryPending` 仍为 true，三读入口继续表达「暂不可判定」，不会误报确定结论。

## 审核结果（仅人可写）
- 结论：通过 —— OW 授权代填；独立 reviewer 审工作区 diff（基线 eb7c125）裁定 Ready to merge，无 Critical。U9 证据归档经核对确为 renameSync 原子移动 + 失败留日志，两条路径都不删证据，无重放循环。
- 验证输出：startup-recovery 8/8；npm test exit 0；privacy 3/3（218 文件零命中）；两文件 node --check ok；纯 LF 无临时残留。
- execution：已执行 —— U9 归档与测试断言修复已落工作区，本批随三 CS 一起提交（精确 add）。
- commit / push：本批 commit 见 git log（未 push / 未 bump / 未发版）。
