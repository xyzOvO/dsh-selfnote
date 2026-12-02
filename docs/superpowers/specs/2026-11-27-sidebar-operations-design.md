---
status: 待批准
created: 2026-11-27
updated: 2026-11-27
type: 设计稿
---

# 侧栏操作整合设计（日常操作全进侧栏）

## 1. 背景与目标

OW 诉求（m07147）：**用户要做的操作全部在侧栏里，设置栏只放详细设置**。

现状：侧栏确认页已有两类日常动作——新记忆（记下来/不记了）、旧记忆（不当数了/还作数/都不处理）。但仍有三类日常操作散在设置页，用户得「左下角齿轮 → AI 记忆 → 记忆」横跳：

1. 没进注入的条目「去改」（提醒卡上，跳设置页滚动定位）
2. 改已记住记忆的正文
3. 恢复已退役记忆

目标：把这三类搬进侧栏，配置类（开关/预算/上限/标题/引导语/导入导出/体检/索引）一律留设置页。

## 2. 红线（builder check 后定稿）

- **判断权留给人**：只提供按钮，不自动退役、不自动改、不自动恢复。
- **服务端零改动**：全走现有 `POST /fact`，不新增路由、不改数据契约。精确回指靠客户端复刻预览算法实现（§5）。
- **不静默改错条目**：精确回指唯一命中才直改；多条命中列出来让人选；零命中提示去设置页，绝不"取第一条"。
- **状态最小化**：确认页现有两个 useState（state/notice）之后**只追加一个草稿 useState**（`draft`，存 `{id,text}`），不新增其他组件状态。这条取代初稿里"不新增 useState"的自我约束——OW 已拍板（m07243）加一个草稿 hook 换取可测试性，追加在末尾不动现有 hook 序号。

## 3. 搬什么 / 不搬什么

**搬进侧栏（三个折叠区，见 §4）**：没进注入就地改 / 已记住改正文 / 已退役恢复。

**留设置页**：注入开关、各段预算、字数上限、标题、引导语、导入导出、人格导入、预设、体检、索引、清空。

**本次明确排除（不算遗漏，OW 分层里属"其他"）**：
- 已生效习惯的撤销（lib/client.js:2353-2372）、习惯升成（:2390-2397）——习惯不是记忆条目，留设置页。
- 关系记忆改名/归档/置顶（:2552-2629）、复盘候选分发（:2043-2154）——各有专用界面，不塞进记忆确认页。
- 候选记忆的采纳/丢弃——已在侧栏现有新记忆卡，不重复。

**顺带清理**（注意同步改测试 pin，见 §8）：
- 空态那句「想改已经记住的 → 左下角齿轮 → AI 记忆 → 记忆」删掉（操作已在侧栏）。
- 有效性卡底那句「自己选：左下角齿轮 → AI 记忆 → 记忆」改成「更多操作在下方」。

## 4. 侧栏 UI 结构

确认页 `MemoryConfirmPage`（lib/client.js:3025-3179）根 `sn-root sn-confirm` 下，顺序：

1. `noticeNode`（操作反馈，已有）
2. 新记忆卡（已有，不动）
3. 旧记忆有效性卡（已有，仅改底部提示文案）
4. **常驻折叠区**（新增，默认收起，原生 `<details>/<summary>`）——不管有没有候选/有效性卡都渲染：

   - **折叠区 A「没进注入的，点开改（N）」**：列能精确回指到 `state.facts.approved` 的 skipped 条目（回指算法见 §5，回指不到的不列）。每条显示段标签 + 原因 + 预览 + 「改这条」按钮。点击展开内联输入框（复用 `draft` hook），提交走 `patchTextById(id, value)`。多条命中时列出候选让人点，不静默选第一条。
   - **折叠区 B「已记住的，改文字（N）」**：列 `state.facts.approved`，每条显示正文 + 「改文字」按钮。点击展开内联输入框，草稿写入 `draft`（不是在 DOM 里取值），提交走 `patchTextById(id, draft.text)`。
   - **折叠区 C「已退役的，恢复（N）」**：列 `state.facts.retired`，每条显示正文 + 「恢复」按钮。点击走 `restoreFact(id)`。

三个 `<summary>` 标题带数量；空组标题仍显示，注明「暂无」。折叠区 A/B 共用同一个 `draft` hook（同一时刻只会展开一个输入框；点开新的会替换旧草稿）。

## 5. 精确回指算法（A 区，服务端零改）

skipped 条目的 `id` 是 `skippedId(key,text)` 哈希、不是原始事实 id；`preview` 是 `previewOf(原文)`（NFKC + 空白归一 + 按字素簇截 60 字，超长带 `…`）。原始事实正文在 `state.facts.approved[].text`。所以客户端复刻同一个预览算法即可精确反查：

```
// 客户端复刻 lib/explain.js 的 previewOf（只用 Intl.Segmenter，不碰 node:crypto）
function previewOf(text, max = 60) {
  var s = String(text ?? '')
  var seg = new Intl.Segmenter('und', { granularity: 'grapheme' })
  var parts = Array.from(seg.segment(s), function(p){ return p.segment })
  if (parts.length <= max) return s
  return parts.slice(0, max).join('') + '…'
}
function locateByPreview(preview, facts) {
  var hit = facts.filter(function(f){ return previewOf(f.text) === preview })
  if (hit.length === 1) return { id: hit[0].id }
  if (hit.length > 1) return { candidates: hit }   // 列出来让人选
  return { id: -1 }                                 // 提示去设置页
}
```

- 只有两条事实**前 60 字素完全相同**才会多条命中——此时列出候选正文让人点，不静默取第一条。
- 旧 `/state`（skipped 只是字符串、没经 previewOf）可能零命中——提示「没找到对应的记忆，去设置页改」，不发请求。
- notes 段的 core 条目 preview 是固定文案「素材层，不注入」，回指不到 facts——折叠区 A 不列这类（本折叠区只管记忆条目的就地改）。

## 6. 接口与动作（只读核实，均不改服务端）

- 改正文：`apiPost('/fact', { id, text })`（现 saveFactText lib/client.js:825-843 的契约），成功后 `setState(data)` + `setNotice('记忆正文改好了，下一回合生效。')`。
- 恢复：`apiPost('/fact', { id, status: 'approved' })`（现 setFact lib/client.js:866-887 的 approved 分支，自动清 retiredAt），成功后 `setState(data)` + `setNotice('恢复了，下一回合进注入。')`。
- 失败统一 `setNotice('没改成：' + err)`。
- `POST /fact` 的 text/status/action 三分支都 `return stateOf(inline)`（lib/index.js:3561-3597），下发 `facts.approved/retired/retiredCount` 与 `injection.segments`，`setState(data)` 刷新正确。
- 落点：确认页 lib/client.js:3025-3179；decide/validityAction :3041-3067；skippedItems :2405-2424（seg.skippedDetail 的 preview，兼容旧 skipped 字符串）；findByPreview/SkippedNotice :127-175；POST /fact lib/index.js:3561-3597。

## 7. 明确不做

- 不搬任何配置项进侧栏。
- 不改服务端、不改 facts 数据契约、不新增 state 字段。
- 不自动退役/改/恢复，不静默"取第一条"。
- 不新增页签或独立面板，只在现有确认页下方加折叠区。
- 不搬习惯/关系/复盘（§3 已归类）。

## 8. TDD 验证（tests/client.mjs 为主）

1. 三个折叠区标题渲染、默认收起（原生 details 无 open 属性）。
2. A 区精确回指：preview 唯一命中 → 发 `POST /fact {id,text}`；多条命中 → 列候选、不自动改；零命中 → 提示「没找到对应的记忆」，不发请求。
3. B 区草稿：输入框 onChange 写入 `draft` hook（追加在现有两 hook 之后，测试替身按序号捕获第三个 setter）；提交发 `POST /fact {id,text}`，值为草稿文本、非空态。
4. C 区恢复：发 `POST /fact {id,status:'approved'}`。
5. 空态不再出现「左下角齿轮 → AI 记忆 → 记忆」；有效性卡底部提示改为「更多操作在下方」。
6. 无候选/有效性卡时折叠区仍渲染（空态不是整页空）。
7. **同步改测试 pin**：`tests/ux-regressions.mjs:27` 正向 pin 旧空态文案「左下角齿轮 → AI 记忆 → 记忆」，删除该文案必须同步改这条断言；新折叠区文案避开 `tests/client.mjs:433-435` 的 pin（空态不含「这几条都不处理」）。

## 9. 交付边界

- 版本 0.16.3 不动；本次改动是本地新增，发版升 0.16.4 待 OW 点头。
- 不 push / 不 tag / 不发版；commit 与文档不写来源痕迹。
- 行尾：lib/client.js 纯 LF、tests/client.mjs 纯 LF；lib/index.js（CRLF=3922）与 tests/client-state.mjs（CRLF=776）本次不碰。
- 交付后需 OW 重启实机验：侧栏折叠区可见、三个动作真生效。
