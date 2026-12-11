---
id: CS-dsh-selfnote-lead-20261203-15
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-03T11:14Z
---

# 变更集

## 基本信息
- 关联任务：T17（OW 真机反馈：胶囊行出现一个深色块，只剩图标没文字，把右边「设置」胶囊挤掉；OW 贴 issue 文档确认停用 dsh-selfnote 后深色块消失、重新启用即复现）。OW 选方案 A。
- 目的：真机 dsh-go 把 `composer.strip` 状态条排进了胶囊行（`composer.actions` 那一行），导致一个深色无字块挤掉「设置」胶囊。插件侧改不了 App 的渲染布局，改用换槽规避：撤掉 strip，不再注册那条状态条。
- 改动文件：
  - `lib/dshgo.js`：删 `stripText()` 导出、`bridge.strip` 守卫与注册块（原来 60s setInterval emit）；入口守卫改为只认 `bridge.panel`；文件头/注册文档注释「状态条」改「胶囊动作」。
  - `package.json`：dshGo 清单删 `composer.strip` 贡献（id `selfnote`）；版本 `0.16.16` → `0.16.17`。
  - `tests/dshgo.mjs`：删 `stripText` import、清单 strip id 断言、状态条第 7 项与侨接 strips 断言；编号 9–20 重编为 8–19；结论改 19 项。
  - `README.md`：版本徽章 0.16.17；dsh-go 段删「输入框状态条」行（桌面整页控制页的「状态条」描述不动）。
  - `tests/readme-verify.mjs`：版本锚点 0.16.16 → 0.16.17。

- 关键 diff（核心，≤50 行）：
  ```
  // lib/dshgo.js —— 删除整块
  -export function stripText(state) { ... clip(`记忆 ${approved} · 待审 ${pending}`, 24) }
  -if (typeof bridge.strip === 'function') {
  -  const off = bridge.strip('selfnote', (scope, emit) => { ... setInterval(push, 60_000) ... })
  -}
  // package.json —— 删除 composer.strip 清单项，保留 composer.actions「AI记忆」胶囊
  ```

- 设计取舍：`NativeAction.label` 是静态清单字段（宿主静态清单字段定义），无动态更新通道；胶囊不能写会过期的实时数字（如「记忆4·待5」）。所以 A 方案落地为「删 strip + 保留现有『AI记忆』胶囊入口」，实时数字仍可在「记忆概览」面板看到。App 侧根因（strip 被排进胶囊行）属渲染层错配，不在本插件权限内，本变更只规避、不修 App。

## 验证（实测，2026-12-03T11:13Z）
```bash
cd <dsh-selfnote 包目录>
node tests/dshgo.mjs                  # 19/19（删掉状态条 1 项，20→19）
npm test                              # 退出码 0（71 文件）
node tests/version.mjs                # 三处版本一致 0.16.17
node tests/readme-verify.mjs          # PASS 58 / FAIL 0
node tests/privacy.mjs                # 3/3，190 文件零命中
node --check lib/dshgo.js             # OK
```
- `lib/index.js` 本轮未动（CRLF 不受影响）。真机复测未验——需 OW 装 0.16.17 后看胶囊行深色块是否消失、设置胶囊是否回来。

## 改动-测试映射
- 删 stripText/strip 注册 → dshgo 清单「3 个插槽」（原 4 个）、侨接「四个面板」无 strips、总数 19 项。
- 版本 bump → version.mjs 三处一致、readme-verify 58/58。
- 删 README 状态条行 → readme-verify 不再校验该行，58/58。

## 文档影响
- README dsh-go 段少一行状态条；桌面整页控制页/README 153 行的「状态条」是另一处（桌面概览页），与本变更无关，保留。

## 回滚
- 方式：`git revert <hash>`（本变更尚未 commit）；或用 `D:/AI库/自动化/_t17_backup/` 里的改前副本逐文件覆盖。

## 关联发布
- 待发布 0.16.17（本轮只 bump 版本，未 commit/push/tag/publish）。

## 未知 / 风险
- [ ] 到期：真机 0.16.17 装上看胶囊行是否恢复正常（OW 侧验收）。
- App 侧 strip 被排进胶囊行的渲染错配仍在，本插件只是不再触发它；其他插件若也用 composer.strip 且在同一 App 上仍会复现。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核；真机已验（OW 12-11）。
- 验证输出：dshgo 19/19；npm test 71；version 0.16.17；readme-verify 58/0；privacy 3/3。
- execution：已执行 —— 随 v0.16.17 发版（tag v0.16.17→78b8832）。
- commit / push：已执行 —— 随 0.16.17 发版 commit/push。
