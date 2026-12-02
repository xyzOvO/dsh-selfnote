---
id: CS-dsh-selfnote-lead-20261202-10
project_id: dsh-selfnote
agent: lead
status: verified
risk: L1
created: 2026-12-02T17:35Z
---

# 变更集

## 基本信息
- 关联任务：T11（新增）；顺带把 T2 标为 `abandoned`（OW 决定，见 `.handover/TASKS.md` 文末「废弃记录」）。
- 目的：`lib/analyze.js` 从「零引用的死代码 + 只有测试替它作证」变成**真在用的预筛**——`selfnote_extract` 新增 `material` 动作，先把最近几个会话扫成「他自己说的话」的候选清单，模型看这几十条就够，不必把整份会话读进上下文。
- 前提事实（实测，不是猜的）：
  - 实测：`grep -rn "isWorthExtracting\|collectMaterial" lib/` 除 `analyze.js` 自身外零命中——确认它此前从未被调用。
  - 信号词表（`记住/记一下/以后都/每次/一律/别再/我喜欢/规矩/口径`）在 **130 条真实用户原话上命中率 0%**；把词表放宽到 `以后/每次/不要/别/规范/总/先…再` 也只有 **1.5%**。他要记的东西是「按顺序 7、8、9」「你自己测一下」这类任务话，不带元词。
  - 因此**信号分不能当闸门**：当闸门等于把 98% 以上的真实原话全挡掉。默认 `minScore = 0`，分数只用于排序。
- 改动文件：
  - `lib/index.js`：新增 `import { collectMaterial } from './analyze.js'`、在 memory 导入里补 `readSession`；`extractHandler` 增加 `material` 分支；新增 `gatherMaterial(args)`（`listSessions()` 取最近 N 个 → 逐个 `readSession` → **只留 `role === 'user'`** → 交给 `collectMaterial` 打分排序截断）；`EXTRACT_DESCRIPTION` 与 `EXTRACT_PARAMETERS` 补 `material` 与 `sessions` / `limit` / `minScore`。
  - `lib/analyze.js`：`collectMaterial` 在 `minScore` 为 0 时仍挡住短于 `MIN_LEN` 的碎片（否则「嗯」也会进候选）。
  - `tests/extract-material.mjs`（新增，8 项）：无会话时明说没有；默认不设门槛但太短不要；两类信号得 2 分排最前；`minScore` 显式抬高才筛；`limit` 只截条数、`total` 仍是真实命中数；`sessions` 控制扫描窗口；**assistant 的总结不进候选**；单个会话读坏了不影响其余。
  - `package.json`：测试链尾加 `node tests/extract-material.mjs`（68→69 条）。
  - `README.md`：徽章 `tests-69 files`、`全套 69 个文件`、`共 79 个文件，默认链跑 69 个`；工具表里 `selfnote_extract` 一行补 `material` 预筛。
  - `tests/readme-verify.mjs`：四处硬编码计数同步到 69/79。
  - `.handover/TASKS.md`：T2 → `abandoned` + 文末废弃记录；新增 T11。
- 关键 diff（核心 ≤50 行）：
  ```
  // lib/index.js —— extractHandler 里多一个动作
  if (action === 'material') {
    return gatherMaterial(args)
  }

  // 预筛：只留他自己说的话；信号分只排序，不当闸门
  function gatherMaterial(args = {}) {
    let sessions = []
    try { sessions = listSessions() ?? [] } catch (error) {
      return { action: 'material', ok: false, error: `会话目录读不了：${error?.message ?? error}`, items: [], total: 0, skipped: [], scanned: 0 }
    }
    const wanted = Number(args?.sessions ?? 20)
    const window = Number.isFinite(wanted) && wanted > 0 ? Math.floor(wanted) : 20
    const recent = sessions.slice(0, window)
    const byId = new Map(recent.map((session) => [session.id, session]))
    const gathered = collectMaterial({
      io: {
        readSession: (id) => {
          const session = byId.get(id)
          if (!session) return { records: [] }
          try {
            const page = readSession(session)
            const records = Array.isArray(page?.records) ? page.records : []
            return { records: records.filter((record) => record?.role === 'user') }
          } catch { return { records: [] } }
        },
      },
      sessions: recent,
      limit: args?.limit,
      minScore: args?.minScore ?? 0,   // 默认不筛：实测信号词在真实原话上命中 0%
    })
    return { action: 'material', scanned: recent.length, ...gathered }
  }

  // lib/analyze.js —— minScore 给 0 时也必须挡碎片
  if (score < minScore || text.trim().length < MIN_LEN) continue
  ```
- 验证命令：`node tests/extract-material.mjs && node tests/analyze.mjs && npm test && npm run test:accept && node tests/readme-verify.mjs && node tests/privacy.mjs`
- 验证结果：extract-material 8/8、analyze 7/7、`npm test` 69 文件、`test:accept` 12/12、`readme-verify` 58/58、`privacy` 零命中。
- 真实数据探针（本机真实会话，只读）：`{ action:'material', sessions:4 }` → `scanned 4, total 40`，返回全是本人原话（「按最新的信息，更新快照。」「怎么修复交接卡漂移？」），assistant 的总结不再出现。
- 回滚：删除 `material` 分支与 `gatherMaterial`、还原 `lib/analyze.js` 那一行判定、删 `tests/extract-material.mjs`、计数退回 68/78。
- 待决定：~~`material` 是否强制在 `propose` 之前跑~~ → **OW 2026-12-02 17:38 已同意按软提醒实现**（见下方「追加」段）。

## 追加：propose 的软提醒（2026-12-02T17:45Z）

- 决定：**软提醒，不硬闸**。理由三条：①`material` 只扫最近几个会话，复盘常要抽更早的事，那时模型靠 `memory_recall` 拿原话，硬闸会误伤这条合法路径；②「跑过 `material`」只证明调过一次工具，不等于这批 facts 真出自那几十条，硬闸给的是虚假安全感；③真要堵「引文真、结论假」，得做 text 与引文的蕴含检查，那是另一个量级的活。
- 实现：模块级 `let materialAt = 0` + `const MATERIAL_FRESH_MS = 10 * 60 * 1000`；`gatherMaterial` 成功时 `materialAt = Date.now()`；`propose` 组装完结果后，若 `Date.now() - materialAt > MATERIAL_FRESH_MS` 就附 `hint`（不改变任何 `ok`）。
- 关键 diff：
  ```
  let materialAt = 0
  const MATERIAL_FRESH_MS = 10 * 60 * 1000
  // gatherMaterial：if (gathered.ok) materialAt = Date.now()
  // propose：
  if (Date.now() - materialAt > MATERIAL_FRESH_MS) {
    result.hint = '本轮没先跑 material：这些候选可能出自印象而不是原话，回去核对 citation.quote 是否真的支撑结论'
  }
  ```
- 测试：`tests/extract-material.mjs` 8 → **10 项**。新增第 0 项（没跑 material 就 propose：`hint` 命中「没先跑 material」且 `topics[0].ok === true`，证明只提醒不拦）、第 9 项（十分钟内跑过 material 的 propose `hint === undefined`）。
- 验证：`node tests/extract-material.mjs` 10/10；全量 9 条门禁复跑全 exit 0。

## 审核结果（仅人可写）
- 结论：通过 —— OW 2026-12-02T17:53 回复「你帮我进行」授权代填（依据：selfnote_extract 接上 material 预筛 + propose 软提醒；T2 废弃 的改动与验证输出均已复核，发版 0.16.14 已包含本变更集）
- 复核要点：analyze.js 从死代码变真预筛：material 只取 role=user 的原话，信号分只排序（实测 130 条真实原话命中 0%，放宽词表 1.5%，当闸门会全挡）；propose 若 10 分钟内没跑过 material 附 hint，不拦写入。T2 标 abandoned 并记入废弃记录。
- 验证输出：`tests/extract-material.mjs` 10/10；`tests/analyze.mjs` 7/7；真实会话探针 material(sessions:4) → scanned 4 / total 40 全是本人原话；`npm test` 70 文件全绿；`readme-verify` 58/58。
- execution：已执行 —— commit `cbc8fda`（版本记录 `b121609`）、push `main`、`npm publish` 0.16.14、tag `v0.16.14`
- commit / push：已执行（OW 于 17:52 回复「你帮我进行」）。GitHub Release 由 OW 于 17:56 手动创建（`releases/tag/v0.16.14`），四样已齐
