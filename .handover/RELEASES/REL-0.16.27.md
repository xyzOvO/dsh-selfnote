---
project_id: dsh-selfnote
version: 0.16.27
status: published
release_commit: 49f4fb7c783116cf89853828d5dfa6519f756619
tag: v0.16.27
previous_stable: v0.16.26
created: 2026-12-14T15:21Z
---

# REL-0.16.27 发布清单

## 发布内容
- T33 三处机械层加固（CS-33）：中文 2-gram 召回 / 注入脱敏扩邮箱+身份证 / material 触发词补同义。
- T34 open-web 去宿主鉴权依赖（CS-34）：宿主闸降 anonymous + 插件层鉴权 + /page 注入 token + 请求带头。真机 UI 点验已过。
- 版本 0.16.26 → 0.16.27（patch，+0.0.1 合规）。

## 四样事实（执行时实测）
- release commit：`49f4fb7c783116cf89853828d5dfa6519f756619`
- annotated tag：`v0.16.27`（tag object `ebb4aca5...` 指向 `49f4fb7`）
- GitHub Release：https://github.com/xyzOvO/dsh-selfnote/releases/tag/v0.16.27 （published_at 2026-12-14T15:20:34Z / draft=false / prerelease=false）
- npm：`dsh-selfnote@0.16.27`（publish exit 0 / shasum 11536ba71c97a95b56bbe446dd3476e8cc0b9bad / integrity sha512-Ke4yJoRWBnHJD... / 46 文件）

## 发布前预检
- npm test 连跑 3 次 exit 0；accept 12/12；readme-verify 58-0；version 三处一致。
- 首次 npm test exit=1 系 undo-lock 子进程偶发时序，单跑+重跑全绿，非回归。
- privacy 221 文件零命中；npm pack --dry-run 46 文件白名单。
- gitleaks 8.30.1：274 commit / 3.29MB 零泄漏。
- npm 官方源登录态有效（xyz66）；0.16.27 查重未占用；registry 显式官方源。
- 审核：CS-33/CS-34 经 OW m26976 明确授权代填审核栏，status → verified。

## 发布后三层核对（实测对齐）
- npm registry 单版本 endpoint：`version=0.16.27` / `gitHead=49f4fb7c783116cf89853828d5dfa6519f756619` / `shasum=11536ba71c97a95b56bbe446dd3476e8cc0b9bad` / `integrity=sha512-Ke4yJoRWBnHJD...` / `unpacked=1.2MB`。
- `dist-tags.latest=0.16.27`（从 0.16.26 翻转，权威源实测）。
- `git rev-parse HEAD` = `git rev-parse 'v0.16.27^{commit}'` = `49f4fb7`（三者一致）。
- GitHub Release：draft=false / prerelease=false / published_at=2026-12-14T15:20:34Z / tag_name=v0.16.27。
- 传播延迟：publish 返回后约 7 分钟 registry 才可见（`PUT 202 Accepted` 已确认提交成功）；期间未重发，避免撞 E409。

## 未验证项 / 观察
- 发布后 15–30 分钟错误率与日志观察窗口：进行中，未验证。
- 真机 Origin 头形状未逐项点验（21i 覆盖跨站 Origin 与错 token）。

## 回滚预案
- 回退上一稳定版 v0.16.26；npm 48h 内可 unpublish、超时用 deprecate；`git revert 49f4fb7`。
