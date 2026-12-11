---
id: CS-dsh-selfnote-lead-20261203-16
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-03T12:47Z
---

# 变更集

## 基本信息
- 关联任务：T18（OW 传来手机端 agent 写的《电脑端交接-dsh-go.md》，含两块：A 修 App 的玻璃模糊灰块 bug、B 把手机端临时面板重排实现进插件源码）。OW 明确三选一结果：**只做 B**；**以交接文档为主**（含删「设置」胶囊）；**strip 保持撤掉**。
- 目的：手机端用本地补丁（`~/.dsh/profiles/web/.../node_modules`）改出了面板重排，升级会被覆盖；把这套规格落进插件源码并补测试。任务 A 属 App 渲染层（仅 READ 权限，且材料已追加到 issue 评论），本轮不动。
- 改动文件：
  - `lib/dshgo.js`：`overviewView` 重排——全空给 callout 引导；三数顺序改「待审/记忆/自述」且待审>0 标 warn；预算条 caption 带余量/超出数、超出标 warn；分段按 chars 降序取前 5；底部三动作「待审/刷新/设置」，待审>0 时 primary。`settingsView` 加第三参 `pending`（草稿）：dirty 时 callout 转 warn「有未应用的改动」、应用按钮转 primary；每组 options 前加带当前值的小标题且跟随草稿；只读 keyValue 去掉长文本行改末尾文案引导。overview 面板注册加 `overview:pending`/`overview:settings` 两个 open effect；settings 面板 `view` 传入 `settingsSel`。
  - `package.json`：删 `composer.actions` 里的 `openSettings`「设置」胶囊（只留 `memory`「AI记忆」）；版本 `0.16.17` → `0.16.18`。
  - `tests/dshgo.mjs`：改第 2 项（顺序/余量/降序/三动作）、第 12 项（胶囊只剩 1 个）、第 17 项（干净态无 primary + 四组小标题）；新增 20 空概览引导、21 超预算 caption、22 脏状态草稿回显；19 → 22 项。
  - `README.md`：徽章 0.16.18；dsh-go 段「四块」改「一处胶囊/一处长按/四个面板」、概览行按新规格、自检项数 17→22。
  - `tests/readme-verify.mjs`：版本锚点 0.16.17 → 0.16.18。

- 关键约束：`composer.strip` 本轮**未恢复**（OW 选保持撤掉）。灰块真凶是 `composer.actions` 插件胶囊在玻璃模糊开启时的 App 渲染 bug（App 玻璃模糊渲染实现），不是 strip；已上报 App 侧 issue，App 侧修复不在本仓库权限内。

## 验证（实测，2026-12-03T12:47Z）
```bash
cd <dsh-selfnote 包目录>
node tests/dshgo.mjs                  # 22/22
npm test                              # 退出码 0（71 文件）
node tests/readme-verify.mjs          # PASS 58 / FAIL 0
node tests/version.mjs                # 三处版本一致 0.16.18
node tests/privacy.mjs                # 3/3，190 文件零命中
node --check lib/dshgo.js             # OK
```
- 真机渲染未验：需 OW 装 0.16.18 看新面板排版、删胶囊后的胶囊行。

## 改动-测试映射
- 概览重排 → dshgo 第 2 项 + 新增 20（空）/21（超预算）。
- 设置脏状态 → 第 17 项改 + 新增 22。
- 删设置胶囊 → 第 12 项加 `length===1` 断言，清单 id 无重复仍成立。
- 版本 bump → version.mjs 三处一致、readme-verify 58/58。

## 文档影响
- README dsh-go 段概览行与自检项数按新实现更新；版本徽章 0.16.18。

## 回滚
- 方式：`git revert <hash>`（本变更尚未 commit）；或用 `D:/AI库/自动化/_t18_backup/` 里的改前副本逐文件覆盖。

## 关联发布
- 待发布 0.16.18（本轮只 bump 版本，未 commit/push/tag/publish，等 OW 授权）。

## 未知 / 风险
- [ ] 到期：真机 0.16.18 装上看新面板排版与胶囊行（OW 侧验收）。
- 任务 A（App 灰块 bug）未修，需 App 侧处理；strip 保持撤掉是 OW 本轮决定。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-11 授权代填（真机验收全部通过）；代码与验证输出已复核；真机已验（OW 12-11）。
- 验证输出：dshgo 22/22；npm test 71；version 0.16.18；readme-verify 58/0；privacy 3/3。
- execution：已执行 —— 随 v0.16.18 发版（tag v0.16.18→db53834）。
- commit / push：已执行 —— 随 0.16.18 发版 commit/push。
