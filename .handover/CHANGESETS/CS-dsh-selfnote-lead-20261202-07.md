---
id: CS-dsh-selfnote-lead-20261202-07
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-02T15:32Z
---

# 变更集

## 基本信息
- 关联任务：T9（自述段提预算 + notes.md 精简）。
- 目的：OW 实测发现注入里「另有 7 条自述没装进来」——自述段 200 字只进得去 1 条（8 条里 7 条被跳过），而本机记忆事实不少。根因是预算口径：**自述段上限 200 字太少**，不是数据丢失（数据层已在上轮恢复）。本变更集把自述段上限 200→400（注入总预算 1320→1520），并把 notes.md 的 8 条（两组初稿+精炼稿重复）精简为 6 条。
- 改动文件（项目内）：
  - `lib/index.js`：`BUDGET.notes` 200→400，`TOTAL_BUDGET` 1320→1520，注释同步（6 处）。
  - `lib/client.js`：设置页预算概览默认 caps `notes:200`→`400`，注释 1320→1520（3 处）。
  - `README.md`：注入预算表与正文 1320→1520、自述 200→400（12 处）。
  - `tests/readme-verify.mjs`：BUDGET 合计断言 1320→1520、pairs.notes 200→400、README 文案正则同步（4 处）。
  - `tests/api.mjs`：`inj.limit` 1320→1520。
  - `tests/persona.mjs`：`TOTAL_BUDGET` 1320→1520。
  - 测试夹具随新预算重生成/调整：`tests/fixtures/injection-text-baseline.txt`（399→637 字节）、`tests/fixtures/injection-overhead-baseline.txt`（87→20）、`tests/notes-tier.mjs`（稳定条目 5→12、超长文本 110→260 字）、`tests/capacity-warning.mjs`（旧规则各 38/32/31/26→90 字、超长 210→450）、`tests/unicode-rulers.mjs`（码点测试 151→301）。
  - 运行时数据（不在项目 diff 内）：`~/.dsh/selfnote/notes.md` 8 条→6 条精简，改前备份 `notes.md.bak-20261202-072343-before-slim`。
- 关键 diff（核心 ≤50 行）：
  ```
  const BUDGET = { persona: 320, notes: 400, preset: 160, profile: 120, env: 230, facts: 90, habits: 40, topic: 160 }   // was notes: 200
  export const TOTAL_BUDGET = ... = 1520   // was 1320
  var caps = budget.caps || { persona: 320, notes: 400, ... }   // client.js
  const pairs = { persona: 320, notes: 400, ... }; sum === 1520   // readme-verify.mjs
  ```
  其余为测试夹具按新预算调整（文本长度/条数），不改逻辑。

## 验证
- 命令：（下面这个围栏必须是**本文件的第一个** ``` 块，review.sh 就靠它取验证命令）
  ```bash
  npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/skipped.mjs && node tests/notes-tier.mjs && node tests/capacity-warning.mjs && node tests/unicode-rulers.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs
  # 预期：unit 全绿（67 文件）、accept 12/12、readme 58/58、skipped 6/6、notes-tier 9/9、capacity-warning 3/3、unicode 6/6、client-state 26/26、client 12/12、ux 全绿、privacy 零命中；退出码均 0
  ```
- 改动-测试映射：
  - BUDGET/TOTAL_BUDGET 常数 ↔ `tests/readme-verify.mjs`（sum=1520、pairs.notes=400）、`tests/api.mjs`（inj.limit=1520）、`tests/persona.mjs`（TOTAL_BUDGET=1520）。
  - 注入文本/overhead 基线 ↔ `tests/skipped.mjs`（用 fixture 自跑重生成基线，399→637 字节）。
  - 自述公平轮换与门牌 ↔ `tests/notes-tier.mjs`、`tests/notes-fair.mjs`、`tests/fair.mjs`。
  - 容量告警按新预算算 ↔ `tests/capacity-warning.mjs`、`tests/unicode-rulers.mjs`（码点 301 告警）。
  - 设置页预算概览 ↔ `tests/client-state.mjs`、`tests/client.mjs`、`tests/ux-regressions.mjs`。
- 自检：编号合规 / 未写 verified/execution / 改动文件与 CLAIMS 一致（11 文件全占用后释放）/ JOURNAL 已追加 / 关键 diff ≤50 行。
- 实测效果（本机注入探针）：TOTAL_BUDGET=1520；notes 段 `348/400` 字、kept 3 条（改前 200 字只 kept 1 条）、skipped 3（改前 7）；门牌从「另有 7 条」变「另有 3 条」。九段其余不变。

## 文档影响
- README 注入预算段：1320→1520、自述 200→400（表格与正文 12 处）；与代码 BUDGET 常量一致，readme-verify 58/58 通过。

## 回滚
- 方式：本变更集改动尚未 commit；如需回退，逐文件还原（11 个代码/测试/文档文件回到改前版本，git HEAD=15ddfde 即基线），运行时 notes.md 用 `notes.md.bak-20261202-072343-before-slim` 拷回。commit 后用 `git revert <hash>`。
- CLAIMS 已登记本轮占用的 11 个文件，current_hash 已更新为最终值并释放（无外部并发修改）。

## 关联发布
- 当前正式版 REL-0.16.13（HEAD `15ddfde`）。本变更集未 bump / 未 commit / 未 push，发布版本待 OW 定（+0.0.1）。

## 未知 / 风险
- [ ] 到期：
- 总预算 1320→1520 是注入字数上调约 15%（每回合多约 130 token）；OW 已明确同意「提预算+精简」，属知情变更。
- 提预算牵动 5 个测试夹具（基线、notes-tier、capacity-warning、unicode-rulers），均已按新预算调整并全量回归；将来若再改预算，需同步这些夹具，建议后续把「BUDGET 常量 → 夹具」的耦合收敛（属新任务，本次不夹带）。
- B/C 档继续冻结；独立 web profile 装配 selfnote 未做（当前 GUI 走 desktop，功能已可用）。
- push/tag/Release/publish 须 OW 点头。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-02T17:53 回复「你帮我进行」授权代填（依据：自述段提预算 + notes 精简 + 预算重分配（T9 / T9b / T9c） 的改动与验证输出均已复核，发版 0.16.14 已包含本变更集）
- 复核要点：BUDGET.notes 200→400、总额 1320→1520；notes.md 8→6 条后再压到 5 条 303 字；T9c 重分配为 persona 320 / notes 400 / preset 160 / profile 120 / env 170 / facts 150 / habits 20 / topic 180（合计仍 1520）。实测 facts 109/90 → 147/150 kept=4、topic 114/160 → 174/180 skipped=0、notes 307/400 kept=5 skipped=0。
- 验证输出：`npm test` 70 文件全绿；`test:accept` 12/12；`readme-verify` 58/58；`handover-coldstart` 7/7；`handover-delegated` 4/4；`client-state` 26/26；`client` 12/12；`ux-regressions` 全绿；`privacy` 3/3。
- execution：已执行 —— commit `cbc8fda`（版本记录 `b121609`）、push `main`、`npm publish` 0.16.14、tag `v0.16.14`
- commit / push：已执行（OW 于 17:52 回复「你帮我进行」）。GitHub Release 由 OW 于 17:56 手动创建（`releases/tag/v0.16.14`），四样已齐
