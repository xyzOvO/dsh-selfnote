# 取代指针·设计稿

**状态**：待批准 · 2026-11-26
**目标**：采纳「重复/高度相似」的新记忆时，让旧的那条自动让位——从注入和正式列表消失，但数据留着、能查、能撤销，前端不主动提示。

## 1. 为什么做

现在一条记忆一旦采纳就一直有效，哪怕后来采纳了它的更新版本。旧值仍进注入、仍进画像、仍在「已采纳」列表，越积越多，同一个事实可能有好几条并存，人得手动翻出来逐条退役。

已有的「有效性卡」解决的是「这句是不是作废了」，靠人确认退役；它不解决「新说法顶替旧说法」——后者在采纳新条目时就已经有了明确信号（采集阶段标出的重复关系），不必再让人单独判断一次。这一步要做的是：**把采纳动作顺带升级成一次让位**，不多开卡、不多一次点按。

## 2. 三条红线（不可越过）

1. **不静默丢数据**。旧值只是不再注入、不再进正式列表，数据完整留在 facts 文件里，`memory_search` 能查、设置页「已退役」区能看到、随时能恢复。绝不物理删除。
2. **判断权在人，且只认确定的关系**。只有采集阶段判定为「重复/高度相似」(`mergeSuggestion`) 的才让位；两条「冲突/矛盾」(`conflictWith`) 的保留并存——冲突只说明不一致，不说明新的就对。
3. **不主动提示、不新增界面**。旧值让位后不弹窗、不加红点、不标「已被取代」；复用现有「已退役」折叠区，用户不展开就看不到，除非自己要查。

## 3. 触发范围

- **触发**：采纳一条候选时（`candidate → approved`），若该条带 `mergeSuggestion` 指向一个仍然存在、且状态为 `approved` 的旧事实 → 让旧事实让位。
- **不触发**：
  - 冲突类（`conflictWith`，无 `mergeSuggestion`）→ 并存，不动旧值。
  - 目标已是 `retired` / `candidate` / 不存在 → 跳过，不重复写留痕。
  - 从 `retired` 恢复为 `approved`（undo）→ 不触发让位，避免恢复一条又连带顶掉别的。
  - 环境备忘（`channel === 'env'`）按现有规则走，不参与画像让位逻辑。

## 4. 让位机制

在 [lib/memory.js](lib/memory.js) 的 `setFactStatus` 里，利用现有的同一次 `mutateFacts` 原子事务完成，不留中间态：

- 记录本次变更前状态 `from = fact.status`。
- `wanted === 'approved' && from === 'candidate'` 时，读新条目的 `mergeSuggestion`：
  - 找到目标事实且 `status === 'approved'` → 把目标改为 `retired`，写 `retiredAt`，并在目标上写 `supersededBy = 新条目 id`；目标 history 追加 `{ at, from: 'approved', to: 'retired', via: 'superseded', supersededBy: 新条目 id }`。
  - 新条目 history 追加 `{ at, from: null, to: null, via: 'supersede-adopted', superseded: 目标 id }`，双向可追溯。
- 从 `retired` 改回 `approved` 时（现有逻辑已 `delete retiredAt`），同时 `delete supersededBy`，让恢复干净、不留下「已恢复但仍标被取代」的矛盾。

不新增事实状态：`retired` 已能表达「不再生效但保留」，加一个 `supersededBy` 字段承载"被谁顶替"的语义即可，schema 无需迁移（旧事实没这个字段就当没有）。

## 5. 让位后的效果（自动，无需改多处）

因为注入、画像、正式列表都按 `status === 'approved'` 过滤，旧值一变 `retired` 就自动从这三处消失：

- 注入：`factsForInjection` 的池只取 `listFacts('approved')`（[lib/index.js:2403](lib/index.js#L2403)）。
- 画像：`buildProfile` 只读 `status === 'approved'`（[lib/profile.js:34](lib/profile.js#L34)）。
- 设置页「已采纳」列表：`stateOfInner` 里 `approved` 只取 `status === 'approved'`（[lib/index.js:2359](lib/index.js#L2359)）。

缓存：让位靠改 facts 文件状态生效，`injectionKey` 已包含 facts 文件的 mtime/size，文件一变缓存自然失效，不额外加版本串。

## 6. 「能查、能撤销」怎么落地

- **查询**：[lib/memory.js:1249](lib/memory.js#L1249) 的 `searchFacts` 现在只查 `approved`，但 `memory_search` 的工具说明写着「含退役的」——名实不符。把过滤放宽到 `approved` 之外也包含 `retired`（candidate 仍排除），这样被顶替的值确实查得到，兑现"数据留着能查"的承诺。
- **撤销**：设置页「已退役」区本来就有「恢复」按钮（[lib/client.js:2342](lib/client.js#L2342)，走 `setFact(id, 'approved')`），恢复时按第 4 节清掉 `supersededBy` 即可。不新增按钮。
- **前端不提示**：`sn-fact` 卡不显示「已被取代」字样，不新增徽标；`supersededBy` 只是数据层字段，`stateOfInner` 若下发也仅在「已退役」条目里带，不在正常列表渲染。

## 7. 明确不做

- 不做自动让位（采集阶段发现重复就顶替）——判断权必须留在人点采纳那一刻。
- 冲突并存，不做任何形式的自动让位或降权。
- 不物理删除任何事实。
- 不新增卡、不新增页签、不新增提示。

## 8. 验证（TDD，先红后绿）

- 纯函数/单元（`tests/memory.mjs` 一类）：
  - 采纳带 `mergeSuggestion` 的候选 → 旧值 `retired`、带 `supersededBy`、双向 history 齐。
  - 采纳带 `conflictWith` 的候选 → 旧值 `approved` 不变。
  - 目标已 retired / 不存在 → 不报错、不重复写留痕。
  - 从 retired 恢复 → `supersededBy` 与 `retiredAt` 都清掉。
- 集成（`tests/api.mjs`）：
  - 造候选带 merge 指向旧值 → POST 采纳 → `/state` 的 `approved` 不含旧值、`retired` 含旧值且带 `supersededBy`。
  - `memory_search` 能查到被顶替的值（searchFacts 放宽生效）。
  - 恢复旧值后重新出现在 `approved`。
- 全量：`npm test` 与 `test:accept` 全绿；行尾保真（`lib/index.js` 纯 CRLF，其余相关文件按现状）。

## 9. 交付边界

本地实现与验证，作为下笔本地提交；不推送、不打 tag、不发版，版本保持当前。设计稿与提交信息不写任何来源指向性内容。
