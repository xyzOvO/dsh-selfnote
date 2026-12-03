/**
 * dsh-go 原生界面适配：视图树、清单、桥接注册。
 * 跑法：node tests/dshgo.mjs
 *
 * 这条测试不启动 DSH：用假桥接把 registerDshGo 跑一遍，验证「点按 → 动作 → 效果」的闭环，
 * 以及视图是否满足 App 的上限（组件类型、动作 id、体积）。真机渲染仍需人工看一眼。
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  auditView,
  notesView,
  overviewView,
  pendingView,
  registerDshGo,
  settingsView,
} from '../lib/dshgo.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

const STATE = {
  heading: 'AI记忆',
  pending: 2,
  notes: [
    { index: 0, text: '先给结论，再给过程', tier: 'stable', pin: true },
    { index: 1, text: '改代码前说清改哪几处', tier: 'stable', pin: false, session: true },
  ],
  facts: { approved: [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }] },
  pendingItems: [
    { id: 'p1', title: '把预算提到 1520', source: 'dream', sourceLabel: '做梦', action: 'merge' },
    { id: 'p2', title: '重复行收敛', source: 'memory', sourceLabel: '记忆', action: 'confirm' },
  ],
  budget: { limit: 1520, total: 1107, caps: { persona: 320, notes: 400 } },
  injection: { segments: [{ label: '人格', chars: 296, limit: 320 }, { label: '自述', chars: 348, limit: 400 }] },
}

/* 1. 清单：结构、id 唯一、体积 */
const manifest = pkg.dshGo
assert.ok(manifest, 'package.json 缺 dshGo 清单')
assert.equal(manifest.v, 1)
const ids = []
for (const [surface, entries] of Object.entries(manifest.contributes)) {
  assert.ok(Array.isArray(entries) && entries.length > 0, `${surface} 应该是非空数组`)
  for (const entry of entries) ids.push(entry.id)
}
assert.equal(new Set(ids).size, ids.length, '清单里的 id 有重复：' + ids.join(','))
assert.ok(Buffer.byteLength(JSON.stringify(manifest), 'utf8') <= 16 * 1024, '清单超过 16 KiB')
console.log(`1. 清单合法：${Object.keys(manifest.contributes).length} 个插槽，id 无重复`)

/* 2. 概览视图：待审优先三数 + 预算余量 + 分段降序 + 三动作，且过自检 */
const overview = overviewView(STATE)
const overviewAudit = auditView(overview)
assert.deepEqual(overviewAudit.issues, [])
const metrics = overview.children.find((c) => c.type === 'row').children
assert.deepEqual(metrics.map((m) => m.label), ['待审', '记忆', '自述'])
assert.equal(metrics[0].value, 2)
assert.equal(metrics[0].tone, 'warn')
assert.equal(metrics[1].value, 3)
assert.equal(metrics[2].value, 2)
const bar = overview.children.find((c) => c.type === 'progress')
assert.equal(bar.value, 1107)
assert.equal(bar.max, 1520)
assert.ok(bar.caption.includes('余'), '预算条应带余量文案：' + bar.caption)
const kv = overview.children.find((c) => c.type === 'keyValue')
assert.deepEqual(kv.items.map((r) => r[0]), ['自述', '人格'], '分段按占用降序')
const ovActions = overview.children.find((c) => c.type === 'actions')
assert.deepEqual(ovActions.items.map((a) => a.action), ['overview:pending', 'overview:refresh', 'overview:settings'])
assert.equal(ovActions.items.filter((a) => a.style === 'primary').length, 1, '待审>0 时应有一个 primary')
console.log(`2. 概览视图：${overviewAudit.nodes} 个组件 / ${overviewAudit.bytes} 字节，自检通过`)

/* 3. 待审为空时给提示条，不画一排空格子 */
const empty = pendingView({ pendingItems: [] })
assert.deepEqual(auditView(empty).issues, [])
assert.ok(empty.children.some((c) => c.type === 'callout'), '空列表应该给 callout')
assert.ok(!empty.children.some((c) => c.type === 'actions'), '空列表不该有批量动作')
console.log('3. 待审为空：只给提示条')

/* 4. 待审多选：选项来自数据，未选中时 selected 为空 */
const pending = pendingView(STATE, [])
const picker = pending.children.find((c) => c.type === 'options')
assert.equal(picker.id, 'pending:select')
assert.equal(picker.multi, true)
assert.equal(picker.options.length, 2)
assert.deepEqual(picker.selected, [])
const actions = pending.children.find((c) => c.type === 'actions')
assert.deepEqual(actions.items.map((a) => a.action), ['pending:accept', 'pending:reject', 'pending:defer'])
assert.equal(actions.items.filter((a) => a.style === 'primary').length, 1, '至多一个 primary')
console.log('4. 待审多选：2 个选项、3 个动作、一个 primary')

/* 5. 选中态跟着数据走 */
const pendingPicked = pendingView(STATE, ['p2'])
assert.deepEqual(pendingPicked.children.find((c) => c.type === 'options').selected, ['p2'])
console.log('5. 选中态按 selection 回显')

/* 6. 自述：钉住状态、行动作带 index */
const notes = notesView(STATE)
assert.deepEqual(auditView(notes).issues, [])
const rows = notes.children.find((c) => c.type === 'list').items
assert.equal(rows.length, 2)
assert.equal(rows[0].trailing, '已钉')
assert.equal(rows[1].trailing, '未钉')
assert.deepEqual(rows[1].action, { id: 'note:pin', args: { index: 1 } })
console.log('6. 自述列表：钉住状态与行动作正确')

/* 7. 桥接注册：面板和胶囊动作都接上；点采纳真的调用 actPending */
const calls = []
const fakeBridge = {
  panels: new Map(),
  panel(id, spec) {
    this.panels.set(id, spec)
  },
  ons: new Map(),
  on(id, handler) {
    this.ons.set(id, handler)
    return () => this.ons.delete(id)
  },
}
const off = registerDshGo(fakeBridge, {
  state: () => STATE,
  actPending: (ids, action) => {
    calls.push([ids, action])
    return { ok: true, done: ids, failed: [] }
  },
  togglePin: (index) => ({ ok: true, pin: index === 0 ? false : true }),
})
assert.equal(typeof off, 'function', '应该返回取消函数')
assert.deepEqual([...fakeBridge.panels.keys()], ['overview', 'pending', 'notes', 'settings'])
fakeBridge.panels.get('pending').actions['pending:select']({}, { value: { values: ['p1'] } })
const accepted = fakeBridge.panels.get('pending').actions['pending:accept']({}, {})
assert.deepEqual(calls, [[['p1'], 'accept']])
assert.equal(accepted.refresh, 'pending')
assert.ok(accepted.toast.includes('1'), '成功提示应带条数')
console.log('7. 桥接：四个面板，点采纳 → actPending(ids, accept)')

/* 8. 一条都没选时只提示，不动作 */
const noop = fakeBridge.panels.get('pending').actions['pending:reject']({}, {})
assert.equal(calls.length, 1, '没选条目不该再调 actPending')
assert.ok(noop.toast.includes('先选'))
console.log('8. 没选条目：只提示，不误操作')

/* 9. 处置失败时把原因带到界面上 */
const failing = registerDshGo(fakeBridge, {
  state: () => STATE,
  actPending: () => ({ ok: false, done: [], failed: [{ id: 'p1', error: 'note merge 缺少保留文本' }] }),
})
fakeBridge.panels.get('pending').actions['pending:select']({}, { value: { values: ['p1'] } })
const failure = fakeBridge.panels.get('pending').actions['pending:accept']({}, {})
assert.ok(failure.toast.includes('缺少保留文本'), '失败原因要透出来：' + failure.toast)
assert.equal(typeof failing, 'function')
console.log('9. 处置失败：原因透到 toast')

/* 10. 没有桥接时不注册、不抛错 */
assert.equal(registerDshGo(null, {}), null)
assert.equal(registerDshGo({}, {}), null)
console.log('10. 没有桥接：静默不注册')

/* 11. 自检本身能抓到坏视图 */
const bad = auditView({ type: 'stack', children: [{ type: 'nope', label: 'x'.repeat(300) }] })
assert.equal(bad.ok, false)
assert.ok(bad.issues.some((issue) => issue.includes('不认识的组件')))
assert.ok(bad.issues.some((issue) => issue.includes('超过')))
console.log('11. 自检能抓到坏组件与超长文字')

/* 12. 清单里的胶囊与长按菜单 */
const composer = manifest.contributes['composer.actions'][0]
assert.equal(composer.id, 'memory')
assert.ok(composer.label.length <= 10, '胶囊 label 上限 10 字')
assert.deepEqual(composer.effect, { type: 'open', page: 'panel:overview' })
assert.equal(manifest.contributes['composer.actions'].length, 1, '设置胶囊已撤，只留 AI记忆')
const menu = manifest.contributes['message.actions'][0]
assert.equal(menu.id, 'remember')
assert.ok(menu.label.length <= 12, '菜单 label 上限 12 字')
assert.deepEqual(manifest.wants, ['message'], '长按菜单要声明 wants:["message"]')
console.log('12. 胶囊「AI记忆」直接开面板，长按菜单「记住这句」已声明')

/* 13. 长按一条回复：只取第一行，写完刷新自述面板 */
const written = []
const offs = []
const bridge2 = {
  panels: new Map(),
  strips: new Map(),
  ons: new Map(),
  panel(id, spec) {
    this.panels.set(id, spec)
  },
  strip(id, fn) {
    this.strips.set(id, fn)
  },
  on(id, handler) {
    this.ons.set(id, handler)
    return () => offs.push(id)
  },
}
const offHandle = registerDshGo(bridge2, {
  state: () => STATE,
  actPending: () => ({ ok: true, done: [], failed: [] }),
  togglePin: () => ({ ok: true, pin: true }),
  remember: (text) => {
    written.push(text)
    return { ok: true, count: 7, clipped: false }
  },
})
assert.equal(typeof offHandle, 'function')
const saved = bridge2.ons.get('remember')({ message: '  先给结论，再给过程\n后面还有一大段不该进来的东西  ' }, {})
assert.deepEqual(written, ['先给结论，再给过程'])
assert.equal(saved.refresh, 'notes')
assert.ok(saved.toast.includes('7'), '提示应带自述条数：' + saved.toast)
console.log(`13. 长按记住：写入「${written[0]}」，提示「${saved.toast}」`)

/* 14. 没正文就只提示，不写 */
assert.equal(bridge2.ons.get('remember')({}, {}).refresh, undefined)
assert.equal(written.length, 1, '空正文不该写进去')
console.log('14. 空正文：只提示，不落盘')

/* 15. 写入失败要把原因说出来，且提示不超 40 字 */
const bridge3 = { panels: new Map(), strips: new Map(), ons: new Map(), panel(id, spec) { this.panels.set(id, spec) }, on(id, h) { this.ons.set(id, h) } }
registerDshGo(bridge3, {
  state: () => STATE,
  actPending: () => ({ ok: true, done: [], failed: [] }),
  togglePin: () => ({ ok: true, pin: true }),
  remember: () => ({ ok: false, error: '自述已经满到上限五十条了，先删一条再记' }),
})
const refused = bridge3.ons.get('remember')({ message: '一句想把记下的话' }, {})
assert.ok(refused.toast.includes('满到上限'), '失败原因要透出来：' + refused.toast)
assert.ok(refused.toast.length <= 40, '提示上限 40 字，实测 ' + refused.toast.length)
console.log(`15. 写失败：${refused.toast}`)

/* 16. 取消函数把 on 也解掉 */
const offsBefore = offs.length
offHandle()
assert.ok(offs.includes('remember'), '取消时应该把长按处理也卸掉')
console.log('16. 取消注册：长按处理一并卸掉')

/* 17. 设置面板：开关 / 档位 / 只读引导，过自检 */
const CONFIG = { enabled: true, personaEnabled: true, profileEnabled: false, memoryMode: 'approve', halfLifeDays: 30, tempTtlDays: 7, maxChars: 1600, maxEntries: 40 }
const settings = settingsView(STATE, CONFIG)
const settingsAudit = auditView(settings)
assert.deepEqual(settingsAudit.issues, [])
assert.deepEqual(settings.children.find((c) => c.id === 'settings:toggles').selected, ['enabled', 'personaEnabled'])
assert.deepEqual(settings.children.find((c) => c.id === 'settings:mode').selected, ['approve'])
assert.deepEqual(settings.children.find((c) => c.id === 'settings:halfLife').selected, ['30'])
assert.deepEqual(settings.children.find((c) => c.id === 'settings:tempTtl').selected, ['7'])
const settingsActions = settings.children.find((c) => c.type === 'actions')
assert.equal(settingsActions.items.filter((a) => a.style === 'primary').length, 0, '干净时应用设置不是主按钮')
assert.equal(settingsActions.items[0].style, 'plain')
assert.ok(settings.children.some((c) => c.type === 'callout'))
assert.ok(settings.children.some((c) => c.type === 'text' && c.text.includes('开关 · 已开')))
assert.ok(settings.children.some((c) => c.type === 'text' && c.text.includes('审核模式 · 当前')))
assert.ok(settings.children.some((c) => c.type === 'text' && c.text.includes('事实半衰期 · 当前')))
assert.ok(settings.children.some((c) => c.type === 'text' && c.text.includes('临时记忆保留 · 当前')))
assert.ok(settings.children.some((c) => c.type === 'text' && c.text.includes('设置页')))
console.log(`17. 设置面板：${settingsAudit.nodes} 个组件 / ${settingsAudit.bytes} 字节，自检通过`)

/* 18. 设置写回：选择 → 应用 → setConfig 收到正确补丁 */
const setCalls = []
const bridge4 = { panels: new Map(), strips: new Map(), ons: new Map(), panel(id, spec) { this.panels.set(id, spec) }, on(id, h) { this.ons.set(id, h); return () => {} } }
registerDshGo(bridge4, {
  state: () => STATE,
  config: () => CONFIG,
  actPending: () => ({ ok: true, done: [], failed: [] }),
  togglePin: () => ({ ok: true, pin: true }),
  setConfig: (patch) => { setCalls.push(patch); return { ok: true } },
})
const sp = bridge4.panels.get('settings').actions
sp['settings:toggles']({}, { value: { values: ['enabled'] } })
sp['settings:mode']({}, { value: { values: ['auto'] } })
sp['settings:halfLife']({}, { value: { values: ['15'] } })
sp['settings:tempTtl']({}, { value: { values: ['14'] } })
const applied = sp['settings:apply']({}, {})
assert.deepEqual(setCalls, [{ enabled: true, personaEnabled: false, profileEnabled: false, memoryMode: 'auto', halfLifeDays: 15, tempTtlDays: 14 }])
assert.equal(applied.refresh, 'settings')
assert.ok(applied.toast.includes('已应用'))
console.log('18. 设置写回：勾选/模式/档位合成一个补丁交给 setConfig')

/* 19. 没改任何一项就点应用：只提示，不写 */
const noChange = sp['settings:apply']({}, {})
assert.equal(setCalls.length, 1, '没改动不该再写')
assert.ok(noChange.toast.includes('先改'))
console.log('19. 空改：只提示，不误写')

/* 20. 概览全空：先给引导 callout */
const blank = overviewView({})
assert.deepEqual(auditView(blank).issues, [])
assert.ok(blank.children.some((c) => c.type === 'callout' && c.text.includes('记住这句')))
console.log('20. 概览全空：先给引导 callout')

/* 21. 超预算：caption 写超出且 tone warn */
const overState = { ...STATE, budget: { limit: 1000, total: 1080 } }
const overBar = overviewView(overState).children.find((c) => c.type === 'progress')
assert.ok(overBar.caption.includes('超出 80'), '超预算 caption：' + overBar.caption)
assert.equal(overBar.tone, 'warn')
console.log('21. 超预算：caption 带超出数且标黄')

/* 22. 设置脏状态：草稿值进标题，callout 变黄，应用变主按钮 */
const dirtyView = settingsView(STATE, CONFIG, { toggles: ['enabled'], mode: 'auto', halfLife: '15', tempTtl: '14' })
assert.deepEqual(auditView(dirtyView).issues, [])
assert.equal(dirtyView.children.find((c) => c.type === 'callout').tone, 'warn')
assert.ok(dirtyView.children.some((c) => c.type === 'text' && c.text.includes('已开 1/3')))
assert.ok(dirtyView.children.some((c) => c.type === 'text' && c.text.includes('低风险自动')))
assert.ok(dirtyView.children.some((c) => c.type === 'text' && c.text.includes('当前 15 天')))
assert.equal(dirtyView.children.find((c) => c.type === 'actions').items[0].style, 'primary')
console.log('22. 设置脏状态：标题跟随草稿、提示变黄、应用变主按钮')

console.log('\ndshgo: 22 项全部通过')
