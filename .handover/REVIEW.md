# REVIEW

> 由 scripts/review.sh 生成，Agent 只读。生成时间：2026-12-14 23:19

共 30 条变更集，其中 awaiting-review **0** 条。

| 变更集 | Agent | 风险 | 状态 | 改动文件 | 验证命令 | 冲突 |
|---|---|---|---|---|---|---|
| CS-dsh-selfnote-dsh-20261128-01 | dsh | L2 | verified | lib/index.js, tests/handover.mjs, package.json | npm test && npm run test:accept | - |
| CS-dsh-selfnote-dsh-20261128-02 | dsh | L2 | verified | lib/handover-bundle.js, lib/index.js, lib/client.js, tests/handover-bundle.mjs | npm test && npm run test:accept | - |
| CS-dsh-selfnote-dsh-20261128-03 | dsh | L1 | verified | tests/handover-coldstart.mjs, .handover/scripts/review.sh, .handover/PROTOCOL.md, package.json, README.md | npm test && npm run test:accept && bash .handover/scripts/review.sh && node tests/handover-coldstart.mjs | - |
| CS-dsh-selfnote-dsh-20261128-04 | dsh | L1 | verified | lib/index.js, tests/handover-delegated.mjs, tests/handover-coldstart.mjs, tests/version.mjs, package.json, README.md, .handover/TASKS.md | npm test && npm run test:accept && bash .handover/scripts/review.sh && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs | - |
| CS-dsh-selfnote-dsh-20261202-05 | dsh | L1 | verified | .handover/STATE.md, .handover/JOURNAL.md, .handover/HISTORY.md, .handover/TASKS.md, .handover/CHANGESETS/CS-dsh-selfnote-dsh-20261128-01.md, <笔记库>/dsh-selfnote 插件 · 上下文快照.md | npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs | - |
| CS-dsh-selfnote-lead-20261202-06 | lead | L1 | verified | lib/dream.js, lib/pending.js, lib/auto.js, lib/index.js, lib/client.js, tests/dream.mjs, tests/pending.mjs | npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs | - |
| CS-dsh-selfnote-lead-20261202-07 | lead | L1 | verified | lib/index.js, lib/client.js, README.md, tests/readme-verify.mjs, tests/api.mjs, tests/persona.mjs | const BUDGET = { persona: 320, notes: 400, preset: 160, profile: 120, env: 230, facts: 90, habits: 40, topic: 160 }   // was notes: 200 | - |
| CS-dsh-selfnote-lead-20261202-08 | lead | L1 | verified | lib/index.js, lib/client.js, tests/api.mjs, README.md | // lib/index.js | - |
| CS-dsh-selfnote-lead-20261202-09 | lead | L1 | verified | lib/web-page.js, lib/index.js, lib/client.js, tests/api.mjs, tests/web-page.mjs, README.md, tests/readme-verify.mjs | // lib/index.js | - |
| CS-dsh-selfnote-lead-20261202-10 | lead | L1 | verified | lib/index.js, lib/analyze.js, tests/extract-material.mjs, package.json, README.md, tests/readme-verify.mjs, .handover/TASKS.md | // lib/index.js —— extractHandler 里多一个动作 | - |
| CS-dsh-selfnote-lead-20261202-11 | lead | L1 | verified | lib/undo.js, lib/index.js, tests/undo-lock.mjs, package.json, README.md, tests/readme-verify.mjs | // lib/undo.js —— 账本也要一把锁：读全量、改、整份写回必须是一段 | - |
| CS-dsh-selfnote-lead-20261203-12 | lead | L1 | verified | lib/dshgo.js, lib/index.js, package.json, tests/dshgo.mjs, README.md, tests/readme-verify.mjs | // lib/index.js —— 只有装了桥接的主机才进这段 | - |
| CS-dsh-selfnote-lead-20261203-13 | lead | L1 | verified | - | let tries = 0            // 退避：1ms 起、每次加一、封顶 15ms | - |
| CS-dsh-selfnote-lead-20261203-14 | lead | L1 | verified | lib/dshgo.js, lib/index.js, package.json, tests/dshgo.mjs, README.md, tests/readme-verify.mjs | // lib/dshgo.js —— 设置面板读开关、写补丁 | - |
| CS-dsh-selfnote-lead-20261203-15 | lead | L1 | verified | lib/dshgo.js, package.json, tests/dshgo.mjs, README.md, tests/readme-verify.mjs | // lib/dshgo.js —— 删除整块 | - |
| CS-dsh-selfnote-lead-20261203-16 | lead | L1 | verified | lib/dshgo.js, package.json, tests/dshgo.mjs, README.md, tests/readme-verify.mjs | cd <dsh-selfnote 包目录> | - |
| CS-dsh-selfnote-lead-20261204-20 | lead | L1 | verified | lib/client.js, lib/persona-tx.js, lib/index.js, tests/client-state.mjs, tests/startup-recovery.mjs, package.json, README.md, tests/readme-verify.mjs | cd <dsh-selfnote 包目录> | - |
| CS-dsh-selfnote-lead-20261204-22 | lead | L1 | verified | lib/review.js, tests/review.mjs | cd <dsh-selfnote 包目录> | - |
| CS-dsh-selfnote-lead-20261207-23 | lead | L1 | verified | lib/rules.js, lib/rule-match.js, lib/index.js, tools/export_rules.mjs, tools/import_rules.mjs, tests/rules.mjs, tests/rule-match.mjs, tests/rules-io.mjs, tests/rules-integration.mjs, tests/api.mjs, tests/readme-verify.mjs, README.md, package.json | node tests/rules.mjs && node tests/rule-match.mjs && node tests/rules-io.mjs && node tests/rules-integration.mjs && npm test && node tests/api.mjs && node tests/readme-verify.mjs && node tests/privacy.mjs | - |
| CS-dsh-selfnote-lead-20261207-24 | lead | L1 | verified | lib/snapshot.js, tools/daily-sync.mjs, lib/rules-http.js, lib/index.js, lib/client.js, tests/snapshot.mjs, tests/api.mjs, package.json | node tests/snapshot.mjs && node tests/daily-sync.mjs && node tests/rules-http.mjs && npm test && node tests/api.mjs && node tests/readme-verify.mjs && node tests/version.mjs && node tests/privacy.mjs && node tests/client-state.mjs | - |
| CS-dsh-selfnote-lead-20261207-25 | lead | L1 | verified | lib/index.js, lib/rules.js, lib/rules-http.js, tools/daily-sync.mjs, tests/twomode.mjs, tests/rules.mjs, tests/rules-http.mjs, lib/client.js, README.md | npm test                       # 全量，全绿 | - |
| CS-dsh-selfnote-lead-20261209-26 | lead | L1 | verified | lib/warm.js, lib/index.js, lib/rules.js, lib/pending.js, tests/warm.mjs, tests/injection-count.mjs, tests/rules.mjs, tests/pending.mjs | node tests/warm.mjs                 # 13 项 | - |
| CS-dsh-selfnote-lead-20261209-27 | lead | L1 | verified | - | （缺验证命令） | - |
| CS-dsh-selfnote-lead-20261211-28 | lead | L1 | verified | tests/readme-verify.mjs, <笔记库>/dsh-selfnote 插件 · 上下文快照.md | node tests/readme-verify.mjs          # 预期：结果：PASS 58 / FAIL 0（修复前 57/1） | - |
| CS-dsh-selfnote-lead-20261211-29 | lead | L1 | verified | recover() | cd <dsh-selfnote 包目录> | - |
| CS-dsh-selfnote-lead-20261211-30 | lead | L1 | verified | - | cd <dsh-selfnote 包目录> | - |
| CS-dsh-selfnote-lead-20261211-31 | lead | L1 | verified | detectStaleCitations | cd <dsh-selfnote 包目录> | - |
| CS-dsh-selfnote-lead-20261214-32 | lead | L1 | verified | package.json, README.md, tests/version.mjs, tests/notes-fair.mjs | cd <dsh-selfnote 包目录> | - |
| CS-dsh-selfnote-lead-20261214-33 | lead | L1 | verified | lib/memory.js:455, lib/index.js:1448, lib/analyze.js:13 | cd <dsh-selfnote 包目录> | - |
| CS-dsh-selfnote-lead-20261214-34 | lead | L1 | verified | lib/index.js, lib/web-page.js, tests/api.mjs | cd <dsh-selfnote 包目录> | - |
