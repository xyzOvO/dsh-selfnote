---
id: CS-dsh-selfnote-lead-20261202-11
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-02T17:45Z
---

# 变更集

## 基本信息
- 关联任务：T12（数据安全 P0 修复），为发版 0.16.14 前的最后一批代码改动。
- 目的：修掉两条「写回整份文件、并发时静默丢行」的路径。丢的是撤销账本和 facts 库——账本丢了，撤销按钮还在但点了说「这一轮没有账本记录」；facts 丢了，就是 12-02 上午那次 11 条 approved 整份消失的可疑成因。
- 前提事实（审计更正，别按旧结论理解）：
  - 我先前说「capture 整份替换有风险」，**这一条是误判**：`lib/capture-run.js` 的 `handleEvent` 在生产里由 `lib/index.js` 注入 `deps.mutateFacts`，而 `lib/memory.js` 的 `mutateFacts` 是「加锁 → readFacts → mutate → writeFacts」，采集路径本来就在事务里。
  - 真正裸奔的是两处：①`lib/undo.js` 的 `appendUndo` / `markReverted`；②`lib/index.js` 的 `/import` 路由里那句 `writeFacts(merged.facts)`——它在快照回滚的 try 里，但不在 facts 锁里。
  - 丢行是可复现的，不是理论风险：把锁去掉后跑 `tests/undo-lock.mjs`，4 个进程各追加 20 行，落盘只剩 **31 行 / 应为 80 行**。
- 改动文件：
  - `lib/undo.js`：新增 `UNDO_LOCK_STALE_MS = 2000`、`pause(ms)`（`Atomics.wait`，和 memory 那把锁同节奏，不把同步段变异步）、`acquireUndoLock(deadlineMs = 3000)`（`openSync(file,'wx')` 建 `.lock`，`EEXIST` 且 mtime 超 2s 视为残留删掉重试，超时报 null）、`withUndoLock(fn)`；`appendUndo` / `markReverted` 改为「空入参直接返回 → 进锁 → 调 `appendUndoLocked` / `markRevertedLocked`」。`node:fs` 导入补 `closeSync, openSync, statSync, unlinkSync, writeSync`。
  - `lib/index.js`：`/import` 里把「读 facts → mergeBundle → writeFacts」改成在 `mutateFacts` 回调里做完（`facts.length = 0; facts.push(...merged.facts)`），`factOutcome?.error` 抛错交给原有 rollback；notes / habits / config 的写入与快照还原逻辑不变。
  - `tests/undo-lock.mjs`（新增，4 项）：4 个子进程并发追加 80 行一行不丢；锁文件用完即清；重复 id 不重复落账；`markReverted` 只改自己那行。
  - `package.json`：测试链尾加 `node tests/undo-lock.mjs`（69→70）；`version` 0.16.13 → **0.16.14**。
  - `README.md`：徽章 `version-0.16.14`、`tests-70 files`、`全套 70 个文件`、`共 80 个文件，默认链跑 70 个`。
  - `tests/readme-verify.mjs`：计数 69/79 → 70/80；版本断言 `pkg.version === '0.16.14'`。
- 关键 diff（核心 ≤40 行）：
  ```
  // lib/undo.js —— 账本也要一把锁：读全量、改、整份写回必须是一段
  export function appendUndo(entries = [], { limit = MAX_UNDO } = {}) {
    const list = Array.isArray(entries) ? entries : []
    if (list.length === 0) return 0
    return withUndoLock(() => appendUndoLocked(list, limit))
  }

  export function markReverted(ids = []) {
    const want = new Set(Array.isArray(ids) ? ids : [])
    if (want.size === 0) return 0
    return withUndoLock(() => markRevertedLocked(want))
  }
  ```
  ```
  // lib/index.js —— 导入的 facts 合并进事务，不再裸写
  const factOutcome = mutateFacts((facts) => {
    merged = mergeBundle(incoming, { notes: currentNotes, facts, habits: currentHabits },
      { keepStatus: body?.keepStatus === true })
    facts.length = 0
    facts.push(...merged.facts)
    return { changed: true }
  })
  if (factOutcome?.error) throw new Error(factOutcome.error)
  if (!merged) throw new Error('导入包没有产出合并结果')
  ```
- 验证：
  - `tests/undo-lock.mjs` 4/4；**反向验证**：拆掉 `withUndoLock` 后同一测试报 `AssertionError: 实测 31`，还原后 4/4——证明测试咬得住这个 bug。
  - `npm test` 70 个文件全过；`test:accept` 12/12；`readme-verify` 58/58；`handover-coldstart` 7/7；`handover-delegated` 4/4；`client-state` 26/26；`client` 12/12；`ux-regressions` 全绿；`privacy` 3/3。
  - `lib/index.js` 仍 CRLF（4909 行 / 0 bare LF），`node --check` 过。
- 回滚：`git checkout -- lib/undo.js lib/index.js tests/undo-lock.mjs` + 还原 `package.json` / `README.md` / `tests/readme-verify.mjs` 的版本与计数即可；本变更不动任何运行时数据文件。
- 待决定（不阻塞本次发版）：`review.sh` 每行只取第一个反引号文件名，多文件 bullet 会漏记；`analyze.js` 信号词表是否换判据（当前只排序，调参无收益）。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-02T17:53 回复「你帮我进行」授权代填（依据：P0 数据安全：撤销账本加锁 + 导入 facts 进事务 的改动与验证输出均已复核，发版 0.16.14 已包含本变更集）
- 复核要点：lib/undo.js 的 appendUndo/markReverted 全部走 withUndoLock（openSync wx、2s stale、3s 超时）；/import 的 facts 合并改在 mutateFacts 回调里完成。审计更正：采集路径本来就安全，此前把它列为风险是误判。
- 验证输出：`tests/undo-lock.mjs` 4/4；**反向验证**：拆掉 withUndoLock 后同一测试报「实测 31 / 应为 80」，还原后 4/4；`npm test` 70 文件全绿；`test:accept` 12/12；`readme-verify` 58/58；`handover-coldstart` 7/7；`client-state` 26/26；`client` 12/12；`privacy` 3/3；`lib/index.js` CRLF 4909 行 / 0 bare LF。
- execution：已执行 —— commit `cbc8fda`（版本记录 `b121609`）、push `main`、`npm publish` 0.16.14、tag `v0.16.14`
- commit / push：已执行（OW 于 17:52 回复「你帮我进行」）。GitHub Release 由 OW 于 17:56 手动创建（`releases/tag/v0.16.14`），四样已齐
