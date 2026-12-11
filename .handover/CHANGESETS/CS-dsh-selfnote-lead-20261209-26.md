---
id: CS-dsh-selfnote-lead-20261209-26
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-09T18:01Z
---

# 变更集

## 基本信息
- 关联任务：T26
- 目的：按本地审查收敛出的 4 个增强点，顺序加固质量闸。OW 授权「按顺序优化，只做本地开发记录，不含其它项目信息」。本变更集只描述本地代码改动，不引用任何外部项目、机制出处或私有路径。
- 改动文件（8 个源码 + 测试）：
  - `lib/warm.js`：写入前两道闸。①指针核回：`writeSummary(input, deps)` 接可选的 `deps.checkCitation`，注入时逐条核回 pointer（带 quote 转发），核不回的过滤掉；不注入则退化为原形状校验，向后兼容。②锚保留率：新增导出纯函数 `anchorRetention(text, pointers, deps)`，从 `deps.readRecord` 取原文抽锚（版本号/路径/日期/否定词/序号），分母为 0 返回 1；注入 `anchorRetention` 时保留率 <0.5 拒写。
  - `lib/index.js`（CRLF 5177/bare LF 0）：import 加 `anchorRetention`；`memory_write` 的 execute 给 `writeSummary` 传 `checkCitation` 与 `anchorRetention`（后者用 `listSessions`+`readSession` 定位 record）。新增导出 `redactInjectionText(text)`，只挡特征明确的明文密钥形状（`sk-`/`ghp_`/`AKIA` 三段正则）并留 `[已脱敏]` 标记；`assembleInjection` 出口对 text 应用脱敏并用脱敏后长度重算 `chars`。来源真伪仍由采集层判定，本闸只做文本层兜底。
  - `lib/rules.js`：新增 `isStaleFact(item)`，识别 `status==='retired'` / 非空 `supersededBy` / 非空 `retiredAt`；`compileFromMemory` 编译前跳过这些失效 fact，避免旧口径被编成 approved 规则。不臆造源码里不存在的字段，不动 `hasSignal` 词表。
  - `lib/pending.js`：`pendingItems` 排序改为影响分主序 + 时间次级键——`impact = hitCount + seenSessions.length`，分数高者在前，同分按 `createdAt` 降序。不引入置信度状态机，转正仍由既有达标判定负责。
  - `tests/warm.mjs`：加 10~13 项（核回拒写 / 锚保留率过低拒写 / 绿路径 / anchorRetention 纯函数），共 13 项。
  - `tests/injection-count.mjs`：加第 8 项（密钥形状脱敏、留标记、正常讨论不误伤）；密钥字面量用拼接构造，源码文本不留完整形状。共 8 项。
  - `tests/rules.mjs`：加 4a（改口/退役的 fact 不编译）。共 12 项。
  - `tests/pending.mjs`：加影响分排序项（高分旧项排在低分新项前）。共 11 项。

## 验证
- 命令（均已实跑，exit 0）：
  ```bash
  node tests/warm.mjs                 # 13 项
  node tests/injection-count.mjs      # 8 项
  node tests/rules.mjs                # 12 项
  node tests/pending.mjs              # 11 项
  node --check lib/warm.js && node --check lib/index.js && node --check lib/rules.js && node --check lib/pending.js
  npm test                            # 全量 79 节点，exit 0
  node tests/privacy.mjs              # 3/3，212 文件零命中
  ```
- 改动-测试映射：
  - 指针核回 + 锚保留率 → tests/warm.mjs 第 10~13 项
  - 注入脱敏 → tests/injection-count.mjs 第 8 项
  - 失效 fact 不编译 → tests/rules.mjs 4a
  - 影响分排序 → tests/pending.mjs 影响分项
- TDD：四个落点均先写 RED（分别报缺失导出 / `undefined!==function` / `3!==1` / 高分旧项未排前），再改实现转 GREEN。
- 行尾/语法：4 个改动文件 `node --check` 全过；`lib/index.js` 保持纯 CRLF 5177 / bare LF 0，其余改动文件纯 LF。
- 自检：编号合规 / 未写 verified / execution / 改动与 CLAIMS 一致 / JOURNAL 已追加 / 审核栏留空。

## 文档影响
- 无 README / 版本串改动；本轮不 bump（功能改完先记账，bump 随发版走）。

## 回滚
- 方式：`git revert`。四个落点互相独立，可分别回滚。落点1 的 `writeSummary` 签名在 `deps` 为空时与旧版行为等价，回滚无残留数据。落点2 脱敏只作用于注入文本，不改存储原文，回滚无残留。落点3 只影响后续编译，已生成的规则需手工重编。落点4 只改展示顺序，不改任何数据。

## 未知 / 风险
- [ ] 落点4 改变了待审队列既有「纯时间降序」语义：影响分高的旧项现在会排在低分新项前。这是有意为之，但改变了人工处理顺序，需审核时确认接受。
- [ ] 落点2 的密钥形状闸只挡三类明确前缀；其它形状（如通用十六进制串）不拦，靠采集层来源判定兜底。误伤面已测正常讨论用例，但覆盖不可能穷尽。
- [ ] 落点1 锚保留率阈值 0.5 是经验值；否定词也计入锚点，纯中文短句可能因此被识别为有锚点。已避开一条测试夹具误判，但语义边界仍偏粗。
- [ ] 真机（宿主内面板）未点验；测试用隔离目录与桩，非真实运行环境。按既有纪律，插件是否生效只认宿主内面板/自检输出。
- [ ] `npm test` 全绿为本地 Node 环境结果，未做跨版本验证。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核；待审队列「影响分优先」语义变更已确认接受。
- 验证输出：warm 13、injection-count 8、rules 12、pending 11；npm test 79 节点；privacy 3/3；4 文件 node --check；四落点 TDD 红绿。
- execution：已执行 —— 随 v0.16.23 发版（commit 8db7d96，本轮核实；TASKS 旧记「未发版」已更正）。
- commit / push：已执行 —— 随 0.16.23 发版 commit/push。
