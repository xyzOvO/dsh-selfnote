/**
 * Web 控制页的冒烟测试：把页面里的浏览器脚本抠出来，在一套最小 DOM 上跑一遍。
 *
 * 为什么值得单独测：这一页的渲染函数是「h(tag, props, ...children)」手搓 DOM，
 * 传数组、传 null、传 0 都得能正确落到 appendChild。刚踩过一次：
 * h('div', null, list.map(...)) 直接把 Array 塞进 appendChild，整页白屏只留一行报错，
 * 而服务端返回的 HTML 是 200 —— 光测接口状态码根本发现不了。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const { renderWebPage } = await import(pathToFileURL(join(here, '..', 'lib', 'web-page.js')).href)

let pass = 0
function t(name, cond) {
  assert.ok(cond, name)
  pass += 1
  console.log('  ok ' + name)
}

/* ---------- 最小 DOM ---------- */
function makeEl(tag) {
  const el = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    children: [],
    attrs: {},
    className: '',
    style: {},
    value: '',
    checked: false,
    selected: false,
    disabled: false,
    _text: '',
    appendChild(c) {
      if (c === null || typeof c !== 'object' || !c.nodeType) {
        throw new Error('appendChild got non-node: ' + Object.prototype.toString.call(c))
      }
      el.children.push(c)
      return c
    },
    setAttribute(k, v) {
      el.attrs[k] = String(v)
    },
    addEventListener(type, fn) {
      el['on:' + type] = fn
    },
    get textContent() {
      return el._text
    },
    set textContent(v) {
      el._text = String(v)
      el.children = []
    },
  }
  return el
}

function textOf(node) {
  if (node.nodeType === 3) return node.text
  const own = node._text || ''
  return own + node.children.map(textOf).join('')
}

const ids = {}
function byId(id) {
  if (!ids[id]) ids[id] = makeEl('div')
  return ids[id]
}

let ready = null
const document = {
  createElement: makeEl,
  createTextNode: (text) => ({ nodeType: 3, text: String(text) }),
  getElementById: byId,
  addEventListener(type, fn) {
    if (type === 'DOMContentLoaded') ready = fn
  },
}

/* ---------- 样例状态（形状对齐真实 /state） ---------- */
const state = {
  ok: true,
  version: '9.9.9',
  heading: 'AI记忆',
  entries: 2,
  chars: 120,
  pending: 1,
  notes: [
    { index: 0, text: '第一条自述', tier: 'stable', pin: true, date: '2026-12-01', expired: false },
    { index: 1, text: '第二条自述', tier: 'core', pin: false, date: '2026-12-02', expired: false },
  ],
  pendingItems: [
    { id: 'p1', source: 'dream', sourceLabel: '纠错建议', action: 'merge', title: '合并重复', text: '正文', evidence: { quote: '原话' }, createdAt: '2026-12-02' },
  ],
  persona: { enabled: true, l0: 'L0', l1: 'L1', l2: 'L2', l0Chars: 2, l1Chars: 2, l2Chars: 2, l0Limit: 320, l1Limit: 900, l2Limit: 1600 },
  facts: {
    approved: [{ id: 'f1', text: '一条记忆', tags: ['沟通'], status: 'approved', hitCount: 3, source: 'session-x#m1' }],
    candidates: [],
    retiredCount: 0,
  },
  corrections: { total: 1, unused: 1, items: [{ id: 'c1', at: '2026-12-01T00:00:00Z', quote: '纠正原话', used: false, strength: 'strong', session: 'session-y', idx: 3 }] },
  budget: { enabled: true, limit: 1520, total: 1107 },
  injection: {
    enabled: true,
    text: '注入全文',
    segments: [
      { key: 'persona', label: '人格', limit: 320, chars: 296, kept: [], skipped: [] },
      { key: 'notes', label: '自述', limit: 400, chars: 348, kept: [], skipped: [] },
    ],
  },
}

const fetchCalls = []
let postReply = null // 设了就让 POST 回这个包（复现「HTTP 200 但 ok:false」）
const fetchStub = (url, opts) => {
  fetchCalls.push({ url, opts: opts || {} })
  const payload = postReply && opts && opts.method === 'POST' ? postReply : state
  return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(payload)) })
}

/* ---------- 抠脚本、跑起来 ---------- */
const html = renderWebPage()
const start = html.indexOf('<script>') + '<script>'.length
const end = html.lastIndexOf('</script>')
assert.ok(start > 0 && end > start, 'HTML 里要有一段内联脚本')
const code = html.slice(start, end)

const run = new Function('window', 'document', 'fetch', 'confirm', 'setTimeout', 'clearTimeout', code)
run({}, document, fetchStub, () => true, (fn) => fn(), () => {})
assert.equal(typeof ready, 'function', '脚本要注册 DOMContentLoaded')

t('8.1 页面 HTML 自带内联脚本且能注册启动钩子', typeof ready === 'function')

ready()
await new Promise((r) => setTimeout(r, 20))

const main = byId('main')
const nav = byId('tabs')
t('8.2 启动后主区有内容（不会白屏）', main.children.length > 0)
t('8.3 版本号渲染出来', byId('ver').textContent === 'v9.9.9')
t('8.4 页签渲染出 6 个', nav.children.length === 6)
t('8.5 待审页签带角标', textOf(nav).includes('待审 1'))

const body = textOf(main)
t('8.6 概览显示自述条数', body.includes('条自述'))
t('8.7 概览显示预算合计', body.includes('1107') && body.includes('1520'))
t('8.8 概览显示注入全文', body.includes('注入全文'))
t('8.9 概览的段预算条带出段名', body.includes('人格') && body.includes('自述'))

/* 切到每个页签都不许抛：数组/空值传进 appendChild 的坑就在这里 */
for (const [i, label] of ['概览', '自述', '人格', '记忆', '待审', '纠错'].entries()) {
  const btn = nav.children[i]
  assert.ok(btn && typeof btn['on:click'] === 'function', label + ' 页签要有点击处理器')
  btn['on:click']()
  await new Promise((r) => setTimeout(r, 5))
  t('8.' + (10 + i) + ' 切到「' + label + '」页渲染不抛', main.children.length > 0)
}

t('8.16 纠错页列出纠正原话', textOf(main).includes('纠正原话'))

/* 布尔属性：setAttribute('disabled', false) 会写出 disabled="false"，浏览器只认属性在不在，
   结果 disabled:false 的按钮全变成不可点。真机上就是「采纳/驳回/暂缓 点不动」。 */
function findAll(node, pred, out = []) {
  if (!node || node.nodeType !== 1) return out
  if (pred(node)) out.push(node)
  node.children.forEach((c) => findAll(c, pred, out))
  return out
}
nav.children[4]['on:click']()
await new Promise((r) => setTimeout(r, 5))
const buttons = findAll(main, (n) => n.tagName === 'BUTTON')
for (const label of ['采纳', '驳回', '暂缓']) {
  const hit = buttons.filter((b) => textOf(b) === label)
  t(
    '8.' + (17 + ['采纳', '驳回', '暂缓'].indexOf(label)) + ' 待审「' + label + '」可点（disabled 走 property 不走属性）',
    hit.length > 0 && hit.every((b) => b.disabled === false && b.attrs.disabled === undefined),
  )
}

/* 点一下要真的发出 POST，而不是「按钮好看但没接线」 */
const acceptBtn = buttons.find((b) => textOf(b) === '采纳')
fetchCalls.length = 0
acceptBtn['on:click']()
await new Promise((r) => setTimeout(r, 20))
const posted = fetchCalls.filter((c) => c.url.includes('/pending/act'))
t(
  '8.20 点「采纳」真发 POST /pending/act',
  posted.length === 1 &&
    posted[0].opts.method === 'POST' &&
    JSON.parse(posted[0].opts.body).action === 'accept' &&
    JSON.parse(posted[0].opts.body).ids[0] === 'p1',
)
/* 后端 200 + ok:false：必须显示真实原因，不能报「已采纳」 */
postReply = {
  ok: false,
  action: 'accept',
  done: [],
  failed: [{ id: 'p1', error: 'note merge 缺少保留文本' }],
}
fetchCalls.length = 0
acceptBtn['on:click']()
await new Promise((r) => setTimeout(r, 30))
const toastEl = document.getElementById('toast')
t(
  '8.21 采纳失败时显示后端给的原因，而不是「已采纳」',
  textOf(toastEl).includes('缺少保留文本') && !textOf(toastEl).includes('已采纳'),
)
t(
  '8.22 失败后仍然重拉 /state（列表要跟着刷新）',
  fetchCalls.some((c) => c.url.endsWith('/state')),
)
postReply = null

console.log('\nWeb 控制页 22 项通过')
console.log('pass=' + pass)
