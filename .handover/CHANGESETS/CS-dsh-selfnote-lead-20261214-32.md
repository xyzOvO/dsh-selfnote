---
id: CS-dsh-selfnote-lead-20261214-32
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-14T02:26Z
---

# 变更集

## 基本信息
- 关联任务：T32（DSH 0.3.0 兼容适配；让老用户能经插件市场升级）
- 目的：运行宿主已升到 DSH 0.3.0-rc.1，此前插件仅因「无 engines.dsh、peer 无 dsh-* 包」而侥幸放行。本轮显式声明兼容区间 + React 双版本 peer，让 0.2.x 老用户与 0.3.0 新用户都能从插件市场正常安装/升级；顺带修掉一条与适配无关、已到期的测试时间炸弹，保证全量门禁回绿。
- 授权链：OW「适配 DSH 0.3.0+」→ 给 GitHub releases 链接 →「要让老用户能通过插件市场升级」→「保证正常更新，修复 bug，准备发适配版本」→「继续」。
- 本轮性质：2 处声明（engines.dsh / react peer）+ 1 处版本 bump + 1 处徽章同步 + 2 条测试守卫 + 1 处测试夹具时间炸弹修复 + 交接卡记账。**不改任何 lib/ 运行时源码，不 bump 外发（版本已改待发版），不 commit / 不 push / 不发布**，审核栏留空（仅人可写）。
- 关键判据（semver 7.8.6 实测）：一段式 `>=0.2.2-rc.5 <0.4.0` 在默认口径下匹配不了 0.3.0-rc.1（prerelease 陷阱）；必须三段 OR，且 includePrerelease true/false 两口径都全绿覆盖 0.2.2-rc.5 ~ 0.3.5、排除 0.4.0。

## 改动文件
  - `package.json`：version 0.16.25→0.16.26；engines 增 `"dsh": ">=0.2.2-rc.5 <0.2.3-0 || >=0.2.3-0 <0.3.0-0 || >=0.3.0-0 <0.4.0-0"`；peerDependencies.react `^18.3.1`→`^18.3.1 || ^19.3.1`。
  - `README.md`：第 14 行徽章 version-0.16.25→0.16.26。
  - `tests/version.mjs`：末尾加第 6/7 条守卫——钉住 pkg.engines.dsh 恒等三段式常量 DSH_RANGE、react peer 恒等 `^18.3.1 || ^19.3.1`，附实测口径注释。
  - `tests/notes-fair.mjs`：第 7 项临时条夹具写死 `date:'2026-11-28'` → 相对日期 `new Date(Date.now() - 2*86400000).toISOString().slice(0,10)`。根因：lib/store.js DEFAULT_TEMP_TTL_DAYS=14，测试运行日距写死日期超过 14 天即判过期、不进注入，断言必红。

## 验证
```bash
cd <dsh-selfnote 包目录>
node tests/version.mjs                 # 预期：三处一致 0.16.26，engines.dsh/react peer 两条守卫通过
node tests/readme-verify.mjs           # 预期：PASS 58 / FAIL 0
node tests/notes-fair.mjs              # 预期：第 7 项「临时条保底仍在」通过（时间炸弹修复）
npm test                               # 预期：79 节点全绿（修复前 78/79，唯一失败即 notes-fair 第 7 项）
node tests/privacy.mjs                 # 预期：3/3 通过，218 文件本机路径/令牌/邮箱零命中
node --check tests/version.mjs && node --check lib/index.js
```
- 改动-测试映射：engines.dsh / react peer → version.mjs 第 6/7 条守卫 + 发布前用 semver 复算；notes-fair 夹具 → 同文件第 7 项，修复前实测红（stale temp 被判过期），修复后绿。
- 门禁实跑：npm test 79/79（node26 逐条跑 test 链，非崩坏的 nvm v14 npm-cli）、readme-verify 58/0、version 三处 0.16.26、privacy 3/3、两文件 node --check 全过；package.json/README/version.mjs 纯 LF（CR=0），lib/index.js CRLF 5177 / bare LF 0 未触。
- 自检：编号合规 / 本变更集 status=awaiting-review 且审核栏留空 / 改动与 CLAIMS 一致 / JOURNAL 已追加 / 临时探针脚本与 .bak 备份均未留在项目内（备份隔离在 D:\AiMod\02\_selfnote_bak_20261214）。

## 文档影响
- README 仅徽章版本号 0.16.25→0.16.26，不含新功能描述（本轮无功能变更）。对外文本无本机路径、无指向性命名。

## 回滚
- `git checkout -- package.json README.md tests/version.mjs tests/notes-fair.mjs` 撤销。注意 version bump 一并回滚，回滚后版本回到 0.16.25。

## 关联发布
- 拟发 0.16.26（适配版本）；当前尚未 commit / 未 tag / 未 push / 未发版，等 OW 在场。

## 未知 / 风险
- [ ] 0.3.0-rc.1 是 0.3.0 系列首个候选版、非稳定版（GitHub releases 权威源）；兼容区间上界设为 `<0.4.0-0`，0.4.0 发布后需重新评估。
- [ ] 真机点验未做：只在 current 会话确认 bundle 无 error、记忆注入正常；0.3.0-rc.1 下设置页/工具面板逐一点击待 OW 实测。
- [ ] 本轮未碰 `lib/` 运行时代码，React 19 兼容性按升级指南逐条核对（client.js 从共享模块表 require react、无被移除 API）而非真机渲染验证。
- [ ] 一条既有非本轮缺陷：notes-fair 时间炸弹本可单独成 CS，因 OW 授权「修复 bug、保证全量更新」并入本批。

## 审核结果（仅人可写）
- 结论：通过 —— OW 授权代填。适配范围（engines.dsh 三段式区间 + react 双 peer + 版本 0.16.26）与 semver 7.8.6 两口径实测一致；notes-fair 时间炸弹改相对日期，根因与改法对得上；不改 lib/ 运行时源码。发版四样齐，权威源逐项核对一致，无 Critical。
- 验证输出：npm test 79/79（修复前 78/79，唯一失败即 notes-fair 第 7 项）/ readme-verify 58-0 / version 三处 0.16.26 / privacy 3/3 218 文件零命中 / 两文件 node --check 全过；package/README/version.mjs 纯 LF、lib/index.js CRLF 5177 bare LF 0 未触。发版权威源（registry.npmjs.org，带 cache-buster）：latest=0.16.26 / gitHead 4ca76d4ffedc996fd08085e96d6a0248f7d41668 / shasum e70f1fc41ac999e519b34c684bc853d3d3583824 / integrity sha512-YUisxCfNhp3Em6N2ajx/bpJkZXvQ3GuRzvXucd4+XOMawXV3zHIJSOY/T4lbfTuOD5ODqcCj4m/MnrtLNhgjCg== / 46 文件 / published 2026-12-13T18:44:32Z。
- execution：已执行 —— 版本 bump + 徽章 + 2 守卫 + 时间炸弹修复已落盘；随后 commit 4ca76d4（10 文件，feat 适配 DSH 0.3.0）、annotated tag v0.16.26（tag object 6df60f5）、git push origin main:main + tag、GitHub Release、npm publish 官方源全部完成，OW 在场授权发版。
- commit / push：commit 4ca76d4ffedc996fd08085e96d6a0248f7d41668；tag v0.16.26（object 6df60f5f864531a18857080491328b823d17eeca）；main + tag 已推远端并 ls-remote 核对一致；GitHub Release https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.26（notes 中性）；npm dsh-selfnote@0.16.26=latest。
