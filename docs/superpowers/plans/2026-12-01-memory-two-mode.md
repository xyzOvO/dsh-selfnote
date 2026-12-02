# 记忆两档模式实现计划

## Header

- 计划：docs/superpowers/plans/2026-12-01-memory-two-mode.md
- 规格：docs/superpowers/specs/2026-12-01-memory-two-mode-design.md（OW 已批准，含 m03386 两点修订）
- 分支：`feature/memory-two-mode`（从 main b765eda / 0.16.12 开）
- 目标版本：0.16.13

## Goal

把「所有等人工确认的机制都在积压」这个死结解开：给出 approve / auto 两档模式，统一待确认视图，自动档全自动迭代但全程可撤销，同时修掉六个前提缺陷。

## Architecture

```
                    config.memoryMode
                    ├─ approve：候选 → pending 视图 → 用户点 → 各自通道落盘
                    └─ auto：auto.run() → scan → 决策表 → apply → undo 账本
                                                              ↓
                                                        memory_undo 可回滚

新增 lib/：
  undo.js      账本读写 + 回滚
  pending.js   三源聚合视图 + accept/reject/defer 分发
  auto.js      水位、触发、决策表执行
  analyze.js   会话提取（三规则）

改动：
  dream.js     检测面扩展 + 空转报错 + summary.skipped
  memory.js    hitCount/seenSessions + 自动升级 + 空转报错
  index.js     模式开关、pending 门牌、memory_undo 工具、state.pendingCount
  client.js    模式卡片 + 待确认卡片
```

## Tech Stack

Node ESM、node:test 风格自写断言、`node:assert/strict`、append-only JSONL、atomic 写（`lib/atomic.js`）。

## Global Constraints

- `lib/index.js`、`tests/client-state.mjs` 纯 CRLF → byte-level 改 + `node --check`；新文件纯 LF。
- 不写 `verified` / `execution` / 审核段。
- 测试一律 `DSH_SELFNOTE_DIR` / `DSH_MEMORY_DIR` 指向临时目录。
- 版本 +0.0.1；test 链 60 → 63（+undo/pending/analyze）。
- 会话级记忆 `@session`、缓存键 `|sid`/`|hv`、交接卡指针、八段预算语义不变。
- 每个 Task 先 RED 再 GREEN，逐 Task commit。

## Review Focus

1. 自动档不能把 `hitCount` 与 `seenSessions` 判错（同会话重复提取不得升级）。
2. 回滚必须字节级回到 `before`，且重复回滚不叠加。
3. pending 聚合不能漏掉任何一源，也不能把 rejected 再列出来。
4. 空转报错不能误伤「确实无事可做」的正常情况（区分「没输入」与「有输入但无问题」）。
5. 门牌不能挤占 notes 预算，也不能在无候选时出现。

---

## Task 1：账本存储层

**Files**
- 新增 `lib/undo.js`
- 新增 `tests/undo.mjs`

**Interfaces**
```js
export const UNDO_PATH = () => join(memoryRoot(), 'undo.jsonl')
export function undoId(entry)              // sha1(...).slice(0,12)
export function appendUndo(entries)        // 批量，去重，上限 2000
export function readUndo({ runId, limit }) // 过滤 + 分页
export function revertPlan(runId)          // 返回要回滚的 before 快照
export function markReverted(ids)          // 标 reverted:true
```

**Steps**
1. `tests/undo.mjs`：写 5 条断言（append 去重 / 超 2000 按 runId 整批淘汰 / readUndo 按 runId 过滤 / revertPlan 返回 before / markReverted 后不再出现在 revertPlan）
2. `node tests/undo.mjs` → 预期 `ERR_MODULE_NOT_FOUND`（RED）
3. 实现 `lib/undo.js`
4. `node tests/undo.mjs` → 5 项通过；`node --check lib/undo.js`
5. commit `feat(undo): add append-only change ledger`

---

## Task 2：待确认聚合视图

**Files**
- 新增 `lib/pending.js`
- 新增 `tests/pending.mjs`

**Interfaces**
```js
export function pendingItems({ io, limit, offset })  // 三源聚合
export function acceptItem(item, { io })             // 分发到各自通道
export function rejectItem(item, { io })
export function deferItem(item)                      // no-op，保持 pending
```

**Steps**
1. `tests/pending.mjs`：6 条断言（三源都进视图 / rejected 不出现 / 排序按 createdAt 降序 / accept 调对应写函数 / reject 标状态 / 空输入返回空数组不报错）
2. RED
3. 实现
4. GREEN + `node --check`
5. commit `feat(pending): unify three candidate sources into one view`

---

## Task 3：空转改报错

**Files**
- 改 `lib/dream.js`（scan）、`lib/memory.js`（searchFacts 空时）、`lib/index.js`（memory_write read-back）
- 改 `tests/dream.mjs`、`tests/api.mjs`

**Steps**
1. 加 RED：scan 在全空时返回 `{ok:false,error:/没有可检测/}`；有输入但无问题时仍 `ok:true, added:0`
2. 实现（关键：区分「没输入」与「有输入无问题」）
3. GREEN
4. commit `fix: report empty input instead of silently succeeding`

---

## Task 4：检测面扩展

**Files**
- 改 `lib/dream.js`
- 改 `tests/dream.mjs`

**Steps**
1. RED：notes 带 `@session` 计入 stale；notes 稳定型超期计入 expired；corrections 对立计入 conflict；summary 每类带 `skipped:'no-input'`
2. 实现
3. GREEN + 回归 `npm test`
4. commit `feat(dream): extend detection to notes and corrections`

---

## Task 5：候选自动升级

**Files**
- 改 `lib/memory.js`（stageFact 命中累加）
- 改 `tests/notes-tier.mjs` 或新增断言到 `tests/dream.mjs`

**Steps**
1. RED：同键二次 stage（跨两会话）→ status 自动 approved；同会话二次 → 仍 candidate
2. 实现 `hitCount`/`seenSessions`/`lastSeen` + 升级判定
3. GREEN
4. commit `feat(memory): auto-promote candidates seen across two sessions`

---

## Task 6：auto 档调度

**Files**
- 新增 `lib/auto.js`
- 新增 `tests/auto.mjs`

**Interfaces**
```js
export function autoStatePath()
export function shouldRun({ everySessions, now })
export function runAuto({ io, limit })   // 决策表 + 账本
```

**Steps**
1. RED：水位未到不跑 / 到点跑一轮 / 决策表逐条正确 / 单轮上限 20 / 每轮写账本 / 回滚后状态复原
2. 实现
3. GREEN
4. commit `feat(auto): scheduled self-iteration with rollback`

---

## Task 7：注册 memory_undo + pending 门牌

**Files**
- 改 `lib/index.js`（CRLF byte-level）
- 改 `tests/api.mjs`

**Steps**
1. RED：工具清单含 memory_undo；pending>0 时注入最前含 `[待确认]`；pending=0 时不含
2. byte-level 实现
3. GREEN + `node --check` + CRLF 计数
4. commit `feat(tool): expose memory_undo and pending banner`

---

## Task 8：会话提取层

**Files**
- 新增 `lib/analyze.js`
- 新增 `tests/analyze.mjs`

**Steps**
1. RED：三条规则各出候选 / 无 citation 丢弃 / 超 20 条截断 / secrets 脱敏
2. 实现
3. GREEN
4. commit `feat(analyze): mine candidates from session records`

---

## Task 9：UI 两张卡片

**Files**
- 改 `lib/client.js`、`tests/ux-regressions.mjs`

**Steps**
1. RED：设置页含模式单选 + 待确认卡片 + 撤销按钮
2. 实现
3. GREEN
4. commit `feat(ui): memory mode switch and pending queue card`

---

## Task 10：版本 + 全量验证 + 数据清理

**Files**
- `package.json`、`README.md`、`.handover/*`

**Steps**
1. 版本 0.16.13；test 链 63；README 徽章
2. 一次性清理：facts 里正文为 `z` 的条目标 retired + reason（脚本，不物理删）
3. 全量：`npm test`、`test:accept`、各单测、`node --check`
4. 真实数据端到端（临时目录跑一轮 auto，核对 ≤20 改动 + 账本 + 撤销复原）
5. 交接卡 CS-08（本地，不 push）
6. commit + 等 OW 授权发布

---

## Final Review

- fresh 子代理全分支审（重点：Review Focus 5 条）
- 真实数据端到端必须实跑，不接受"代码看起来对"
- 发布需 OW 明确授权
