# 防马太效应：通用规则归位 + 结论段冷门兜底 — 设计稿

- 状态：已批准（m06586「批准，按这版写计划」）· 2026-11-27
- 日期：2026-11-27
- 仓库：`<repo>`

## 1. 意图与为什么

每回合注入的「结论」段只有 90 字（`BUDGET.facts`）。现在 `factsForInjection`（`lib/index.js:2410-2418`）按热度排序，而热度公式（`lib/memory.js:1015-1025`）把「命中数」作为主因子——**一条事实进了注入才会被 touch、命中数 +1**（`lib/index.js:1362` → `lib/memory.js:1048`），没进注入的命中数停在低位、随时间衰减。结果是马太效应：通用规则长期霸占前排，新规则/低频规则永远翻不了身。

实测触发：`对外文本只写通用做法…` 49 字，排热度第 4，前三条占 89 字，`89+49>90` 被挤掉，显示「预算不足」。

目标：**防止这类问题在后续持续发生**，不动配额、不让 DSH 崩、不改变现有正常功能。

## 2. 目标 / 非目标 / 反目标

- 目标：
  - G1 通用行为规则（长期要求）进「关于他」画像层常驻，不再和具体事实抢 90 字。
  - G2 结论段引入冷门预留，最久没进注入的事实能周期性露脸，打破自增强闭环。
  - G3 只对新采集的事实自动打标签；**存量事实一个不改**（红线：归属变化=影响正常使用）。
- 非目标：
  - 不改 `BUDGET`、不改 `profileMaxChars` 上限、不改命中数公式、不改 `hitCount` 语义。
  - 不改环境段 `packEnv`/`packEnvFair` 本体（那里测试锁死）。
  - 不新增界面、不改设置页文案、不改 skipReason 枚举。
- 反目标（这样做就是失败）：
  - 注入装配抛错导致整段注入变空（虽然 try/catch 保对话不崩，但等于记忆失效）。
  - `facts.kept` 从「带 id 的对象数组」变成纯文本数组 → 归属统计/`factIds`/有效性卡/touchFacts 静默烂数据。
  - 给存量 6 条补标签、回写 approved 的 tags → 画像 sources 与 facts 归属突变。
  - 用户升级后同一天命中旧 injectionKey 缓存，看不到新机制生效。

## 3. 约束与已核实事实

- 注入热路径有故障隔离：`buildInjection`（`lib/index.js:2001-2020`）整段 try/catch，装配异常被吞、当「没有记忆」处理；不会让 DSH 崩，但会让注入为空，必须避免。
- 画像层（`lib/profile.js`）：`DEFAULT_MAX_CHARS=80`、单条 `pieceMax=60`（:13-14）；只取 `tags[0]` 作分组 key（:40-41）；每组只取最新一条（:53）；超过 60 字的整条跳过（:56）；超过 80 字的组跳过（:59）；`channel==='env'` 排除（:33-35）；`sources` = 进画像的 fact id（:70）。
- `factsForInjection` 把 `profile.sources` 当「已吸收」从结论段扣除（:2411-2414）。
- 环境段已有现成反马太算法：`ENV_RESERVE_RATIO=0.25`（:464）、`lastHitOf`（:466-472，垃圾值→0，不用 -Infinity 避免比较器 NaN）、`packEnvFair`（:484-520，热 3/4 + 冷 1/4 + 队首保底 + 冷门余量还给热的）。`lastHitOf` 可直接复用。
- 结论段 `packFacts`（:829-845）返回 `{text, kept(对象数组带 id/text), skipped, used}`；`factsSegment`（:848-863）三轮门牌收敛，pointer `另有 N 条结论（memory_recall 查）`。
- 采集侧：新 fact 在 `capture-run.js:73-88` 生成，`tags: []`、`triggers: triggersOf(text)`；`triggersOf`（`capture.js:64-71`）只产 standing/prohibit/prefer/correct 四类，空数组=不采；`candidatesOf`（:80-92）还要求 SCOPE_CUE（`capture.js:39-48`，含「回答/格式/排版/中文/结论」等）。
- `stageFact`（`lib/memory.js:824`）已有 tags sanitize：`Array.isArray → map(String).filter(Boolean).slice(0,6)`。
- 真实存量：`facts.jsonl` 6 条 approved，5 条 rel 中 4 条 `tags=[]`、1 条 `[沟通]`；通用规则多数已 retired/superseded；**当前 approved 池里没有 158 字长规则**——画像天花板不是眼下的实际阻塞，但仍是后续要防的边界。

## 4. 决策（本设计中定下的做法）

- D1 方案 C = 归位分流 + 冷门兜底一起做；不动 hitCount 封顶。
- D2 只改新采集：自动打标签插在 `capture-run.js` 新 fact 字面量处；merge/conflict 分支、approved、存量事实都不碰。存量那几条另做一次性归位，作为独立操作、不写进本次代码改动。
- D3 冷门预留另写结论段专用函数 `packFactsFair`（不碰 `packEnvFair`），复用 `lastHitOf`；在 `factsForInjection` 的 map 里补 `lastHit: fact.lastHit ?? null`（照 `envForInjection:2428`）。
- D4 缓存版本串加独立 `|fpack1`，与 validity 版本解耦（`injectionKey` 在 `lib/index.js:932` 附近）。
- D5 skipReason 沿用 `budget`，不新增枚举（client.js:119 映射表与 skipped.mjs 封闭枚举都不动）。
- D6 门牌收敛保持三轮硬上限、数字取自最终 `skipped`；`kept` 必须是对象数组、`text` 用 `\n` join、`id` 逐条绑定。
- D7（builder check 澄清）画像分组标签 = 采集时自动打的类目标签，同一套、不另设字段。一句话命中多类时，按 `TRIGGERS` 表顺序（standing→prohibit→prefer→correct）取第一个命中的类目作 `tags[0]`（画像分组 key），其余命中类目依次作后续 tags。四类分开使画像每组各留一条、最多常驻四类，比全塞一个总标签只留一条更能防马太。
- D8（builder check 澄清）超长规则（单条 >60 字、或画像总量 >80 字被跳过）进不了画像是可接受边界：由冷门兜底（G2）保证它周期性露脸、不永远消失。不拆分、不截断、不改画像上限、不迁移存量。验收口径按「G1 常驻 + G2 兜底」两半合起来算——塞得进的常驻，塞不进的靠兜底，两者都不永远消失才算防住。

## 5. 两半机制的具体行为

### 5.1 自动归位（新采集）

- 新 fact 生成时，若 `triggers` 非空且该句通过 `candidatesOf` 的 scope 判定，按触发类目生成标签，例如 standing→`长期约定`、prohibit→`禁止事项`、prefer→`偏好`、correct→`纠正要求`（具体词表在计划里定，写进 spec 的是「按 triggers 白名单、细分到类、不把所有规则塞同一个 tag」）。
- 标签写入前按 `stageFact` 同款 sanitize：必须是字符串、trim、去重、最多 6 个。
- 空 triggers / 非规则句 → `tags: []`，行为和现在完全一样。
- 存量事实、approved、merge/conflict 目标：一概不回写 tags。

### 5.2 冷门兜底（结论段）

- `factsForInjection` 带出 `lastHit`，`packFactsFair(ranked, limit)` 把队列排成「热度优先装大头 + 按 lastHit 从最久没进过的装预留位 + 预留用不完还给热的」，队首太长时预留位抬到最多 1/2（照环境段做法）。
- 返回形状与 `packFacts` 完全一致：`{text, kept: item对象[], skipped, used, ids}`；`assembleInjection:1073` 把 `factsSegment(ranked, …)` 换成 fair 版（门牌收敛照旧）。
- 只在 `approved` 且 `channel≠env` 的池里预留；retired/candidate 一个不碰；`limit≤0` 或空池退化成纯热度排序。
- `reserve` 用独立常量（不复用 `ENV_RESERVE_RATIO`），钳在 `[0, floor(limit/2)]`。

## 6. 影响面与风险（审计报告已核）

- P0 形状：`kept` 必须是对象数组——否则 `factIds`（:1083-1086）、`placements`、`segments.kept`（:1093）、`injectedFactIds`（:2315-2361）、有效性卡候选全部静默变 undefined。用专门的形状断言测试钉死。
- P1 缓存：不加 `|fpack1` 则升级后旧缓存挡住新机制。
- P1 测试转红需同步改：`heat.mjs:97-104`（预算一条时热胜出）、`skipped.mjs:23/30-31`（注入文本字节/段序）、`api.mjs:1264-1269`（有效性降权重排）、`api.mjs:1478-1488`（injectedFactIds 含 loc-a）；`fair.mjs` 只覆盖 env，需新增 facts 段冷门轮换测试。
- P2 absorbed 口径（:1096）：fair 版让本该空的 facts 段装进条目时，`absorbed` 归 0。不崩，属统计口径变化，可接受并在测试里说明。
- 命中自增强：冷门进一次就变热、下轮换人——正是目标行为（与 `fair.mjs:61-73` 同机制）。
- 冷门预留不会让退役残余回升：池在 `factsForInjection:2414` 已滤掉 retired/candidate；`memory-quality.mjs` 的「退役前可见→残余=0」仍成立。
- 自动标签的连锁：只对新采集生效，不碰存量；`searchFacts`/`validityWeight`/取代指针都不读 tags，不受影响；`habitSuggestions`（`memory.js:1199-1214`）与 `warm.js` 检索读 tags，新标签会轻微改变习惯建议/热层召回——属预期，补回归测试。

## 7. 明确不做

- 不迁移/补写存量事实的 tags。
- 不改 hitCount、热度公式、`BUDGET`、`profileMaxChars` 上限。
- 不改环境段算法、不改 skipReason 枚举、不新增 UI。
- 不碰 hitCount 封顶方案。

## 8. TDD 验证要点

- 形状断言：`packFactsFair` 返回的 `kept[].id` 全部非空字符串、text 逐条可回指。
- 冷门轮换：造「热条目吃满 + 一条从没进过」，断言冷条目进入注入，且连续注入后轮换到下一个冷条目。
- 缓存：加 `|fpack1` 后，同日同数据改算法串能重算（测试 injectionKey 变化）。
- 自动标签：新规则句 → tags 含预期类目；非规则句 → tags 空；存量 fact → tags 原样不变；approved → 不被回写。
- 退化：空池 / limit≤0 → 不抛错、结果等价于纯热度。
- 全量：`npm test`（现串了 memory-quality 等）+ `test:accept` 12/12；CRLF 文件（lib/index.js、tests/client-state.mjs）字节不变。

## 9. 交付边界

- 版本：本次改动另立版本（当前 v0.16.3 已发布），版本号与 push/tag/Release/npm 由 OW 另行授权。
- commit 与文档不写任何来源痕迹。
- 眼前那几条的归位是独立的一次性数据操作，不写进本次代码改动。
