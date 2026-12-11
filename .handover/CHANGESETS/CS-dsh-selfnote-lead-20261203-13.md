---
id: CS-dsh-selfnote-lead-20261203-13
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-03T08:45Z
---

# 变更集

## 基本信息
- 关联任务：T15（撤销账本锁的退避修复）。
- 目的：' + BT + '0.16.15' + BT + ' 发版前的全量门禁红了一次——' + BT + 'tests/undo-lock.mjs' + BT + ' 的 worker d 报「撤销账本正被别的进程占着（超过 3 秒）」。不是实现坏了，是**争用策略在 Windows 上会饿死**。
- 根因：' + BT + 'pause(1)' + BT + ' 在 Windows 上实际睡约 15.6ms（系统定时器粒度），四个进程同时醒来、同时抢同一把锁，抢不到的下轮又同时醒来——按 80 次acquisitions 摊下来，某个 worker 会在 3 秒内一次都没抢到。
- 改动文件：
  - ' + BT + 'lib/undo.js' + BT + '：' + BT + 'acquireUndoLock' + BT + ' 的 ' + BT + 'deadlineMs' + BT + ' 3000→**8000**；等待改成**递增退避** ' + BT + 'pause(Math.min(1 + tries, 15))' + BT + '；超时报错文案同步成「超过 8 秒」。
- 关键 diff：
  ```
  let tries = 0            // 退避：1ms 起、每次加一、封顶 15ms
  …
  tries += 1
  pause(Math.min(1 + tries, 15))
  ```
- 验证：
  ```bash
  for i in 1 2 3 4 5; do node tests/undo-lock.mjs || break; done
  # 预期：连跑 5 次全过（改之前 1/2 次会红）；随后 npm test 71 文件全过
  ```
- 实测：连跑 5 次 5/5；随后 ' + BT + 'npm test' + BT + ' 71 个文件全过（含 undo-lock 4 项、dshgo 17 项）。
- 回滚：' + BT + 'git checkout -- lib/undo.js' + BT + '（代价：并发门禁偶发红）。
- 附注：' + BT + 'CS-11' + BT + ' 已 verified，这次是对同一文件的后续修正，故单独记账，不改旧变更集。

## 未知 / 风险
- [ ] 8 秒在更慢的机器上仍可能不够；真有用户报「撤销没生效」时，先看 ' + BT + 'auth.log' + BT + ' 与这条错误文案，再加期限或改成分片写。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核。
- 验证输出：undo-lock 连跑 5 次 5/5；npm test 71 文件全过（含 undo-lock 4 项、dshgo 17 项）。
- execution：已执行 —— 随 v0.16.15 发版（tag v0.16.15→ebff417）。
- commit / push：已执行 —— 随 0.16.15 发版 commit/push。
