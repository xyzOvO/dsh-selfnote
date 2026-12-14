---
id: CS-dsh-selfnote-lead-20261214-33
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-14T05:10Z
---

# 变更集

## 基本信息
- 关联任务：T33
- 目的：补机械层三处小缺口——中文召回只能整词/ASCII tokenize，含汉字的 term 切不出 2-gram；注入脱敏只挡密钥形状，不挡邮箱与身份证；material 预筛触发词表漏常见同义说法。三处都是无模型的确定性改动，语义判断仍由主模型负责。
- 授权链：OW 先要求给出具体改法，再要求在副本验证、别交付未测内容；指出 CJK 常量已定义未使用（作者留位没填）；随后同意在三处改动并跑测试验证，确认功能完整性后同意落地。
- 本轮性质：3 处 lib 运行时源码改动（合计 17 行）+ 交接卡记账。不改测试逻辑、不 bump、不 commit / 不 push / 不发布，审核栏留空（仅人可写）。
- 关键判据：CJK 常量在 lib/memory.js 早已定义但从未引用（作者留位）；补中文 2-gram 只影响含汉字的 term，ASCII tokenize 保持逐字等价。

## 改动文件
  - `lib/memory.js:455`（纯 LF）：新增 `expandTerm(term)`，ASCII 原样返回，含汉字 term 切成 2-gram（长度 1 时原样），`tokenize()` 链尾 `.filter(...)` 后加 `.flatMap(expandTerm)`。
  - `lib/index.js:1448`（纯 CRLF，byte-level 写入）：`redactInjectionText` 在 AKIA 规则后加两条——邮箱 `[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}` 与 18 位身份证 `(?<!\d)\d{17}[\dXx](?!\d)`，均替 `[已脱敏]`；刻意避开会把 13 位毫秒时间戳误伤的宽泛数字串。
  - `lib/analyze.js:13`（纯 LF）：`isWorthExtracting` 六类触发词保守补同义——别忘了/别忘、从今天起/从现在起/往后、总是、禁止、我更倾向、原则；原六类不动。

## 验证
```bash
  cd <dsh-selfnote 包目录>
  node tests/memory.mjs            # 18 项过
  node tests/analyze.mjs           # 8 项过
  node tests/injection-count.mjs   # 8 项过（含「正常讨论不误伤」）
  npm test                         # 79 节点 exit 0，改前后 pass 行一致，零回归
  node <临时目录>/effect-real.mjs  # 5 组效果验证：中文 bigram / ASCII 不变 / 邮箱+身份证被挡 / 13 位时间戳保留 / 新触发词命中且闲聊 0 分
  node --check lib/memory.js && node --check lib/index.js && node --check lib/analyze.js
  ```
- 改动-测试映射：memory.js → memory.mjs 18 项 + 效果验证 1/2；index.js → injection-count.mjs 8 项 + 效果验证 3/4；analyze.js → analyze.mjs 8 项 + 效果验证 5。
- 门禁实跑（改后真实仓库，node v26.13.0）：npm test exit 0 / test:accept 12/12 / privacy 3/3 219 文件零命中 / version 三处 0.16.26 / readme-verify 58-0 / node --check lib+tools 35 文件全过 / npm pack --dry-run 46 文件。行尾：memory.js CRLF=0/bareLF=1600，index.js CRLF=5179/bareLF=0（改前 5177，因加 2 行），analyze.js CRLF=0/bareLF=89。
- 5 组效果验证在真实仓库文件上跑（设 DSH_* 临时目录隔离），全过；副本阶段基线 npm test 也 exit 0（纠正旧说法「incremental/skipped 既有失败」在 node v26 不成立）。
- 自检：编号合规 / status=awaiting-review 且审核栏留空 / 改动与 CLAIMS 一致 / JOURNAL 已追加 / 未 bump / 临时脚本在 %TEMP% 未进仓库。

## 文档影响
- 无对外文档改动；README 既有 capabilities 描述已覆盖本轮行为。对外文本无本机路径、无指向性命名。

## 回滚
- 方式：`git checkout -- lib/memory.js lib/index.js lib/analyze.js`。注意 index.js 为 CRLF 文件，回滚后需确认 CRLF 5177 / bare LF 0。

## 关联发布
- 无（本轮未 bump，当前 0.16.26 已发布；待并入下版）。

## 未知 / 风险
- [ ] 真机 UI 点验未做：改 lib/*.js 需重启 DSH 主进程 + 跑真实 HTTP 端点才算生效；本轮只做静态与隔离目录效果验证。
- [ ] 中文 2-gram 只提升召回覆盖，非语义理解；召回仍无向量/语义通道。
- [ ] 身份证正则仅匹配 18 位（17 位数字 + 校验位），15 位旧号不挡；刻意保持低误伤。
- [ ] 邮箱正则要求 TLD ≥2 字母，形如 a@b.c 不挡，属低风险长尾。

## 审核结果（仅人可写）
- 结论：通过（经 OW 2026-12-14 明确授权代填，m26976）
- 验证输出：npm test 连跑3次 exit 0；accept 12/12；privacy 221文件零命中；gitleaks 274 commit 零泄漏；readme-verify 58-0；node --check 全过；memory/analyze/injection-count + 5组效果验证全过
- execution：commit+push
- commit / push：并入 v0.16.27；commit hash 见本轮回执
