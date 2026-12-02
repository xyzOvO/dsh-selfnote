---
id: CS-dsh-selfnote-lead-20261202-07
project_id: dsh-selfnote
agent: lead
status: awaiting-review
risk: L1
created: 2026-12-02T15:32Z
---

# 变更集

## 基本信息
- 关联任务：T9（自述段提预算 + notes.md 精简）。
- 目的：OW 实测发现注入里「另有 7 条自述没装进来」——自述段 200 字只进得去 1 条（8 条里 7 条被跳过），而本机记忆事实不少。根因是预算口径：**自述段上限 200 字太少**，不是数据丢失（数据层已在上轮恢复）。本变更集把自述段上限 200→400（注入总预算 1320→1520），并把 notes.md 的 8 条（两组初稿+精炼稿重复）精简为 6 条。
- 改动文件（项目内）：
  - `lib/index.js`：`BUDGET.notes` 200→400，`TOTAL_BUDGET` 1320→1520，注释同步（6 处）。
  - `lib/client.js`：设置页预算概览默认 caps `notes:200`→`400`，注释 1320→1520（3 处）。
  - `README.md`：注入预算表与正文 1320→1520、自述 200→400（12 处）。
  - `tests/readme-verify.mjs`：BUDGET 合计断言 1320→1520、pairs.notes 200→400、README 文案正则同步（4 处）。
  - `tests/api.mjs`：`inj.limit` 1320→1520。
  - `tests/persona.mjs`：`TOTAL_BUDGET` 1320→1520。
  - 测试夹具随新预算重生成/调整：`tests/fixtures/injection-text-baseline.txt`（399→637 字节）、`tests/fixtures/injection-overhead-baseline.txt`（87→20）、`tests/notes-tier.mjs`（稳定条目 5→12、超长文本 110→260 字）、`tests/capacity-warning.mjs`（旧规则各 38/32/31/26→90 字、超长 210→450）、`tests/unicode-rulers.mjs`（码点测试 151→301）。
  - 运行时数据（不在项目 diff 内）：`~/.dsh/selfnote/notes.md` 8 条→6 条精简，改前备份 `notes.md.bak-20261202-072343-before-slim`。
- 关键 diff（核心 ≤50 行）：
  ```
  const BUDGET = { persona: 320, notes: 400, preset: 160, profile: 120, env: 230, facts: 90, habits: 40, topic: 160 }   // was notes: 200
  export const TOTAL_BUDGET = ... = 1520   // was 1320
  var caps = budget.caps || { persona: 320, notes: 400, ... }   // client.js
  const pairs = { persona: 320, notes: 400, ... }; sum === 1520   // readme-verify.mjs
  ```
  其余为测试夹具按新预算调整（文本长度/条数），不改逻辑。

## 验证
- 命令：（下面这个围栏必须是**本文件的第一个** ``` 块，review.sh 就靠它取验证命令）
  ```bash
  npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/skipped.mjs && node tests/notes-tier.mjs && node tests/capacity-warning.mjs && node tests/unicode-rulers.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs
  # 预期：unit 全绿（67 文件）、accept 12/12、readme 58/58、skipped 6/6、notes-tier 9/9、capacity-warning 3/3、unicode 6/6、client-state 26/26、client 12/12、ux 全绿、privacy 零命中；退出码均 0
  ```
- 改动-测试映射：
  - BUDGET/TOTAL_BUDGET 常数 ↔ `tests/readme-verify.mjs`（sum=1520、pairs.notes=400）、`tests/api.mjs`（inj.limit=1520）、`tests/persona.mjs`（TOTAL_BUDGET=1520）。
  - 注入文本/overhead 基线 ↔ `tests/skipped.mjs`（用 fixture 自跑重生成基线，399→637 字节）。
  - 自述公平轮换与门牌 ↔ `tests/notes-tier.mjs`、`tests/notes-fair.mjs`、`tests/fair.mjs`。
  - 容量告警按新预算算 ↔ `tests/capacity-warning.mjs`、`tests/unicode-rulers.mjs`（码点 301 告警）。
  - 设置页预算概览 ↔ `tests/client-state.mjs`、`tests/client.mjs`、`tests/ux-regressions.mjs`。
- 自检：编号合规 / 未写 verified/execution / 改动文件与 CLAIMS 一致（11 文件全占用后释放）/ JOURNAL 已追加 / 关键 diff ≤50 行。
- 实测效果（本机注入探针）：TOTAL_BUDGET=1520；notes 段 `348/400` 字、kept 3 条（改前 200 字只 kept 1 条）、skipped 3（改前 7）；门牌从「另有 7 条」变「另有 3 条」。九段其余不变。

## 文档影响
- README 注入预算段：1320→1520、自述 200→400（表格与正文 12 处）；与代码 BUDGET 常量一致，readme-verify 58/58 通过。

## 回滚
- 方式：本变更集改动尚未 commit；如需回退，逐文件还原（11 个代码/测试/文档文件回到改前版本，git HEAD=15ddfde 即基线），运行时 notes.md 用 `notes.md.bak-20261202-072343-before-slim` 拷回。commit 后用 `git revert <hash>`。
- CLAIMS 已登记本轮占用的 11 个文件，current_hash 已更新为最终值并释放（无外部并发修改）。

## 关联发布
- 当前正式版 REL-0.16.13（HEAD `15ddfde`）。本变更集未 bump / 未 commit / 未 push，发布版本待 OW 定（+0.0.1）。

## 未知 / 风险
- [ ] 到期：
- 总预算 1320→1520 是注入字数上调约 15%（每回合多约 130 token）；OW 已明确同意「提预算+精简」，属知情变更。
- 提预算牵动 5 个测试夹具（基线、notes-tier、capacity-warning、unicode-rulers），均已按新预算调整并全量回归；将来若再改预算，需同步这些夹具，建议后续把「BUDGET 常量 → 夹具」的耦合收敛（属新任务，本次不夹带）。
- B/C 档继续冻结；独立 web profile 装配 selfnote 未做（当前 GUI 走 desktop，功能已可用）。
- push/tag/Release/publish 须 OW 点头。

## 审核结果（仅人可写）
- 结论：
- 验证输出：
- execution：
- commit / push：

## 17:08Z 追加：精简其实没达标（OW 指出）

### 现象
预算提到 400 之后 `notes` 段仍是 `348/400 kept=3 skipped=3` —— 6 条自述合计 811 字，提预算只让「多进两条」，没有真正精简，门牌照样写「另有 3 条没装进来」。

### 处置
`notes.md` 重写：6 条 811 字 → **5 条 303 字**，全部落进 400 限额。
- 保留 5 条：插件生效判定 / 歧义先问 / 本机 git 推送 / 验收「已修复」口径 / 文艺摘要先 grep。
- 删 1 条：dsh-fish 评估（结论已在 CS 与 Obsidian 快照里，不必占每回合注入）。
- 逐条压缩：删复盘过程句，只留判据与操作要点。
- 备份 `notes.md.bak-2026-12-02T09-06-xx-before-slim2`。

### 实测
`/state` 注入段：`notes 307/400 kept=5 skipped=0`（改前 348/400 kept=3 skipped=3）。

### 遗留
`facts` 段 `109/90` 超限且 7 条只进 2 条；`topic` 段 skipped=1。属预算分配问题，未擅改（会动 README 与 5 处夹具），等 OW 定。

## 17:20Z 追加：预算重新分配（总 1520 不变）

OW 定：总预算不动，只改分配，顺带修 README 与钉死数字的夹具。

### 新分配（8 段，合计 1520）
| 段 | 旧 | 新 | 变化 | 实测占用 |
|---|---|---|---|---|
| 人格 | 320 | 320 | — | 296 |
| 自述 | 400 | 400 | — | 307 |
| 协作默认 | 160 | 160 | — | 156 |
| 画像 | 120 | 120 | — | 43 |
| 环境 | 230 | **170** | −60 | 37 |
| 话题 | 160 | **180** | +20 | 174 |
| 结论 | 90 | **150** | +60 | 147 |
| 习惯 | 40 | **20** | −20 | 4 |

（第九段「时机」80 字仍算在 1520 之外，不动。）

### 实测（`assembleInjection` 真跑本机数据）
| 段 | 改前 | 改后 |
|---|---|---|
| 结论 facts | `109/90 kept=2 skipped=4` **超限** | `147/150 kept=4 skipped=2` |
| 话题 | `114/160 kept=1 skipped=1` | `174/180 kept=2 skipped=0` |
| 环境 | `37/230 kept=1` | `37/170 kept=1` |
| 自述 | `307/400 kept=5 skipped=0` | 同 |

### 连带修的夹具（都是钉死旧数字的）
| 文件 | 改动 |
|---|---|
| `tests/readme-verify.mjs` | `pairs` 里 env/topic/facts/habits 四个值 |
| `tests/relation-inject.mjs` | `topic 段预算应该是 220` → `180` |
| `tests/heat.mjs` | 冷条目夹具从「压过 110」改成「压过 150」，否则预算变大后冷却条目也进得去，用例失去意义 |
| `tests/facts-fair.mjs` | 三条夹具合计 111 字，150 预算装得下 → 门牌不再出现；补一条 39 字热条目把额度撑破，才验得到「门牌只附一次」 |
| `README.md` | 预算表 ×2、画像段说明、话题上限、结论段「只有 90 字」、Topic 行 |
| `lib/client.js` | 默认 caps 兜底对象 + 「环境段上限 230」注释 |

### 验证
`npm test`（68 文件）与 readme-verify / handover-coldstart / handover-delegated / client-state / client / ux-regressions / privacy / skipped / notes-tier / capacity-warning / unicode-rulers 全 exit 0。

### 试错记录（重要）
- 先试 `env 130 / habits 20 / profile 60`：`tests/fair.mjs` 的 12 条 60 字环境条目在 130 额度下只剩 1 条冷条目进得去，「热的照旧在里头」直接挂 —— 环境段不适合压到 130。
- 再试 `profile 60`：画像段看起来会空。实际是离线 `assembleInjection({}, {})` 不带 config 的假象（真机 `profile 43/120`），但 60 上限确实会把单条画像挤掉，故回到 120，改从习惯（40→20）与话题（+20 而非 +60）里挪。
- 教训：**改预算不是改一个常量**，每个夹具都在假设「预算刚好装不下第二条」；预算一变，夹具的构造前提就失效，必须逐条看它想验什么。

### 回滚
`git checkout -- lib/index.js lib/client.js README.md tests/readme-verify.mjs tests/relation-inject.mjs tests/fair.mjs tests/heat.mjs tests/facts-fair.mjs`（仍未提交）。
