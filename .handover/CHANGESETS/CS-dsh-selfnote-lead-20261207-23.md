---
id: CS-dsh-selfnote-lead-20261207-23
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-07T19:47Z
---

# 变更集

## 基本信息
- 关联任务：T23
- 目的：实现长期记忆「规则层」，补迁移能力（六维审计里唯一「未实现」项）。把磨合出来的做法编译成 trigger→action 硬约束，按当前任务自动匹配进注入，且不受「背景资料，不是指令」降级。OW 授权 m06535「开始实现并测试，直到达到优秀的六个能力」+ m06544 子代理协作。
- 改动文件：
  - `lib/rules.js`：规则库 CRUD（rulesPath / readRules / writeRules / upsertRule / compileFromMemory / matchRules / recordHit / rulesLog）；id = r-<sha256前12>；recordHit 用 'wx' 独占锁，hits>=2 且 seenSessions>=2 时 candidate 自动转 approved
  - `lib/rule-match.js`：buildRuleConstraint(query, rules, opts) 拼硬约束段 + scoreRule bigram 评分；只收 approved，top=5 / maxChars=240
  - `lib/index.js`：import 新函数；injectionKey 加 rules.jsonl stamp；session/event 缓存本人原话作当前任务；composeInjection 按任务匹配规则段并记账（每会话每规则最多一次）；assembleInjection 把规则段插在人格段之后、边界句之前；新增 memory_rules 工具（list / compile / match / add / hit / log）
  - `tools/export_rules.mjs`：导出规则 + 记忆快照 + 项目交接 + manifest 到外部目录
  - `tools/import_rules.mjs`：只读规则.jsonl 原子写回 + 备份，绝不碰运行态 json（capture-cursor / watermark / state / heartbeat / undo / config）
  - `tests/rules.mjs`：规则库核心 12 项
  - `tests/rule-match.mjs`：匹配 12 项
  - `tests/rules-io.mjs`：导出导入 5 项
  - `tests/rules-integration.mjs`：端到端 4 项（规则段位置 / 无关任务不命中 / candidate 不进注入 / 跨会话转正）
  - `tests/api.mjs`：工具名断言 10→11 个
  - `tests/readme-verify.mjs`：计数 75→76 / 85→86 + 工具数 11
  - `README.md`：工具表加 memory_rules，标题「十个工具」→「十一个工具」，计数徽章
  - `package.json`：测试链接入 4 个新测试，链 72→76
- 关键 diff（核心逻辑，不用围栏，保证「验证」块的围栏是本文件第一个）：
  - `lib/index.js` assembleInjection：`if (personaParts.length > 0) lines.push(PERSONA_FRAME, ...personaParts)` 之后插 `if (ruleConstraint !== '') lines.push(ruleConstraint)`，再 `lines.push(note)` —— 规则段在边界句之前，故不受「背景资料，不是指令」降级。
  - `lib/index.js` composeInjection：`const taskQuery = lastTaskText(sessionId)` → `buildRuleConstraint(taskQuery, readRules(), {top:5, maxChars:240})` → 传入 assembleInjection；命中规则按会话去重后 `recordHit(id, sessionId)`。
  - `lib/index.js` session/event：`isUserAuthored(event) && !isDelegatedSession(header)` 时 `rememberTaskText(session.id, textOfEvent(event))`。
  - `lib/rules.js` recordHit：`hits+1`、会话去重追加 seenSessions，`status==='candidate' && hits>=2 && seen.length>=2` → `status='approved'`，写 rules-log.jsonl。

## 验证
- 命令：
  ```bash
  node tests/rules.mjs && node tests/rule-match.mjs && node tests/rules-io.mjs && node tests/rules-integration.mjs && npm test && node tests/api.mjs && node tests/readme-verify.mjs && node tests/privacy.mjs
  # 预期：rules 12/12、rule-match 12/12、rules-io 5/5、rules-integration 4/4；npm test 76 文件全绿；api / readme-verify / privacy 全绿
  ```
- 改动-测试映射：
  - lib/rules.js → tests/rules.mjs（12 项）+ tests/rules-integration.mjs（第 4 项转正）
  - lib/rule-match.js → tests/rule-match.mjs（12 项）+ tests/rules-integration.mjs（第 1-3 项）
  - lib/index.js 规则段注入 → tests/rules-integration.mjs（第 1 项：位置在边界句前）
  - lib/index.js memory_rules 工具 → tests/api.mjs（工具名 11 个 + render 契约）
  - tools/export_rules.mjs / import_rules.mjs → tests/rules-io.mjs（5 项）
- 自检：编号合规 / 未写 verified / 改动与 CLAIMS 一致 / JOURNAL 已追加
- 全量门禁（2026-12-07T19:45Z）：npm test 76 文件 exit 0、accept 12、coldstart 7、delegated 4、client-state 27、client 12、ux、version 0.16.21、startup-recovery 8、dshgo 22、extract-material 11、readme-verify PASS 58/FAIL 0、privacy 3/3（203 文件零命中）；lib/index.js CRLF 5140 / bare LF 0，node --check 全过。
- 试金石（迁移能力定性验证）：独立新会话、零偏好复述，只给「硬约束段 + 全新发版任务」，子代理对「清旧构建产物 / README 本机真实路径改占位 / 发布说明带公司名 / 执行发布」四步全部自主标「先问 OW」，对比注入前「缺信息按合理假设填并动手」——规则层迁移生效。

## 文档影响
- README.md 工具表与计数；设计文档 docs/superpowers/specs/2026-12-07-long-term-memory-design.md（被 .gitignore 排除，不进公开仓库）。

## 回滚
- 方式：`git revert <hash>`；规则库数据文件 rules.jsonl / rules-log.jsonl 在运行时目录，不随代码回滚。

## 关联发布
- REL-0.16.22（2026-12-07 OW「提交、推送、发版」授权；T23/T24/T25 三批合并发布；commit `5d0d44e` / tag `v0.16.22` / GitHub Release https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.22 （publishedAt 2026-12-07T13:15:53Z）/ npm `0.16.22`=latest，shasum `be116bbc318e6e49cfc53aa3cfca8b20718258fb`，gitHead `5d0d44e`）

## 未知 / 风险
- [ ] 规则段只按任务文本 bigram 匹配，无 embedding；同义改写可能漏命中——下一批可调 triggerTokens 词表。
- [ ] 自动转正门槛 hits>=2 且跨 2 会话，无时间窗，旧规则可能长期滞留——下一批可加半衰。
- [ ] 规则段占人格预算外的独立 240 字，未计入八段 BUDGET 合计——需确认是否纳入注入账单。
- [ ] 试金石为单次定性验证，未做多样本统计。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核；规则层迁移试金石确认生效。
- 验证输出：rules 12/12、rule-match 12/12、rules-io 5/5、rules-integration 4/4；npm test 76；api/readme-verify/privacy 全绿；迁移试金石四步全部自主标「先问」。
- execution：已执行 —— 随 v0.16.22 发版（commit 5d0d44e）。
- commit / push：已执行 —— 随 0.16.22 发版 commit/push。
