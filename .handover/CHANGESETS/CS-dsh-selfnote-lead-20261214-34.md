---
id: CS-dsh-selfnote-lead-20261214-34
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-14T07:12Z
---

# 变更集

## 基本信息
- 关联任务：T34
- 目的：修复「概览页点『浏览器打开』后整页控制台显示 `unauthorized`」。根因是当前 DSH 宿主已移除 `connection.authenticatedUrl`，且宿主 HTTP 闸对插件注册路由默认 `auth: required`，裸浏览器无 DSH 登录态 → 请求在到插件 handler 前就被 401 拦掉。改为宿主闸对本插件前缀降 `anonymous`，鉴权下移到插件原有的 Host / Origin / x-selfnote token 三层校验。
- 授权链：OW 反馈浏览器打开后 unauthorized → 我给出根因与两方案 → OW 采纳方案2（宿主降 anonymous + 插件层鉴权）。明确 4 处改动、不 push / 不 bump / 不发布、改后端需真机重启 DSH。
- 本轮性质：2 处 lib 运行时源码（lib/index.js CRLF byte-level、lib/web-page.js LF）+ 1 处测试（tests/api.mjs LF）+ 交接卡记账。不改版本号、不 commit / 不 push / 不发布，审核栏留空（仅人可写）。
- 关键判据：TDD 先红（register 断言 route.auth 期望 anonymous 得 undefined）后绿；宿主 anonymous 后插件层 authorized() 仍挡跨站 Origin 与错 token（21i 守卫），安全模型只是下移不是拆掉。

## 改动文件
  - `lib/index.js`（纯 CRLF，byte-level 写入）：webServer.register 增 `auth:'anonymous'`；删掉 `authenticatedUrlOf` 整段（已不存在的宿主 API）；`/open-web` 不再拼宿主令牌，直接打开 `pageUrl`，`authenticated` 改反映插件 token 就位（`authToken !== ''`）；`/page` 出口改 `sendHtml(res, 200, injectTokenScript(renderWebPage()))`，把插件准入 token 注入页面；同时收紧 `injectTokenScript` 幂等守卫为精确 `<script>window.__DSH_SELFNOTE_TOKEN__=` 前缀，避免被页面脚本自身变量名误命中而漏插 token。
  - `lib/web-page.js`（纯 LF）：`SCRIPT` 顶部读 `window.__DSH_SELFNOTE_TOKEN__` 到 `TOKEN`；`api()` 给 GET/POST 统一带 `x-selfnote` 头（有 token 时），POST 仍带 `content-type: application/json`。
  - `tests/api.mjs`（纯 LF）：register 断言加 `route.auth === 'anonymous'`；21a 改「不依赖宿主启动令牌」；新增 21i 守卫（宿主 anonymous 后插件层仍挡跨站 Origin + 错 token）；21g 断言 `/page` 注入 `window.__DSH_SELFNOTE_TOKEN__` 且不含宿主启动令牌；第 79 项 authenticated 改反映 `currentAuthToken() !== ''`。

## 验证
```bash
  cd <dsh-selfnote 包目录>
  node tests/api.mjs             # 88 项过（含 21i 守卫、第79项）
  node tests/web-page.mjs        # 22 项过（最小 DOM 真跑页面脚本）
  npm test                       # 79 节点 exit 0，改前后零回归
  npm run test:accept            # 运行时验收 12/12
  node tests/privacy.mjs         # 3/3，220 文件零命中
  node tests/version.mjs         # 三处一致 0.16.26
  node tests/readme-verify.mjs   # PASS 58 / FAIL 0
  node --check lib/index.js && node --check lib/web-page.js
  ```
- 改动-测试映射：route auth → api.mjs register 断言 + 21i；open-web 去宿主令牌 → 21a/21b/21c/21d/21e/21f/第79项；/page 注入 token → api.mjs 21g + web-page.mjs 22 项。
- 门禁实跑（改后真实仓库，node v26.13.0）：TDD 红（route.auth undefined）→ 实现 → 转绿；中途 21g 曾红（幂等守卫误命中，token 未插）→ 收紧守卫为精确 script 前缀 → 转绿。全量：api 88 / web-page 22 / npm test 79 节点 exit 0 / accept 12/12 / privacy 3-3 220 文件 / version 三处 0.16.26 / readme-verify 58-0 / node --check 两文件 exit 0 / handover-bundle 6 组。行尾：index.js CRLF=5167 bareLF=0，web-page.js CRLF=0 bareLF=465，api.mjs CRLF=0 bareLF=2134。
- 自检：编号合规 / status=awaiting-review 且审核栏留空 / 改动与 CLAIMS 一致 / JOURNAL 已追加 / 未 bump / 临时脚本在 %TEMP% 未进仓库。

## 文档影响
- 无对外文档改动；README 既有 capabilities 描述已覆盖本轮行为。对外文本无本机路径、无指向性命名。

## 回滚
- 方式：`git checkout -- lib/index.js lib/web-page.js tests/api.mjs`。注意 index.js 为 CRLF 文件，回滚后需确认 bare LF=0。

## 关联发布
- 无（本轮未 bump，当前 0.16.26 已发布；待并入下版）。

## 未知 / 风险
- [x] 真机 UI 点验已过（2026-12-14T22:52Z）：OW 重启 DSH 后从概览页点「浏览器打开」，整页控制台正常打开，不再 unauthorized。（其余两条安全/语义项仍列未验证。）
- [ ] 安全性：宿主闸降 anonymous 后，selfnote 前缀所有路由的准入完全依赖插件层 `authorized()`（回环 Host / dsh-app / 同源 Origin / x-selfnote token）；21i 覆盖跨站 Origin 与错 token，但真机 Origin 头形状仍待点验。
- [ ] `authenticated` 字段改为反映「插件 token 就位」，与旧语义（宿主启动令牌已拼入 URL）不同；前端未消费该字段，仅测试断言。

## 审核结果（仅人可写）
- 结论：通过（经 OW 2026-12-14 明确授权代填，m26976）；真机 UI 点验已过
- 验证输出：api 88项；web-page 22项；npm test 连跑3次 exit 0；accept 12/12；privacy 221文件零命中；version 一致；readme-verify 58-0；node --check 两文件全过；真机 UI 点验已过
- execution：commit+push
- commit / push：并入 v0.16.27；commit hash 见本轮回执
