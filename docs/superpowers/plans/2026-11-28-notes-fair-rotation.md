# 自述段公平轮换 — 实现计划

对应设计稿：`docs/superpowers/specs/2026-11-28-notes-fair-rotation-design.md`
基线：HEAD `6df5619`、版本 0.16.5、行尾 lib/index.js 纯 CRLF（其余纯 LF）

## Global Constraints

- lib/index.js 是 CRLF，改动一律走 byte-level 脚本（`split('\r\n')` / `join('\r\n')`），改完 `node --check`。
- 只动 `lib/index.js`、新增 `tests/notes-fair.mjs`、改 `package.json` test 串。
- 不改 OW 的 notes.md / persona.md / state.json 内容。
- 不 push / 不 tag / 不发版；commit 不写来源痕迹。
- 每个 Task 先红后绿，绿了再进下一个。

## Task 1：packNotesFair + noteId（纯函数层）

1. 写 `tests/notes-fair.mjs`（RED：`packNotesFair` / `noteIdOf` 未导出）
   - 组 1：10 条短稳定自述、limit 只够 3 条 → 冷门组至少进 1 条，且是从没进过里最早的一条
   - 组 2：pin 条目永远在，且不占冷门预留
   - 组 3：lastSeen 全空时，行为与「新的先进」一致
   - 组 4：冷门首选超长装不下 → 跳到下一条
   - 组 5：limit 极小（30 字）→ reserve 退化成 0，不空转
   - 组 6：noteIdOf 有 key 用 key、无 key 用 sha1 前 12 位、正文变则身份变
   - 组 7：temp 保底仍在（temp 条目照样进）
2. 实现：`NOTE_RESERVE_RATIO = 0.25`、`noteIdOf(entry)`、`packNotesFair(entries, limit, ttl, lastSeen)`
   - 分层/过期判定原样复用 packNotes 的口径
   - 稳定条目：pin 组在前；其余按 lastSeen 升序（没进过 = -1 最前），同分保持「新→旧」
   - 冷门名额 = min(floor(stableLimit × 0.25), stableLimit - 1)；装不下跳下一条；剩余预算补满
   - 返回 `{ text, kept, skipped, skippedSources, keptIds, tiers }`
3. 跑 `node tests/notes-fair.mjs` 转绿；`node tests/notes-tier.mjs` 不回归。

## Task 2：接进装配与记账

1. `tests/api.mjs` 加一组端到端：14 条规模下，`injectedNoteIds` 与本次 notes 段 kept 条数一致，且第二次重建（改 notes 文件）能换进一条上次没进的。
2. 实现：
   - `notesSegment(entries, limit, ttl, lastSeen)` 改用 `packNotesFair`；门牌收敛判据从「skipped 条数相同」改成「keptIds 相同」（否则门牌一挤就把轮换选中项顶掉）
   - `assembleInjection` 读一次 `readState().injectedNoteIds` 传给 notesSegment，返回里加 `noteIds`
   - `composeInjection` 把 `built.noteIds` 存进模块级 `lastInjectedNoteIds`
   - `noteInjection` 写 `injectedNoteIds`（空/失败时清空），与 `injectedFactIds` 同一处读改写
3. `package.json` test 串末尾追加 `node tests/notes-fair.mjs`。

## Task 3：全量验证与交付

- `npm test` exit=0、`npm run test:accept` 12/12
- 行尾：lib/index.js CRLF 保真、新文件纯 LF
- 启动一次实例读 `/api/selfnote/state`，确认 notes 段 kept 里出现了 11-20~11-27 的某条老规则（本机实证），并把 before/after 报给 OW
- 单笔 commit，不 push

## Review Focus（复审要点）

1. 轮换不得把 pin 条目挤掉
2. 预算极小时不能变空段
3. 门牌数字与实际 kept 条数必须一致（收敛判据换了以后更要盯）
4. 缓存语义：state.json 不进 injectionKey，轮换只在重建时发生，不得每回合抖
5. 记账失败不得影响注入返回
