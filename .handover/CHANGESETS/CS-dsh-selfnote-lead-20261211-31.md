---
id: CS-dsh-selfnote-lead-20261211-31
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-11T19:15Z
---

# 变更集

## 基本信息
- 关联任务：T31（P1：记忆来源可信度——失效引用检测补 quote 校验）
- 目的：让「会话还在、但引文（quote）已被改过」的记忆也能被失效检测抓到。此前 `detectStaleCitations` 只把 `sessionId/index` 交给 `checkCitation`，quote 留空；而 `checkCitation` 早支持 quote 比对，导致来源原话被改的 fact 一直被当成有效，不降级。这是「记忆有出处、出处会失效、失效要降级」闭环里缺的一环。
- 本轮性质：1 处检测逻辑透传（dream.js）+ 1 处测试夹具扩充（dream.mjs 第 6 项）+ 交接卡记账。不改存储、不改注入、不改 apply 的 assertCitation（那条已带 quote）、不 bump / 不 commit / 不 push / 不发布；审核栏留空（仅人可写）。
- 授权链：OW m15825「A2和P1也做了，把待办全部解决掉」。P1 由本变更集承载，A2 见 CS-30。两块共享 `lib/dream.js` / `tests/dream.mjs`（不同代码段：P1 在 detect 节 ~:199 / 测试第 6 项，A2 在 apply 节 ~:671/698/722 / 测试末尾，无重叠）。
- 范围裁定：只做低风险子集——失效检测透传 quote。给存量 fact 的 citation 落库补 quote（让修复对老数据生效）属采集/存储改动，本批不做，列遗留。

## 改动文件
- `lib/dream.js`（纯 LF）：
  - `detectStaleCitations`（约 :199-218）：顶部注释改口径（会话不在**或引文已改**都算失效）；`checkCitation` 入参在 sessionId/index/date 基础上，quote 非空字符串时透传 `quote`；产出 correction 的 `evidence` 同样带 quote；无 quote 的旧 fact 行为完全不变（不下假门槛）。
- `tests/dream.mjs`（纯 LF）：
  - 第 6 项夹具 `staleFacts` 增一条「会话 alive 命中、但 quote=原话A 已被改成原话B」的 `f-quote-stale`；`fakeCheck` 改为带 quote 校验（非『原话B』判失效）；断言 `stale.length===2`、新增条目 action=downgrade、evidence.quote=原话A、reason 含引文/原话。原「会话找不到」那条断言保留。

## 验证
```bash
cd <dsh-selfnote 包目录>
node tests/dream.mjs      # 预期：第 6 项「引用失效 → downgrade；P1 引文改过也降级」通过，无断言失败
npm test                  # 预期：全量门禁全绿
node tests/privacy.mjs    # 预期：3/3 通过
node --check lib/dream.js && node --check tests/dream.mjs
```
- 改动-测试映射：`detectStaleCitations` quote 透传 → 测试第 6 项新增用例；旧 fact 无 quote 兼容 → 同项原两条 fixture 与 fakeCheck 的 quote 分支保护。
- TDD 顺序：先在测试里加 `f-quote-stale` 与带 quote 的 fakeCheck → 跑红灯（`stale.length` 实测 1≠2，旧代码不传 quote）→ 再改 detect 透传 → 全绿。
- 自检：编号合规 / 未写 verified / 改动与 CLAIMS 一致 / JOURNAL 已追加 / 关键 diff 单段 ≤50 行 / `lib/dream.js` 与 `tests/dream.mjs` 纯 LF 保持、node --check ok。
- 全量门禁实跑：node tests/dream.mjs exit 0 无断言失败；npm test exit 0；privacy 3/3 216 文件零命中。

## 文档影响
- 无 README / 对外文档改动。本批纯内部检测逻辑修复，不 bump、不进发布包说明。

## 回滚
- `git checkout -- lib/dream.js tests/dream.mjs` 撤销。注意两文件与 CS-30（A2）共享，回滚需连同 CS-30 一起评估。

## 关联发布
- 当前已发布版本 0.16.24；本轮未 bump、未发版，留待下版统一提交。

## 未知 / 风险
- [ ] 存量 fact 的 citation 大多不带 quote（stageFact 落库只有 sessionId/index/date），此修复对**已有**记忆无感；要让老数据也受益，须补采集/落库 quote，属独立改动，下批处理。
- [ ] `sessions` 参数在 detectStaleCitations 里仍是死参数（历史遗留），本批未动。
- [ ] `lib/dream.js` / `tests/dream.mjs` 与 CS-30（A2）共享，两变更集需一起审、一起回滚。

## 审核结果（仅人可写）
- 结论：通过 —— OW 授权代填；独立 reviewer 确认 quote 端到端透传在生产 checkCitation 真实生效、无 quote 旧数据零假阳性，裁定 Ready to merge，无 Critical；assertCitation 未被误动，与 CS-30 共享文件无交叉污染。
- 验证输出：dream 第 6 项（f-quote-stale，stale 1→2）；npm test exit 0；privacy 3/3（218 文件零命中）；dream.js/tests/dream.mjs node --check ok。
- execution：已执行 —— P1 detect quote 透传已落工作区，与 CS-30 共享文件一起提交。
- commit / push：本批 commit 见 git log（未 push / 未 bump / 未发版）。
