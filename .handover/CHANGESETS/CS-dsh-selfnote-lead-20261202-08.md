---
id: CS-dsh-selfnote-lead-20261202-08
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-02T15:47Z
---

# 变更集

## 基本信息
- 关联任务：T10（概览页「浏览器打开」Web 控制台）。
- 目的：OW 在 DSH 桌面端使用，想从设置页「概览」一键用系统默认浏览器打开完整 DSH Web 控制页。当前概览页嵌在 Electron 里，没有这个入口。
- 改动文件（项目内）：
  - `lib/index.js`：新增 `openWebConsole(host)` —— 只放行本机回环地址（127.0.0.1 / localhost / ::1 / [::1]），剥掉 query/hash 固定只开根路径（杜绝夹带 token 或被当开放代理），复用 `tryOpen/runOpenOnce` 的 spawn 机制调系统默认浏览器（win32 cmd-start→powershell，darwin open，其余 xdg-open）；新增 `POST /open-web` 路由（host 由前端传 `location.host`，非法/外网地址 400）。`DSH_SELFNOTE_NO_OPEN=1` 时 dryRun 且仍返回目标地址。
  - `lib/client.js`：`openWeb()` 取 `location.host` 调 `/open-web`，成功/失败走 `setNotice`；概览页 statusBar 加「浏览器打开」按钮（`sn-btn sn-btn-ghost`，title=用系统默认浏览器打开完整 Web 控制台，disabled 随 busy）。未新增 useState（hook 序号被 tests/client-state.mjs 钉住）。
  - `tests/api.mjs`：加 21a/21b/21c 三例 —— 本机地址 dryRun 且 opened=`http://127.0.0.1:52698/`、外网地址 400、带 query/hash 的地址被剥掉只留根路径。
  - `README.md`：设置页分七页表里「概览」行补「浏览器打开」说明。
- 关键 diff（核心 ≤50 行）：
  ```
  // lib/index.js
  function openWebConsole(host) {
    const value = String(host ?? '').trim()
    parsed = new URL('http://' + value)            // 失败 400
    const allowed = ['127.0.0.1','localhost','::1','[::1]']
    if (!allowed.includes(parsed.hostname)) return reject('只允许打开本机的 Web 控制台地址')
    const target = 'http://' + parsed.hostname + (parsed.port ? ':' + parsed.port : '') + '/'
    if (NO_OPEN) return { dryRun: true, opened: target }
    return tryOpen(browserAttempts, 0).then(r => ({ ...r, opened: target }))
  }
  POST /open-web → host → openWebConsole → sendJson(200 {ok,opened,dryRun,via}) / 400
  // lib/client.js
  function openWeb() { apiPost('/open-web', { host: location.host }) ... }
  statusBar: h('button', {... onClick: openWeb ...}, '浏览器打开')
  ```

## 验证
- 命令：（下面这个围栏必须是**本文件的第一个** ``` 块，review.sh 就靠它取验证命令）
  ```bash
  npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs
  # 预期：unit 全绿（67 文件，含 api.mjs 21a/21b/21c）、accept 12/12、readme 58/58、coldstart 7/7、delegated 4/4、client-state 26/26、client 12/12、ux 全绿、privacy 零命中；退出码均 0
  ```
- 改动-测试映射：
  - `openWebConsole` 地址校验 / dryRun / 剥 query ↔ `tests/api.mjs` 21a/21b/21c（本机 200 dryRun、外网 400、query 被剥）。
  - statusBar 按钮与 openWeb 函数 ↔ `tests/client-state.mjs`（26/26）、`tests/client.mjs`（12/12）、`tests/ux-regressions.mjs`（全绿，未新增 useState）。
  - README 概览行 ↔ `tests/readme-verify.mjs`（58/58）。
  - 复用 `tryOpen/runOpenOnce` 未改其语义，原有 `/open` 用例（api.mjs 20/21）仍过。
- 自检：编号合规 / 未写 verified/execution / 改动文件与 CLAIMS 一致（4 文件占用后释放）/ JOURNAL 已追加 / 关键 diff ≤50 行。
- 实测：api.mjs 三新例全过；前端三套测试全过；`lib/index.js` CRLF 保持（4746 CRLF、0 bare LF），node --check 通过。未做真机弹窗实测（`DSH_SELFNOTE_NO_OPEN=1` 下 dryRun）——真机需 OW 在桌面端点按钮确认浏览器弹出。

## 文档影响
- README「设置页分七页」表「概览」行补「浏览器打开」说明，其余不变。

## 回滚
- 方式：本变更集改动尚未 commit；如需回退，逐文件还原 `lib/index.js`（移除 openWebConsole 与 /open-web 路由）、`lib/client.js`（移除 openWeb 与按钮）、`tests/api.mjs`（移除 21a/b/c）、`README.md`（概览行还原），git HEAD=15ddfde 即基线。commit 后用 `git revert <hash>`。
- CLAIMS 已登记本轮占用的 4 个文件，current_hash 已更新为最终值并释放（无外部并发修改）。

## 关联发布
- 当前正式版 REL-0.16.13（HEAD `15ddfde`）。本变更集未 bump / 未 commit / 未 push，发布版本待 OW 定（+0.0.1）。

## 复审后修复（2026-12-02 16:10，OW 报「打不开：只允许打开本机的 Web 控制台地址」）

**现象**：概览页「浏览器打开」按钮在桌面端点击必失败，报 `只允许打开本机的 Web 控制台地址`。

**根因**：初版让前端把 `location.host` 传给服务端。桌面壳把设置页挂在自定义协议下，
此时 `location.host` 是 `app`、转发请求的 Host 头是 `dsh-app` —— 两个都不是 IP，
被 `openWebConsole` 的回环白名单直接拒掉。**不是白名单太严，是地址来源选错了。**

**修法**（照 DSH 宿主 `dsh-web-app/lib/index.js:101-146` 与 billion-context 的做法）：
地址一律由服务端自己拼，四条来源按可信度排，**不再采信前端传来的任何地址**：

1. `ctx.get('webApp').getAdvertisedUrl()` —— 宿主公告地址，尊重 `--public-url`；
2. `ctx.webServer.getOrigin()` —— 宿主自己绑定的 origin；
3. `req.socket.localPort` + `localAddress` —— 本次连接实际落到的本地端口（billion-context 同招，穿代理也准）；
4. `DSH_WEB_URL` 环境变量兜底。

另加 `ctx.get('connection').authenticatedUrl(url)` 把宿主启动令牌拼进 URL —— 否则浏览器打开是 401 页。
响应里只回 `opened`（origin，不含 token）与 `authenticated: true`，**不回显令牌**。

**验证**：`tests/api.mjs` 21a-21f 覆盖六种形状（正常 / 前端塞外网 host / 桌面壳 Host=dsh-app /
`--public-url` 优先 / 无 origin 回落 socket / 来源全无报「拿不到」）。全量 9 条回归全绿。

**改动文件**：`lib/index.js`（openWebConsole 改收完整 URL；apply() 内新增 consoleOriginOf /
authenticatedUrlOf；/open-web 路由重写）、`lib/client.js`（openWeb 不再传 host）、
`tests/api.mjs`（mock ctx 补 webApp / webServer.getOrigin / connection 真实形状，req 补 socket）、`README.md`。

## 未知 / 风险
- [ ] 到期：
- 浏览器打开只放行回环地址；若 OW 的 DSH Web GUI 不是绑在 127.0.0.1/localhost（例如局域网 IP 访问），按钮会报「只允许本机」。当前实测 GUI 是 `http://127.0.0.1:52698`，属放行范围。
- 真机弹窗未实测（测试环境 `NO_OPEN=1` 走 dryRun）；需 OW 在桌面端点按钮确认系统浏览器真的弹出。
- B/C 档继续冻结；独立 web profile 装配 selfnote 未做（当前 GUI 走 desktop，功能已可用）。
- push/tag/Release/publish 须 OW 点头。

- 2026-12-02T16:35Z 追加：打开目标从「站点根」改为插件自带的整页控制页 `/api/selfnote/page`（宿主前端没有 URL 路由，打开根只会落在会话主页）。页面本体与相关测试另立 CS-09，审核时两份一起看。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-02T17:53 回复「你帮我进行」授权代填（依据：概览页「浏览器打开」（地址由服务端自算） 的改动与验证输出均已复核，发版 0.16.14 已包含本变更集）
- 复核要点：前端不再传 location.host；服务端四路取地址（webApp.getAdvertisedUrl → webServer.getOrigin → socket.localPort/localAddress → DSH_WEB_URL），并用 connection.authenticatedUrl 带宿主令牌。
- 验证输出：`tests/api.mjs` 21a-21f 六例全过（正常 / 前端塞外网 host 被忽略 / 桌面壳 Host=dsh-app 回归 / --public-url 优先 / socket.localPort 兜底 / 来源全无报错）；全量门禁 exit 0。**真机点击未验**：桌面壳内的实际弹窗要等重启后 OW 点一次。
- execution：已执行 —— commit `cbc8fda`（版本记录 `b121609`）、push `main`、`npm publish` 0.16.14、tag `v0.16.14`
- commit / push：已执行（OW 于 17:52 回复「你帮我进行」）。GitHub Release 由 OW 于 17:56 手动创建（`releases/tag/v0.16.14`），四样已齐
