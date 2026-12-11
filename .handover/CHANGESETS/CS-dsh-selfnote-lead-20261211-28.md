---
id: CS-dsh-selfnote-lead-20261211-28
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-11T17:55Z
---

# 变更集

## 基本信息
- 关联任务：T28
- 目的：OW 要「先审查整个快照文档，下个版本再同步更新」，后授权修复 readme-verify 版本号写死断言并同步快照 + 写交接卡声明。审查结论：快照 10 项过时/错误（A1-A6 文档不一致、B1 测试数、B2 版本、C1 历史重复、C2 commit 漏记），均属文档层，`文档不一致≠源码缺陷`，源码与 OW 运行时数据未动，审核期间冻结 0 代码改动。
- 做法：逐行读 441 行快照 + 原子代理独立复核；核数以 package.json / registry / tag / 本地 lib 目录为权威源，不凭记忆；readme-verify 修复先复现红（57/1）再改再跑绿（58/0）。
- 本轮性质：1 个测试断言修复 + 1 个快照文档同步 + 交接卡记账。不改功能、不 bump、不 commit / push / 发版；审核栏留空（仅人可写）。

## 改动文件
  - `tests/readme-verify.mjs`：第 86 行徽章断言从 `readme.includes(pkg.version) && pkg.version === '0.16.23'` 改为 `readme.includes(pkg.version)`——去掉写死版本号，避免每次 bump 即失效。纯 LF、CR=0，diff 只此一行。
  - `<笔记库>/dsh-selfnote 插件 · 上下文快照.md`：13 处文档同步（A1-A6 + B1/B2 + C1/C2 + P1 概念改名）——frontmatter updated→2026-12-11、顶部新增同步 callout（历史 callout 保留并标注）、工具 10→11（补 memory_rules）、readme-verify 57→58 + 改口径说明、lib/ 28→32（补 rules.js/rule-match.js/rules-http.js/snapshot.js 四行）、analyze.js 纠正为有调用方（gatherMaterial）、路由 32→34（补 /rules、/snapshot）、CS-22 commit 补 537827a、关闭「版本未 bump」化石挂账、版本表补 0.16.23/0.16.24 两行。纯 LF、449 行。

## 验证
  ```bash
  # 在 dsh-selfnote 项目根执行
  node tests/readme-verify.mjs          # 预期：结果：PASS 58 / FAIL 0（修复前 57/1）
  node --check tests/readme-verify.mjs  # 预期：check ok
  node tests/privacy.mjs                # 预期：3/3 零命中
  ```
- 改动-测试映射：readme-verify 断言修复 → `node tests/readme-verify.mjs`（自身）；快照文档同步 → 无自动测试，靠逐行读 + grep 残留 + 架构真值核对（lib 32 文件 / 工具 11 / 路由 34 / analyze.js 调用点）。
- 自检：编号 CS-dsh-selfnote-lead-20261211-28 合规 / 未写 verified / 改动与 CLAIMS 一致 / JOURNAL 已追加。
- 架构真值（本轮实核）：lib/*.js 32 个；工具 11 个（含 memory_rules）；`route ===` 路由 34 个（含 /rules GET+POST、/snapshot POST）；lib/analyze.js 由 lib/index.js 的 gatherMaterial 调用（非「无调用方」）。版本 0.16.24 四源一致（package.json / README 徽章 / registry latest / tag v0.16.24→731d390）；本地 HEAD dde5086 为发版后补的文档 commit，不在任何 tag 上（正常）。

## 文档影响
- 快照 13 处同步（见上）。
- P1 待办由「记忆重量模型」正名为「记忆来源可信度与失效管理」：heat≠trustworthiness、stale≠retired、原文回退≠全文注入；`lib/memory.js` 已有 factHeat 半衰期，重量模型不缺，真缺口是来源绑定/失效回退。子项（来源绑定 / 失效识别 / 失效降级）状态=待设计、未实施。仅记入交接卡，不写成已实现。

## 回滚
- `git checkout -- tests/readme-verify.mjs` 撤销断言修复；快照与交接卡改动按各自 diff 撤销。

## 关联发布
- 当前已发布版本 0.16.24；本轮改动未 bump、未发版，留待下版统一提交。

## 未知 / 风险
- [ ] 快照 P1 正名与 13 处同步属文档判断，OW 下版发版前再浏览一遍。
- [ ] 审核队列已满（REVIEW 12 条 awaiting），本轮 CS-28 追加为第 13 条；verified 仅人可写，Agent 不清队列。
- [ ] OW 已授权「下个版本再同步」，本轮先落工作区，bump 时一并提交，注意别漏 tests/readme-verify.mjs。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核；快照 13 处同步与 readme-verify 断言修复已浏览确认。
- 验证输出：readme-verify PASS 58/FAIL 0；node --check ok；privacy 3/3；快照纯 LF 449 行无旧值残留。
- execution：已执行 —— commit 58906ea（本地已提交，未 push / 未发版）。
- commit / push：commit 58906ea 已提交本地；未 push、未发版。
