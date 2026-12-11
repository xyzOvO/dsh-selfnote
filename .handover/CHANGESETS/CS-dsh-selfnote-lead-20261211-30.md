---
id: CS-dsh-selfnote-lead-20261211-30
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-11T19:15Z
---

# 变更集

## 基本信息
- 关联任务：T30（A2：dream 部分成功不记账 / 撤销闭环）
- 目的：补齐 dream apply 的撤销闭环。此前三类改动没有进 undo 账本或账本记不全，导致「撤销成功但记忆回不来」：①note 的 correct/merge 成功路径没有 push changes；②conflict 两步写里第一条已落盘、第二条失败时，第一条改动被整条 failed 吞掉、不记账；③index.js 记账门只看 `applied>0`，把带部分 changes 的 failed 排除；④undo 的 note 分支直接 throw「不支持回滚」。四层一起修，闭环才成立。
- 本轮性质：3 处源码修复（dream.js / index.js / undo.js）+ 2 处测试断言 + 交接卡记账。不改主路径语义（downgrade/retire/add/confirm 不动）、不 bump / 不 commit / 不 push / 不发布；审核栏留空（仅人可写）。
- 授权链：OW m15825「A2和P1也做了，把待办全部解决掉」。A2 由本变更集承载，P1 见 CS-31。两块共享 `lib/dream.js` / `tests/dream.mjs`（不同代码段，无重叠）。
- 范围裁定：dreamId 随 changes 传递属独立行为变更，本批不做，列遗留；本批只保证「已落盘的改动能记账、已记账的改动能回滚」。

## 改动文件
- `lib/dream.js`（纯 LF）：
  - correct 的 note 分支（约 :671）：写成功后取 `notes[idx].text` 作 `beforeText`，`result.changes.push({kind:'note', id:key, beforeText, to:new})`。
  - merge 的 note 分支（约 :698）：同上，push note change 带原文快照。
  - conflict 分支（约 :722）：把第一条 stale  retire 的 `changes.push` 挪到第二条 fresh approve 之前——第一条已落盘就先记账，第二条失败不再抹掉第一条。
- `lib/index.js`（纯 CRLF 5177/bare LF 0）：
  - dream apply 记账门（约 :4380）`if (result?.applied > 0)` → `if (result?.changes?.length > 0)`，与 HTTP /pending accept 路径（:4442）判据一致。
- `lib/undo.js`（纯 LF）：
  - 顶部 import 补 `readNotes, updateNote` from `./store.js`；`revertRun` 的 port 默认接这两个函数（测试可注入覆盖）。
  - note 回滚分支（约 :205）：按 `row.target.id` 作 key 在 `readNotes()` 里找下标，用 `before.text` 原文快照调 `updateNote(idx, beforeText, {}, {via:'undo'})`；meta 不传 key/session，保留原条目归属；id 找不到 / 缺原文快照 / 写回失败都如实进 errors。
- `tests/dream.mjs`（纯 LF）：末尾加 A2a/A2b/A2c——note correct / note merge 各产出带 `beforeText` 的 change；conflict 第一步成功第二步失败时 `changes.length===1` 且记的是已落盘那条。
- `tests/undo.mjs`（纯 LF）：加「note 改动按 key + 原文快照回滚」——注入 notePool 与 readNotes/updateNote 桩，断言 `reverted===1`、正文回到原文、dreamId 退回 pending。

## 验证
```bash
cd <dsh-selfnote 包目录>
node tests/dream.mjs      # 预期：A2a/A2b/A2c 全过，无断言失败
node tests/undo.mjs       # 预期：12 项通过（含新增 note 回滚项）
npm test                  # 预期：全量门禁全绿
node tests/privacy.mjs    # 预期：3/3 通过，216 个待提交文件零命中
node --check lib/dream.js && node --check lib/index.js && node --check lib/undo.js
node --check tests/dream.mjs && node --check tests/undo.mjs
```
- 改动-测试映射：note correct/merge push → A2a/A2b；conflict 部分记账 → A2c；undo note 通道 → tests/undo.mjs 新增项；index 记账门 → 无独立单测（纯判据收窄，由 A2c 的 changes 存在性间接覆盖）。
- TDD 顺序：先写断言跑红灯（dream A2 report/undo `reverted 0≠1`、conflict changes 缺）→ 再改四处源码 → 全绿。
- 自检：编号合规 / 未写 verified / 改动与 CLAIMS 一致 / JOURNAL 已追加 / 验证命令可复制 / 关键 diff 单段 ≤50 行 / `lib/index.js` CRLF 5177 bare LF 0 保持 / 五行尾文件全部 node --check ok / privacy 216 文件零命中。
- 全量门禁实跑：npm test exit 0；privacy 3/3、216 文件零命中；五文件 node --check 全过。

## 文档影响
- 无 README / 对外文档改动。本批纯内部撤销闭环修复，不 bump、不进发布包说明。

## 回滚
- `git checkout -- lib/dream.js lib/index.js lib/undo.js tests/dream.mjs tests/undo.mjs` 撤销源码与测试改动；交接卡改动按各自 diff 撤销。注意 `lib/dream.js`/`tests/dream.mjs` 与 CS-31 共享，回滚需连同 CS-31 一起评估。

## 关联发布
- 当前已发布版本 0.16.24；本轮未 bump、未发版，留待下版统一提交。

## 未知 / 风险
- [ ] dreamId 未随 changes 传递，撤销时不会把触发的 dream 退回 pending（独立行为变更，下批处理）。
- [ ] `lib/index.js` 与 `tests/dream.mjs` 由 CS-30（A2）与 CS-31（P1）共享，两变更集需一起审、一起回滚。
- [ ] note 回滚用 key 寻址；若条目在改动后被删或改了 key，会如实报错要求人工核对，不静默新建。

## 审核结果（仅人可写）
- 结论：通过 —— OW 授权代填；独立 reviewer 确认四层 gap 逐条闭合、字段链端到端对得上（beforeText→before.text→undo 读回），裁定 Ready to merge，无 Critical。唯一 Important（该映射缺独立测试）已采纳并补测修复。
- 验证输出：dream A2a/b/c + undo 13 项（新增第 6 项桥梁测试，VM 加载真实 recordChanges 断言 before.text）；npm test exit 0；privacy 3/3（218 文件零命中）；lib/index.js CRLF 5177/bare LF 0 保持；7 文件 node --check 全过。
- execution：已执行 —— A2 四层修复 + 桥梁测试已落工作区，与 CS-31 共享 dream.js/tests/dream.mjs，一起提交。
- commit / push：本批 commit 见 git log（未 push / 未 bump / 未发版）。
