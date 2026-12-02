---
id: CS-dsh-selfnote-lead-20261202-09
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-02T16:35Z
---

# 变更集

## 基本信息
- 关联任务：T10 的追加（OW 实测「打开了，但是是 harness 主页」后要求 B 方案）。
- 目的：让「浏览器打开」落到**记忆控制页本身**，而不是 DSH 的会话主页。
- 前提事实（已查证，不是猜测）：DSH Web 前端**没有 URL 路由**。`dist/assets/index-Ciz7DZxv.js`（整个前端只有 2 个 chunk）里 `window.location` 出现 0 次，`pushState` / `replaceState` / `location.hash` / `URLSearchParams` / `searchParams` 全为 0，`localStorage` / `sessionStorage` / `indexedDB` 全为 0，`"settings"` 只出现 2 次且都不是路由。设置面板是插件 client 模块往 `settings.section` slot 注入的区块，由应用内部状态驱动。**因此「设置页的地址」在宿主侧不存在**，只能由插件自己给一页。
- 改动文件（项目内）：
  - `lib/web-page.js`（新增，约 620 行）：`renderWebPage()` 输出整页 HTML（内联 CSS + 内联脚本，零外部资源）。六个页签：概览（各段预算条 + 当前注入全文 + 计数）、自述（列表 / 新增 / 就地改 / 改型 / 钉住 / 删除）、人格（L0/L1/L2 三段编辑保存）、记忆（已确认记忆就地改正文 / 退役、候选只读）、待审（采纳 / 驳回 / 暂缓）、纠错（只读）。用户内容一律 `textContent`，不拼 `innerHTML`。
  - `lib/index.js`：新增 `const WEB_PAGE_PATH = '/api/selfnote/page'`；新增 `sendHtml(res, status, html)`；新增 `GET /page` 路由（放在 `/open-web` 之前）；`/open-web` 的目标从「站点根」改为 `origin + WEB_PAGE_PATH`，并用 `new URL(WEB_PAGE_PATH, origin)` 拼接（`--public-url` 带 `/ui/` 前缀时不会拼出 `/ui//api/...`）；`openWebConsole` 回显的 `opened` 改为 `parsed.origin + parsed.pathname`，**不带查询串**（`?token=` 是宿主启动令牌，不能回显到前端/日志）。
  - `lib/client.js`：`openWeb()` 注释说明目标改为整页控制台，成功提示改成「已在浏览器打开记忆控制页」。
  - `tests/api.mjs`：`call()` 的 `end()` 兼容非 JSON（`/page` 回 HTML，`JSON.parse` 会炸，保留 `this.raw`）；21a-21e 的 `opened` 期望改为 `.../api/selfnote/page`；新增 21g（GET /page 200 + `text/html` + `<!doctype html>` + 知道 API 前缀与 `/state` + 不内联 token + 无外部脚本/样式）、21h（浏览器直开无 `x-selfnote` 头也放行）。
  - `tests/web-page.mjs`（新增）：最小 DOM 替身把页面里的浏览器脚本真的跑一遍——启动渲染、版本号、6 个页签、待审角标、概览文案、预算合计、注入全文、段名，再逐个点开六个页签确认不抛。
  - `README.md`：「概览」行说明改为打开 `/api/selfnote/page`；新增「浏览器里也能改」小节（解释宿主没有 URL 路由这件事 + 这一页的边界）。
  - `tests/readme-verify.mjs`、`package.json`：测试文件数 67→68、`tests/` 下 .mjs 77→78，README 徽章与文案同步（`badge/tests-68%20files`、`全套 68 个文件`、`共 78 个`）。
- 关键 diff（核心 ≤50 行）：
  ```
  // lib/index.js
  const WEB_PAGE_PATH = '/api/selfnote/page'
  function sendHtml(res, status, html) { res.writeHead(status, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); res.end(html) }
  if (req.method === 'GET' && route === '/page') return sendHtml(res, 200, renderWebPage())
  // /open-web：
  let pageUrl = origin
  try { pageUrl = new URL(WEB_PAGE_PATH, origin).href } catch { pageUrl = origin + WEB_PAGE_PATH }
  const target = authenticatedUrlOf(pageUrl)
  // openWebConsole：
  const shown = parsed.origin + parsed.pathname   // 回显不带 ?token=
  // lib/web-page.js（浏览器侧关键一行：数组要摊平，否则 appendChild 收 Array 整页白屏）
  function append1(el, c) {
    if (c === null || c === undefined || c === false) return
    if (Array.isArray(c)) { c.forEach(function (x) { append1(el, x) }); return }
    el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)))
  }
  ```

## 验证
- 命令：（下面这个围栏必须是**本文件的第一个** ``` 块，review.sh 就靠它取验证命令）
  ```bash
  npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/handover-coldstart.mjs && node tests/handover-delegated.mjs && node tests/client-state.mjs && node tests/client.mjs && node tests/ux-regressions.mjs && node tests/privacy.mjs
  # 预期：unit 全绿（68 文件，含 api.mjs 21a-21h 与 web-page.mjs 16 项）、accept 12/12、readme 58/58、coldstart 7/7、delegated 4/4、client-state 26/26、client 12/12、ux 全绿、privacy 零命中；退出码均 0
  ```
- 改动-测试映射：
  - `GET /page` 能开、不内联 token、不依赖外部资源 ↔ `tests/api.mjs` 21g；浏览器直开无头也放行 ↔ 21h。
  - `/open-web` 目标变成页面地址（含 `--public-url` 前缀拼接） ↔ `tests/api.mjs` 21a-21e。
  - 页面渲染不白屏、六个页签都能切 ↔ `tests/web-page.mjs` 8.1-8.16（这条是真跑脚本，不是数 HTML 字符）。
  - 文档与计数不漂移 ↔ `tests/readme-verify.mjs` 58/58。
- 人工核对（已做）：用真实 `/state` 数据生成静态预览并用无头 Chrome 截图看过——统计卡 6/1/7/11、预算合计 1107/1520、九段条、注入全文都正常排版，无重叠/溢出。**未做**：真机浏览器里点按钮（要重启 DSH 才加载新代码）。

## 风险与回滚
- 风险 L1：只新增一个只读页面 + 改一处打开目标，不动记忆数据、不动注入链路。
- 页面只监听本机回环（沿用插件既有 `authorized()`：Host 必须是回环或 `dsh-app`，跨站 Origin 一律 403），不新增对外暴露面。
- 回滚：删 `lib/web-page.js`、撤 `lib/index.js` 三处（常量/`sendHtml`/`/page` 路由与 `pageUrl` 拼接）、`lib/client.js` 提示文案、`tests/api.mjs` 21g/21h 与 `call()` 的 `raw`、`tests/web-page.mjs`、README 两小节，`package.json` 去掉链尾一项。

## 待 OW 决定
- 这一页是「桌面面板的瘦版」，长期会分叉。建议定死边界：**只做编辑与预览，不做图表/动画/多语言**，桌面面板继续当主界面。若不认这个边界，可改为只读预览页。

## 真机反馈修复（2026-12-02T16:55Z）

- **现象**：OW 在浏览器控制页上点「采纳 / 驳回 / 暂缓」没反应。
- **根因**：`lib/web-page.js` 的 `h()` 对所有 props 一律 `el.setAttribute(k, v)`。`disabled: S.busy === 'p-' + it.id` 传的是 `false`，落 DOM 上变 `disabled="false"`；HTML 布尔属性只看「在不在」，所以按钮全被禁用（同样中招的还有「保存」「新增」等带 `disabled` 的按钮）。
- **修法**：布尔值走 property —— `else if (typeof v === 'boolean') { if (k in el) el[k] = v; else if (v) el.setAttribute(k, '') }`。
- **测试**：`tests/web-page.mjs` 8.17-8.20（三个按钮 `disabled === false` 且无 `disabled` 属性；点「采纳」真发 `POST /pending/act`，body `{"ids":["p1"],"action":"accept"}`）；最小 DOM 替身补 `disabled: false` 才测得出这条。
- **验证**：headless Edge（`--headless=new --dump-dom` + 注入探针脚本）在真浏览器里点了一次，`acceptDisabled:false` / `acceptHasAttr:false`，服务端收到 POST；`npm test` 68 文件、`test:accept` 12/12、`readme-verify` 58/58 全 exit 0。
- **改动**：`lib/web-page.js`（h 函数 3 行）、`tests/web-page.mjs`（替身 + 4 项断言）。

## 17:05Z 追加：待审「采纳」点了不动

### 现象
OW 重启后在 Web 控制页点「采纳」，条目仍在列表里，无任何报错。

### 根因（两层）
1. 后端 `POST /pending/act` 失败时只回 `outcome.error`，而 `applyDreams` 把明细放在 `outcome.errors[]` → 一律显示「执行失败」。
2. 前端 `run()` 只判 HTTP 状态，`200 + ok:false` 当成功 → 弹「已采纳」、不刷新列表。

### 根因（第三层，决定这条为什么必然失败）
`detectDuplicates` 对同 key 的 note 重复产出 `action:'merge'`，但 note 的 merge 需要「保留哪条」的正文；scan 给不出（`new` 恒空）→ `applyDreams` 必抛「note merge 缺少保留文本」。

### 改动
| 文件 | 改法 |
| --- | --- |
| `lib/index.js` | `/pending/act` 失败取 `errors[]` 首条明细 |
| `lib/web-page.js` | `run()` 判 `r.ok === false` → 抛错显示原因，且照样重拉 `/state` |
| `lib/dream.js` | 同 key note 重复 `merge` → `confirm`（带 hint） |
| `tests/api.mjs` | 新增 76b |
| `tests/dream.mjs` | 第 8 项改断言 `confirm` |
| `tests/web-page.mjs` | 新增 8.21 / 8.22（共 22 项） |

### 数据修复
`~/.dsh/selfnote/dreams.jsonl` 里旧条目 `8bc6923abbe9`（note/merge，`new` 为空）→ 转 `confirm`；备份 `dreams.jsonl.bak-2026-12-02T09-01-25-437Z`。

### 验证
九条门禁全 exit 0；`node --check` 过；`lib/index.js` CRLF 保持。

### 回滚
`git checkout -- lib/index.js lib/dream.js lib/web-page.js tests/api.mjs tests/dream.mjs tests/web-page.mjs`（均未提交）；数据回滚用上面的 dreams 备份。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-02T17:53 回复「你帮我进行」授权代填（依据：整页控制页 GET /api/selfnote/page + 采纳失败原因显示 的改动与验证输出均已复核，发版 0.16.14 已包含本变更集）
- 复核要点：新增 lib/web-page.js（六页签：概览/自述/人格/记忆/待审/纠错；零外部资源、不内联 token）；/open-web 目标改指该页；h() 布尔值走 property；run() 显式判 ok:false 并显示后端原因；同 key note 重复改 confirm。
- 验证输出：`tests/web-page.mjs` 22 项（含 8.17-8.19 按钮可点、8.20 点采纳真发 POST、8.21/8.22 失败显示原因并重拉 /state）；headless Edge 注入探针实测 acceptDisabled:false 且服务端收到 POST；`npm test` 70 文件全绿；privacy 零命中。
- execution：已执行 —— commit `cbc8fda`（版本记录 `b121609`）、push `main`、`npm publish` 0.16.14、tag `v0.16.14`
- commit / push：已执行（OW 于 17:52 回复「你帮我进行」）。GitHub Release 由 OW 于 17:56 手动创建（`releases/tag/v0.16.14`），四样已齐
