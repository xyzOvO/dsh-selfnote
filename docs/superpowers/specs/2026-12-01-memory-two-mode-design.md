# 记忆两档模式（approve / auto）+ 全量前提修复

- 日期：2026-12-01
- 状态：待 OW 批准
- 目标版本：0.16.12 → 0.16.13
- 关联任务：T9（新建）

## 1. 为什么要做

一次针对运行时数据的审计暴露出系统性缺陷，不是单点 bug：

| 层 | 实测 | 结论 |
|---|---|---|
| `~/.dsh/memory/facts.jsonl` | 4 条（3 candidate + 1 retired，其中一条正文只有 `z`） | 曾有 46 条 / 44K，被多次 cleanup/dedupe 清到 4 条 |
| 注入统计 | `injectionCount: 109979`、`injectedFactIds: []`、`heartbeat.json` `facts: 0` | 十万次注入，facts 贡献 0 条 |
| `memory_stage` 写入 | 落 `status:'candidate'`，须人手动采纳 | 3 条全卡候选区 |
| `review/candidates` | 8 条待批 | 同样积压 |
| `memory_dream` scan | 只检 approved 的过期/失效 → 实测 `added:0` | 0 条 approved，工具空转 |
| `memory_write` | `warm.jsonl` 从未创建 | 静默成功，从不产出 |

**共性病灶**：所有「等人工确认」的机制都在积压，因为没有任何东西提醒人去看；所有「输入为空」的工具都静默成功，制造「我在工作」的假象。

## 2. 目标

1. **两档模式**：`approve`（人在环，默认）与 `auto`（AI 自迭代），用户可随时切换。
2. **待确认区统一可见**：三处候选合并成一个视图，注入里带门牌提醒。
3. **自动档可逆**：所有自动改动进 append-only 账本，带 id，可一键撤销。
4. **空转必须报错**：输入为空时返回明确错误，不再静默成功。
5. **检测面校准**：从只盯 facts 扩到 notes / corrections / facts。
6. **补齐会话提取层**：906 会话是唯一富矿，当前无任何回路在读。

## 3. 非目标

- 不改 `self_note` 的写入路径与 tier 语义（session 级记忆保持现状）。
- 不改交接卡指针机制。
- 不物理删除任何记忆（撤销 = 状态回退，不是抹掉）。
- 不做跨机器同步。
- 不引入外部模型 API 调用（所有判断用机械规则 + 现有数据）。

## 4. 硬约束

- `lib/index.js`、`tests/client-state.mjs` 纯 CRLF，必须 byte-level 改 + `node --check`。
- 不写 `verified` / `execution` / 审核段（human-only）。
- 不动 `~/.dsh/selfnote/` 运行时数据（测试用 `DSH_SELFNOTE_DIR` / `DSH_MEMORY_DIR` 临时目录）。
- 版本 `+0.0.1`。
- 现有注入预算八段、会话级过滤、交接卡指针、缓存键 `|sid`/`|hv` 语义不变。

## 5. 设计

### 5.1 模式开关

`config.json` 新增两个键：

```jsonc
{
  "memoryMode": "approve",        // "approve" | "auto"，默认 approve
  "autoEverySessions": 10         // auto 档累计多少新会话触发一轮，默认 10
}
```

- `approve`：候选不自动落盘、不自动注入；一切变更等用户点。
- `auto`：按 `autoEverySessions` 累计触发一轮自动迭代。
- 切换只影响行为，不迁移数据。

### 5.2 approve 档：待确认区

**数据来源（不新建存储，零迁移）**：三个既有来源聚合成一个只读视图。

| 来源 | 文件 | 状态字段 |
|---|---|---|
| 纠错建议 | `~/.dsh/selfnote/dreams.jsonl` | `status: 'pending'` |
| 复盘候选 | `~/.dsh/selfnote/review/candidates/candidates.jsonl` | 未采纳 |
| 事实候选 | `~/.dsh/memory/facts.jsonl` | `status: 'candidate'` |

**统一视图** `pendingItems()` 返回：

```js
{ id, source: 'dream'|'review'|'fact', action, title, text, evidence, createdAt }
```

排序：按 createdAt 降序；同源内按置信度降序。

**入口**：
1. 设置页新增「待确认」卡片：逐条列出，每条带「采纳 / 拒绝 / 稍后」三个按钮；顶部显示总数。
2. 注入门牌：当 `pendingItems().length > 0` 时，在注入正文最前加一行
   `[待确认] N 条候选等你拍板，设置页「待确认」里处理。`
3. `state` 接口暴露 `pendingCount`。

**按钮语义**：
- 采纳 → 走各自通道落盘（dream → `applyDreams`；review → 采纳流程；fact → `setFactStatus(id,'approved')`）
- 拒绝 → 标 rejected，不再出现
- 稍后 → 保持 pending，门牌继续显示

### 5.3 auto 档：自动迭代 + 可逆

**触发**：累计 `autoEverySessions` 个新会话（按 `listSessions()` 的 mtime 与上次运行水位比较）触发一轮。

**一轮做什么**（按顺序，全部机械规则，不调外部模型）：

1. `scan()` 五类检测（检测面已扩，见 5.5）
2. 对新产生的待审条目按规则自动决策（**OW m03386 已放开：目标 0 手动**）：
   | 条件 | 自动动作 |
   |---|---|
   | `action: 'retire'`（过期 + 时效词 + 超 180 天） | 自动 `setFactStatus(id,'retired')` |
   | `action: 'downgrade'`（引用核不回） | 自动降为 `candidate` |
   | `action: 'merge'`（重复） | 自动合并，被并条 retired + supersededBy |
   | `action: 'conflict'`（**过期旧** vs 新记忆，语义对立） | **自动退役旧的，只保留新的**（OW 明确要求） |
   | `action: 'conflict'`（两者都新鲜，语义对立） | 旧条标 `supersededBy` + 降 `candidate`，新条保留；两边正文都留 |
   | `action: 'add'`（新提取）且同义候选复现 ≥ 2 次 | **自动升级 `approved`**（见 5.9） |
   | `action: 'add'` 首次出现 | 落 `candidate`，等第二次复现 |
3. **护栏**（保留，但只防失控不防主动性）：
   - 单轮自动改动上限 20 条（从 10 提到 20，配合 0 手动目标）；超出留到下一轮
   - `approved` 且非本插件产出的条目：**过期/冲突时照旧自动处理**（OW 放开）
   - 每轮结束写一条汇总账本记录
   - 任何自动改动都可按 `runId` 整轮回滚

**账本（借鉴 CREMATOR 的可逆思路）**：

新文件 `~/.dsh/memory/undo.jsonl`，append-only：

```jsonc
{
  "id": "undo-<12hex>",
  "at": "2026-12-01T13:00:00.000Z",
  "runId": "run-<12hex>",        // 同一轮共享
  "action": "retire|downgrade|merge|add",
  "target": { "kind": "fact|note", "id": "..." },
  "before": { "status": "approved", "text": "..." },
  "after":  { "status": "retired", "text": "..." },
  "source": "auto"
}
```

**撤销**：
- 新增工具 `memory_undo`：`{ action: 'list'|'revert', ids?: [], runId?: '' }`
- `revert` 按账本 `before` 回写；已回滚的账本条目标 `reverted: true`，不重复回滚
- 设置页「最近自动改动」卡片：列出最近一轮，带「全部撤销」按钮
- 只支持撤销 auto 档产生的改动；approve 档的手工操作不进账本

### 5.4 共用：空转必须报错

四个工具在输入为空时改为返回明确错误，不再静默成功：

| 工具 | 现状 | 改为 |
|---|---|---|
| `memory_dream` scan | 返 `{added:0}` | 无 approved facts 且无 notes/corrections 可检 → `{ok:false, error:'没有可检测的记忆：facts 0 条 approved、notes 0 条带 key'}` |
| `memory_search` | 静默返回空 | facts 与 notes 都为空 → 明确说「记忆库是空的」 |
| `memory_write` | 静默成功但 `warm.jsonl` 不存在 | 写入后 read-back 校验，失败报错 |
| `memory_stage` | 静默进候选区 | 候选积压 ≥ 5 条时，返回里带 `warning: '已有 N 条候选等你确认'` |

### 5.5 检测面校准

`lib/dream.js` 的 detect 系列从「只吃 facts」扩到三层：

| 检测 | 现有输入 | 扩展到 |
|---|---|---|
| `detectStaleCitations` | facts.citation | + notes 里带 `@session` 的条目 |
| `detectExpired` | facts（approved + 180 天 + 时效词） | + notes（稳定型 + 超过 `tempTtlDays` × 4） |
| `detectDuplicates` | notes 同 key / facts 同正文 | 不变，但 facts 空时不再整体跳过 |
| `detectConflicts` | notes 同 key 对立 | + corrections 里互相对立的纠偏 |
| `detectSessionResidue` | notes 的 `@session` | 不变 |

**关键**：五类检测任何一个没有输入时，`summary` 里明确标该类的 `skipped: 'no-input'`，而不是记 0。

### 5.6 会话提取层（新增）

新文件 `lib/analyze.js`：

```js
export function extractCandidates({ sessionCount = 20, since, io = {} })
```

做三件事，全部机械规则：

1. **用户明确说过的偏好**：从会话记录里找带「以后 / 别再 / 记住 / 一直 / 总是 / 不要」等标记的用户发言，产出 `{ action:'add', kind:'fact', text, citation:{sessionId,index}, confidence }`
2. **反复出现的纠正**：同一条内容被用户纠正 ≥ 2 次（来自 `corrections.jsonl` 的 quote 聚类），产出高置信候选
3. **踩过的坑**：会话里出现「报错 / 失败 / 不能用 / 踩坑」+ 后续「改成 X 才行」的配对，产出规则型候选

产出统一进 `dreams.jsonl`，走与纠错建议相同的审核/自动通道。

**护栏**：
- 单次最多产出 20 条
- 每条必须带 `citation: {sessionId, index}`，无出处直接丢弃
- 产出前过 `redactSecrets`
- 不读 `~/.dsh/selfnote/` 之外的任何路径

### 5.7 UI

设置页新增两张卡片（插在「AI 记忆」区末尾）：

**卡片 A：模式**
```
记忆模式
  ○ 审批（默认）— 提取与注入都由你点确认
  ● 全自动      — AI 自己迭代，改动可撤销
  自动档每 10 个新会话跑一轮  [数字输入]
  [保存]
```

**卡片 B：待确认**
```
待确认（N 条）
  每条：来源标签 + 正文摘要 + 出处
        [采纳] [拒绝] [稍后]
  全部采纳 / 全部拒绝
  最近自动改动（auto 档时显示）：[全部撤销]
```

### 5.9 候选自动升级（OW m03386 第 2 点）

**规则**：同一条候选被反复提取出来（意思差不多或相同）→ 自动升级为正式 AI 记忆（`approved`），不再等人点。

**判定**：
- 去重键 `normalizeForId(text)`（NFKC + CRLF→LF + 空白折叠），与 `contentId` 同源
- 每次提取命中已有 `candidate`：
  - `hitCount += 1`
  - 记 `lastSeen`（ISO 时间）与 `seenSessions`（会话 id 集合，去重）
- **升级条件**（两条同时满足）：
  1. `hitCount >= 2`
  2. `seenSessions.size >= 2`（必须跨至少两个不同会话，防止同一次对话里重复提取自己升自己）
- 命中即自动 `setFactStatus(id, 'approved')`，账本记 `action: 'promote'`

**为什么是 2 不是 3**：你要的是 0 手动；第一次是发现、第二次是复现，两次已足够说明它稳定。再高就会又回到积压。

**升级后**：进入现有 approved 链路——`profile` 聚合、注入、热度排序全部照旧，不需要改任何下游。

**回落**：升级后若后续检测判它过期/矛盾，按 5.3 决策表处理（可退役、可被新记忆取代），全程有账本。

### 5.10 与现有功能的关系（不冲突证明）

| 现有机制 | 影响 |
|---|---|
| `self_note` 写入 / tier / pin | 不动。auto 档不碰 notes（除检测报告） |
| 会话级记忆 `@session` | 不动。过滤规则与缓存键 `|sid` 不变 |
| 交接卡指针 `|hv` | 不动。两者拼接顺序：pointer → 待确认门牌 → notes 段 |
| 注入八段预算 | 新增门牌占 1 行、上限 120 字符，从 overhead 扣，不挤占 notes |
| `profile` / `persona` 段 | 不动 |
| 导出 `buildBundle` | facts 导出沿用现状；账本不进导出 |

## 6. 全量修复清单（R1–R6 映射）

| # | 事项 | 对应章节 | 量级 |
|---|---|---|---|
| R1 | 待审积压可见化 | 5.2 | 小 |
| R2 | 空转改报错 | 5.4 | 小 |
| R3 | facts 复活（清垃圾 + 候选摆出来） | 5.2 + 一次性清理脚本 | 小 |
| R4 | scan 检测面扩展 | 5.5 | 中 |
| R5 | 会话提取层 | 5.6 | 中 |
| R6 | 两档模式 + 账本可逆 | 5.1 / 5.3 | 大 |

## 7. 验证计划

| 级别 | 内容 |
|---|---|
| 单测 | 新增 `tests/pending.mjs`（聚合视图、采纳/拒绝/稍后）、`tests/analyze.mjs`（提取规则、无出处丢弃、脱敏）、`tests/undo.mjs`（账本写、撤销、重复撤销不生效） |
| 集成 | `tests/api.mjs` 新增：approve 档候选不进注入 + 门牌出现；auto 档自动 retire 后账本可撤销回 approved；空转报错 |
| 端到端 | 复制真实数据到临时目录跑一轮 auto，核对：改动数 ≤10、每条有账本、撤销后逐条回到 before |
| 回归 | `npm test`（60 文件 → 63）、`npm run test:accept` 12/12、会话级记忆与交接卡全部用例不回退 |

## 8. 风险与未知

| 风险 | 处置 |
|---|---|
| 自动档把有价值的记忆降级 | 只动 candidate/自产条目；单轮上限 10；账本可撤销 |
| 待确认区聚合后数量爆炸 | 视图分页，每页 20；门牌只显示总数 |
| 会话提取产出噪音 | 必须带 citation；confidence 门槛 0.8 才自动落；单次上限 20 |
| `facts.jsonl` 里那条正文为 `z` 的垃圾 | 一次性清理，写进变更集说明（不物理删，标 `status:'retired'` + `reason:'garbage'`） |
| 切换档位时行为突变 | 切到 auto 时先展示「将自动处理 N 条」确认；切回 approve 不自动做任何事 |

## 9. 留给 builder 的决定

- 待确认视图的分页大小（默认 20）
- 账本文件上限（默认 2000 条，超出按 runId 整批淘汰最旧）
- 自动档触发水位存在 `~/.dsh/memory/auto-state.json`
- `memory_undo` 是否进工具清单（默认进）
