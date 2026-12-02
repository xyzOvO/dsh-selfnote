---
project_id: dsh-selfnote
last_updated: 2026-12-02T17:46Z
project_verified_against: "cbc8fda"
last_verification: "2026-12-02T17:48Z 全量 10 条门禁 exit 0（npm test 70 文件）"
truth_source: ""
---

# STATE

## 当前工作
- T12（2026-12-02T17:46Z，OW：「我同意修复，然后发版吧，后面的问题留着给下一个版本」）：修两条「读全量→改→整份写回」的裸奔路径。**审计更正**：采集路径本来就安全（lib/index.js 给 handleEvent 注入了 mutateFacts，lib/memory.js 的 mutateFacts 自带锁与重试），真正裸奔的是 lib/undo.js 的 appendUndo/markReverted 与 /import 里的 writeFacts(merged.facts)。已加 acquireUndoLock（openSync 'wx' + 2s stale 清理 + 3s 超时）+ withUndoLock，appendUndo/markReverted 全走锁内版本；/import 的 facts 合并改在 mutateFacts 回调里做。新增 tests/undo-lock.mjs 4 项（4 进程并发 80 行一行不丢／锁文件即清／重复 id 不落账／markReverted 只改自己那行）；**反向验证**：拆掉锁后同一测试报「实测 31」，还原后 4/4。全量 10 条门禁 exit 0（npm test 70 文件）。版本 0.16.13 → **0.16.14**。
- T11（2026-12-02T17:40Z，OW 拍板三件事）：①**T2 废弃**——`handover_read` 只读工具不做了，理由写进 `.handover/TASKS.md` 文末「废弃记录」：交接卡 billion-context 自带，重复开发没意义；②**`lib/analyze.js` 接活**——`selfnote_extract` 新增 `material` 动作，先扫最近 N 个会话、只留 `role === 'user'` 的原话、按记忆信号排序，模型看这几十条就够；③快照等这轮收尾再更新。关键实测：信号词表在 **130 条真实用户原话上命中 0%**（放宽词表 1.5%），所以 `minScore` 默认 0、分数只排序不当闸门；不加 role 过滤时返回的 68 条候选全是我自己的总结。改动：`lib/index.js`（import + `material` 分支 + `gatherMaterial` + 工具描述与参数）、`lib/analyze.js`（`minScore=0` 时仍挡短碎片）、`tests/extract-material.mjs`（新增 8 项）、`package.json`/`README.md`/`tests/readme-verify.mjs`（69/79）。全量 6 条 exit 0；真实会话探针 `scanned 4, total 40`，全是本人原话。**17:50Z 追加**：OW 同意「软提醒、不硬闸」，`propose` 在 10 分钟内没跑过 `material` 时附 `hint`（`materialAt` + `MATERIAL_FRESH_MS`）；`tests/extract-material.mjs` 8→10 项（第 0 项证明只提醒不拦、第 9 项证明跑过就不提醒）。
- 状态：T10 分三段——①地址计算修完（CS-08），②OW 回「打开了，但是是 harness 主页」后补了**插件自制的整页控制页** `GET /api/selfnote/page`（CS-09），③OW 在页面上点「采纳/驳回/暂缓」没反应，查出 `h()` 把所有 props 一律 `setAttribute`，`disabled:false` 被写成 `disabled="false"`（布尔属性只看在不在）→ 三个按钮连同「保存」全被禁用，已改成布尔值走 property。全量 9 条全绿 + headless Edge 真浏览器点击实测通过；**待 OW 重启 DSH 后再点一次**。版本仍 v0.16.13（HEAD `15ddfde`），未 bump、未 commit、未 push。
- T9c（2026-12-02T17:20Z，OW 同意「总预算不变、改分配」）：`BUDGET` 由 `320/400/160/120/230/90/40/160` 改为 `persona 320 / notes 400 / preset 160 / profile 120 / env 170 / facts 150 / habits 20 / topic 180`（合计仍 1520，第九段 80 字仍在外）。实测 `facts` 109/90 超限 → 147/150 kept=2→4；`topic` 114/160 skipped=1 → 174/180 skipped=0；`env` 230→170、`habits` 40→20、`profile` 保持 120。连带修 4 处钉死数字的夹具（readme-verify / relation-inject / heat / facts-fair）与 README 两处预算表。全量 12 条门禁 exit 0。
- T9b（2026-12-02T17:08Z，OW 指出「叫我精简但你并没有精简」）：查实——预算提到 400 后 notes 段仍是 `348/400 kept=3 skipped=3`，6 条合计 811 字，只多进了两条，门牌照写「另有 3 条」。已重写 `notes.md`：6 条 811 字 → **5 条 303 字**（删掉 dsh-fish 那条，其余删复盘过程只留判据），实测 `notes 307/400 kept=5 skipped=0`。备份 `notes.md.bak-2026-12-02T09-06-*`。
- T10c（2026-12-02T17:00Z）：OW 重启后点「采纳」，条目纹丝不动。两个 bug 叠加——①`POST /pending/act` 把 `applyDreams` 的明细丢了，只看 `outcome.error`，一律回报「执行失败」，界面无法解释为什么没生效；②页面 `run()` 只认 HTTP 状态，`200 + ok:false` 被当成成功，弹出「已采纳」却不刷新。修法：路由改成从 `outcome.errors[0].error` 取真实原因；页面显式判 `r.ok === false` → 抛错并照样重拉 `/state`。顺带查出**这类条目本来就不该能采纳**：`detectDuplicates` 对同 key 的 note 重复产出 `merge`，但 `merge` 在 note 上必须有「保留哪条」的正文，scan 给不出来（`new` 恒空）→ 必然抛「note merge 缺少保留文本」。已把同 key note 重复改成 `confirm`（只提示，采纳=「知道了」），与 conflict 未过期同类处理；盘上那条旧 `merge` 行（`8bc6923abbe9`）已备份后转成 `confirm`。
- T10（浏览器打开 + 复审修复）：OW 在 DSH 桌面端用，要从概览页一键用系统默认浏览器打开完整控制台。**v1 让前端传 `location.host`，桌面壳下它是 `app`、Host 头是 `dsh-app`，被回环白名单拒掉 → 报「只允许打开本机的 Web 控制台地址」**。修法：地址一律服务端自己拼，四条来源按可信度排（`ctx.get('webApp').getAdvertisedUrl()` → `ctx.webServer.getOrigin()` → `req.socket.localPort/localAddress` → `DSH_WEB_URL`），并用 `ctx.get('connection').authenticatedUrl(url)` 带上宿主启动令牌（否则打开是 401）。前端不再传 host。api.mjs 21a-21f 六例覆盖（正常 / 前端塞外网 host / 桌面壳 Host=dsh-app / `--public-url` 优先 / 无 origin 回落 socket / 来源全无报「拿不到」）。
- T9（自述提预算+精简）：已落 CS-07（awaiting-review）。`BUDGET.notes` 200→400、总 1320→1520，notes.md 8→6 条；实测 notes 段 kept 1→3、门牌「另有 7 条」→「另有 3 条」。提预算牵动 5 个测试夹具全部按新预算对齐。
- T10b（整页控制页，CS-09）：查证结论——DSH Web 前端**没有 URL 路由**（bundle 里 `window.location` 出现 0 次，`pushState/hash/URLSearchParams/localStorage/indexedDB` 全 0，`"settings"` 只出现 2 次且不是路由），设置面板是插件 client 模块往 slot 注入的区块，**宿主侧不存在「设置页的地址」**。故新增 `lib/web-page.js`（六页签：概览/自述/人格/记忆/待审/纠错，零外部资源、不内联 token）+ `GET /page` + `/open-web` 目标改指页面 + `tests/web-page.mjs`（最小 DOM 真跑页面脚本，20 项，含「三个按钮可点」与「点采纳真发 POST」）。
- 全量验证（17:05 复跑，9 条全 exit 0）：`npm test`（68 文件）、`test:accept` 12/12、`readme-verify` 58/58、`handover-coldstart` 7/7、`handover-delegated` 4/4、`client-state` 26/26、`client` 12/12、`ux-regressions`、`privacy` 3/3。web-page.mjs 22 项。
- 旧验证记录（16:35，9 条全 exit 0）：`npm test`（68 文件，含 api.mjs 21a-21h 与 web-page.mjs 20 项））、`test:accept` 12/12、`readme-verify` 58/58、`handover-coldstart` 7/7、`handover-delegated` 4/4、`client-state` 26/26、`client` 12/12、`ux-regressions` 全绿、`privacy` 零命中；另用 headless Edge 真浏览器点过待审页：`acceptDisabled:false`、POST 体 `{"ids":["p1"],"action":"accept"}`。`lib/index.js` CRLF 保持（4760 CRLF、0 bare LF），node --check 过。
- 历史（已审结）：T7/T8（A 档 + UI/UX + reviewer 5 修 2 驳回）、T6（交接卡漂移修复）均 verified；CS-01~06 verified。REVIEW 待审 4 条（CS-07、CS-08、CS-09、CS-10）。
- 下一步（按优先级）：①**OW 重启 DSH（插件代码在加载时生效），重启后点一次「浏览器打开」，再点一次「采纳」**（端口会变，以新 DSH_WEB_URL 为准）。采纳现在要么真生效、要么明确报出原因，不会再静默把 `ok:false` 画成「已采纳」②OW 审 CS-07 + CS-08 + CS-09 ③OW 决定 commit / push / 发版（版本 +0.0.1，push/发布须 OW 点头）④OW 定夺独立 web profile 是否装 selfnote ⑤T2 已按 OW 决定废弃（不实现），记录在 `.handover/TASKS.md` 文末。
- 关联变更集：CS-dsh-selfnote-lead-20261202-10（awaiting-review，T11 material 预筛）、CS-dsh-selfnote-lead-20261202-09（awaiting-review，T10b 整页控制页）、CS-dsh-selfnote-lead-20261202-08（awaiting-review，T10 地址计算）、CS-dsh-selfnote-lead-20261202-07（awaiting-review，T9）。

## 阻塞
- 阻塞点：无技术阻塞；待 OW 定夺事项见下。
- 等谁 / 等什么：
  - 等 OW 重启 DSH（第三次）、点「浏览器打开」、再点「采纳」——这是 T10 唯一未在人手上走完的一环（测试走 dryRun + headless Edge，没验系统浏览器真弹出、也没验人手点后条目真的从待审里消失）。
  - 等 OW 审 CS-07（T9 提预算+精简）、CS-08（T10 浏览器打开 + 复审修复）、CS-09（T10b 整页控制页），均 awaiting-review。
  - 等 OW 决定是否 commit / push / 发版（当前改动均未提交；版本 +0.0.1，push/发布须 OW 点头）。
  - ~~等 OW 在桌面端点「浏览器打开」确认（初版）~~（2026-12-02T16:10Z OW 实测报错，已按报错修完，见上）。
  - ~~等 OW 审 CS-05 / CS-06~~（2026-12-02T12:35Z 已全部审核通过，status→verified）。
  - ~~数据恢复待定夺~~（2026-12-02T12:11Z 已办：备份 + 导回 11 条 approved，排除 f4aia60xd）。
  - 独立 web profile 是否装配 selfnote 待定夺（当前 GUI 走 desktop，功能已可用）。
  - 对外发布状态（npm latest / GitHub Release）此前复核 exit 126（shim/权限），以 git tag + 快照为准，需 OW 实机点验。

## 上次交接
- from：lead / to：lead
- 摘要：OW 先在桌面端点「浏览器打开」报错→修地址来源（服务端四路自取 + 宿主令牌，CS-08）；重启后 OW 回「打开了，但是是 harness 主页」→查证 DSH 前端根本没有 URL 路由，遂自制整页控制页 `/api/selfnote/page`（CS-09，零外部资源、不内联 token、六页签）。全量 9 条全绿，含新建 `tests/web-page.mjs` 真跑页面脚本 16 项。**未验：人手点按钮真弹出、且点「采纳」条目真消失**。真机 bug 补了三个——`h()` 吃数组白屏、`disabled:false` 写成属性导致按钮全禁用（OW 实测报的）、`pathToFileURL`。T9 仍待审，T6/T7/T8 已 verified。B/C 档冻结。
- 时间：2026-12-02T16:55Z
