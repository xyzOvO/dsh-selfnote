---
id: CS-dsh-selfnote-lead-20261203-12
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-03T08:20Z
---

# 变更集

## 基本信息
- 关联任务：T14（dsh-go 原生界面适配）。
- 目的：让插件在 dsh-go（Android 客户端，同一个 DSH 引擎）里有原生的位置——状态条、记忆概览、待审、自述——而不是只能靠命令或本地 HTTP 接口。桌面 DSH 与网页版的行为一个字节都不变。
- 前提事实：
  - dsh-go 的三条接入路径里，只有「原生插件」适合本插件：①工具卡是只读的（8 KiB、不能点），待审要人点采纳；②命令/技能不呈现记忆规模与预算。
  - 宿主半侧必须写在 `ctx.inject(['dshGo'], cb)` 里，**不能**写 `['dshGo?']`（官方文档明确：可选依赖的回调永不执行，是个静默失败）；也不能放进插件顶层 `inject`，否则没有桥接的主机上整个插件起不来。
  - 界面是 JSON 组件树，上限是硬的：面板 120 节点 / 32 KiB / 8 层，`actions` ≤4 个且至多一个 `primary`，`options` ≤8 项，`list` ≤50 行。超了真机会崩，所以在测试里先查。
- 改动文件：
  - `lib/dshgo.js`（新增，约 340 行，LF）：`overviewView` / `pendingView` / `notesView` / `stripText` 四个纯函数造视图；`auditView(view)` 按组件类型白名单、动作 id 正则、文字长度、节点数、字节数自查；`registerDshGo(bridge, deps)` 把三个面板与一个状态条挂上去，返回取消函数——`bridge` 为空或缺 `panel`/`strip` 时返回 `null`，不白跑。
  - `lib/index.js`：新增 `import { registerDshGo } from './dshgo.js'`；把 `/pending/act` 路由里的批量处置抽成模块级 `applyPendingAction(ids, action)`（返回 `{ok, action, done, failed, error?}`，accept 成功后照旧 `recordChanges` 记账），路由改为调用它并按错误类型给 400/404——HTTP 与手机面板从此共用同一段逻辑，不会再出现两边对「失败原因」解释不一致；`apply()` 内新增 `ctx.inject(['dshGo'], …)` 注册块，`togglePin` 用 `readNotes()[index]` + `setNoteMeta(index, {pin: !note.pin})`。
  - `package.json`：新增 `dshGo` 清单（`v:1`、`title{zh,en}`、`icon:note`、`composer.strip` 一条指向 `overview` 面板、`panels` 三条：`overview`/`pending` 进 `session.tab` + `features`，`notes` 只进 `features`）；测试链尾加 `node tests/dshgo.mjs`（70→71）。
  - `tests/dshgo.mjs`（新增，12 项）：清单合法性（v / id 唯一 / ≤16 KiB / strip id 与注册一致）；概览三个数（自述 2 / 记忆 3 / 待审 2）与预算条 1107/1520；待审空态只给提示条；多选 `options` 的 id、`multi`、选中态回显；三个动作里至多一个 `primary`；自述行 `已钉/未钉` 与 `action.args.index`；状态条 ≤24 字；假桥接注册键序与「点采纳 → `actPending([['p1'],'accept'])`」；没选条目只提示不误操作；失败原因透到 toast；无桥接返回 `null`；`auditView` 能抓坏组件与超长文字。
  - `README.md`：新增「在 dsh-go（手机端）里」小节（四行表格 + 两条实现约束 + 一句「真机长什么样要人看一眼」）；计数 70→71、80→81。
  - `tests/readme-verify.mjs`：四处硬编码计数 70/80 → 71/81。
- 关键 diff（核心 ≤40 行）：
  ```
  // lib/index.js —— 只有装了桥接的主机才进这段
  ctx.inject(['dshGo'], (inner) => {
    const off = registerDshGo(inner?.dshGo ?? ctx?.dshGo, {
      state: () => stateOf(inline),
      actPending: (ids, action) => applyPendingAction(ids, action),
      togglePin: (index) => { … setNoteMeta(index, { pin: !note.pin }) … },
    })
    if (typeof off === 'function') ctx.on?.('dispose', off)
  })
  ```
  ```
  // lib/dshgo.js —— 空桥接等于没有桥接
  if (!bridge || typeof bridge !== 'object') return null
  if (typeof bridge.panel !== 'function' && typeof bridge.strip !== 'function') return null
  ```
- 验证：
  ```bash
  node tests/dshgo.mjs && npm test && node tests/readme-verify.mjs && node tests/privacy.mjs
  # 预期：dshgo 12/12；npm test 71 个文件全过；readme-verify 58/58；privacy 3/3
  ```
- 改动-测试映射：清单→`tests/dshgo.mjs` 1；三个视图→2–6、12；状态条→7；桥接与动作→8–10；无桥接→11；计数与版本→`tests/readme-verify.mjs`；隐私→`tests/privacy.mjs`。
- 自检：编号合规 / 未写 verified / 改动与 CLAIMS 一致 / JOURNAL 已追加。

## 文档影响
- README 新增 dsh-go 小节；`tests/` 计数 +1；Obsidian 快照需补一条（收尾时做）。
- 桌面端 README 里「设置页是主界面」的定位不变：手机端是精简视图，改写/改型仍回设置页或浏览器控制页。

## 回滚
- 方式：删除 `lib/dshgo.js` 与 `tests/dshgo.mjs`，还原 `lib/index.js`（路由回到内联批量处置、去掉 inject 块）、`package.json`、`README.md`、`tests/readme-verify.mjs`。
- 不动任何运行时数据文件；`~/.dsh/selfnote/` 下无新增。

## 关联发布
- 随 **0.16.15** 发布（2026-12-03T08:40Z，OW：「你提交推送发布，我去实机测试」）。

## 未知 / 风险
- [ ] 真机未验：dsh-go 的面板渲染、状态条刷新节奏只有假桥接的单元测试，需要 OW 在手机上装一版看一次。
- [ ] 面板里的「自述」只支持钉住切换，改写仍要回设置页；是否要在手机上做编辑，等真机用一阵再定。
- [ ] `ctx.inject` 在宿主热重载时的行为未实测（重复注册由桥接方幂等处理，未验证）。

## 发版记录（2026-12-03T08:40Z）
- 版本 0.16.14 → **0.16.15**；`package.json` / README 徽章 / `tests/readme-verify.mjs` 的版本断言三处同步。
- 真机验收由 OW 在手机上做：装 0.16.15 后看状态条、胶囊、长按菜单、三个面板。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核（含手机端录入路径追加）。
- 验证输出：dshgo 测试 / npm test / readme-verify 58-0 / privacy 3-3 全绿（见本变更集验证栏）；真机已验（OW 12-11）。
- execution：已执行 —— dsh-go 原生适配 commit 96c6708，随历史版本发布；后续 0443532/81dab12/e437030 迭代。
- commit / push：已执行 —— 相关 commit 已 push 至 main。

## 追加：手机端录入路径（2026-12-03T08:35Z）

第一版只做了「看」和「批」，手机上真正费劲的是**把一句值得记的话存进去**——原路径要切到设置页打字。补两条：

- **输入框胶囊「AI记忆」**（`composer.actions`）：静态 `effect: {type:'open', page:'panel:overview'}`，不用写宿主代码。
- **长按助手回复 →「记住这句」**（`message.actions` + `wants: ["message"]`）：`registerDshGo` 里 `bridge.on('remember', …)` 只取第一行、≤240 字截断，写进自述（`appendNote(..., {tier:'stable'})`），返回 `{refresh:'notes', toast:'已记下，自述 N 条'}`；被截断时提示里加「（已截到一句）」。空正文只提示不落盘。

为什么配「长按助手回复」而不是「长按自己的话」：自述记的本来就是**我自己的说法**（`notes.md` 是自述库），长按一条助手回复说「这句照这个来」是它最自然的来源；用户自己说的话仍走设置页或 `self_note`。

测试扩到 17 项（13 胶囊与菜单声明、14 只取第一行且回显条数、15 空正文不写、16 失败原因透出且提示 ≤40 字、17 取消注册一并卸掉长按处理）。
