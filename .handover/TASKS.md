# TASKS

状态机：`todo → doing → awaiting-review → verified`；`awaiting-review → blocked / abandoned`；
`verified` 且 `execution: hold` 时可回 `doing`；已 commit/push 后回滚 = 新开 revert 变更集，原变更集标 `rolled-back`。

| ID | 任务 | 状态 | Agent | 风险 | 变更集 | 验证命令 | execution |
|---|---|---|---|---|---|---|---|
| T1 | 交接卡指针注入（≤100 token，独立段） | verified | dsh | L2 | CS-dsh-selfnote-dsh-20261128-01 | `npm test && npm run test:accept` | hold |
| T2 | ~~`handover_read` 只读工具 + 只读校验~~ **已废弃（见文末废弃记录）** | abandoned | dsh | L2 | — | — | — |
| T3 | 本仓库冷启动复述测试 + 交接卡准确性修复 | verified | dsh | L1 | CS-dsh-selfnote-dsh-20261128-03 | `npm test && npm run test:accept && bash .handover/scripts/review.sh && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs` | hold |
| T4 | 交接卡导入导出（单文件 markdown + 设置页按钮） | verified | dsh | L2 | CS-dsh-selfnote-dsh-20261128-02 | `npm test && npm run test:accept` | hold |
| T5 | 审查发现问题的修复（F1 徽章一致性 / F2 测试范围 / F3 代码层委派指针与 marker） | verified | dsh | L1 | CS-dsh-selfnote-dsh-20261128-04 | `npm test && npm run test:accept && bash .handover/scripts/review.sh && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs` | hold |
| T6 | 交接卡漂移修复（STATE/JOURNAL/HISTORY 补录至 v0.16.13 + CS-01~04 补审 + REVIEW 重生成） | verified | dsh | L1 | CS-dsh-selfnote-dsh-20261202-05 | `npm test && npm run test:accept && node tests/handover-coldstart.mjs` | hold |
| T7 | 记忆链路 A 档修复（dream 回滚真生效 + 六入口记账 + 出处校验 + pending 异常隔离） | verified | lead | L1 | CS-dsh-selfnote-lead-20261202-06 | `npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs` | hold |
| T8 | 设置页 UI/UX 修复（注入九段对齐 + 空段原因提示 + Web 路由实测）+ 注入空段根因诊断 | verified | lead | L1 | CS-dsh-selfnote-lead-20261202-06 | `node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs` | hold |
| T9 | 自述段提预算（200→400，总 1320→1520）+ notes.md 精简（8→6 条） | verified | lead | L1 | CS-dsh-selfnote-lead-20261202-07 | `npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/skipped.mjs && node tests/notes-tier.mjs && node tests/capacity-warning.mjs && node tests/unicode-rulers.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs` | — |
| T10 | 概览页「浏览器打开」→ 插件自制整页控制页 `/api/selfnote/page`（宿主前端无 URL 路由；地址服务端四路自取 + 宿主令牌 + 系统浏览器；含桌面壳 Host=dsh-app 修复） | verified | lead | L1 | CS-dsh-selfnote-lead-20261202-08、CS-dsh-selfnote-lead-20261202-09 | `npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs` | — |
| T11 | `lib/analyze.js` 接成 `selfnote_extract` 的 `material` 预筛（只回本人原话 + 信号排序，不当闸门）+ T2 废弃记账 | verified | lead | L1 | CS-dsh-selfnote-lead-20261202-10 | `node tests/extract-material.mjs && node tests/analyze.mjs && npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/privacy.mjs` | — |
| T12 | P0 数据安全：撤销账本加锁 + 导入 facts 进事务 | verified | lead | L1 | CS-dsh-selfnote-lead-20261202-11 | `node tests/undo-lock.mjs && npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/privacy.mjs` | — |
| T13 | 隐私事故收尾：清掉发版带出的本机用户名与笔记库路径、门禁加 denylist、历史重写 | verified | lead | L1 | — | `node tests/privacy.mjs && npm test && git grep -nIE "<denylist 字面量>" $(git rev-list --all)` | 残留：GitHub 旧 SHA 仍可访问，等 Support 清除 |
| T14 | dsh-go 原生界面适配（状态条 + 记忆概览 / 待审 / 自述三个面板；待审处置抽成 applyPendingAction 与 HTTP 共用） | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261203-12 | `node tests/dshgo.mjs && npm test && node tests/readme-verify.mjs && node tests/privacy.mjs` | 真机渲染未验 |
| T15 | 撤销账本锁退避修复（Windows 定时器粒度导致四进程争用饿死，deadline 3s→8s + 递增退避） | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261203-13 | `node tests/undo-lock.mjs && npm test` | 暂无 |
| T16 | dsh-go 设置面板（开关/档位 + 应用下一步生效）+ UI/UX 分组文案；applyConfigPatch 与 HTTP /config 共用 | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261203-14 | `node tests/dshgo.mjs && npm test && node tests/readme-verify.mjs && node tests/version.mjs && node tests/privacy.mjs` | 真机渲染未验 |
| T17 | 撤 dsh-go `composer.strip` 状态条规避真机胶囊行黑块（保留「AI记忆」胶囊入口，实时数进概览面板）；版本 0.16.17 | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261203-15 | `node tests/dshgo.mjs && npm test && node tests/version.mjs && node tests/readme-verify.mjs && node tests/privacy.mjs` | 真机复测未验 |

| T18 | 手机端交接文档 B：概览面板重排（空引导/待审优先/预算余量/降序前5/三动作）+ 设置面板脏状态回显 + 删「设置」胶囊只留 AI记忆；版本 0.16.18 | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261203-16 | `node tests/dshgo.mjs && npm test && node tests/version.mjs && node tests/readme-verify.mjs && node tests/privacy.mjs` | 真机渲染未验 |
| T19 | 提交 dsh-selfnote@0.16.18 上架 dsh-go 官方插件市场（fork 市场仓 → 单条目 plugins/dsh-selfnote.json → 本地 check.mjs 实扫通过 → 提 PR） | awaiting-review | lead | L1 | — | `node scripts/check.mjs <单条目目录>`（市场仓 fork 内执行） | 上游 CI 全仓 startup_failure（非本条目问题），自动合并待上游 |
| T20 | 审计修复 C1+C2（DUAL-AE 任务卡 v1.1）：C1 纠偏丢弃后重拉完整 state 消假清空；C2 启动恢复改同步锁原语 + unknown 分类 + recoveryPending 覆盖三读入口 | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261204-20 | `node tests/startup-recovery.mjs && npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/client-state.mjs && node tests/privacy.mjs` | U9/A2 遗留未修；内容已随 0.16.19 发版（commit f42e0ec），但 CS-20 审核栏/status 保持 awaiting-review，verified 仅人可写 |
| T21 | 记忆质量三项（采集正文完整性闸门 / 修订准入 / 字段级出处）+ 三处修复（open-web authenticated / pending total / web-page 双击锁）；版本 0.16.20，已发版 | 已发版（CS 审核栏待 OW 点头） | lead | L1 | — | `npm test && node tests/readme-verify.mjs && node tests/privacy.mjs && npm pack --dry-run` | 真机点验未做 |
| T22 | 复盘校验加固：proposeCandidates 过滤外部文本形态正文（标题/引用/围栏/评审元话语）+ boundary 解析引文限制词；TDD 红绿 + 两次反向验证，review 16→18 项 | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261204-22 | `node tests/review.mjs && npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/privacy.mjs` | 未真机跑定时复盘；内容已随 0.16.21 发版（commit 537827a），CS-22 审核栏留空待 OW |

| T23 | 长期记忆规则层：compile→approved 硬约束按当前任务匹配进注入（不受背景资料降级）+ memory_rules 工具 + 导出导入；补迁移能力试金石通过 | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261207-23 | `node tests/rules.mjs && node tests/rule-match.mjs && node tests/rules-io.mjs && node tests/rules-integration.mjs && npm test && node tests/readme-verify.mjs && node tests/privacy.mjs` | 已随 0.16.22 发版（commit 5d0d44e）；试金石单次定性验证；CS-23 审核栏留空待 OW |
| T24 | 前端规则面板（设置页规则卡+快照目录配置）+ 每日快照自动化（snapshot.js/daily-sync CLI/定时任务） | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261207-24 | `node tests/snapshot.mjs && node tests/daily-sync.mjs && node tests/rules-http.mjs && npm test && node tests/readme-verify.mjs && node tests/privacy.mjs && node tests/client-state.mjs` | 已随 0.16.22 发版（commit 5d0d44e）；真机点验未做；冒烟误写真实 rules.jsonl 已清理；CS-24 审核栏留空待 OW |

| T25 | 自动挡默认（memoryMode approve→auto）+ 规则编译产出 candidate→approved 当轮生效，compile 写回前留 .bak 备份；版本仍 0.16.21 未发版 | awaiting-review | lead | L1 | CS-dsh-selfnote-lead-20261207-25 | `node tests/twomode.mjs && node tests/rules.mjs && node tests/rules-http.mjs && npm test && node tests/readme-verify.mjs && node tests/version.mjs && node tests/privacy.mjs` | 已随 0.16.22 发版（commit 5d0d44e）；真机点验未做；规则写库不进 undo 账本，靠 .bak 兜底；CS-25 审核栏留空待 OW |

## 废弃记录

- **T2 `handover_read` 只读工具 + 只读校验**（2026-12-02，lead，OW 决定）：**废弃**，不实现。理由：交接卡这套东西宿主本身自带，再做一个只读工具属于重复开发。原先想解决的三件事里，「新会话怎么找到交接卡」已由 `AGENTS.md` 的必读顺序 + `tests/handover-coldstart.mjs` 覆盖，「读进来太长」由交接卡自身的字数纪律（STATE 只写当前、历史进 JOURNAL）覆盖。若要补「只读约束」，走 `PROTOCOL.md` 的约定 + 测试断言，不新增工具。
