---
id: CS-dsh-selfnote-lead-20261207-25
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-07T20:58Z
---

# 变更集

## 基本信息
- 关联任务：T25
- 目的：让长期记忆规则层「默认即生效」。OW m07211 三答复：「1 用户自动挡默认一起开启，直接生效。2 我同意，你审查后更新。3 等待修复完了测试了再说。」审查后落地两块——①记忆模式默认从人工档改自动档；②compile 产出从 candidate 改成直接 approved，当轮即可参与任务匹配注入；同时补写回前备份兜底。
- 改动文件：
  - `lib/index.js`（CRLF 5151/bare LF 0）：DEFAULT_CONFIG 的 `memoryMode` 由 `approve` 改 `auto`（注释同步）；stateOf 的 `?? 'approve'` 与 memory_pending 回包的 `?? 'approve'` 两处 fallback 改 `auto`；RULES_DESCRIPTION 文案改为「compile 直接 approved、当轮生效，写回前留备份」。
  - `lib/rules.js`：`compileFromMemory` 产出 status 由 `candidate` 改 `approved`（自动挡默认开启、编译即生效）；头注释同步；新增导出 `backupRulesBeforeCompile()`——compile 写回前把 rules.jsonl 复制成 `.bak-<stamp>-before-compile`，规则库不存在时返回 null。手工 `upsertRule` 默认仍是 candidate，跨两会话命中两次转正，逻辑不变。
  - `lib/rules-http.js`：`rulesAction('compile')` 在 added>0 时先调 `backupRulesBeforeCompile()` 再 `writeRules(all)`；备份函数经 deps 注入，测试可桩。
  - `tools/daily-sync.mjs`：import 加 `backupRulesBeforeCompile`，compile 写回前同样留备份。
  - `tests/twomode.mjs`：新增第 9 项断言 `currentConfig({}).memoryMode === 'auto'`（动态 import 放末尾，避免影响前面走真实存储的用例）。
  - `tests/rules.mjs`：compile 产出断言 candidate→approved；新增 4b「compile 产出当轮即可 match」。
  - `tests/rules-http.mjs`：注入备份桩，断言 compile 写库前备份恰好 1 次、added=0 时不备份不写库。
  - `lib/client.js`：三处文案同步（编译 toast「新增 N 条规则（直接生效）」、规则卡提示「编译出的规则直接生效；手工加的要命中两次且跨两个会话才转正」、按钮「从记忆编译规则」）。
  - `README.md`：两档表默认标注由「人工档（默认）」改「自动档（默认）」。

## 验证
- 命令（均已实跑，exit 0）：
  ```bash
  npm test                       # 全量，全绿
  node tests/privacy.mjs         # 3/3，211 文件零命中
  node tests/readme-verify.mjs   # PASS 58 / FAIL 0
  node tests/version.mjs         # 三处 0.16.21
  node tests/twomode.mjs         # 10 项（含新增默认档断言）
  node tests/rules.mjs           # 12 项 + 4b
  node tests/rules-http.mjs      # 18 项（含备份断言）
  node tests/rules-integration.mjs / tests/daily-sync.mjs / tests/snapshot.mjs
  ```
- 改动-测试映射：
  - memoryMode 默认值 → tests/twomode.mjs 第 9 项
  - compile approved → tests/rules.mjs 第 3 / 4b 项
  - 写前备份 → tests/rules-http.mjs 第 7-10 / 11 项
- 反向验证（两条，证明测试真咬住改动）：
  1. 把 `compileFromMemory` 的 status 改回 `candidate` → `tests/rules.mjs` 转红（AssertionError），还原后全绿。
  2. 把默认 `memoryMode` 改回 `approve` → `tests/twomode.mjs` 第 9 项报「新装用户默认就该是自动档」，还原后 10 项全绿。
- 隔离端到端：compile 产出 status=approved、当轮 `matchRules` 命中 score=1.000、二次编译幂等新增 0、`.bak-before-compile` 备份生成；真实插件数据目录未被写入（全程 `DSH_SELFNOTE_DIR` 指临时目录）。
- 行尾/语法：`lib/index.js` 保持 CRLF 5151/bare LF 0，其余改动文件纯 LF；8 个改动文件 `node --check` 全过。
- 自检：编号合规 / 未写 verified / 改动与 CLAIMS 一致 / JOURNAL 已追加 / 审核栏留空。

## 文档影响
- README 两档表默认标注；规则工具描述与前端规则卡文案；无新增 changelog（版本未 bump）。

## 回滚
- 方式：`git revert <hash>`。`backupRulesBeforeCompile` 产出的 `.bak-before-compile` 在插件数据目录，不随代码回滚，可手工删。已装用户磁盘上的 `config.json` 若已有 memoryMode 值，合并顺序 DEFAULT < inline < 磁盘，不受默认值改动影响。

## 关联发布
- REL-0.16.22（2026-12-07 OW「提交、推送、发版」授权；T23/T24/T25 三批合并发布；commit `5d0d44e` / tag `v0.16.22` / GitHub Release https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.22 （publishedAt 2026-12-07T13:15:53Z）/ npm `0.16.22`=latest，shasum `be116bbc318e6e49cfc53aa3cfca8b20718258fb`，gitHead `5d0d44e`）

## 未知 / 风险
- [ ] 规则层写库不进 undo 账本（lib/undo.js 只认 kind:'fact'）；本轮用 `.bak-before-compile` 兜底，误编译可手工还原，但没有的一键 revert。
- [ ] 已装用户若磁盘 config.json 已显式写 approve，默认值改动对其无效——这符合预期（用户选择优先），但要让这类用户切自动需手动改。
- [ ] compile 产出直接 approved 且无人工确认门；祈使句判据可能把普通表述误编译成硬约束（bigram 匹配漏同义词是另一个已知局限）。规则段最多 240 字/轮，未计入九段 BUDGET，是真超量注入。
- [ ] 真机（桌面端设置页规则卡 toast、自动档默认值）未人工点验；测试用 DOM 替身与隔离目录，非真浏览器。
- [ ] 试金石仍是单次定性验证（T23 遗留），非统计结论。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核；自动挡默认与 compile 直接 approved 确认，.bak 备份兜底。
- 验证输出：twomode 10、rules 12+4b、rules-http 18；npm test、readme-verify、version、privacy 全绿；两次 TDD 反向验证。
- execution：已执行 —— 随 v0.16.22 发版（commit 5d0d44e）。
- commit / push：已执行 —— 随 0.16.22 发版 commit/push。
