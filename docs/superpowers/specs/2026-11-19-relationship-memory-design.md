# 关系记忆：三级结构（Topic / Episode / Memory-Decision）设计

> 状态：待审 · 2026-11-19 · 对应版本 0.14.6 之后的下一阶段

## 一、意图与为什么

现在 selfnote 记得住「结论」，但记不住「我们之间发生过什么」。用户想要的是：

- 记得之前聊过什么（不是靠关键词碰运气，而是有话题键）
- 知道我现在在做什么（最近活跃的事浮出来）
- 理解这句话真正想表达什么（有情境与依据，不是空猜）
- 有自己的观点、能开玩笑、能认真讨论、敢指出问题
- 相处越久，交流越自然

一句话：**从「存条目」到「有经历」**。这是 `docs/优化方向-20261103.md` 里 P4「没有时间轴的记忆只能叫清单，不能叫成长」这条的正式落地。

## 二、目标 / 非目标 / 反目标

### 目标

1. 建立三级记忆结构：Topic（大主题）、Episode（具体议题）、Memory/Decision（原子记忆与决策）。
2. 全局注入只放 Topic 的简短摘要；Episode 和 Decision 按需检索。
3. 自动从对话抽取，靠「实用量 + 读取量」排序决定谁进全局注入。
4. 让「记得聊过什么 / 知道在做什么 / 敢指出问题」这三件事有素材可依。

### 非目标（不做）

| 不做 | 为什么 |
|---|---|
| 图记忆 / 语义边 | mnemon 已有记忆空间，重复造就是双重记账（沿用既有结论） |
| 自动采纳 / 自动冲突裁决 | 硬约束，永不做 |
| 摘要替代 DSH 压缩 | 那是宿主换气层，碰了打架 |
| 主动推送 / 定时消息 | 插件只能被动注入 |
| 让模型「敢于反驳」写成规则注入 | 会长成抬杠机器；反驳只能来自「教训 + 规模」两条能摆出来的依据 |

### 反目标（建成这些就算失败，即使技术上跑通了）

1. 为了省预算，把不同讨论、不同决策错误地合并成一个 Topic（用户明确：宁可少记几个，也不要错合并）。
2. 抽取器替用户做长期采信决定（`approved` 仍必须人工）。
3. 抽取结果**绕过用量审核**直接进全局注入，让误判（上次 28 条里真属本人只有 5 条）污染每回合上下文。

## 三、硬约束

- 零第三方依赖。
- 被动注入，不主动说话，不建定时任务。
- 不自动写自述、不改 `AGENTS.md`、不写正式 skill。
- 不把 facts 改成 `approved`——自动采集到 `candidate` 为止，人工闸保留。
- 抽取的「智能」来自宿主模型（调工具）；插件只做确定性的读、核出处、判重、落盘、排序。
- 改 `lib/*.js` 后必须重启 DSH 才生效。

## 四、三级结构定义

```
Topic ──1:N── Episode ──1:N── Memory / Decision
```

### 4.1 Topic（大主题）

建立长期认知和全局索引。是一级结构层级（父子，不是多对多标签）。

- **字段草案**：`id` / `title` / `summary`（一句话长期认知摘要，进全局注入）/ `lastTouched` / `useCount`（进注入、被引用次数）/ `readCount`（被检索命中次数）/ `created` / `updated`。
- **语义**：`dsh-selfnote`、`申论`、`知识库` 这种「领域/长期关注块」。
- **进全局注入**：排序 = 「最近活跃（`lastTouched`）优先 + 用量（`useCount + readCount`）当长期稳定器」。新话题 `lastTouched` 最近，自然浮进注入；老话题靠用量留下。取前 3–5 个，每个一行「主题名：一句话现状」。
- **归并纪律**：宁拆勿并。不确定是不是同一个 Topic 就新开，绝不硬并。

### 4.2 Episode（具体议题）

保留一次持续议题的上下文。挂在 Topic 下，是「一件正在进行或已了结的事」。

- **字段草案**：`id` / `topicId`（挂哪个 Topic，父子唯一）/ `title` / `status`（`open` / `closed` / `archived`）/ `summary`（一句话现状：进行到哪了）/ `lastTouched` / `nodes`（指向 Memory/Decision 的 factId 列表）/ `created` / `updated`。
- **语义**：`出处核回修复`、`doctor 六组自检`、`知识库架构那次决策` 这种「有始有终或有推进的一件事」。
- **不进全局注入**，按需检索召回（被问「还记得吗」时）。
- **与 warm 的分工**：warm（温层）是「通用带指针摘要，跨主题」，Episode 是「有 Topic 归属的议题时间线」。两者不合并：warm 继续做知识点摘要，Episode 做议题容器。
- **一致性**：`episodeId`（fact → episode）是权威，`nodes`（episode → factId）是可重建的索引缓存。漂移时以 `episodeId` 为准，doctor 对账重建，不靠两处都写对。

### 4.3 Memory / Decision（原子记忆与决策）

保留证据、状态和版本。**复用现有 `facts.jsonl`**，加外键字段，不新开文件。

- **新增字段**：`episodeId`（可选）、`topicId`（可选）——**二者互斥，不同时设置**：一条 Decision 要么挂在某 Episode 下（只设 `episodeId`，Topic 由 Episode 推导），要么直接挂某 Topic（只设 `topicId`）。`version`（从 1 起，每次人工采纳 +1；现有 `occurrences` 计数保留，表达「被反复确认」）。
- **已有字段复用**：`text` / `kind` / `channel` / `tags` / `citation`（sessionId + index + date，seq 核回已修好）/ `status`（candidate/approved/retired）/ `evidence`（追加不删）/ `usage` / `importance` / `hitCount`。
- **语义**：一次决策、一条教训、一次做完、一次翻车——都是「带出处、带状态、可更新」的原子节点。
- **版本语义**：证据只追加不删，`status` 走 candidate→approved→retired，`updated` 记录最近一次变更，不引入完整历史快照（除非将来需要回滚审计）。

## 五、数据落地

| 层 | 文件 | 动作 |
|---|---|---|
| Topic | 新建 `topic.jsonl`（`~/.dsh/selfnote/` 下） | 新增 |
| Episode | 新建 `episode.jsonl` | 新增 |
| Memory/Decision | 复用 `facts.jsonl` | 加 `episodeId` / `topicId` / `version` 字段 |

- 存量 facts（41 条，9 条带 citation）不动：新字段缺省即「未挂靠」，渐进迁移——下次人工采纳某条时顺手补外键，不做一次性大迁移。
- **跨文件写序**：先写 facts（原子事实源）→ 再写 Episode → 再写 Topic（父）。每步 `writeAtomic` 单文件原子；跨文件半写靠 doctor 新增「关系对账」项检测并重建派生索引（`nodes`），Topic/Episode 的 title/summary 是模型抽的独立数据、不可从 facts 重建，所以对账只修指针不造内容。

## 六、方案取舍（Approaches）

| 方案 | 做法 | 取舍 |
|---|---|---|
| A 全新建三层 | topic + episode + memory 三份新文件，facts/warm 不动 | 干净、不动现有测试；但 Decision 与 facts 都是「原子结论」，双重记账，正是「明确不做」要避免的 |
| **B（推荐）Topic/Episode 新建，Decision 复用 facts** | topic.jsonl + episode.jsonl 新建，facts 加三个字段当 Memory/Decision | 不双记账，复用 `compareCandidate` / `evidence` / `status` / `occurrences` / `usage` 全套；改动集中在 facts 字段 + 两个新模块 |
| C 只加 Topic 摘要，Episode 用 warm 顶替 | 不建 Episode，Topic 直接挂 facts/warm | 最小；但 Episode 的「议题容器 + 状态(open/closed) + 时间线」语义没地方放，warm 是摘要不是议题，会混 |

**选 B**：它是「长期主键迁移」思路的延续——把新结构尽量挂在已经验证过的 facts 机制上，只新建「结构层级」这个真正缺的东西。

## 七、已定的决策（你拍板的，照写）

1. 三级结构：Topic → Episode → Memory/Decision。
2. 全局注入只放 Topic 简短摘要；Episode 和 Decision 按需检索。
3. 宁可全局少记几个话题，也不为了省预算错误合并不同讨论和决策。
4. 自动从对话抽取；「实用量 + 读取量」当排序信号，不当采信决定。
5. 父子两级，Topic 主主题唯一；跨主题用附加标签兜底，层级只认一个父。

## 八、我的 call（你没定、我替你定的，审的时候可推翻）

1. **新增 `topic` 注入段**：在 `BUDGET` 里再加一个 `topic` 段，预算 **160 字**，放 3–4 个话题，每个一行「主题名：一句话现状」。总注入上限相应 +160（1080 → 1240）。
2. **抽取接线 = 冷路径**（复盘 / continuation 回合，模型调 `selfnote_extract`）。理由：语义归并需要 LLM，而热路径（`assembleInjection` 那套同步代码）没有 LLM，且 `mutateFacts` 约束「不能有 await」。每回合热路径只做确定性落盘（现有 `handleEvent` 已经在把候选事实 + 纠偏证据同步落盘，这是抽取的「原料」），语义归并攒到复盘回合批量做。`selfnote_extract` 设计成幂等批量抽取：传「最近 N 轮对话文本」，工具做确定性落盘/判重，模型做归并判断。
3. **抽取入口**：新增工具 `selfnote_extract`（照 `self_note` / `selfnote_review` 的注册模式），动作 `propose`（模型交归纳 → 工具判重落盘）、`list`、`boost`（模型显式抬/降某个 Topic 的排序权重）。**计数不靠工具**：`useCount` 在 `assembleInjection` 里对进注入的 Topic 递增（镜像现有 `touchFacts`），`readCount` 在 `memory_recall` / `memory_search` 命中 Topic 时递增（镜像现有 `seenFacts`）。`boost` 只是额外的人为加权，不是记账入口。
4. **版本**：不引入完整历史快照，`version` 数字 + `evidence` 追加 + `updated` 已够表达「版本」基本语义。
5. **判定与门槛复用**：Decision 的采纳门槛沿用 `lib/review.js` 的 `rejectReasonFor`（behavior/permission 需 ≥3 同类 ≥2 会话 + 边界）。Topic/Episode 的建立门槛更低（只需去重）。**Topic 进全局注入的闸是「用量闸」不是「人工真伪闸」**：Topic 不是真伪判断，抽出来后 `useCount=0` 排不进注入，被真实用/读过后靠 `lastTouched + 用量` 浮上来；同时提供人工 `rename` / `merge` / `archive` 入口（不强制审核）。

## 九、已定（2026-11-19 你拍板补充）

1. **Topic 闸**：用量闸，无人工作真伪闸；人工 rename/archive 兜底。
2. **Topic 段预算**：160 字 / 3–4 个话题。

## 十、验收样例（你给的四段，建成后拿它们过）

| 用户说 | 插件要保证注入/检索里有什么 |
|---|---|
| 「之前我们讨论的知识库架构，你还记得吗」 | Topic `知识库` 可检索，Episode `知识库架构那次决策` 带 summary + 节点 |
| 「今天终于把这个项目做完了」「折腾了不少轮」 | 该 Episode 的 `nodes` 里有多次 Decision，能摆出「轮数/跨度」 |
| 「这个架构是不是有问题」 | 该 Topic/Episode 下有一条「维护负担/坑」类 Decision 可召回 |
| 「我打算再给插件增加十几个功能」 | 有一条「堆功能踩过坑」的教训 Decision 可召回，模型敢拦且有依据 |

> 说明：插件只能保证「素材到位」，最终那句话是模型说的，测试断言到素材层为止；四段最终体验由用户人工过一遍。
