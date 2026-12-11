---
id: CS-dsh-selfnote-lead-20261203-14
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-03T10:10Z
---

# 变更集

## 基本信息
- 关联任务：T16（OW：「在适配的 dshgo 页面加入设置，优化 ui/ux」+「前面的那个手机 app，你可以查看上下文」）。
- 目的：dsh-go（同引擎 Android 客户端）原生界面此前只有概览/待审/自述三面板，没有设置入口；在手机上改开关只能切桌面设置页。本轮加一个「设置」面板，并顺手统一 UI/UX 文案与分组。
- 改动文件：
  - `lib/dshgo.js`：新增 `settingsView(state, config)`；在 `registerDshGo` 注册 `settings` 面板（总开关 / 人格注入 / 画像注入 / 审核模式 / 半衰期 / 临时保质期 + 应用）；补 `deps.config()` 与 `deps.setConfig()` 两个依赖契约。
  - `lib/index.js`：抽出模块级 `applyConfigPatch(body)`（返回 `{ok, config}` 或 `{ok, error}`），HTTP `POST /config` 与 dsh-go 设置面板共用同一段校验，避免两处口径漂移；dsh-go deps 接 `config()` / `setConfig()`；新增 `personaEnabled` 布尔补丁支持。**CRLF byte-level 改，4998 CRLF / 0 bare LF。**
  - `package.json`：dshGo 清单 `panels` 加 `settings`、加「设置」胶囊（`openSettings`，避免与 `panel:settings` 的 id 撞车）；版本 `0.16.15` → `0.16.16`。
  - `tests/dshgo.mjs`：`settingsView` 引入、面板 keys 断言改为四项、新增测试 18–20（面板自检 / 写回补丁 / 空改不写）。只在既有文件内加用例，测试文件数不变。
  - `README.md`：版本徽章 0.16.16；dsh-go 段「三块」改「四块」并补设置面板行。
  - `tests/readme-verify.mjs`：版本锚点 0.16.15 → 0.16.16。

- 关键 diff（核心新增，≤50 行）：
  ```
  // lib/dshgo.js —— 设置面板读开关、写补丁
  export function settingsView(state, config = {}) { ... }  // options 选开关/档位；文本类只读引导去桌面
  bridge.panel('settings', {
    view: () => settingsView(state(), deps.config?.() ?? {}),
    actions: {
      'settings:toggles' / 'settings:mode' / 'settings:halfLife' / 'settings:tempTtl': 存选择,
      'settings:apply': () => deps.setConfig?.(patch),   // 合成一个补丁，空改只提示
      'settings:refresh': () => ({ refresh: 'settings' }),
    },
  })
  // lib/index.js —— 共用校验
  function applyConfigPatch(body) { ...; writeConfig(next); return { ok: true, config: next } }
  // HTTP 路由
  const outcome = applyConfigPatch(body)
  if (!outcome.ok) return sendJson(res, 400, { ok: false, error: outcome.error })
  ```

- 设计取舍：dsh-go 面板组件树没有文本输入框（只有 stack/row/text/callout/metric/progress/keyValue/list/actions/options/confirm），所以 `heading` / `noteGuide` / `handoverRoot` 这类长文本只在面板显示当前值 + 引导去桌面设置页，不臆造控件；档位（半衰期、保质期）用固定几档单选，避免手输越界。

## 验证（实测，2026-12-03T10:09Z）
```bash
cd <dsh-selfnote 包目录>
node tests/dshgo.mjs                  # 20/20，含设置面板 3 项，自检 9 节点/1719 字节
npm test                              # 退出码 0（71 文件）
node tests/readme-verify.mjs          # PASS 58 / FAIL 0
node tests/version.mjs                # 三处版本一致 0.16.16
node tests/privacy.mjs                # 3/3，199 文件零命中
node --check lib/index.js && node --check lib/dshgo.js
python -c "..."                       # lib/index.js 4998 CRLF / 0 bare LF
```
- 首跑 `npm test` 因 README 徽章仍是 0.16.15 红在 version.mjs；同步 README 徽章与 readme-verify 锚点后复跑全绿。

## 改动-测试映射
- `settingsView` + 注册 → dshgo 测试 18（自检/选项回显/primary 唯一/引导文案）。
- `setConfig` 补丁合成 → dshgo 测试 19（勾选+模式+档位合成一个补丁）、20（空改不写）。
- `applyConfigPatch` 共用 → npm test 全绿（含 api.mjs 的 /config 非法 memoryMode 回 400）。
- 版本三处 → version.mjs + readme-verify.mjs。
- CRLF / 语法 → node --check + 换行计数。

## 未知 / 风险
- [ ] 真机渲染未验：设置面板在 dsh-go App 里的实际布局、`settings` 图标是否被 App 主题识别、胶囊「设置」的位置——需在手机装 0.16.16 后看一眼。
- [ ] 「应用」后是否真的影响下一回合注入，只在单测里验证了补丁送达 `setConfig`，未在真实注入链路复算一次。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核。
- 验证输出：dshgo 20/20（设置面板 3 项）；npm test 71；readme-verify 58/0；version 0.16.16；privacy 3/3；node --check 过。
- execution：已执行 —— 随 v0.16.16 发版（tag v0.16.16→0443532）。
- commit / push：已执行 —— 随 0.16.16 发版 commit/push。

