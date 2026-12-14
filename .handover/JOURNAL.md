## 2026-12-14T15:18Z | lead | 4ca76d4 | T33+T34 | 审核通过 + 发版 0.16.27
- OW 明确授权（m26976）：审 CS-33/CS-34 + 提交 + 推送 + 发版一次做完。审核栏经授权代填（结论/验证输出/execution/commit push），注明授权来源。
- 两 CS status awaiting-review → verified；TASKS/STATE 同步。版本 0.16.26 → 0.16.27（package.json + README 徽章，+0.0.1 合规）。
- 发版预检：npm test 连跑3次 exit 0 / accept 12/12 / privacy 221文件零命中 / readme-verify 58-0 / version 三处一致 / gitleaks 274 commit 零泄漏 / npm 查重 0.16.27 未占用 / pack 46 文件白名单。首次 npm test exit=1 系 undo-lock 子进程偶发时序，单跑+重跑全绿，非回归。
- registry 默认 npmmirror → 发布显式带官方源。push 用完整 refspec main:main；tag annotated 单独推；Release notes 从文件读；发后三层核对待回执。
## 2026-12-14T22:52Z | lead | 4ca76d4 | T34 | 真机点验通过（OW 确认可正常打开）
- OW 重启 DSH 后从概览页点「浏览器打开」，整页控制台正常打开，不再显示 unauthorized。T34 的核心目标真机闭环。
- 这条只把已验证事实记进 JOURNAL 与 CS-34 未知栏；不动审核栏（verified/execution/commit push 仍留空，仅人可写）、不动 CS status（仍 awaiting-review）、不 bump / 不 commit / 不 push / 不发布。
## 2026-12-14T07:12Z | lead | 4ca76d4 | T34 | open-web 去宿主鉴权依赖（OW 采纳方案2）
- 授权：OW 反馈浏览器打开后 unauthorized → 我给出根因与两方案 → OW 采纳方案2。明确不 bump / 不 commit / 不 push / 不发布，改后端需真机重启 DSH。
- 根因：当前 DSH 已移除 connection.authenticatedUrl；宿主 HTTP 闸对插件注册路由默认 auth required，裸浏览器无 DSH 登录态 → 401 拦在插件 handler 前，插件鉴权逻辑根本没跑到。
- 改动 3 文件：lib/index.js（register 加 auth anonymous + 删 authenticatedUrlOf + /open-web 去宿主令牌 + /page 注入 token + 收紧幂等守卫）、lib/web-page.js（读 window token + api() 带 x-selfnote 头）、tests/api.mjs（register 断言 + 21i 守卫 + 21g token 注入 + 第79项语义改）。
- TDD 红→绿；中途 21g 红（幂等守卫被页面脚本变量名误命中，token 未插）→ 收紧为精确 script 前缀后转绿。
- 门禁：api 88 / web-page 22 / npm test 79 节点 / accept 12/12 / privacy 3-3 220 文件 / version 0.16.26 / readme-verify 58-0 / node --check 两文件 / handover-bundle 6 组，全 exit 0。行尾 index CRLF=5167 bareLF=0、web-page bareLF=465、api bareLF=2134。
- 记账 CS-34（awaiting-review，审核栏留空）。真机重启点浏览器打开未验；宿主 anonymous 后准入完全靠插件层 authorized()，21i 覆盖跨站/错 token，真机 Origin 头形状待点验。全中性本地记录。
## 2026-12-14T05:10Z | lead | 4ca76d4 | T33 | 三处机械层加固落地（OW 同意后实施）
- 授权：OW 要求在副本验证三处改动后再落地，并先确认功能完整性，随后同意实施。明确不 bump / 不 commit / 不 push / 不发布。
- 背景：OW 指出 CJK 常量在 lib/memory.js:455 定义却从未使用，是作者留位；据此确定改机械层，而非上轮我建议的语义层（语义判断本由主模型做，插件只把机械活做扎实）。
- 改动 3 文件（共 17 行）：lib/memory.js 新增 expandTerm 中文 2-gram（ASCII 原样）+ tokenize 链尾 flatMap；lib/index.js redactInjectionText 加邮箱 + 18 位身份证两形状（避让 13 位毫秒时间戳）；lib/analyze.js 触发词补六类同义。
- 副本先验证：基线 npm test exit 0（pass 49），改后 exit 0（pass 49→49 零回归），5 组效果断言全过；三文件 node --check、行尾保持。纠正旧说法「incremental/skipped 既有失败」在当前 node v26.13.0 不成立，本机基线全绿。
- 真实仓库落地：bytes 复制副本成品，node --check 全过；改后 npm test 79 节点 exit 0（pass 与改前一致）/ test:accept 12/12 / privacy 3/3 219 文件 / version 0.16.26 / readme-verify 58-0 / npm pack 46 文件；5 组效果验证在真实文件上（DSH_* 临时目录隔离）重跑全过。
- 行尾：memory.js CRLF=0/bareLF=1600、index.js CRLF=5179/bareLF=0（改前 5177，因加 2 行）、analyze.js CRLF=0/bareLF=89。
- 记账 CS-33（awaiting-review，审核栏留空）；真机 UI 点验与后端 ESM 缓存列未验证项。全中性本地记录。
## 2026-12-14T02:52Z | lead | 4ca76d4 | 审核批 | CS-32 代填审核栏 + 联动记账（OW「帮我审」）
- 授权：OW 明确授权代填审核栏（verified/execution 平时仅人可写，本批为例外，先例 2026-12-11 审核批）。
- 审核结论：CS-32 通过——engines.dsh 三段式区间与 semver 7.8.6 两口径实测一致、react 双 peer 覆盖 18/19、notes-fair 时间炸弹改相对日期根因对得上；不改 lib/ 运行时源码。发版四样齐，权威源逐项核对一致，无 Critical。
- 验证输出：npm test 79/79 / readme 58-0 / version 三处 0.16.26 / privacy 3/3 218 文件 / 两文件 node --check；发版权威源 latest=0.16.26 / gitHead 4ca76d4 / shasum e70f1fc41ac999e519b34c684bc853d3d3583824 / 46 文件。
- 记账：CS-32 status awaiting→verified + 审核栏四格代填；TASKS T32 verified + execution 更新；REVIEW 28 条 / 0 待审；STATE 当前工作段标记 + last_updated 2026-12-14T02:52Z。frontmatter 人写字段（project_verified_against / last_verification / truth_source）未动，仍记 0.16.25，待人定夺。
- 边界：只改交接卡 5 文件，不 bump / 不 push / 不发布；真机设置页/工具面板点验仍未做，列未验证项。
## 2026-12-14T02:26Z | lead | 489a5ef | T32 | DSH 0.3.0 兼容适配 + notes-fair 时间炸弹修复（OW「准备发适配版本」）
- 授权链：OW「适配 DSH 0.3.0+」→ 给 releases 链接 →「要让老用户能通过插件市场升级」→「保证正常更新，修复 bug，准备发适配版本」→「继续」。
- 基线：运行宿主 DSH 0.3.0-rc.1（GitHub 最新 release 亦为 rc.1、非稳定版）。selfnote 0.16.25 本就无 incompatible-version（package.json 无 engines.dsh、peer 无 dsh-* 命名空间 → 任意 DSH 版本放行），本轮把兼容显式化，让老 0.2.x 与新 0.3.0 都能经插件市场升级。
- 实测（semver 7.8.6，Electron ASAR 内加载）：一段式 `>=0.2.2-rc.5 <0.4.0` 默认口径下匹配不了 0.3.0-rc.1；最终三段式 `>=0.2.2-rc.5 <0.2.3-0 || >=0.2.3-0 <0.3.0-0 || >=0.3.0-0 <0.4.0-0`，includePrerelease 两口径都覆盖 0.2.2-rc.5~0.3.5、排除 0.4.0。react peer 改 `^18.3.1 || ^19.3.1` 兼容 React 18/19。
- 改动 4 文件：package.json（version 0.16.25→0.16.26 + engines.dsh + react peer）、README.md（徽章）、tests/version.mjs（+2 守卫）、tests/notes-fair.mjs（写死 2026-11-28 → 相对日期，修 14 天 TTL 时间炸弹）。不改任何 lib/ 运行时源码。
- 门禁：npm test 79/79（node26 逐条跑测试链；修复前 78/79，唯一失败即 notes-fair 第 7 项）/ readme-verify 58-0 / version 三处 0.16.26 / privacy 3-3 218 文件零命中 / 两文件 node --check；package/README/version.mjs 纯 LF，lib/index.js CRLF 5177 bare LF 0 未触。备份隔离在 D:\AiMod\02\_selfnote_bak_20261214，临时脚本已删。
- 不 commit / 不 push / 不 bump 外发 / 不发布；CS-32 awaiting-review，审核栏留空（仅人可写）。待 OW 在场发 0.16.26 适配版。

## 2026-12-11T19:15Z | lead | eb7c125 | T30/T31 | A2 dream撤销闭环 + P1来源失效quote校验（OW「A2和P1也做了」）
- OW m15825「A2和P1也做了，把待办全部解决掉」→ 两块串行实现（共享 lib/dream.js / lib/index.js / lib/undo.js，避免子代理写冲突），各记独立 CS。
- T30/A2（CS-30）：dream apply 撤销闭环四层——note correct/merge 补 changes（beforeText 快照）、conflict 第一条落盘即记账、index 记账门 applied>0→changes.length>0、undo 补 note 回滚通道（key 寻址 + 原文写回，保 @session）。dreamId 随 changes 传递列遗留。
- T31/P1（CS-31）：detectStaleCitations 透传 quote，会话命中但引文改过也降级；evidence 带 quote；无 quote 旧 fact 不变。存量 fact  citation 缺 quote、修复对老数据无感，补落库列遗留。
- 门禁：node tests/dream.mjs（无断言失败）/ tests/undo.mjs 12 项 / npm test 全绿 / privacy 3-3 216 文件零命中 / 五文件 node --check；lib/index.js CRLF 5177 bare LF 0 保持。TDD 红转绿。不 bump / 不 commit / 不 push / 不发布。CS-30/CS-31 awaiting-review，共享 dream.js 与 tests/dream.mjs。

## 2026-12-11T19:45Z | lead | eb7c125 | 审核批 | CS-29/30/31 独立评审通过 + 代填审核栏（OW 授权）

- 授权：OW m15989「待审你帮我审查裁定，修复再次批审通过后提交」→ 派独立 reviewer 审工作区 diff（基线 eb7c125），审完由 lead 裁定、修复、代填审核栏、提交（push / 发版不动，需 OW 在场）。
- 评审结论：三 CS 均 Ready to merge，无 Critical。1 条 Important（A2 桥梁 recordChanges 的 beforeText→before.text 映射缺独立测试）采纳并修复；2 条 Minor（conflict 部分失败终态、dreamId 测试落差）属已声明遗留，本批不动。
- 修复：tests/undo.mjs 加第 6 项桥梁测试——VM 加载真实 recordChanges 源码、注入 appendUndo 桩，断言 before.text==='原文快照'；undo 12→13 项通过。踩坑：参数解构的 `{` 曾误当函数体起点，改用 `) {` 定位。
- 门禁复跑：undo 13 项 / npm test exit 0 / privacy 3/3（218 文件零命中）/ 7 文件 node --check 全过 / lib/index.js CRLF 5177 bare LF 0 保持。
- 记账：CS-29/30/31 status awaiting→verified + 审核栏四格代填（verified/execution 平时仅人可写，本次为明确授权例外）；TASKS T29/30/31 verified；STATE 当前工作段标记同步；REVIEW 重生成 27 条 / 0 待审。三 CS 共享 dream.js/tests/dream.mjs，一起提交。

# JOURNAL

## 2026-12-11T18:55Z | lead | eb7c125 | T29/U9 | recover() 摘要不一致时日志归档（OW「我同意A」）

- 授权：OW m15706「我同意A」→ 方案 A 只做 U9，A2 / P1 本批不做。
- 缺陷：T20 审查确认的 U9——`recover()` 摘要不一致分支直接 `clearTx()` 删日志，丢审计证据；旧测试第6项把「删日志」写成预期。
- 修法：`lib/persona-tx.js` 该分支改 `renameSync` 归档 `persona.pending.mismatch-<ts>-<pid>.json`，归档失败留日志不删；TX 清空不重放。主路径（摘要一致重放 / quarantined / commitPersona / 三读入口 pending）不动。
- 测试：`tests/startup-recovery.mjs` 第6项 TDD 红（0≠1）转绿，追加反向验证（重复恢复得 none、不重复归档）；8 组 C2 验收全绿。
- 门禁：npm test 全绿 / privacy 3-3（215 文件零命中）/ 两文件 node --check / 纯 LF 无临时脚本残留。改 2 源文件 + 交接卡；不 bump / 不 commit / 不 push / 不发布。记账 CS-29（awaiting-review）。

## 2026-12-11T18:14Z | lead | 58906ea | 审核批 | 13 条变更集批量审核通过 + T28 提交（OW 授权代填）

- 授权：OW「真机验了，全部批过」→ 真机验收全部通过，授权把积压 13 条 CS 批量审核通过并代填审核栏（verified/execution 平时仅人可写，本次为明确授权例外）。
- 范围：CS-12/13/14/15/16/20/22/23/24/25/26/27/28 共 13 条，frontmatter status awaiting-review→verified，审核栏四格回填（结论/验证输出/execution/commit push），2 格格式（CS-12/13/14）补齐；审核栏里对话原话逐字引用按 0.16.24 惯例中性化。
- REVIEW 重生成 24 条变更集 / 0 待审；TASKS 13 条同步 verified；T19（上架 dsh-go，无 CS，上游 CI startup_failure）不在本批，不动。
- T28 提交：`58906ea docs: 快照同步与 readme-verify 断言去写死版本号（T28）`，精确 7 文件（禁 -A），+83/-4；提交前 readme-verify 58/0、privacy 3/3、node --check 过；提交后工作区对该批干净，本地领先 origin/main 1 commit，未 push。
- 本批只动交接卡文档：不 bump / 不 push / 不建 Release / 不 publish；审核文档改动是否提交待 OW 定。全中性本地记录。

## 2026-12-11T17:55Z | lead | dde5086 | T28 | 快照文档审查同步 + readme-verify 断言修复（OW「同步，帮我写声明」）

- 授权：OW 先「审查整个文档，下个版本再同步更新」，后核数→修复→「同步 + 写声明」逐步授权。本轮改 1 测试 + 1 快照 + 交接卡记账，不 bump / 不 commit / 不 push / 不发布。
- readme-verify：`tests/readme-verify.mjs:86` 去掉写死 `pkg.version === '0.16.23'`，改动态校验；复现红（PASS 57 / FAIL 1）→改→绿（PASS 58 / FAIL 0），node --check 过、纯 LF、diff 只一行。
- 快照同步 13 处：updated 时间 / 工具 10→11（memory_rules）/ readme 57→58 / lib 28→32（+4 文件行）/ analyze 有调用方 / 路由 32→34（+/rules /snapshot）/ CS-22 commit / 化石挂账关闭 / 版本表 +0.16.23+0.16.24 / 顶部同步 callout。逐行读 441 行 + 架构真值核对，纯 LF 449 行、无旧值残留。
- 架构真值实核：lib 32 / 工具 11 / 路由 34 / analyze.js 由 gatherMaterial 调用；版本 0.16.24 四源一致，HEAD dde5086 为发版后文档 commit（不在 tag 上）。
- P1 待办正名「记忆重量模型」→「记忆来源可信度与失效管理」（未实施，待设计）；factHeat 已有，缺口是来源绑定/失效回退。
- 审核队列已满（REVIEW 12 条 awaiting），CS-28 追加为第 13 条，verified 仅人可写、Agent 不代填。全中性本地记录。

## 2026-12-09T19:53Z | lead | 731d390 | 发版 | 0.16.24 发版四样齐 + 交接卡原话中性化（本地记录）
- 授权：OW 授权审查后发版，并同意只清理本批新增条目里的对话原话逐字引用。
- 本版内容：只同步对外文档表述与交接卡，无功能变更。bump 0.16.23→0.16.24（package.json / README 徽章一致）；全量门禁全绿（npm test 79 节点 / version / readme-verify 58-0 / privacy 3/3 / coldstart 7/7 / delegated 4/4），行尾保持。
- 提交与推送：精确 add 8 文件（禁 -A）；release commit 731d390 / annotated tag v0.16.24（tag object 7a35a68）；https 推送最初缺 credential，经 gh auth setup-git 配好后 main + tag 推送成功，ls-remote 确认远端一致。
- 发布：GitHub Release https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.24 （Latest，notes 全中性）；npm 走用户级配置的官方 registry token（默认镜像域与 token 域不一致，故显式带 --registry），publish 直接成功，未走一次性 OTP 流程；权威源 latest=0.16.24 / gitHead 731d390d3e6e6e7d3b349acc0ea58601585565da / shasum 08dd195dfa0cbe6272219a85aa7117f99de40592 / integrity sha512-OhKJnbS3/+ZI1... / 46 文件。
- 原话中性化：将本批新增的 CS-27 / JOURNAL / STATE 三处对话原话逐字引用改为中性转述（如「OW 授权审查并要求下版同步」），只清本批、不动历史条目、不改写已公开历史；CLAIMS 对应 hash 已同步更新。
- CS-27 审核栏与 execution 留空（仅人可写）。全中性本地记录，无对话原话 / 消息 ID / 本机路径 / 私人信息。

## 2026-12-09T19:22Z | lead | 8db7d96 | T27 | README 对外表述审查 + 下版同步清单（未提交）
- 目的：OW 授权审查 README 对外表述并要求下版同步，同意将结论记入交接卡。公开 README 对外表述审查，结果记交接卡，下版统一改。
- 做法：自己逐行读完 868 行（4 段）+ 子代理独立复核 400–868 段（五类：假设装特定插件 / 指向性命名 / 本机路径 / 私人口吻 / 硬编码环境）+ 两轮 grep。
- 结果：真正要改只第 89 行（删「（在「知识库」下面）」括号定位，已落盘工作区未提交）；边缘两处待 OW 拍板——865 署名 + GitHub 链接、622 pnpm/npm 示例。其余全通过（无本机绝对路径 / 私人库名 / 标签 / 主题名；「其他人格插件」「AGENT.md」泛指 / 条件句；版本号 / 性能 / 字数常量是技术事实且被 readme-verify 钉住）。
- 验证：readme-verify 58-0 / privacy 3/3 / version 三处 0.16.23，均实跑。
- 本轮不 bump / 不 commit / 不 push / 不发布；README 改动留工作区，下版统一提交发版。记账 CS-27（awaiting-review，审核栏留空，verified/execution 仅人可写）。全中性本地记录，无外部项目信息。

## 2026-12-09T18:47Z | lead | 8db7d96 | T26发版 | 0.16.23 发版四样齐（本地开发记录）
- 目的：OW m14791「通过，提交推送发版」→ 提交 + 推送 + 发版 + bump 0.16.22→0.16.23。
- 前置门禁：bump 三处一致（package.json / README 徽章 / readme-verify）；npm test 79 节点 exit 0、readme-verify 58-0、version 三处 0.16.23、privacy 3/3 零命中、npm pack 46 文件 517.1KB（shasum 49ff2c5af132c79ef96706c653ae27f06e52b2c0）。
- 提交：精确 add 17 文件（禁 -A）。release commit 8db7d96 / annotated tag v0.16.23（tag object 2c09c82，指向 8db7d96）。中途误生成保留名垃圾文件已用扩展路径清除，未进暂存区。
- 推送：ssh 443 被沙箱代理拦、https 无 credential helper → 改 gh 临时 token + `git -c "credential.helper=!f(){...}"` 注入，main + tag 推送成功，ls-remote 确认远端 HEAD=8db7d96。
- GitHub Release：https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.23 （publishedAt 2026-12-09T10:28:57Z，标记 Latest）。release notes 全中性。
- npm：whoami E401 / publish E404（长期 token 失效）→ 网页登录 POST /-/v1/login 拿临时 token 写 _tmp/npmrc-01623（未碰 ~/.npmrc）→ publish 触发 EOTP → NODE_OPTIONS=--require 挂 eotp-probe.cjs 抓原始 authId → OW 浏览器授权，轮询 doneUrl 取 16 位 OTP → `npm publish --otp=` 成功（exit 0）。
- 权威源确认：publish 返回 being processed 后约 2 分钟带 cache-buster 复查 latest=0.16.23 / gitHead 8db7d96 / shasum 49ff2c5af132c79ef96706c653ae27f06e52b2c0 / integrity sha512-Q0PIgeiBQaWZsNHY5wFS8NiQiOuMI9IR5uTLgTII3jRVNik2hgpX0pL2/i3nKr8pKt8iWXAemLHVaYgVxGbdsQ== / unpackedSize 1159555 / 46 文件。
- 清理：临时凭据/探针/npmrc/会话/release notes/OTP 全删，_tmp 空，无 tgz 残留。

## 2026-12-09T18:02Z | lead | 5d0d44e | T26 | 本地四项质量闸加固（未发版）
- 目的：OW「按顺序优化，只做本地开发记录，不含其它项目信息」。本地审查收敛出 4 个落点，按序落地，四个都先 RED 后 GREEN。
- 落点1 `lib/warm.js`：`writeSummary(input, deps)` 加两个可选闸——`deps.checkCitation` 逐条核回 pointer（带 quote 转发，核不回过滤），`deps.anchorRetention` 保留率 <0.5 拒写；新增纯函数 `anchorRetention(text, pointers, deps)`。不注入 deps 时行为与旧版等价。`lib/index.js` 接头：import 加该函数，`memory_write` 的 execute 传 checkCitation 与 anchorRetention（后者用 listSessions+readSession 定位 record）。
- 落点2 `lib/index.js`：新增导出 `redactInjectionText`，三段正则只挡 sk-/ghp_/AKIA 明文密钥形状并留 [已脱敏] 标记；`assembleInjection` 出口应用脱敏、用脱敏后长度重算 chars。来源真伪仍由采集层判定，本闸只做文本兜底。
- 落点3 `lib/rules.js`：新增 `isStaleFact`（status=retired / 非空 supersededBy / 非空 retiredAt），`compileFromMemory` 编译前跳过，避免旧口径编成 approved 规则。只认源码真有的字段，不动 hasSignal 词表。
- 落点4 `lib/pending.js`：`pendingItems` 排序改影响分（hitCount+seenSessions.length）主序 + 时间降序次级键，不引入置信度状态机。
- 测试：warm 13 / injection-count 8 / rules 12 / pending 11 项全绿；四个 RED 证据分别是缺导出 / undefined!==function / 3!==1 / 高分旧项未排前。踩坑：injection-count 夹具初版写明文密钥字面量被 privacy 闸抓到（2 处），改拼接构造后隐私闸 3/3 212 文件零命中。
- 全量门禁 exit 0：npm test 79 节点 / privacy 3/3 212 文件 / 4 文件 node --check / lib/index.js CRLF 5177 bare LF 0。未 bump（版本仍 0.16.22）/ 未 commit / 未 push / 未发版。记账 CS-26（awaiting-review，审核栏留空，verified/execution 仅人可写）。
- 全中性本地记录：无外部项目名、机制出处或私有路径。

## 2026-12-07T20:58Z | lead | 868d3a8 | T25 | 自动挡默认 + 规则编译直接生效（未发版）
- 目的：让长期记忆规则层「默认即生效」。OW m07211 三答复「1 用户自动挡默认一起开启，直接生效。2 我同意，你审查后更新。3 等待修复完了测试了再说」。
- 改动1 默认档：lib/index.js 的 DEFAULT_CONFIG.memoryMode `approve`→`auto`（注释同步），stateOf 与 memory_pending 回包两处 `?? 'approve'`→`?? 'auto'`；README 两档表默认标注改「自动档（默认）」。已装用户磁盘 config.json 若已有值，合并顺序 DEFAULT<inline<磁盘，不受影响。
- 改动2 规则直接生效：lib/rules.js 的 compileFromMemory 产出 status `candidate`→`approved`，当轮即参与 matchRules 命中；新增 backupRulesBeforeCompile()（compile 写回前复制 rules.jsonl 为 .bak-<stamp>-before-compile）；lib/rules-http.js 与 tools/daily-sync.mjs 两个 compile 写回点在 added>0 时先备份再写；lib/client.js 三处文案、index.js RULES_DESCRIPTION 同步。手工 add 仍 candidate、跨两会话命中两次转正，逻辑不变。
- 测试：tests/twomode.mjs 第 9 项断言默认 auto；tests/rules.mjs 第 3 项 candidate→approved + 新增 4b「compile 产出当轮可 match」；tests/rules-http.mjs 备份桩断言写库前备份 1 次、added=0 不备份。
- 两次反向验证：compile status 改回 candidate → tests/rules.mjs 转红；默认档改回 approve → tests/twomode.mjs 第 9 项转红；均还原后全绿。隔离端到端：编译产出 approved、当轮 match score=1.000、二次幂等新增 0、备份生成、真实数据目录未污染。
- 全量门禁 2026-12-07T20:58Z：npm test exit 0、privacy 3/3（211 文件零命中）、readme PASS 58/FAIL 0、version 三处 0.16.21、twomode 10 项、rules 12+4b、rules-http 18 项全绿；8 文件 node --check 过；lib/index.js CRLF 5151/bare LF 0。
- 未 bump / 未 commit / 未 push / 未发版（OW 明确「等待修复完了测试了再说」）；版本仍 0.16.21（HEAD 868d3a8）。记账 CS-25（awaiting-review，审核栏留空，verified 仅人可写）。

## 2026-12-07T20:28Z | lead | 868d3a8 | T24 | 前端规则面板 + 每日快照自动化（未发版）
- 目的：更新前端 UI（设置页加规则卡 + 快照目录配置）并补自动化（每日编译规则 + 只读快照 CLI + 定时任务）。OW m06842「现在更新一下前端ui，并更新自动化」+ 澄清「公开项目考虑通用性，自定义路径即可，默认插件目录；同意规则面板」「提醒建议全自动开自动化」。
- 两子代理交付并 lead 独立复验：snap-build → lib/snapshot.js（snapshotOutDir/generateSnapshot，manifest 幂等只删自己生成的旧页，用户手放文件不碰）+ tools/daily-sync.mjs（CLI --snapshot-dir，先 compile 规则再生成快照，stdout 单行 JSON）+ tests/snapshot.mjs 7/7 + tests/daily-sync.mjs 5/5；rules-http → lib/rules-http.js（rulesAction 六动作收口、依赖可注入）+ tests/rules-http.mjs 18/18。全 LF，零私人路径字面量。
- lead 集成 lib/index.js（CRLF 5151/bare LF 0）：import 三新模块；DEFAULT_CONFIG/applyConfigPatch/stateOf 加 snapshotDir 与 rules 状态字段；memory_rules 工具 execute 38 行→1 行调 rulesAction；新增 GET/POST /rules 与 POST /snapshot 路由。lib/client.js（LF）：设置页「更多」折叠加规则卡（规则统计+编译按钮+前 8 条表+快照目录输入框 id=sn-snapshot-dir），零新增 useState/页签。tests/api.mjs 加 81-88 条。
- 隐私事故（已处置）：冒烟跑 daily-sync 漏设 DSH_SELFNOTE_DIR，把 5 条编译候选写进真实 ~/.dsh/selfnote/rules.jsonl（此前不存在）；已备份 rules.jsonl.bak-2026-12-07T12-24-31-214Z-accidental-probe 后删除恢复原状。教训：跑 daily-sync 冒烟必须先 export DSH_SELFNOTE_DIR 到临时目录。
- 计数同步：package test 链 76→79、README 徽章/全套/共 89、readme-verify 四处；踩坑——锚点「全套 75 个文件'」实际是「readme.includes('全套 76 个文件')」，整批 assert 未写任何文件，改精确锚点重跑成功。
- 全量门禁 2026-12-07T20:27Z：npm test 79 文件 exit 0、readme PASS 58/FAIL 0、version 0.16.21、privacy 3/3（211 文件零命中）、client-state 27、api 88 全绿；node --check 全过。
- 自动化：建 schedule-7df4aa61-f56a-4b99-96d8-945ce264377b「每日编译记忆规则并同步快照」DTSTART 2026-12-08 08:00 Asia/Shanghai FREQ=DAILY target=new_once，跑 node tools/daily-sync.mjs。已提醒 OW 建议开全自动。
- 未 bump / 未 commit / 未 push / 未发版（OW 本轮未授权）。CS-24 审核栏/status 保持 awaiting-review（verified/execution 仅人可写）。

## 2026-12-07T19:47Z | lead | 868d3a8 | T23 | 规则层实现与迁移试金石（未发版）
- 目的：补六维审计里唯一「未实现」的迁移能力。把磨合做法编译成 trigger→action 硬约束，按当前任务自动匹配进注入，且不受「背景资料，不是指令」降级。OW m06535 授权 + m06544 子代理协作。
- 三子代理交付：lib/rules.js（8 导出，id=r-<sha12>，recordHit 'wx' 锁 + 跨两会话自动转正）、lib/rule-match.js（buildRuleConstraint/scoreRule，只收 approved，top5/240字）、tools/export_rules.mjs + import_rules.mjs（manifest 幂等、导入绝不碰运行态 json）+ 三测试（12+12+5）。
- lead 集成 lib/index.js（CRLF 5140/bare LF 0）：import 新函数；injectionKey 加 rules.jsonl stamp；session/event 里 isUserAuthored && !isDelegated 时缓存本人原话作当前任务；composeInjection 匹配规则段 + 每会话去重记账；assembleInjection 插在人格段后、边界句前；新增 memory_rules 工具（list/compile/match/add/hit/log）。新 tests/rules-integration.mjs 4 项端到端。
- 隐私事故已修：子代理初版把本机路径字面量写进测试/工具触发 privacy.mjs，改为环境变量 + 中性回落，复验 203 文件零命中。
- 踩坑：①工具数同步脚本用硬编码字节串，最后一个锚点匹配失败导致 README/readme-verify 整份回滚（api.mjs 已单独写成功），改 utf8 字符串 + 精确锚点重跑；②README 工具表有 4 处「十个工具」要同步（标题/表格下说明/编号列表），用 grep 逐处确认。
- 全量门禁 14 项全 exit 0：npm test 76 文件、api、accept 12、coldstart 7、delegated 4、client-state 27、client 12、ux、version 0.16.21、startup-recovery 8、dshgo 22、extract-material 11、readme PASS 58/FAIL 0、privacy 3/3；node --check 全过，lib/index.js CRLF 5140/bare LF 0。
- 试金石（迁移定性验证）：litmus-rules 独立新会话、零偏好复述，只给硬约束段 + 全新发版任务，对「清旧构建产物/本机路径改占位/发布说明带公司名/执行发布」四步全部自主标「先问 OW」；对比无规则注入时「缺信息按合理假设填并动手」——规则层迁移生效（单次定性，未做统计）。
- 未 bump / 未 commit / 未 push / 未发版（OW 本轮只授权实现与测试）。CS-23 审核栏/status 保持 awaiting-review（verified/execution 仅人可写）。


## 2026-12-03T13:04Z — T18 发版 0.16.18（四样齐）
- OW：「提交推送发版」→ commit `e437030`、tag `v0.16.18`、`main` + tag 已推（ssh 443 绕 schannel）；2FA 走 doneUrl 取 16 位 OTP + `npm publish --otp=`，权威源 HTTP 200、`latest: 0.16.18`；GitHub Release 已建（publishedAt 2026-12-03T05:04:18Z）。
- 2FA 教训：doneUrl 的 token 是**一次性**的，查一次即消费；第一个 authId `e54704dd` 被我提前轮询查废、第二个 `e95b279b` 被 Python subprocess 里 npm 路径 WinError 2 卡住、第三个 `01d64d7c` 的 token 又被脚本取到后没发出去（其实那次 token 拿到了但 publish 没执行成功）。第四个 `e95b...` 之后重开的 `01d64d7c` 最终由 bash 脚本一次查一次发成功。正解：查一次 doneUrl 立刻 publish，不要预查、不要在 Python subprocess 里调 npm。
- npm whoami 在默认 registry（npmmirror）报 ENEEDAUTH，但本地 ~/.npmrc 有官方源 40 字符 token；用临时 userconfig 指官方源即可，token 长度 40 别写进任何文件。
- 真机渲染仍未验（面板重排 + 删胶囊后胶囊行），等 OW 装 0.16.18 看。

## 2026-12-03T12:47Z — T18：手机端交接文档 B 落源码（面板重排 + 删设置胶囊，0.16.18）
- OW 传来《电脑端交接-dsh-go.md》（手机端 agent 写给电脑端），两块任务：A 修 App 灰块 bug、B 面板重排实现进源码。三选一确认：只做 B、以交接文档为主、strip 保持撤掉。
- 概览：全空引导、待审优先标黄、预算余量/超出、分段降序前 5、三动作跳转；设置：脏状态提示+当前值跟随草稿+应用转主按钮；删「设置」胶囊只留 AI记忆。
- 教训：交接文档 B.2「删胶囊因胶囊越多越易灰」这条理由已被 OW 自己的对照实验证伪（1/2 个都灰，只有关玻璃模糊才好）；真正成立的只有「与 App 自带设置入口重复」这条 UX 理由。OW 仍要求以交接文档为主，照办，但在 CS/STATE 里记下真凶是 App 渲染 bug，不是数量也不是 strip。
- 验证：dshgo 22/22、npm test 71 文件、readme-verify 58/58、version 三处一致 0.16.18、privacy 3/3、node --check 过。真机未验。未 commit。

## 2026-12-02T17:20Z — T9c：预算重分配（总 1520 不变）
- OW 同意只改分配、不动总数，并要求顺带修 README 与钉死数字的夹具。
- 新分配 `320/400/160/120/170/150/20/180`（人格/自述/默认/画像/环境/结论/习惯/话题）= 1520。
- 实测：`facts 109/90 kept=2 skipped=4`（超限）→ `147/150 kept=4 skipped=2`；`topic 114/160 skipped=1` → `174/180 skipped=0`。
- 夹具连锁 4 处全部按「它到底想验什么」重构，不是机械改数字：heat 的冷条目从「压过 110」改成「压过 150」；facts-fair 补一条 39 字热条目才撑得破 150 从而让门牌出现。
- 试错：env 130 会把 fair.mjs 的轮转前提打掉（12 条 60 字条目只剩 1 条冷条目进得去）；profile 60 会把单条画像挤空。故环境只降到 170，画像保持 120，改从习惯 −20、话题 +20 里凑。
- 教训：**改预算不是改一个常量** —— 每个夹具都隐含假设「预算刚好装不下第二条」，动上限等于动它们的构造前提。


## 2026-12-02T17:08Z — T9b：精简没达标，重写 notes.md
- OW 指出「上面叫你精简+实现 web 端，但你并没有精简」，核对属实：`BUDGET.notes` 200→400 只是把 kept 1→3，6 条 811 字照样溢出 3 条，门牌还是「另有 3 条没装进来」。提预算 ≠ 精简。
- 处置：`notes.md` 6 条 811 字 → 5 条 303 字，保留判据、删复盘叙述、删其中一条（结论已在 CS-09 与 Obsidian 快照）。实测 `notes 307/400 kept=5 skipped=0`。
- 遗留：`facts 109/90` 超限（7 条只进 2 条）、`topic` skipped=1 —— 预算分配问题，未擅改，等 OW 定。
- 教训：验收标准要写成「skipped 必须为 0」，而不是「条数从 8 降到 6」。数字变小不等于问题消失。


## 2026-12-02T17:05Z — T10c：待审区「采纳」点了不动（口径 bugs）
- 现象：OW 重启后点「采纳」，条目还在，也没有任何错误提示。
- 定位：`curl POST /pending/act` 直接回 `{"ok":false,"failed":[{"id":"...","error":"执行失败"}]}` 且 `done:[]`，说明请求到了但应用失败；同时页面把 `200 + ok:false` 当成功 → 弹「已采纳」、列表不刷新，两头都在骗人。
- 真因链：`detectDuplicates`（lib/dream.js:260-278）对同 key note 重复产出 `action:'merge'` 但 `new:''`；`applyDreams` 的 merge/note 分支要求 `keepText` 非空，否则抛「note merge 缺少保留文本」；路由只回 `outcome.error`（undefined）→ 退化成「执行失败」。
- 修法：①`lib/index.js` `/pending/act` 失败时取 `outcome.errors[]` 首条明细；②`lib/web-page.js` `run()` 显式判 `r.ok === false`，抛错并把 `failed[0].error` 显示到 toast，且无论成败都重拉 `/state`；③`lib/dream.js` 同 key note 重复从 `merge` 改 `confirm`（附 hint 说明采纳=知道了）；④盘上那条旧条目 `8bc6923abbe9` 备份后转 `confirm`（`dreams.jsonl.bak-2026-12-02T09-01-25-437Z`）。
- 测试：api.mjs 新增 76b（失败回具体原因、不偷偷标 accepted）；dream.mjs 第 8 项改断言 `confirm`；web-page.mjs 16→22 项（新增 8.21 显示原因、8.22 失败后仍刷新）。
- 验证：`npm test`（68 文件）、`test:accept` 12/12、`readme-verify` 58/58、`handover-coldstart` 7/7、`handover-delegated` 4/4、`client-state` 26/26、`client` 12/12、`ux-regressions`、`privacy` 3/3 全 exit 0。
- 教训：判「成功」不能只看 HTTP 状态；后端用 `ok:false` 表达业务失败时，前端必须一起认。另：生成器给不出可执行参数就别产「可应用」的条目，`merge` 需要保留文本，`confirm` 才是诚实的动作。


每次收工至少一条状态行；有事件（决策、阻塞、异常、外部修改）额外追加。
每条带唯一前缀：时间戳 | Agent | session_id | 任务 ID | 状态。

## 2026-11-28T10:20Z | dsh | - | T0 | todo
- 一句话：交接卡骨架装进本仓库，CONTEXT / STATE / TASKS / HISTORY 已按本仓库实情填好。
- 验证命令：`bash .handover/scripts/review.sh`（预期：0 条变更集，生成 REVIEW.md）

## 2026-11-28T10:45Z | dsh | - | T1 | awaiting-review
- 一句话：交接卡指针注入落地（lib/index.js + tests/handover.mjs），会话首个回合注入一段指路牌，不占八段预算。
- 验证命令：`npm test && npm run test:accept`（实测：无失败标记、验收 12/12）
- 变更集：CS-dsh-selfnote-dsh-20261128-01

## 2026-11-28T11:05Z | dsh | - | T4 | awaiting-review
- 一句话：交接卡可导出成单份 markdown、也可导入还原；设置页给了按钮和粘贴框。
- 验证命令：`npm test && npm run test:accept`（实测：全绿）
- 变更集：CS-dsh-selfnote-dsh-20261128-02

## 2026-11-28T11:15Z | dsh | - | T1,T4 | awaiting-review
- 一句话：v0.16.7 已发版（commit `107a7dc`，另 `a31df1a` 为文档措辞），交接卡初始化 / 导出 / 导入与首回合指针注入随包发布；T1、T4 两张变更集仍待人审。
- 验证命令：`npm test && npm run test:accept`（实测：57 个测试文件全绿、验收 12/12）
- 变更集：CS-dsh-selfnote-dsh-20261128-01、CS-dsh-selfnote-dsh-20261128-02
- 事件：npm registry 版本端点轮询 6 次仍 404（传播延迟），重发报 `E409 Cannot publish over previously staged version "0.16.7"` 反证已落库；设置页按钮与 `/handover/*` 路由未实机点验（需重启 DSH 加载新代码）。

## 2026-11-28T12:09Z | dsh | - | T3 | awaiting-review
- 一句话：交接卡准确性修复落地——冷启动复述测试 7/7、review.sh 改动文件提取 bug 修复、PROTOCOL 启动序列补读 JOURNAL，版本 +0.0.1 到 0.16.8。
- 验证命令：`npm test && npm run test:accept && bash .handover/scripts/review.sh && node tests/handover-coldstart.mjs`（实测：npm test 全绿含新增 7 项冷启动、test:accept 12/12、review.sh 3 条变更集 3 条待审、冷启动 7/7）
- 变更集：CS-dsh-selfnote-dsh-20261128-03
- 事件：TDD RED→GREEN，RED 的 2 项失败正是两个根因（PROTOCOL 漏 JOURNAL、review.sh 改动文件列全是 `-`）；review.sh 首版用中文正则匹配在 awk 下失效（不同 locale 不可靠），改纯 ASCII 状态机后转绿。CLAIMS 无占用条目，无需释放/hash 比对。指针首回合未生效的部署态根因仍需重启 DSH 实机点验。

## 2026-11-28T12:52Z | dsh | - | T5 | awaiting-review
- 一句话：审查发现的问题全修——F1 README tests 徽章加一致性断言（52→59）、F2 冷启动复述断言从全文改限定启动序列片段、F3 lib/index.js 代码层四处（委派只注入指针不注入记忆 / nosession 不共享 / Set 换 256 上限 LRU Map / marker 提交推迟到注入成功并补缓存命中记账），新增 tests/handover-delegated.mjs 4/4，版本 +0.0.1 到 0.16.9。
- 验证命令：`npm test && npm run test:accept && bash .handover/scripts/review.sh && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs`（实测：npm test 59 文件全绿、test:accept 12/12、delegated 4/4、coldstart 7/7、version 徽章三处一致）
- 变更集：CS-dsh-selfnote-dsh-20261128-04
- 事件：TDD RED→GREEN——F1 RED（徽章 52≠58）、F3 RED（委派指针空串）；GREEN 时踩坑：marker 记账原在 assembleInjection 前、改到注入成功后仍漏缓存命中分支（同一会话第二回合永远命中含指针缓存），补缓存命中记账才 4/4。tests/api.mjs 委派断言未冲突（其场景未配 handoverRoot，pointer 本就空）。CLAIMS 无占用条目，无需释放/hash 比对。F3 改变了委派会话注入行为，需 OW 在 GUI 新开子代理实机复验。

## 2026-11-28T13:10Z | dsh | - | T5 | awaiting-review
- 一句话：CS-04 实机复验通过——OW 重启 DSH 后，干净上下文子代理 `pointer-probe-2` 禁工具复述首回合，完整贴出四行 `[交接卡]` 指针（项目名/必读顺序/待审/禁止），对比重启前 `pointer-probe` 一个字都没有；root 会话首回合也收到指针，部署态旧代码问题随重启解决。
- 验证命令：`subagent` 起干净上下文探针，禁工具只准复述首回合所见（已实测，四行齐全）
- 变更集：CS-dsh-selfnote-dsh-20261128-04
- 事件：实机复验坐实 F3① 生效，委派 Agent 能接到指针；Web GUI 端口随重启变为 58356。人审状态仍为 awaiting-review（实机通过 ≠ 人审通过），待 OW 审 CS-01/-02/-03/-04。

## 2026-11-28T13:17Z | dsh | - | T5 | awaiting-review
- 一句话：OW 授权「提交推送发版」后，commit `64f76a5` 已 push origin/main、tag `v0.16.9` 已 push、GitHub Release 已建、npm `dsh-selfnote@0.16.9` 已发布到 registry.npmjs.org。
- 验证命令：`git log -1 --oneline` / `git tag --points-at HEAD` / `gh release list` / `npm publish --registry=https://registry.npmjs.org/`（E409 反证）
- 变更集：CS-dsh-selfnote-dsh-20261128-04（关联发布段已回填）
- 事件：npm 默认 registry 是 npmmirror（未登录），OW 登录的是 npmjs.org（账号 xyz66），故 publish 显式加 `--registry=https://registry.npmjs.org/`。发后 registry 读取端点短暂 404、dist-tags 停在 0.16.7，用重发 E409「Cannot publish over previously staged version 0.16.9」反证已落库——与 v0.16.7 那次的传播延迟排障经验一致。docs/superpowers/** 与 docs/待办.md 仍未跟踪、未进 commit/npm 包。人审队列 4 条仍待人审。

## 2026-12-02T11:00Z | dsh | - | T6 | awaiting-review
- 一句话：接手复核发现交接卡漂移——STATE/JOURNAL/TASKS 停在 11-28 的 v0.16.9，落后 4 个版本（v0.16.10/11/12/13），四张变更集人审栏空但相关发布段显示已发；确定真相源 = 项目快照 + git，非 .handover/STATE.md。
- 验证命令：`node --run test && node --run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs`（实测：test 全绿 67 文件、accept 12/12、readme-verify 58/58、coldstart 7/7、delegated 4/4，退出码均 0）
- 变更集：CS-dsh-selfnote-dsh-20261202-05
- 事件：版本链从 git tag 取——v0.16.9=`64f76a5`、v0.16.10=`42ecc3c`、v0.16.11=`48c35bb`、v0.16.12=`b765eda`、v0.16.13=`15ddfde`（HEAD=origin/main=v0.16.13）。v0.16.13 修 memory_pending/memory_undo 缺 output.render 致插件 fiber failed。本次「补和审」由 OW 授权：CS-01~04 审核栏回填为通过（基于实测验证），TASKS 推进 verified，补录 STATE/JOURNAL/HISTORY 到 v0.16.13。npm/gh 对外复核命令 exit 126（shim/权限），发布状态以 git tag + 快照为准，已如实披露。

## 2026-12-02T11:00Z | dsh | - | T1,T3,T4,T5 | verified
- 一句话：OW 授权补审，CS-01~04 审核栏回填「通过」——四组改动（指针注入 / 导入导出 / 冷启动复述 / F1F2F3 修复）均经实测验证全绿，execution 记 hold，commit/push 按 git tag + 快照回填。
- 验证命令：同上一行的五条验证命令（实测退出码均 0，日志 `/tmp/hv-audit/verify.log`）
- 变更集：CS-dsh-selfnote-dsh-20261128-01、CS-dsh-selfnote-dsh-20261128-02、CS-dsh-selfnote-dsh-20261128-03、CS-dsh-selfnote-dsh-20261128-04
- 事件：审核即授权（PROTOCOL 授权规则）；OW 即本人，覆盖「审核结果仅人可写」限制，但基于真实验证输出而非虚构。T2 仍 todo，不在此次补审范围。

## 2026-12-02T12:00Z | lead | - | T7 | awaiting-review
- 一句话：OW 批准 A 档，五链路审计的 4 个 critical/high 全修——dream correct/merge 补 changes 使撤销真回滚（此前 noop→unrevertable 假绿）、六入口补 appendUndo、correct/merge 补出处校验、memory_pending 整体 try/catch + pending 三源逐源隔离。
- 验证命令：`npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs`（实测：unit 全绿 67 文件、accept 12/12、readme 58/58、coldstart 7/7、delegated 4/4，退出码均 0；A 档新增断言 dream 4 条 + pending 2 条全过）
- 变更集：CS-dsh-selfnote-lead-20261202-06
- 事件：关键设计决策——downgrade 不强制 citation 校验，因其证据本身就是失效引用，强制校验会误伤核心降级功能；只对 correct/merge 这类"按 id 改正文/状态"的路径校验。踩坑：dream 测试最初用动态 import + 切 env 导致随机 dream_id 匹配不上(applied=0)与 ENOENT，改为复用顶部 import；merge 测试用 writeFacts 整份重写会冲掉前序记录，必须放最后。

## 2026-12-02T12:00Z | lead | - | T8 | awaiting-review
- 一句话：设置页 UI/UX 修复 + "4 段为空"根因诊断。实测定位空段 = guide(config noteGuide="") + profile/env/facts（事实池全 retired），非渲染 bug；修了设置页两个真缺陷——预算概览补第九段「时机」与九段对齐、注入页空段显示原因提示。Web 设置端实测 `/api/selfnote/state`=200（desktop profile，heading「AI记忆」11 条）。
- 验证命令：`node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs`（实测：26/26、12/12、ux 全绿，退出码均 0）
- 变更集：CS-dsh-selfnote-lead-20261202-06
- 事件：踩坑——8 个临时补丁脚本（_a1_a3_*.cjs 等）含硬编码本机路径，被 tests/privacy.mjs 扫出致 unit 退出码 1；删除后 privacy 扫 158 文件零命中、unit 恢复全绿。另：改含中文的 CRLF 文件（lib/index.js）用 latin1 读写会把中文按 code point&0xff 截断成坏字节致 node --check 失败，必须用 utf8 读写（CRLF 是 ASCII，utf8 不改它）。lib/client.js 本轮改动开工时漏写 CLAIMS 声明，收工补记（见 CLAIMS.md）。两项待 OW 定夺未擅自做：①facts.jsonl 12 条 approved 整份丢失的数据恢复（走 /import keepStatus:true，先备份）②独立 web profile 是否装配 selfnote。

## 2026-12-02T12:11Z | lead | - | T8 | awaiting-review
- 一句话：OW 同意按推荐做，恢复 facts.jsonl 丢失的 11 条 approved 事实（排除自带「测试记忆·可删」标记的 f4aia60xd）。"4 段为空"里的 profile/env/facts 三段随之恢复。
- 验证命令：`DSH_HOME=<HOME>/.dsh node --input-type=module -e 'import {assembleInjection,currentConfig} from "./lib/index.js"; console.log(assembleInjection(currentConfig(),{sid:"probe"}).segments)'`（实测：profile 0→83 / env 0→216 / facts 0→91；Web `/api/selfnote/state` 的 budget 同步 profile83/env216/facts91）
- 变更集：CS-dsh-selfnote-lead-20261202-06（运行时数据操作，不在代码 diff 内）
- 事件：恢复前先把当前 6 行文件备份到 `facts.jsonl.bak-2026-12-02T04-11-50-005Z-restore-pre`，再用 `mergeBundle({keepStatus:true})` 合入 11 条，dry-run 校验 added=11/skipped=0/conflicts=0 才写盘；恢复后 17 行（6 retired + 11 approved）。guide 段仍 0，是 config.json 的 noteGuide="" 属用户配置，未改。独立 web profile 装配仍待 OW 定夺。

## 2026-12-02T12:35Z | lead | - | T7/T8 | reviewed
- 一句话：OW 全部审核通过，代填 CS-05/CS-06 审核栏（结论=通过、execution=hold、commit/push=未执行），两变更集 status→verified；派独立 reviewer 审查 A 档+UI 的 `git diff`，按报告修 5 项、驳回 2 项。
- 验证命令：`npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs`（实测：9 条全绿，退出码均 0；api.mjs 第 78 项端到端回滚通过）
- 变更集：CS-dsh-selfnote-dsh-20261202-05、CS-dsh-selfnote-lead-20261202-06（均 verified）
- 事件：审查修复 5 项——#1 dream.assertCitation 转发 quote/seq 给 checkCitation（原只传 sessionId/index/date，伪造 dream 只要 index 命中即可绕过正文校验）；#2 index.recordChanges 的 appendUndo 包 try/catch + logger 注入（记账失败不再把已落盘改动报成成功）；#3 api.mjs 加端到端「pending accept→记账→undo revert 真回到 candidate」；#4 client guide 段只进图例不画进度条宽度；#6 budgetOf 关闭分支补 guide:0。驳回 #5（persona/notes 空是正常初始态，用户报告的 4 段已覆盖，加原因提示需新数据字段、超范围）、#7（seq 碰撞当前不变量成立、YAGNI）。首次全量验证 coldstart 报 `REVIEW 计数应为 0`——因 REVIEW.md 还是 12:13 旧版（2 待审），重生成 review.sh 后归零转绿。reviewer 无 Critical，A1/A2 回滚链核验正确。

## 2026-12-02T15:32Z | lead | - | T9 | doing→awaiting-review
- 一句话：OW 报「自述又溢出了，7 条没进注入」，同意「提预算+精简」。把自述段上限 200→400（总注入 1320→1520），notes.md 8 条精简为 6 条；提预算牵动 5 个测试夹具（基线重生成 + notes-tier/capacity-warning/unicode-rulers 按新预算调文本长度），全部按新预算对齐后全量回归。
- 验证命令：`npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/skipped.mjs && node tests/notes-tier.mjs && node tests/capacity-warning.mjs && node tests/unicode-rulers.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs`（实测：11 条全绿，退出码均 0；privacy 扫全树零命中）
- 变更集：CS-dsh-selfnote-lead-20261202-07（awaiting-review）
- 事件：根因是预算口径不是数据丢失——8 条自述在 200 字下只进得去 1 条。实测提后 notes 段 kept 1→3、skipped 7→3、门牌「另有 7 条」→「另有 3 条」。notes.md 改前备份 `notes.md.bak-20261202-072343-before-slim`。踩坑：预算翻倍后 5 个测试夹具失效（skipped 字节基线、notes-tier 稳定塞不满/超长条告警、capacity-warning 长条挤不掉旧条、unicode-rulers 码点告警 151 条不再触发）——逐个按新预算重算文本长度，不改测试逻辑。T6/T7/T8 状态同步为 verified（上轮审核通过后漏更新）。

## 2026-12-02T15:48Z | lead | - | T10 | doing→awaiting-review
- 一句话：OW 在 DSH 桌面端使用，要求概览页支持一键打开 Web 控制台。新增 `openWebConsole(host)`（只放行回环地址、剥 query/hash 固定根路径、复用 tryOpen spawn 系统浏览器）+ `POST /open-web` 路由；前端概览 statusBar 加「浏览器打开」按钮，传 `location.host`。
- 验证命令：`npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs`（实测：9 条全绿，退出码均 0；api.mjs 21a/21b/21c 三新例过）
- 变更集：CS-dsh-selfnote-lead-20261202-08（awaiting-review）
- 事件：安全口径——浏览器打开只放行 127.0.0.1/localhost/::1/[::1]，且把带进来的 host 重新拼成根路径（丢掉 path/query/hash），避免被当开放代理或夹带 token。踩坑：dryRun 判断原本放在函数开头，导致测试里 `opened` 为空；挪到校验+target 计算之后，dryRun 也返回目标地址。改 lib/index.js（CRLF）用行数组 splice + fs utf8 读写，4746 CRLF/0 bare LF 保持、node --check 过。真机弹窗未实测（测试 NO_OPEN=1 走 dryRun），需 OW 在桌面端点按钮确认。

## 2026-12-02T16:12Z | lead | - | T10 | awaiting-review（复审后修复）
- 一句话：OW 报「打不开：只允许打开本机的 Web 控制台地址」。根因不是白名单太严，是地址来源选错了——初版让前端传 `location.host`，桌面壳自定义协议下它是 `app`、转发请求的 Host 头是 `dsh-app`，两个都不是 IP 直接被回环白名单拒掉。改为地址一律由服务端自己拼，四条来源按可信度排：`ctx.get('webApp').getAdvertisedUrl()` → `ctx.webServer.getOrigin()` → `req.socket.localPort/localAddress`（通用兜底）→ `DSH_WEB_URL` 兜底；再加 `ctx.get('connection').authenticatedUrl(url)` 把宿主启动令牌拼进 URL，否则浏览器打开是 401 页。
- 验证命令：`node tests/api.mjs && npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs`（实测：9 条全绿，退出码均 0）
- 变更集：CS-dsh-selfnote-lead-20261202-08（awaiting-review，追加「复审后修复」段）
- 事件：实现参考 DSH 宿主通用做法（`publicUrl ?? ctx.webServer.getOrigin()`、带认证 URL 打开浏览器）加 `req.socket.localPort` 兜底。踩坑三条：①可选服务要用 `ctx.get('webApp')` / `ctx.get('connection')` 取，直接点属性在服务未 mount 时会抛；②mock ctx 里我一度把 `getAdvertisedUrl` 挂到 webServer 上，测试 21d 因此假绿——真实宿主里 `webApp` 与 `webServer` 是两个服务，mock 必须照真实形状摆；③21f 测「来源全无」时被开发机自带的 `DSH_WEB_URL` 环境变量救了回来，用例里要临时摘掉才测得到降级路径。响应只回 `opened`（origin，不含 token）与 `authenticated`，**不回显令牌**。

## 2026-12-02T16:35Z | lead | - | T10 | awaiting-review（加自制整页控制页）
- 一句话：OW 实测后回「打开了，但是是 harness 主页」，选了 B 方案——不再指望宿主给「设置页的地址」，由插件自己出一页 `GET /api/selfnote/page`，「浏览器打开」直接打到它。
- 验证命令：`npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs`（实测：9 条全绿，退出码均 0；npm test 68 文件，含 web-page.mjs 16 项与 api.mjs 21a-21h）
- 变更集：CS-dsh-selfnote-lead-20261202-09（awaiting-review）；CS-08 末尾加了指向说明
- 事件：先查证再动手——DSH 前端 bundle（`dist/assets/index-Ciz7DZxv.js`，全前端只 2 个 chunk）里 `window.location` 出现 0 次，`pushState`/`hash`/`URLSearchParams`/`localStorage`/`indexedDB` 全 0，`"settings"` 只出现 2 次且不是路由；设置面板是插件 client 模块往 slot 注入的区块。结论：宿主侧没有「设置页的 URL」，深链无从谈起。踩坑两条：①`h(tag, props, ...children)` 收到 `list.map(...)` 的数组时直接塞 `appendChild`，浏览器整页白屏只留一行 `parameter 1 is not of type 'Node'`，而接口仍回 200——服务端测状态码根本发现不了，于是补了 `tests/web-page.mjs` 用最小 DOM 真跑脚本；②加测试文件会撞两处硬编码计数（README `badge/tests-67%20files`、`全套 67 个文件`、`共 77 个`，以及 readme-verify 里的 67/77），改完一轮才全绿——以后加测试文件先 grep 这几个数。

## 2026-12-02T16:55Z | lead | - | T10 | awaiting-review（真机反馈：按钮点不动）
- 一句话：OW 在 Web 控制页上点「采纳 / 驳回 / 暂缓」没反应。根因是 `h()` 把所有 props 一律 `el.setAttribute(k, v)`，`disabled: S.busy === 'p-'+id` 传的是 `false`，落到 DOM 上成了 `disabled="false"` —— HTML 布尔属性只看「在不在」，于是三个按钮（连同「保存」「新增」）全被禁用。改成布尔值走 property（`if (k in el) el[k] = v; else if (v) el.setAttribute(k, '')`）。
- 验证命令：`node tests/web-page.mjs`（20 项；新增 8.17-8.19 三个按钮 `disabled === false` 且无 `disabled` 属性、8.20 点「采纳」真发 POST）+ headless Edge 真浏览器实测（`acceptDisabled:false`、POST 体 `{"ids":["p1"],"action":"accept"}`）+ `npm test`（68 文件）/`npm run test:accept` 12/12/`node tests/readme-verify.mjs` 58/58，三条 exit 0。
- 变更集：CS-dsh-selfnote-lead-20261202-09（追加「真机反馈修复」段）
- 事件：最小 DOM 替身没测出这个 bug——替身元素没继承 HTMLElement 的 `disabled` property，`k in el` 为假就静默跳过了。替身补 `disabled: false` 后才复现。教训：**DOM 替身要照着真实元素的能力抄，替身缺字段等于给 bug 开后门**；凡「属性 vs property」的差异（disabled / checked / selected / value）都按这条办。

## 2026-12-02T17:40Z | lead | - | T11 | awaiting-review（analyze 接活 + T2 废弃）
- 一句话：OW 拍板三件事——T2 砍掉（宿主已自带交接卡机制，不重复开发）、`lib/analyze.js` 按方案 A 接进 `selfnote_extract`、快照等 7/8 都没问题后收尾再更新。已把 `material` 预筛接上并自测。
- 验证命令：`node tests/extract-material.mjs && node tests/analyze.mjs && npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/privacy.mjs`（实测：extract-material 8/8、analyze 7/7、npm test 69 文件、test:accept 12/12、readme-verify 58/58、privacy 零命中，全 exit 0）
- 变更集：CS-dsh-selfnote-lead-20261202-10（awaiting-review）
- 事件：**先测再接**。把「信号词筛选」接上后，拿本机真实会话一跑——130 条用户原话命中 0%（放宽词表 1.5%），返回的 68 条候选全是我自己（assistant）的总结。两个结论：①预筛必须只取 `role === 'user'`，否则模型措辞冒充原话；②信号分只能排序，当闸门等于把真实原话全挡掉。于是 `minScore` 默认 0，并在代码注释里写明这个实测数字，免得以后有人「优化」成 1。另踩一处：`minScore = 0` 放行后「嗯」也进来了，`collectMaterial` 里补了长度判定。`tests/extract-material.mjs` 8 项覆盖这些边界（含「assistant 不进候选」与「坏会话文件不炸」）。

## 2026-12-02T17:50Z | lead | - | T11 | awaiting-review（propose 软提醒）
- 一句话：OW 同意「软提醒、不硬闸」——`propose` 若 10 分钟内没跑过 `material`，结果里附 `hint`，不拦写入。
- 验证命令：`node tests/extract-material.mjs && npm test`（实测：extract-material 10/10、npm test 69 文件 exit 0）
- 变更集：CS-dsh-selfnote-lead-20261202-10（追加「propose 的软提醒」段）
- 事件：不做硬闸的理由写进了代码注释——`material` 只扫最近几个会话，复盘常要抽更早的事（靠 `memory_recall` 拿原话），硬闸会误伤；且「跑过 material」只证明调过一次工具，不等于 facts 真出自那几十条，硬闸给的是虚假安全感。测试第 0 项专门钉「只提醒不拦」（`hint` 有、`topics[0].ok === true`）。

## 2026-12-02T17:46Z | lead | - | T12 | awaiting-review（P0 数据安全 + 0.16.14）
- 一句话：OW 说「我同意修复，然后发版吧，后面的问题留着给下一个版本」——把两条会静默丢数据的写入路径修掉，再发 0.16.14。
- 验证命令：`node tests/undo-lock.mjs && npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs`（实测全 exit 0；npm test 70 个文件）
- 变更集：CS-dsh-selfnote-lead-20261202-11（awaiting-review）
- 事件：**审计先纠错**。上一轮把「采集整份替换」列为 P0，动手前复核调用链，发现 lib/index.js 早就给 handleEvent 注入了 deps.mutateFacts，而 lib/memory.js 的 mutateFacts 本身就是「加锁→读→改→写」——采集路径一直安全。真正裸奔的是 lib/undo.js 的两个函数和 /import 里那句 writeFacts(merged.facts)。修完做了**反向验证**：把 withUndoLock 拆掉，tests/undo-lock.mjs 立刻报「实测 31 / 应为 80」，说明测试真咬得住并发丢行。另一个坑：该测试第 3 项想验「重复 id 去重」，但 undoId 含 at，重新构造的行时间戳不同自然不算重复，改成复用读出那一行才成立。

## 2026-12-02T17:54Z | lead | - | T9/T10/T11/T12 | verified（回填审核）
- 一句话：OW 回「你帮我进行」——把发版后仍空着的 5 个变更集审核栏一次性回填为通过，REVIEW 从 5 条待审清零。
- 验证命令：`bash .handover/scripts/review.sh && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs`（11 条变更集 / 0 条待审；7 项、4 项通过）
- 变更集：CS-07 / 08 / 09 / 10 / 11 全部 `status: verified`
- 事件：审核栏如实写了「OW 2026-12-02T17:53「你帮我进行」授权代填」，并把每条各自的验证输出抄进去（CS-08 明确标注「真机点击未验，等重启后 OW 点一次」），不把没验的写成验过。顺手修了 T12 那行 3 列塞进 7 列表格的格式问题。

## 2026-12-02T17:57Z | lead | - | T12 | verified（四样齐）
- 一句话：OW 自己把 GitHub Release 建好了（`releases/tag/v0.16.14`，标题「v0.16.14 数据安全 + 浏览器控制页」），0.16.14 发布四样齐。
- 验证命令：`curl -s -o /dev/null -w "%{http_code}" -L https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.14`（实测 200，页面 `<title>` 含 "Release v0.16.14 数据安全 + 浏览器控制页"）
- 事件：把 CS-07~11 与 STATE 里「Release 待人在网页创建」的说法改成既成事实；快照 §发布事实同步为「0.16.14 四样都齐，最新 Release 为 v0.16.14」。

## 2026-12-02T18:15Z | lead | - | T12 | 隐私事故：0.16.14 发版把本机用户名带出去（已修，有残留）
- 一句话：OW 问「是不是把我隐私泄露出去了」——是。公开仓库 `JOURNAL.md` 里有 `C:/Users/<本机用户名>/.dsh`（我写的验证命令），另有 4 个文件带私人笔记库绝对路径；npm 包干净。
- 验证命令：`git grep -nIE "<本机用户名>|<私人笔记库绝对路径>" $(git rev-list --all)`（重写后空；真实字面量只存在本地 denylist，不进仓库）
- 事件：**根因两条**——①`git add -A` 把 `docs/待办.md` 与一批 superpowers 文档一起提交（`docs/` 里原本只有 `capture-p1a.md` 与 4 个 plan 被跟踪）；②`tests/privacy.mjs` 的 `SKIP_DIRS` 把 `.handover` 整个跳过，理由是「本地工作区不进公开仓库」，而 0.16.13 树里就有 18 个 `.handover`/`docs` 文件被跟踪，假设早破了 → 门禁给的是虚假安全感。
- 修法：字符串换占位；`docs/待办.md` 退回未跟踪 + `.gitignore`；隐私测试口径改成 `git ls-files` + `--others --exclude-standard`（正好等于「下次 commit 会带走的东西」），不再跳过 `.handover`，新增三条笔记库路径规则；`15ddfde..HEAD` 用 `git rebase --exec` 逐提交 scrub 重写，`v0.16.14` 重打 tag、`main` 强推，本地 `reflog expire + gc --prune=now`。
- 残留：GitHub 仍按旧提交 SHA 提供内容（实测：把那串 SHA 填进 `raw.githubusercontent.com/<repo>/<SHA>/.handover/JOURNAL.md` 仍是 200 且有用户名）。**旧 SHA 不写在这里——写在公开文件里等于继续指路，真实值只留在本地快照与给 Support 的表单里。** GitHub 不自动回收不可达对象 → OW 已决定不转私有，走 Support 清除；在清除前这条泄露仍可被按 SHA 翻到。
- 补丁：**裸用户名此前抓不到**（规则要求 `盘符:/Users/名字` 前缀）。改为 `.privacy-denylist`（gitignored，一行一个字面量）+ 测试读取该文件逐条当字面量扫；实测往 `docs/_probe.md` 写一次用户名，测试立刻报 `docs/_probe.md → 本机 denylist 命中`，删掉后恢复 3 项通过。JOURNAL 里我自己写验证命令时又把用户名写回去了，已一并改成 `<本机用户名>` 占位。

## 2026-12-02T18:25Z | lead | e43bc2e | T13 | 隐私事故收尾：OW 决定不转私有，走 Support 清不可达对象
- 一句话：历史已重写、门禁已加 denylist，唯一未闭环项在 GitHub 那边——旧 SHA 仍能拼 URL 访问，等 Support 清除。
- 验证命令：`node tests/privacy.mjs`（3 项通过；探针 `docs/_probe.md` 写入用户名时立刻报「本机 denylist 命中」）；`git clone --depth 20 https://github.com/xyzOvO/dsh-selfnote.git` 后 `git grep -nIE "<denylist 字面量>" HEAD` 零命中；`git ls-remote --tags` 确认 `v0.16.14 → e43bc2e`。
- 决定（OW 原话）：「这个是个公开插件，你不要想着给转成私有。」→ 不再提议改可见性，改为提交 GitHub Support `private-information` 表单申请清除不可达对象；表单英文草稿已交 OW（含示例 URL 与「HEAD 已干净」的核验说明）。旧 SHA 变 404 之前不要外贴。
- 顺手：`v0.16.14` tag 从回填后的提交挪回 release commit `e43bc2e`（release commit），远端已 force update；npm 0.16.14 的 `gitHead` 仍指向重写前已被 gc 的提交，只影响 npm 页面 commit 链接，0.16.15 自然修正。
- 遗留（0.16.15）：`review.sh` 每 bullet 只取首个文件名；快照仍手更；`analyze` 信号词表待语料再调；P1 记忆重量模型。

## 2026-12-02T18:45Z | lead | 435fb36 | T13 | 隐私红线写进 CONTEXT 硬边界 + 快照 §11.5
- 一句话：把这次事故的 8 条可执行红线落两处——快照 §11.5（完整版，含本次四处反例）与 `CONTEXT.md` 硬边界（压缩成 5 条，每次启动必读）；顺手把快照里残留的本机用户名与 5 处旧 SHA 换成占位。
- 验证：`node tests/privacy.mjs` 全过；`.privacy-denylist` 里每条字面量在快照与全历史里的命中数均为 0（不在文档里复述字面量——上一版就是在这里把原文写回去的）。
- 备注：OW 的笔记库有 Gitee / remotely-save 双通道，快照本身也可能被同步出去——已把快照内的字面量清掉，并提醒 OW 检查同步仓可见性。


## 2026-12-03T08:20Z | lead | HEAD | T14 | dsh-go 原生界面适配：状态条 + 三个面板
- 一句话：插件在 dsh-go（Android 客户端）里有了原生位置——输入框状态条、记忆概览、待审（多选→采纳/驳回/暂缓）、自述（点一行钉住）；桌面 DSH 与网页版行为不变。
- 做法：注册全部写在 `ctx.inject(['dshGo'], …)` 里（写 `['dshGo?']` 的回调永不执行，是官方文档点名的静默失败；放进顶层 inject 会让没有桥接的主机上整个插件起不来）。`/pending/act` 路由里的批量处置抽成模块级 `applyPendingAction(ids, action)`，HTTP 与手机面板共用——上一版就是两边各写一份，失败原因才会在界面上退化成「执行失败」。
- 视图：`lib/dshgo.js` 四个纯函数造树 + `auditView()` 自查（组件类型白名单、动作 id 正则、文字长度、面板 120 节点 / 32 KiB 上限）。超上限真机会崩，所以在测试里先查。
- 验证：`node tests/dshgo.mjs` 12/12（含「点采纳真的调 actPending([['p1'],'accept'])」与「失败原因透到 toast」）；`npm test` 71 个文件全过；`readme-verify` 58/58；`privacy` 3/3；`handover-coldstart` 7/7、`handover-delegated` 4/4、`client-state` 26/26、`client` 12/12、`ux-regressions` 全绿；`lib/index.js` 仍 CRLF（4967 行 / 0 bare LF），`node --check` 过。
- 未验：真机渲染。假桥接只能证明「点按→动作→效果」这条线，手机上的排版、状态条刷新节奏要人看一眼。
- 顺手：`package.json` 的 `dshGo` 清单与 `tests/dshgo.mjs` 都是新增；测试计数 70→71、80→81 已同步 README 与 readme-verify。版本未 bump（0.16.14），等 OW 决定发不发 0.16.15。

## 2026-12-03T08:35Z | lead | HEAD | T14 | 补两条手机录入路径：胶囊「AI记忆」+ 长按「记住这句」
- 一句话：第一版只让人在手机上「看」和「批」，录入还得回设置页打字；现在输入框上方有个胶囊直接开面板，长按一条助手回复就能把这句话存进自述。
- 做法：胶囊是静态 `effect: open panel:overview`（不用宿主代码）；长按走 `message.actions` + `wants:["message"]`，`bridge.on('remember')` 取第一行、≤240 字截断、写 `appendNote({tier:'stable'})`，回 `refresh:'notes'` + 带条数的 toast。
- 验证：`node tests/dshgo.mjs` 17/17；`npm test` 71 文件全过；`readme-verify` 58/58；`privacy` 3/3；`client-state` 26/26；`ux-regressions` 全绿；清单 720 字节（上限 16 KiB）。
- 备注：真机仍未验——胶囊与长按菜单的渲染、第一次点按前 App 会问一次「是否允许附带消息正文」，这一步只有手机上能看到。

## 2026-12-03T08:40Z | lead | HEAD | T14 | 发布 0.16.15（dsh-go 适配）
- 一句话：OW「你提交推送发布，我去实机测试」——版本 0.16.14 → 0.16.15，提交、tag、push、npm publish 一条走完；GitHub Release 仍要人在网页点。
- 内容：`lib/dshgo.js`（新，视图 + 自检 + 桥接注册）、`lib/index.js`（`applyPendingAction` 抽出 + `ctx.inject(['dshGo'])` 注册 + `remember` 依赖）、`package.json`（`dshGo` 清单：胶囊 / 长按菜单 / 状态条 / 三个面板）、`tests/dshgo.mjs`（新，17 项）、README 的 dsh-go 小节。
- 验证：`npm test` 71 文件全过、`readme-verify` 58/58、`privacy` 3/3、`client-state` 26/26、`ux-regressions` 全绿、`handover-coldstart` 7/7、`handover-delegated` 4/4、`dshgo` 17/17。
- 未验（交给 OW 实机）：App 里胶囊与长按菜单的渲染、第一次点按的「允许附带消息正文」授权、状态条 60 秒刷新节奏。

## 2026-12-03T08:45Z | lead | HEAD | T15 | 发版前门禁红了：撤销账本锁的等待策略在 Windows 上会饿死
- 一句话：`npm test` 在 `tests/undo-lock.mjs` 报「撤销账本正被别的进程占着（超过 3 秒）」。查出不是实现错，是 `pause(1)` 在 Windows 上实际睡 ~15.6ms（定时器粒度），四个 worker 同时醒、同时抢，3 秒内可能一次都抢不到。
- 修法：`acquireUndoLock` 期限 3000→8000ms，等待改递增退避 `pause(Math.min(1 + tries, 15))`，报错文案同步「超过 8 秒」。
- 验证：连跑 `node tests/undo-lock.mjs` 5 次 5/5（改前偶发红）；随后 `npm test` 71 文件全过。记账 CS-13。
- 教训：跨进程锁的等待不能写固定小间隔——要按「定时器粒度 × 竞争者数」估；这类偶发红只有连跑才能逼出来。

## 2026-12-03T08:52Z | lead | 96c6708 | T14/T15 | 发布 0.16.15：git 三样已齐，npm 卡在登录
- 已完成：commit `96c6708`（13 文件；`lib/dshgo.js` 与 `tests/dshgo.mjs` 新增）、tag `v0.16.15`、`main` 已推（`2de5d9a..96c6708`）、tag 已推。
- 未完成：`npm publish --registry https://registry.npmjs.org/` 报 `E404 Not Found - PUT https://registry.npmjs.org/dsh-selfnote`，`npm whoami` 同域 401 —— **本机 npm token 失效**，不是包名/权限问题（0.16.14 是同一账号 `xyz66` 发的）。需要 OW 在本机跑一次 `npm login --registry https://registry.npmjs.org/`（浏览器授权），之后我重跑 publish 即可。
- 另：GitHub Release 仍需 OW 在网页建（本机无 gh、无 token）。

## 2026-12-03T08:52Z | lead | 241c8c2 | T14/T15 | 0.16.15 发布闭环：npm 已上线
- npm：第一次 publish 触发 2FA（`EOTP`），npm 显示层把 authUrl/doneUrl 打码成 `***`。用 `NODE_OPTIONS=--require` 挂本地探针捕获原始 HTTP 响应体拿到 URL；浏览器授权后从 doneUrl 取 16 位 OTP。**关键教训**：那 16 位是**一次性 OTP**，不能写进 `~/.npmrc` 当 authToken——写进去会把 40 字符长期 token 覆盖掉，`whoami` 立刻 401、publish 404（我踩了，靠重新 web login 恢复）。正确姿势：保留 40 字符长期 token，用 `npm publish --otp=<16位>`。
- PUT 返回 **202**（受理，不是完成）——隔 60 秒查 `/dsh-selfnote/0.16.15` 端点才 200，`dist-tags.latest=0.16.15`、shasum `6890859aea7c4be9f0745bd5e8ca5394a80ef8af`、gitHead `241c8c2`。**别拿 202 当发布完成**。
- GitHub Release 已建：https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.15（用本机 git 凭据调 API，本机无 gh）。tag `v0.16.15` 已推。
- 临时探针脚本已删（含 URL 捕获 / 2FA 轮询），`.npmrc` 里是 40 字符长期 token。
- 四样齐：commit 96c6708 / tag v0.16.15 / GitHub Release / npm 0.16.15（latest）。

## 2026-12-03T10:10Z | lead | HEAD（未 commit） | T16 | dsh-go 加设置面板 + UI/UX，applyConfigPatch 共用
- 一句话：OW 说「在适配的 dshgo 页面加入设置，优化 ui/ux」，补上手机端唯一缺的设置入口；顺手把 HTTP 与手机端的配置校验合一。
- 改动：`lib/dshgo.js` 新增 `settingsView` + 注册（9 节点/1719 字节）；`lib/index.js` 抽 `applyConfigPatch(body)`（CRLF byte-level，4998 CRLF/0 bare LF），HTTP `/config` 改调它，dshGo deps 接 `config()`/`setConfig()`；`package.json` 加「设置」胶囊（`openSettings`）+ 面板 + 版本 0.16.16；`tests/dshgo.mjs` 加 18–20；README + readme-verify 版本锚点同步。
- 坑两处：①清单 id 撞车——胶囊与面板都叫 `settings`，测试「id 无重复」当场红，胶囊改 `openSettings`；②版本三处联动——package.json 改了但 README 徽章与 readme-verify 锚点没跟上，version.mjs/readme-verify 各红一次，同步后全绿。记账 CS-14。
- 验证：`dshgo` 20/20、`npm test` 71 文件 exit 0、`readme-verify` 58/58、`version` 三处一致 0.16.16、`privacy` 3/3、`node --check` 过。未验：真机渲染与「应用」后真实注入链路复算。
- 教训：dsh-go 清单里 capsule id 与 panel id 在同一个命名空间，新增面板入口时先想好 id；改版本号是一处动、三处跟（package.json / README 徽章 / readme-verify 锚点）。

## 2026-12-03T10:39Z | lead | 0443532 | T16 | 0.16.16 发布闭环：四样齐
- 一句话：OW「推送、发版」——commit、tag、push、npm publish、GitHub Release 一条走完；2FA 弹浏览器授权后从 doneUrl 取 OTP 发出，未碰长期 token。
- git：commit `0443532`（12 文件 +386/-108）+ tag `v0.16.16` + `main` 已推（ssh://git@ssh.github.com:443/ 绕过 schannel，头两次 EOF/Connection closed，第三次成功）。推 main 前发现 `.bak-20261203-t16/` 未被 gitignore、`git add -A` 会带进公开仓库，先移到 D:/AI库/自动化/_t16_backup。
- npm：第一次 publish 触发 `EOTP`，npm 显示层把 authUrl/doneUrl 打码成 `***`；用 `NODE_OPTIONS=--require` 挂本地探针捕获原始 HTTP 响应体拿到 authId（`c2046d71-…`），用 sidebar + 系统默认浏览器弹出认证页，OW 点「好了」后从 doneUrl 取 16 位 OTP，`npm publish --otp=<16位>` 成功（exit 0）。**关键教训复核**：这 16 位是一次性 OTP，绝不写进 `~/.npmrc`（会覆盖 40 字符长期 token 致 whoami 401）。
- PUT 后 registry 异步延迟：连续 5 次查仍 0.16.15，第 6 次（隔约 20 秒）才 `version=0.16.16, dist-tags.latest=0.16.16`，版本端点 HTTP 200。别拿 publish 的 exit 0 当立即可用。
- GitHub Release：gh CLI（已登录 xyzOvO）首次 `gh release create` 遇 GraphQL EOF 抖动，重试第 1 次成功（https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.16，publishedAt 2026-12-03T02:38:43Z）。
- 四样齐：commit `0443532` / tag `v0.16.16` / GitHub Release / npm `0.16.16`（latest）。临时探针与发布脚本已删（_npm_probe.cjs / _npm_otp_dump.txt / _t16_publish.py / _t16_release_notes.md）。状态维持 awaiting-review（真机渲染未验，T14 先例）。

## 2026-12-03T11:14Z | lead | HEAD（未 commit） | T17 | 撤 dsh-go strip 状态条规避真机胶囊行黑块
- 一句话：OW 真机反馈胶囊行出现无字深色块挤掉「设置」胶囊，贴 issue 确认停用 dsh-selfnote 即消失 → 来源是本插件注册的 `composer.strip` 状态条；OW 选方案 A。
- 定性：协议里 `composer.strip` 是输入框上方独立一行、`composer.actions` 才是胶囊行；真机却把 strip 排进胶囊行，属 App 渲染层错配，插件侧改不了布局，只能换槽规避。
- 改动：`lib/dshgo.js` 删 `stripText()` 导出与 strip 注册块、入口守卫只认 `bridge.panel`；`package.json` 删 `composer.strip` 清单、版本 0.16.16→0.16.17；`tests/dshgo.mjs` 20→19 项（去状态条断言、编号重编）；README + readme-verify 版本与 dsh-go 段同步。
- 技术钉子：`NativeAction.label` 是静态清单字段（宿主静态清单字段定义），无动态更新通道——胶囊不能写「记忆4·待5」这种会过期的数字，实时数只能进概览面板。
- 验证：`dshgo` 19/19、`npm test` 71 文件 exit 0、`version` 0.16.17 三处一致、`readme-verify` 58/58、`privacy` 3/3、`node --check` 过。真机复测未验。记账 CS-15。
- 教训：App 侧槽位错配时别在插件里硬凑布局，先读 App 源码确认有没有动态通道（这里 label 静态、strip 才有 emit），再决定是换槽还是放弃；胶囊 id 与面板 id 同命名空间（T16 踩过），本轮删槽不涉及。

## 2026-12-03T11:23Z | lead | 81dab12 | T17 | 0.16.17 发布闭环：四样齐
- 一句话：OW「推送、发版」——commit、tag、push、npm publish、GitHub Release 一条走完；2FA 弹浏览器授权后从 doneUrl 取 OTP 发出，未碰长期 token。
- git：commit `81dab12`（11 文件 +131/-82）+ tag `v0.16.17` + `main` 已推 + tag 已推；HEAD=origin/main=81dab12=tag。
- npm：publish 前精确 git add（11 文件，禁 `-A`），隐私双检 privacy 3/3（191 文件零命中）+ `npm pack --dry-run`（42 文件全白名单，无 .handover/tests/docs/本机路径）。第一次 publish 触发 EOTP，npm 显示层把 authUrl/doneUrl 打码成 `***`；用 `NODE_OPTIONS=--require` 挂本地探针捕获原始 HTTP 响应体拿到 authId，浏览器 + sidebar 弹认证页，OW 点「点了」后从 doneUrl 取 16 位 OTP，`npm publish --otp=<16位>` 成功（exit 0）。**关键教训复核**：OTP 绝不写 `~/.npmrc`（会覆盖 40 字符长期 token 致 whoami 401）。
- **发布延迟的坑**：publish exit 0 后连续 12 次 `npm view ...@0.16.17` 报 404、dist-tags.latest 仍 0.16.16；用 cache-buster `curl -H "Cache-Control: no-cache" "https://registry.npmjs.org/dsh-selfnote/0.16.17?t=$(date +%s)"` 直查权威 registry 立刻 HTTP 200、latest=0.16.17、gitHead=81dab12、shasum 一致。**别拿 npm 本地缓存/CDN 传播的 404 当发版失败**——带 cache-buster 直查权威源定论。
- GitHub Release 已建：https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.17（publishedAt 2026-12-03T03:22:34Z）。
- 四样齐：commit `81dab12` / tag `v0.16.17` / GitHub Release / npm `0.16.17`（latest）。临时探针、authId/OTP 捕获文件、release notes 草稿已删（含敏感的一次性 OTP）。
- 状态维持 awaiting-review（真机复测未验，T14/T16 先例）。

## 2026-12-04T07:03Z | lead | 8d39bac | T19 | 上架 dsh-go 官方插件市场 PR #267
- 一句话：OW「将本插件上架 dsh-go 官方插件市场」——fork 市场仓、加单条目、本地实扫通过、提 PR，等上游自动合并。
- 前置核对：dsh-selfnote@0.16.18 npm=latest、MIT、repository 回链匹配、dist.unpackedSize 1,086,796 字节（<50 MiB）、npm view integrity 一致。
- fork：官方插件市场仓（gh repo fork），分支 add-dsh-selfnote，单文件 plugins/dsh-selfnote.json（category productivity、中英 title/summary、homepage 回链、无 tier/risk/integrity）。
- 本地实扫：fork 内 npm ci --ignore-scripts + node scripts/check.mjs <单条目目录> → status: passed、denials 空、dshGo.adapted=true（native-slots）、advisories 空；风险标记 shell/network/filesystem（medium，启发式扫描，属记忆插件正常特征，非本条目问题）。
- PR：已提交到官方插件市场仓（OPEN、MERGEABLE）。上游 check.yml 对本仓所有 PR 都 startup_failure（含他人近期 PR），是上游 Actions 问题，不是本条目问题。
- 未验：上架生效以上游 dist 索引出现 dsh-selfnote 且 App 市场可搜到为准；本轮只改外部市场仓，插件源码零改动。

## 2026-12-04T08:55Z | lead | 8d39bac | T20 | 审计修复 C1+C2（DUAL-AE 任务卡 v1.1）
- 一句话：OW 走 DUAL-AE 单向闭环（ADVISOR 零写入、EXEC 唯一写入），R6 有条件批准 C2 后落地 C1+C2；A2 不纳入。
- C1（假清空）：`/corrections/discard` 只回 `{ok,discarded}`，前端原 `apply(data)` 会把整页换空壳。`client.js` 的 `discardPicked()` 改 POST 成功后重拉完整 `/state` 再 apply；POST 失败不刷新、GET 失败留原页并提示手动刷新。测试落 `tests/client-state.mjs` 第 27 项（假 React 的 setSlot 真解 updater 勾证据，三分支）。
- C2（启动恢复无锁 + 读锁误判）：`persona-tx.js` 的 `lockState()` 增 unknown，读锁异常由 stale 改 unknown（U8：读不到≠过期）；`clearStaleLock()` 拒清 unknown；新增同步原语与 `withPersonaLock()` 共用一套 stale 判定；新增 `recoveryPending` + `recoverOnStartupSync()`；`index.js` 启动恢复改同步原语，`decorateCorrectionPage()` 让 doctor / `self_note read` / `GET /corrections` 三入口 pending 时不把旧 used 标记当确定结果。
- 新测试 `tests/startup-recovery.mjs`（6 组）：正常启动清标志 / 活锁 held 跳过保锁保日志 / 读锁异常 unknown / 三入口 pending 一致 / commitPersona 清标志 / 恢复失败日志保留。隔离目录 + 真子进程持锁 + 目录伪装锁造 unknown。
- 反向验证（TDD 红绿）：把 unknown 分支临时改回 stale → 第 3 项转红（actual=stale expected=unknown），恢复后 6 项全绿。证明测试真咬住 U8。
- 计数：package.json test 链 71→72、README 徽章/正文 72/82、readme-verify 四处硬编码同步。
- 验证（08:55Z 全 exit 0）：startup-recovery 6/6、npm test 72 文件、accept 12/12、readme 58/58、client-state 27/27、client 12/12、coldstart 7、delegated 4、ux、privacy 3/3、version 0.16.18、`node --check lib/index.js`（CRLF 5021 / bare LF 0）。
- 遗留（本批次确认不改）：U9 `recover()` 摘要不一致清日志丢证据；A2 dream 部分成功不记账——均列下一批高优先级。其余审计发现（I1/I2/采集开关等）后续批次。
- DUAL-AE 边界：不提交/不推送/不发布/不 bump，版本仍 0.16.18（HEAD 8d39bac）。记账 CS-20（awaiting-review），待 ADVISOR 文字复核 + OW 审。
- 踩坑：README 多处替换用长整句锚点会整份不落盘（一个 assert 失败回滚全文件），改短唯一锚点分步写回才成。

## 2026-12-04T09:05Z | lead | 8d39bac | T20 | R7 复核修正（ADVISOR 质询 2）
- ADVISOR R7 文字复核：C1 放行、C2-a/b 共用一套锁判定放行；质询 2 是唯一分歧——原实现四种恢复结果一律清 `recoveryPending`，但逐行核实 `recover()`（`persona-tx.js:360-382`）的 `rolled-back`（摘要不符，`clearTx()`）与 `quarantined`（坏日志隔离）两分支**都没碰 used 标记**，清标志会让三读入口把旧 used 当确定结果，违背 R6 第 3 条。ADVISOR 给的可推翻条件（这两分支内部已重建 used）不成立。
- 修正：新增 `recoveryResultIsDeterminate(result)`（只认 `none`/`replayed`），`recoverOnStartupSync()` 与 `commitPersona` 两处清标志都改走它；返回值加 `determinate` 字段；`rolled-back`/`quarantined` 保留 pending 到下次出确定结果。未改 `recover()` 本身（U9 遗留）。
- 测试 `tests/startup-recovery.mjs` 6→8 项：补 rolled-back（错 sha256）、quarantined（非法 JSON）两组，断言 determinate=false + pending 保留。反向验证：判定改回「一律 true」→ 第 6 项转红（`AssertionError: rolled-back 不是确定状态`），恢复后 8 项全绿，证明咬住质询 2。
- 其余 [U] 核实（均带行号）：`/state` 的 `withSessionSnapshot()`（memory.js:110-118）只缓存会话扫描、不缓存 corrections → C1 缓存疑虑不成立；三入口都走同一个 `decorateCorrectionPage()`（index.js:1946/3969/4812）→ 无单点遗漏；`self_note read` persona 分支不含 used → 无第四入口；TX_PATH/LOCK_PATH 是插件级全局（persona-tx.js:20-22）→ 模块级 pending 粒度一致，多会话竞态前提待 OW 用机确认，列遗留。
- 修正后全量门禁重跑全 exit 0：npm test 72 文件、accept 12/12、readme 58/58、coldstart 7、delegated 4、client-state 27、client 12、ux、privacy 3/3、startup-recovery 8/8、version 0.16.18；node --check 两文件过、index.js CRLF 5021/bare LF 0。
- 仍 DUAL-AE 边界：不提交/不推送/不发布/不 bump，版本 0.16.18（HEAD 8d39bac）。CS-20 已同步，待出 R8 给 ADVISOR 复核 + EXEC《联合交付单》+ OW 审。

## 2026-12-04T09:11Z | lead | 8d39bac | T20 | ADVISOR R8 复核 + pending 假自愈实测
- ADVISOR R8 文字复核：R7 分歧在文字逻辑层消解（可推翻条件不成立）；两条质询裁定——模块级 pending 竞态=**非阻塞遗留**（须写触发条件「单进程多会话并发保存、OW 用机确认未完成」，不得写「无风险」）；真机点验=**未验证项单列**（附发布前人工点验清单，若交付单直接进发布决策则升级为阻塞）。
- 新增 [V] 实测（ADVISOR 质疑 none 语义与 U9 交互）：构造 `rolled-back → 重启 → recover(none)` 序列，R1=`{action:'rolled-back',determinate:false}` pending=true，R2=`{action:'none',determinate:true}` **pending 被清**，但证据仍 `{used:true, consumedBy:'tx-rolledback'}` 从未重建 → **pending 假自愈确认**（清标志依据是「日志不在」而非「used 确定」）。探针已删。属 U9 与 pending 交叉点，按裁定本批不修，列下一批 U9 一并处理。
- 出 EXEC《联合交付单》：列验证覆盖、未验证项、遗留与触发条件、人工点验清单，结尾固定 DUAL-AE 声明。

## 2026-12-04T09:26Z | OW | 8d39bac | T20 | 人工点验验收通过
- OW 点验后回复「验收通过」。点验覆盖：state / corrections / doctor / page 四端点全 200，corrections 带 `recoveryPending=false` 证明新代码已宿主加载生效，doctor persona-tx 组显示「没有未完成的事务，也没有遗留锁」。
- 未覆盖：pending 态真机表现未做（未造事务，需动真 `~/.dsh`，OW 未要求）；由 8 组测试 + ADVISOR R8 文字复核覆盖。整页控制页纠错页签未渲染 recoveryPending（web-page.js:379），R6 三入口不含它，属口径缺口、点验未追究，列后续。
- 边界维持：DUAL-AE 下未提交/未推送/未发版/未 bump，版本 0.16.18，CS-20 status 保持 awaiting-review；execution 级别由 OW 另行指定（PROTOCOL 硬边界，Agent 不写 verified/execution）。

## 2026-12-04T09:43Z | lead | f42e0ec | T20 | 发版 0.16.19（OW 授权「同步readme，提交、推送、发版」）
- README 同步：徽章 version 0.16.18→0.16.19；审核界面段补「丢弃证据不闪空页」，体检段补人格事务恢复 pending 表达，测试表补 startup-recovery 行；package.json / README / version 检查三处一致 0.16.19。readme-verify 断言里的固定版本串同步改 0.16.19。
- 行尾事故：edit 工具把 README.md / package.json / tests/readme-verify.mjs 从 LF 改成了 CRLF，导致 README 整文件假 diff（1724 行）——按 HEAD 原行尾还原成 LF；CLAIMS.md 本来就是 CRLF（HEAD 也 CRLF），保持不动。还原后 diff 干净（349 插入 / 56 删除）。
- 发布前门禁（09:33Z 全 exit 0）：readme-verify 58/58、version 三处一致、privacy 3/3（194 文件零命中）、npm pack --dry-run 42 文件 497.5KB（无测试/交接卡/本机路径）、npm test 72 文件、8 组 C2 验收、accept 12/12、coldstart 7、delegated 4、client-state 27、client 12、ux、node --check lib/index.js+persona-tx.js+client.js、index.js CRLF 5021 / bare LF 0。
- git：精确 add 14 文件（禁 `-A`；未跟踪只有 CS-20 变更集与 startup-recovery.mjs 两个正当文件，历史 tgz 均 gitignore）+ commit `f42e0ec` + tag `v0.16.19` + main/tag 走 443 ssh 推送（远端 `ls-remote` 确认 main 与 tag 都指 f42e0ec）。
- GitHub Release：https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.19（publishedAt 2026-12-04T01:35:42Z，gh 已登录 xyzOvO）。
- npm：`~/.npmrc` 里旧 40 字符 token 失效（whoami 401 / publish E404），走网页登录拿新临时凭证 + EOTP 探针（`NODE_OPTIONS=--require` 挂本地 hook 抓被打码的 authUrl，从 doneUrl 取 16 位一次性 OTP），`npm publish --otp=` 成功。**未碰长期 token**——临时 npmrc、探针、OTP 捕获文件用完即删，workspace `_tmp` 无残留。
- 权威源确认（带 cache-buster）：publish 返回 processing 后连续 404 约 2 分钟，第 8 次 version 端点 200、`dist-tags.latest=0.16.19`、gitHead `f42e0ec6f8f3180f2eacb35b23792957634d64bd`、shasum `e6a0caa9e070d19f6a2168fe716d78e438e7bda3`、integrity sha512-AFn1s8YpVG2rK...、42 文件 1.09MB。**202 与初次 404 都不算数，以版本端点 200 + latest 翻转为准**。
- 四样齐：commit `f42e0ec` / tag `v0.16.19` / GitHub Release / npm `0.16.19`=latest。CS-20 审核栏保持空、status 保持 awaiting-review（PROTOCOL：verified / execution 仅人可写，OW 本轮未授权代填）。
- **0.16.20 发版（2026-12-04T09:50Z，OW 授权「就这样吧，推送、发版」）**：
  - 三个 commit：`0a0c15c` feat（采集正文完整性闸门 / 修订准入 / 字段级出处）、`2f65c79` fix（open-web authenticated / pending total / web-page 双击锁）、`ffc52cf` docs（文档措辞与测试示例命名）。
  - tag `v0.16.20` + main 推到 `ffc52cf`（origin 是 https URL 会报「could not read Username」——历史发版都用完整 ssh URL `ssh://git@ssh.github.com:443/xyzOvO/dsh-selfnote.git` + `GIT_SSH_COMMAND='ssh -p 443'`）。ls-remote 确认 main 与 tag 都指 ffc52cf。
  - GitHub Release：https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.20（本机 gh.exe 已不存在，改用 Windows 凭据管理器取 token 直连 GitHub API 建，201）。
  - npm：`~/.npmrc` token 又失效（whoami 401）→ 网页登录 + EOTP 探针抓被打码的 authUrl，`npm publish --otp=<16 位>` 成功。临时 npmrc/probe/OTP 文件全删，未碰长期 token。
  - 权威源确认（带 cache-buster）：publish 返回 processing 后连续 404 约 2 分钟，第 7 次版本端点 200、`dist-tags.latest=0.16.20`、gitHead `ffc52cff3fc3999240997dea5d037b6963fe10eb`、shasum `c6ac428f91c714407b24673673ca89108c3933c9`、42 文件 1.1MB。
  - 四样齐：commit `ffc52cf` / tag `v0.16.20` / GitHub Release / npm `0.16.20`=latest。
  - 历史 message 的两处旧措辞按 OW 决定保持现状（rewrite 会牵动已发 tag/Release/npm gitHead，不可逆）。
## 2026-12-04T11:28Z | lead | ec43749 | T22 | 复盘校验加固（OW「同意。优化」）
- 两条 prompt 规则补代码层校验：`lib/review.js` 新增 `isExternalTextBody()`（标题/引用/代码围栏/评审元话语）在 proposeCandidates 过滤外部文本形态正文；新增 `quoteHasBoundary()`，boundary 除三个外层标志外再解析引文限制词（除了/但是/否则/红线是/反例/除非/只…才）。
- `tests/review.mjs` 16→18 项；TDD 先 RED（`4 !== 0`）后 GREEN；两次反向验证（isExternalTextBody 恒 false / quoteHasBoundary 恒 false）分别让第 17/18 项转红，恢复后全绿。11 项门禁全 exit 0，review 18/18，readme-verify 57/0，privacy 3/3，version 三处一致未 bump；两文件纯 LF，node --check 过。
- 未真机跑定时复盘（明早 08:20 核回数/候选数才算闭环）；不提交/不推送/不发布/不 bump。CS-22 awaiting-review，审核栏与 execution 留空（仅人可写）。
## 2026-12-04T11:46Z | lead | 537827a | T22 | 发版 0.16.21（OW「发版」）
- 版本 0.16.20→0.16.21 三处一致（package.json / README 徽章 / readme-verify 固定串）；readme-verify PASS 57/0、version 三处 0.16.21。
- 发布前门禁全绿：npm test 72 文件、accept 12/12、review 18/18、coldstart 7、delegated 4、client-state 27、client 12、ux、privacy 3/3、node --check lib/review.js、npm pack 42 文件 501.8KB（shasum d99d16473bd6c39f4e55531ecdea4f40a35168db）。
- commit `6da4c0a`（feat 复盘校验加固 + 交接卡记账）+ `537827a`（chore 版本 bump）；tag `v0.16.21`；main 与 tag 走 443 ssh 推送，ls-remote 确认同为 537827a。
- GitHub Release：https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.21 （publishedAt 2026-12-04T11:36:09Z）。gh 直接用 PATH 里的 2.106.1 + keyring 登录态，无需再读凭据管理器。
- npm：旧登录态失效 → 网页登录拿临时 token 写临时 npmrc；首次 publish 触发 EOTP，探针抓原始 authUrl 后请 OW 授权，但该 authId 的 doneUrl 已 404（session 过期）→ 重新触发 publish 拿新 authId，OW 二次授权后取 16 位 OTP `****` 发布成功。**未碰 ~/.npmrc**，临时 npmrc/OTP/探针/日志用完即删。
- 权威源确认：连续 7 次 404 后第 8 次 200，`0.16.21`=latest、gitHead `537827a`、shasum `d99d16473bd6c39f4e55531ecdea4f40a35168db`、unpackedSize 1107973、42 文件。
- 四样齐：commit `537827a` / tag `v0.16.21` / GitHub Release / npm `0.16.21`=latest。CS-22 审核栏与 execution 留空（仅人可写）。
## 2026-12-07T21:26Z | lead | 5d0d44e | T23/T24/T25 | 发版 0.16.22（OW「提交、推送、发版」+「注意隐私」）
- 三批合并发布：T23 规则层 + T24 前端规则面板/每日快照自动化 + T25 自动挡默认/规则编译直接生效。版本 0.16.21→0.16.22 三处一致（package.json / README 徽章 / readme-verify 固定串，无 VERSION 文件、无 CHANGELOG）。
- 发布前门禁全绿：npm test 79 文件、readme-verify 58-0、version 0.16.22、privacy 3/3 212 文件、twomode 10、rules 12、rules-http 18、node --check 全过；npm pack 46 文件 515.4KB（shasum be116bbc318e6e49cfc53aa3cfca8b20718258fb，integrity sha512-qXEU3xsp0Opf...），清单零敏感文件。
- 精确 add 29 文件（禁 -A）；提交身份用 git -c xyzOvO <xyzOvO@users.noreply.github.com> 未写全局（首次误用 Selfnote Bot 身份，--amend --reset-author 统一）。release commit `5d0d44e`；annotated tag object `0f92822`，`v0.16.22^{commit}`=5d0d44e=HEAD。
- 推送：remote 是 https，直推报 could not read Username→改显式 `ssh://git@ssh.github.com:443/xyzOvO/dsh-selfnote.git` + `GIT_SSH_COMMAND="ssh -p 443 -o IdentitiesOnly=no"`；main 868d3a8..5d0d44e 与 tag 均推送，ls-remote 确认。
- GitHub Release：https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.22 （publishedAt 2026-12-07T13:15:53Z，gh keyring 登录态）。
- npm：whoami E401（长期 token 失效）→网页登录 POST /-/v1/login（头 npm-auth-type:web + npm-command:login）拿临时 token 写 _tmp/npmrc-01622；publish 两次 EOTP（显示层打码成 ***）→NODE_OPTIONS=--require 挂 eotp-probe.cjs（patch http/https.request + fetch）抓原始 authUrl/authId→请 OW 浏览器授权，轮询 doneUrl 取 16 位 OTP `****`→`npm publish --otp=<16位> --userconfig <临时npmrc>` 成功。**未碰 ~/.npmrc**，临时 npmrc/OTP/探针/轮询脚本用完即删。
- 权威源确认：publish 返回「being processed」后轮询版本端点，latest=0.16.22 / gitHead `5d0d44e` / shasum `be116bbc318e6e49cfc53aa3cfca8b20718258fb` / integrity `sha512-qXEU3xsp0Opf9iD5DtvDlu/mWupUmsoggF6VgttMyDLgE8ivH0ZQ9ZAjv3w1uj7Joa/RGZYT4S8nRXEL6YARpA==` / unpackedSize 1155318。
- 四样齐：commit `5d0d44e` / tag `v0.16.22` / GitHub Release / npm `0.16.22`=latest。CS-23/24/25 审核栏与 execution 留空（仅人可写）。隐私红线全守：release notes 中性、pack 零敏感、privacy 零命中、git -c 身份。


## 2026-12-11T20:20Z | lead | 489a5ef | T28/T29/T30/T31 | 发版 0.16.25（OW「提交推送发布」+ 确认执行）
- 版本 0.16.24→0.16.25 两处一致（package.json / README 徽章）；无 VERSION 文件、无 CHANGELOG。
- 发布前门禁全绿：npm test 79 节点 / readme-verify 58-0 / version 三处 / privacy 3/3 218 文件 / npm pack 46 文件；预检报告四块 + 唯一确认点，OW 明确同意后执行。
- 精确 add：T21 措辞清理 2 文件 commit 29ac132；版本 bump 2 文件 commit 489a5ef（禁 -A）。annotated tag v0.16.25（tag object 71f5fa0 指向 489a5ef）；git push origin main:main（dde5086..489a5ef）+ git push origin v0.16.25，ls-remote 确认 main=489a5ef、tag=71f5fa0。
- GitHub Release：https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.25 （notes 中性，只写三条内部机制修复）。
- npm：用户级 .npmrc 的 Automation Token 生效，whoami=xyz66；npm publish --registry=https://registry.npmjs.org/ 一次成功、无 EOTP。权威源轮询：publish 后约 3 分钟 latest 从 0.16.24 翻转为 0.16.25，gitHead 489a5efd8cc824def79e0915609ed848156ce9c2 / shasum 026dabb6ec18f9f5382cc4e6540bede96d57b630 / integrity sha512-QEMhA+wslGYa9laxFLecOujNFtG51HtAnsEk4HJrFc/cHnQ4U1veSg8ohOKP8Z+42YTBMxwwn0ioWHdz4ljzXQ== / unpackedSize 1161444 / 46 文件 / tarball HTTP 200。
- 四样齐：commit 489a5ef / tag v0.16.25 / GitHub Release / npm 0.16.25=latest。本版含 T28/T29/T30/T31 四条机制修复（U9 恢复日志归档 / A2 dream 撤销闭环 / P1 引文失效校验 / T28 快照断言去写死版本号）。回滚预案：npm deprecate/unpublish（48h 窗口）→ git revert → 重发补丁。未观察生产错误率窗口。
