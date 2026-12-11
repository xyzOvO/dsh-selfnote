---
id: CS-dsh-selfnote-lead-20261207-24
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-07T20:28Z
---

# 变更集

## 基本信息
- 关联任务：T24
- 目的：更新前端 UI（设置页新增「规则」卡 + 快照目录配置）并补齐自动化（每日编译规则 + 生成只读快照的 CLI + 定时任务）。OW m06842「更新一下前端ui，并更新自动化」+ 澄清「公开项目要考虑通用性，自定义路径即可，默认插件目录；同意规则面板」「记得提醒用户建议全自动开自动化」。
- 改动文件：
  - `lib/snapshot.js`（新增）：`snapshotOutDir(config)` 中性默认=<selfnoteRoot>/snapshot，可被 config.snapshotDir 覆盖；`generateSnapshot({outDir,now})` 生成自述/人格/结论/习惯/复盘候选/纠错建议/温层/规则 + 原始/ 的只读快照与 .snapshot-manifest.json；manifest 幂等，只删上次生成这次源消失的页，用户手放文件不碰；正文 | 转义、换行折 <br>
  - `tools/daily-sync.mjs`（新增）：CLI `node tools/daily-sync.mjs [--snapshot-dir <dir>]`，先 compileFromMemory 幂等写回 rules.jsonl，再 generateSnapshot；stdout 单行 JSON，失败 exit 1；目录优先级 CLI > config.snapshotDir > 默认
  - `lib/rules-http.js`（新增）：`rulesAction(action, args, deps)` 把 list/compile/match/add/hit/log 六动作收口，依赖可注入，供 HTTP 路由与 memory_rules 工具共用
  - `lib/index.js`：import 三新模块；DEFAULT_CONFIG + applyConfigPatch + stateOf 加 snapshotDir 配置与 rules 状态字段；memory_rules 工具 execute 改调 rulesAction（38 行→1 行）；新增 GET/POST /rules 与 POST /snapshot 路由（走现有 authorized）
  - `lib/client.js`：设置页「更多」折叠里加规则卡（规则统计 + 编译按钮 + 前 8 条规则表 + 快照目录输入框 id=sn-snapshot-dir）；零新增 useState / 页签（hook 序号与 7 页签 badge 保持钉死）；DOM 读值用 getElementById 范式
  - `tests/snapshot.mjs`（新增，7 项）/ `tests/daily-sync.mjs`（新增，5 项）/ `tests/rules-http.mjs`（新增，18 项）：各自覆盖生成幂等/清旧页不碰用户文件/CLI 优先级与失败路径/六动作对齐
  - `tests/api.mjs`：加 81-88 条（/rules 各动作与鉴权、/snapshot 默认与自定义目录）
  - `package.json` / `README.md` / `tests/readme-verify.mjs`：测试链 76→79、.mjs 86→89、徽章与计数同步

## 验证
- 命令：
  ```bash
  node tests/snapshot.mjs && node tests/daily-sync.mjs && node tests/rules-http.mjs && npm test && node tests/api.mjs && node tests/readme-verify.mjs && node tests/version.mjs && node tests/privacy.mjs && node tests/client-state.mjs
  # 预期：snapshot 7/7、daily-sync 5/5、rules-http 18/18；npm test 79 文件全绿；api/readme/version/privacy/client-state 全绿
  ```
- 改动-测试映射：
  - lib/snapshot.js → tests/snapshot.mjs（7 项，含不写回源文件与 manifest 幂等）
  - tools/daily-sync.mjs → tests/daily-sync.mjs（5 项，含 --snapshot-dir 覆盖与坏源 exit 1）
  - lib/rules-http.js → tests/rules-http.mjs（18 项）
  - lib/index.js 新路由 → tests/api.mjs（81-88 条）
  - lib/client.js 规则卡 → tests/client-state.mjs（27 项全过，hook 序号未变）
- 自检：编号合规 / 未写 verified / 改动与 CLAIMS 一致 / JOURNAL 已追加 / 行尾：lib/index.js CRLF 5151/bareLF 0，其余新改文件纯 LF
- 全量门禁（2026-12-07T20:27Z）：npm test 79 文件 exit 0、readme PASS 58/FAIL 0、version 三处 0.16.21、privacy 3/3（211 文件零命中）、client-state 27；node --check lib/index.js / client.js / snapshot.js / rules-http.js / rules.js / rule-match.js / tools/daily-sync.mjs 全过。
- 定时自动化：已建 schedule-7df4aa61-f56a-4b99-96d8-945ce264377b「每日编译记忆规则并同步快照」，DTSTART 2026-12-08 08:00 Asia/Shanghai，RRULE:FREQ=DAILY，target=new_once，纯执行 `node tools/daily-sync.mjs` 并按 stdout JSON 回报。

## 文档影响
- README.md 计数徽章与测试段；设置页新增规则卡与快照目录配置（用户可见）；无新增 changelog（版本未 bump）。

## 回滚
- 方式：`git revert <hash>`；运行时产物 rules.jsonl / snapshot/ 在插件数据目录，不随代码回滚。定时任务需单独 `schedule_edit` 删除。

## 关联发布
- REL-0.16.22（2026-12-07 OW「提交、推送、发版」授权；T23/T24/T25 三批合并发布；commit `5d0d44e` / tag `v0.16.22` / GitHub Release https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.22 （publishedAt 2026-12-07T13:15:53Z）/ npm `0.16.22`=latest，shasum `be116bbc318e6e49cfc53aa3cfca8b20718258fb`，gitHead `5d0d44e`）

## 未知 / 风险
- [ ] 规则卡与快照目录是纯功能新增，真机（桌面端点开设置页看规则卡、改快照目录）尚未人工点验；测试用 DOM 替身覆盖，非真浏览器。
- [ ] 冒烟测试时漏设隔离目录，daily-sync 曾向真实 ~/.dsh/selfnote/rules.jsonl 写入 5 条编译候选；已备份为 rules.jsonl.bak-<stamp>-accidental-probe 后删除恢复原状。定时任务按默认目录运行属预期行为，OW 若想清空可自行删 rules.jsonl。
- [ ] 快照默认落在插件数据目录（selfnoteRoot/snapshot），与旧的外挂 wiki 导出脚本（笔记库下的 export_selfnote.mjs → 400-项目）是两套，互不覆盖；是否合并需 OW 定夺。
- [ ] 已提醒 OW：建议把新定时任务开成全自动（当前 daily-sync 本身无人审 gate，编译候选是 candidate 状态、不自动 approved，安全）。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核；规则面板与每日快照自动化确认。
- 验证输出：snapshot 7/7、daily-sync 5/5、rules-http 18/18；npm test 79；api/readme-verify/version/privacy/client-state 全绿。
- execution：已执行 —— 随 v0.16.22 发版（commit 5d0d44e）。
- commit / push：已执行 —— 随 0.16.22 发版 commit/push。
