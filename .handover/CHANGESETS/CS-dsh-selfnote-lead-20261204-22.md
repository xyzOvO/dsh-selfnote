---
id: CS-dsh-selfnote-lead-20261204-22
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-04T11:28Z
---

# 变更集

## 基本信息
- 关联任务：T22（复盘校验加固）。
- 目的：定时任务 prompt 里有两条规则此前只靠 agent 自觉、代码层没有二次校验——①候选正文可能是粘进来的外部文本（标题/引用/代码围栏/评审元话语），却仍是 `role=user` 的原话，会被当本人确定结论；②boundary 只看外层标志位，引文里写「除了…」「红线是…」这类限制词时仍被当成无边界。本批次在 proposeCandidates 里补两道硬闸。
- 改动文件：
  - `lib/review.js`（纯 LF）：:19-33 新增 `BODY_EXTERNAL_PATTERNS`（markdown 标题 / 引用块 / 代码围栏 / 评审元话语 4 条）与 `isExternalTextBody(text)`；:35-39 新增 `BOUNDARY_HINT_PATTERN`（除了/但是/否则/红线是/之外的都/反例/除非/得先/要先/不许/只(非「是」)/才 等）与 `quoteHasBoundary(rows)`；:303-305 在 240 字检查后过滤外部文本形态正文，reject 原因写明形态；:328 boundary 计算由三个外层标志扩为 `|| quoteHasBoundary(unique)`。
  - `tests/review.mjs`（纯 LF）：16→18 项。第 17 项——四种外部正文形态候选全部打回（RED 时 `4 !== 0`）；第 18 项——引文含限制词时无 boundary 标志也应 saved，另加护栏「2 own / 2 会话、无限制词、无标志仍打回」。
- 约束：不提交 / 不推送 / 不发布 / 不 bump（OW 只说「同意。优化」），版本仍 v0.16.20 / HEAD ec43749。落盘不写任何第三方来源信息（OW 法律红线）。`lib/review.js` 与 `tests/review.mjs` 纯 LF，全程用脚本读写 utf8 规避 edit 工具的行尾转换。

## 验证（实测，2026-12-04T11:28Z）
```bash
cd <dsh-selfnote 包目录>
node tests/review.mjs             # 18 项全过（第 17/18 项为新增）
npm test                          # 退出码 0（72 文件）
npm run test:accept               # 12 项全过
node tests/readme-verify.mjs      # PASS 57 / FAIL 0
node tests/handover-coldstart.mjs # 7/7
node tests/handover-delegated.mjs # 4/4
node tests/client-state.mjs       # 27/27
node tests/client.mjs             # 12/12
node tests/ux-regressions.mjs     # 全绿
node tests/privacy.mjs            # 3/3 零命中
node tests/version.mjs            # 三处一致，未 bump
node --check lib/review.js        # OK，纯 LF
```
- TDD 红绿：先补第 17/18 项跑 RED，`AssertionError: 正文是外部文本形态的候选一律打回 4 !== 0`（功能缺失，非拼写）；再落 GREEN 两函数 + 两处调用，18 项全绿。
- 反向验证（两次）：①把 `isExternalTextBody()` 改成恒 `false` → 第 17 项转红（`4 !== 0`）；②把 `quoteHasBoundary()` 改成恒 `false` → 第 18 项转红（`AssertionError: 引文含限制词时，没传 boundary 标志也应视为有边界 0 !== 1`）。均恢复后全绿，证明两条测试真咬住缺陷。
- 未验：未真机跑一次定时复盘（08:20 那轮由宿主调度，外部 shell 报 no-host 是隔离现象）——明早跑完核回数/候选数正常才算闭环。

## 改动-测试映射
- 正文形态过滤 → review.mjs 第 17 项 + 反向验证①。
- 引文限制词 boundary → review.mjs 第 18 项 + 反向验证②。
- 其余回归 → 11 项门禁全绿。

## 文档影响
- 无行为文档改动（补的是校验闸门，不改变用户可见接口）；README 未动。

## 关联发布
- REL-0.16.21（commit `537827a` / tag `v0.16.21` / GitHub Release / npm `0.16.21`=latest）

## 回滚
- 未提交，直接 `git checkout -- lib/review.js tests/review.mjs` 即退回；若已提交则 `git revert <hash>`。

## 未知 / 风险
- [ ] 正则启发式可能误伤本人原话里恰好含「修订/复审/审计」字样的句子——明早复盘看核回数与误拒比例，必要时收窄第 4 条模式。
- [ ] 候选正文形态过滤只在 proposeCandidates 入口；collect 阶段仍可能把这些文本收进材料，属预期（材料只是线索，落候选才拦）。
- [ ] 到期：2026-12-05 08:30 定时复盘跑完后复核一次。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核；正文形态过滤与 boundary 限制词确认。
- 验证输出：review 18/18（第 17/18 项为新增）；npm test 72；accept 12；readme-verify 58/0；privacy 3/3；TDD 红绿 + 两次反向验证。
- execution：已执行 —— 随 v0.16.21 发版（tag v0.16.21→537827a）。
- commit / push：已执行 —— 随 0.16.21 发版 commit/push。
