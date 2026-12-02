# 复盘证据来源分级 — 设计稿

**状态：已批准 · 2026-11-25（OW 经 builder 复审后拍板三项，见 §7；方案 B）**
**规模：项目（完整设计 + builder 复审）**
**方案：B（复盘端证据分级）— OW 2026-11-25 选定**

## 1. 意图

`selfnote_review` 的 collect 阶段能收到大量纠偏证据，但 propose 阶段常年救不回候选。实测一次：collect 28 条、propose 0 条。根因不是"没收到"，是"收到的东西不对"——28 条里多数是把第三方复审文本粘回对话、或助手自己的转述，真正本人原话只有 5 条、散在 4 个会话。

现在的 `proposeCandidates` 按"同类样本数量"筛（behavior/permission 要 ≥3 条、≥2 会话、且带边界样本）。这个判据只看数量、不看来源，于是两者同时发生：粘贴文本凑够了数量混进来，本人真话因为数量不够被挡在外面。

要让"能进候选的"先过一道来源关：只认本人原话。判据放在复盘端，不动每轮都跑的采集热路径。

## 2. 目标 / 非目标 / 反目标

**目标**
1. `collectEvidence` 给每条证据标出"来源档"，写进证据包，报告里看得见。
2. `proposeCandidates` 只把"本人原话"档计入样本门槛；其它档进 rejected，带明确原因。
3. 门槛按档调整，让散在少数会话里的少量本人真话也能进候选（仍须人采纳才生效）。

**非目标**
- 不改采集热路径（`corrections.js` 的 `extractSignals` / `collectCorrections` 一个字不动）。
- 不改证据池 `corrections.jsonl` 的结构或 retention。
- 不改候选采纳/退役流程、不改注入排序。
- 不删任何证据——被判"非本人"的照样留在池子和报告里，供人对账。

**反目标（做了就算失败）**
- 把只有 1 条的本人原话立成行为/权限规则。样本量下限仍要守，只从 3 降到 2。
- 只信 agent 传来的外层标签。`propose` 必须自己核回原文，沿用现有"只信可核对 evidence"的原则。
- 让日志/提交信息/文档出现与视频来源相关的措辞。全程只按"证据来源分级"这个功能本身命名。

## 3. 约束与现状事实

- `lib/review.js` 纯 LF（CRLF=0）；`lib/index.js` 纯 CRLF（本次不碰）。
- `checkCitation({sessionId,seq,quote})`（lib/memory.js:1189-1222）核回命中时返回 `{ok:true, session, record, date}`，`record.role` 是 `user` / `assistant` / `delegated`（lib/memory.js:248/252）。这是来源判据最硬的依据。
- `collectEvidence`（lib/review.js:117-196）已经核回并拿到 `check.record`，只是没把 `role` 写进证据项。
- `uniqueEvidence`（lib/review.js:90-111）规范化 propose 传来的 evidence；`rejectReasonFor`（:210-221）实现当前数量门槛；`proposeCandidates`（:227-299）逐条核出处、判风险、决定 saved/rejected。
- 证据包写到 `evidence-*.json`（lib/review.js:177-185），propose 报告写到 `report-*.json`（:291-297）。
- 现有 risk 三档 `procedure`/`behavior`/`permission`、target 三档 `skill-draft`/`candidate-fact`/`review-only`，不改。

## 4. Approaches

| | 做法 | 取舍 | 判定 |
|---|---|---|---|
| A | 采集端（`extractSignals`）就排除粘贴/转述 | 源头干净，但动每轮热路径；误杀真纠偏代价高 | 不选 |
| **B** | **复盘端给证据打来源档，propose 按档筛** | **冷路径一次性判据，误判可人工对账；热路径零改动** | **OW 选定** |
| C | 做"记忆有效性账单"（采纳后有没有真被用到） | 最贴合"有没有进步"，但全新功能、工程最大 | 另立项 |

## 5. 设计详述（已定部分）

### 5.1 来源档

三档：`own`（本人原话）、`quoted`（助手或委派会话转述）、`pasted`（粘贴的外部文本）。

判据（collect 与 propose 共用同一函数，避免两处口径漂移）：

1. `record.role !== 'user'` → `quoted`（`assistant` 是助手自己的话，`delegated` 是子代理任务书）。
2. `record.role === 'user'` 且引文命中"外部文本形态" → `pasted`。识别特征：形如 `[Critical|Important|Minor]` 的级别标签、`文件:行号 —` 开头的评审条目、markdown 代码块围栏、以 `> ` 起的引用块、独立成行的"复审/评审/审计/reviewer"字样。
3. 其余 `record.role === 'user'` → `own`。

### 5.2 collectEvidence

在证据项里加 `provenance` 字段（值为三档之一）。判据用已拿到的 `check.record.role` 和 `quote`。老证据包没有该字段时，下游按 `own` 处理（向后兼容，不把历史证据全打成可疑）。

### 5.3 proposeCandidates

- `uniqueEvidence` 规范化的每条 evidence，propose 自己调 `checkCitation` 核回（这一步已有），从返回的 `record` 独立算 `provenance`，**不采信 item 外层传的 provenance**。
- 统计样本数 `unique.length`、会话数 `sessions` 时，只计 `provenance === 'own'` 的 evidence。
- `rejectReasonFor` 的门槛调整：
  - behavior / permission：`own` 样本 ≥2 条、来自 ≥2 会话、带边界（原为 ≥3 条 / ≥2 会话 / 带边界）。
  - procedure：规则不变（样本 1 且未 verified 只能出草案）。
  - 若一条 evidence 都没有 `own` 档：单独给原因"没有可核对的本人原话证据"，不与"样本量不足"混为一谈。
- `saved` 候选和 `rejected` 条目都带 `provenance` 分布，让人看得见"哪条凭什么被算数"。
- 报告里加一段汇总：本次 evidence 的档位分布（own/quoted/pasted 各几条）、rejected 按档位分组计数。

### 5.4 预期效果与诚实边界

放宽到 2 条 2 会话后，实测那 5 条散在 4 会话的真话，若同一类能凑到 2 条 2 会话就能进候选；若某类确实只有 1 条，仍然进不了——这是刻意的，1 条不足以立规则。因此本改动不保证 propose 从 0 变成一堆，它保证的是：进候选的确实是本人原话，没进的每条都能在报告里看到为什么。

## 6. 规模与交付

单个改动、约 2-3 个源文件（`lib/review.js` 为主，可能动 `lib/index.js` 的工具 schema 说明——若动则走 CRLF byte-level）、2-3 个测试文件。TDD：先写失败测试覆盖三档判定 / 只认 own 计数 / 报告分布 / 老证据兼容，再实现；单批 commit；本地全绿 + 独立复审后交付。

不改版本号、不 push、不 tag、不 Release、不 npm publish——与前面的六批审计修复一样，止于本地验收，另有授权才发版。

## 7. builder 复审后的拍板（OW 2026-11-25）

builder 复审提了三项会改变实现分叉的问题，OW 已逐项拍板：

1. **procedure 草案门槛**：必须是 own。agent 标 `verified=true` 也不能让一条非本人原话（转述/粘贴）出草案，与"只认本人原话"一致。实现：procedure 分支同样先过滤 own，own 样本为 0 时直接拒绝，不看 verified。
2. **boundary 来源**：标记可用、不强制核回。行为/权限类只要有 own 样本存在即可，边界标记沿用 agent 外层 `boundary/counterexample/hasBoundary`，不要求边界句本身核回 own 原话——避免精确边界句没标出来就卡死候选。
3. **pasted 判定文本域**：看抽出来的句子（quote，最多 80 字），不看整条消息原文。宁可少认；同条消息里既有本人话又粘了外部文本时，只按被抽出的那句判，不误杀。

另三项属于实现者可自定的小问题，我的调用（已定）：

- **外部文本形态的正则边界**：按 §5.1 列举的五种特征，宁可少认不要多认——把本人的话误判成 pasted 会漏掉真纠偏，把 pasted 误判成 own 只是多一条噪声进候选（还要人采纳）。有意的不对称。
- **门槛从 3 降到 2 是否够**：够。候选仍须人采纳才生效，2 条 2 会话只是"够格被提出来"，不是"自动成为规则"。
- **老证据兼容**：无 `provenance` 字段按 `own` 处理，避免一次升级让历史证据全失效。
- **provenance 分布字段形态 / 报告文案 / 正则细节**：builder 自定，只要 saved / rejected / 报告三处口径一致、rejected 能按档分组看出原因。

### builder 指出的技术陷阱（实现时必须守）

- `checkCitation` 失败时只有 `{ok,error}`，未判 ok 不得读 `record.role`。
- propose 现在调 `checkCitation({sessionId,index})` 不传 quote，只核到消息不核正文；本改动要把 evidence 的 quote 传进去，让来源判定基于"这句话真的在原文里"。
- `record.role` 只认 `user`/`assistant`/`delegated`，delegated 是会话级判定；不得采信 agent 外层传来的 provenance 或 `data.role`。
- `source.kind` 非 user 的运行时注入消息在解析时被跳过，checkCitation 会按"不是可检索消息"拒收——按现有拒绝路径处理，不强行归类。
- 只改 `lib/review.js`（纯 LF）；若非动 `lib/index.js` schema 不可，走 byte-level 保 CRLF。
- 测试替身要扩展 assistant/delegated/pasted 三类，并同步改掉旧的 `≥3` 断言（tests/review.mjs:139）。

## 8. 明确不做的

- 不改 `lib/corrections.js`（采集热路径）。
- 不改 `lib/index.js` 的注入装配与缓存键。
- 不新增工具、不新增设置项。
- 文档与提交信息只描述"证据来源分级"这个功能，不写任何来源上下文。
