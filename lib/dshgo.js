/**
 * dsh-go 原生界面适配：面板 + 胶囊动作。
 *
 * 为什么单独一个文件：dsh-go（Android 客户端）不执行插件代码，只认一棵 JSON 组件树。
 * 这里只做「把 state 变成视图」和「把点按变成动作」，不碰磁盘、不碰 HTTP，
 * 所以能脱离 App 直接单测（tests/dshgo.mjs 用假桥接跑一遍）。
 *
 * 宿主没有 dshGo 桥接时（桌面 DSH / 网页版），registerDshGo 整段不执行，
 * 原有设置页与 /api/selfnote/page 照旧，两边互不影响。
 */

/* 面板视图上限：组件 120 个、JSON 32 KiB。超了 App 整块降级成「插件界面有误」。 */
const MAX_NODES = 120
const MAX_BYTES = 32 * 1024
const MAX_TEXT = 2000
const MAX_LABEL = 200

/** 允许出现的组件类型：只列这一版真的用到的，写错一个 App 就画灰色占位。 */
export const VIEW_TYPES = new Set([
  'stack', 'row', 'text', 'callout', 'metric', 'progress', 'keyValue', 'list', 'actions', 'options', 'confirm',
])

const ACTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/

/** 一条 note / 待审条目的展示文字：抹掉换行与多余空白，按长度截断。 */
export function clip(value, max = 60) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (text === '') return ''
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function num(value, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function segmentsOf(state) {
  const list = state?.injection?.segments
  if (Array.isArray(list) && list.length > 0) return list
  const budget = state?.budget ?? {}
  const keys = ['persona', 'notes', 'preset', 'profile', 'env', 'topics', 'facts', 'habits', 'guide']
  return keys
    .filter((key) => num(budget[key]) > 0)
    .map((key) => ({ key, label: key, chars: num(budget[key]), limit: num(budget.caps?.[key]) }))
}

function countsOf(state) {
  const notes = Array.isArray(state?.notes) ? state.notes.length : 0
  const approved = Array.isArray(state?.facts?.approved) ? state.facts.approved.length : 0
  const pending = num(state?.pending, Array.isArray(state?.pendingItems) ? state.pendingItems.length : 0)
  return { notes, approved, pending }
}

/** 概览：空状态引导 + 待审优先三数 + 预算余量 + 分段降序 + 三动作跳转。 */
export function overviewView(state) {
  const counts = countsOf(state)
  const budget = state?.budget ?? {}
  const total = num(budget.total)
  const limit = num(budget.limit, 1520) > 0 ? num(budget.limit, 1520) : 1520
  const segments = segmentsOf(state)
  const children = []

  if (counts.notes + counts.approved + counts.pending === 0) {
    children.push({
      type: 'callout',
      text: '还没有记忆。长按一条回复选「记住这句」，我就能把它写进自述。',
      tone: 'info',
    })
  }

  children.push({
    type: 'row',
    children: [
      { type: 'metric', label: '待审', value: counts.pending, tone: counts.pending > 0 ? 'warn' : 'good' },
      { type: 'metric', label: '记忆', value: counts.approved },
      { type: 'metric', label: '自述', value: counts.notes },
    ],
  })

  const over = total > limit
  children.push({
    type: 'progress',
    value: total,
    max: limit,
    label: '本轮注入',
    caption: over ? `${total}/${limit} 字 · 超出 ${total - limit}` : `${total}/${limit} 字 · 余 ${limit - total}`,
    tone: over ? 'warn' : 'info',
  })

  if (segments.length > 0) {
    const rows = segments
      .map((seg) => ({
        label: clip(seg.label ?? seg.key ?? '段', 12),
        chars: num(seg.chars),
        limit: num(seg.limit),
      }))
      .sort((a, b) => b.chars - a.chars)
      .slice(0, 5)
    children.push({
      type: 'keyValue',
      items: rows.map((row) => [row.label, row.limit > 0 ? `${row.chars}/${row.limit}` : String(row.chars)]),
    })
  }

  if (state?.heading) {
    children.push({ type: 'text', text: clip(state.heading, 80), tone: 'muted' })
  }

  children.push({
    type: 'actions',
    items: [
      { label: '待审', action: 'overview:pending', icon: 'todo', style: counts.pending > 0 ? 'primary' : 'plain' },
      { label: '刷新', action: 'overview:refresh', icon: 'refresh', style: 'plain' },
      { label: '设置', action: 'overview:settings', icon: 'settings', style: 'plain' },
    ],
  })
  return { v: 1, type: 'stack', children }
}

/** 待审：多选 + 三个批量动作。单选一条就点一次，跟网页端的行为一致。 */
export function pendingView(state, selection = []) {
  const items = Array.isArray(state?.pendingItems) ? state.pendingItems : []
  const picked = new Set((Array.isArray(selection) ? selection : []).map((id) => String(id)))
  const children = []
  if (items.length === 0) {
    children.push({ type: 'callout', text: '现在没有待审条目。', tone: 'good' })
  } else {
    children.push({
      type: 'options',
      id: 'pending:select',
      multi: true,
      options: items.slice(0, 8).map((item) => ({
        label: clip(item.title ?? item.text ?? item.id, 60),
        description: clip(`${item.sourceLabel ?? item.source ?? ''} · ${item.action ?? ''}`, 60),
        value: String(item.id),
      })),
      selected: items.slice(0, 8).map((item) => String(item.id)).filter((id) => picked.has(id)),
    })
    children.push({
      type: 'actions',
      items: [
        { label: '采纳', action: 'pending:accept', style: 'primary' },
        { label: '驳回', action: 'pending:reject', style: 'plain' },
        { label: '暂缓', action: 'pending:defer', style: 'plain' },
      ],
    })
  }
  children.push({ type: 'text', text: '选中的条目会按上面三个按钮处理；采纳失败的会说明原因。', tone: 'muted' })
  return { v: 1, type: 'stack', children }
}

/** 自述：每条一行，点一下切钉住状态（可逆，所以不做二次确认）。 */
export function notesView(state) {
  const notes = Array.isArray(state?.notes) ? state.notes : []
  const children = []
  if (notes.length === 0) {
    children.push({ type: 'callout', text: '还没有自述。在对话里让模型调用 selfnote_extract 写一条。', tone: 'info' })
  } else {
    children.push({
      type: 'list',
      items: notes.slice(0, 20).map((note) => ({
        title: clip(note.text, 60),
        subtitle: clip(`${note.tier ?? 'stable'}${note.session ? ' · 会话级' : ''}${note.expired ? ' · 已过期' : ''}`, 40),
        trailing: note.pin ? '已钉' : '未钉',
        icon: note.pin ? 'pin' : 'note',
        tone: note.expired ? 'muted' : undefined,
        action: { id: 'note:pin', args: { index: num(note.index, 0) } },
      })),
    })
  }
  children.push({ type: 'text', text: '点一行切换钉住：钉住的优先占注入额度。', tone: 'muted' })
  return { v: 1, type: 'stack', children }
}

/**
 * 设置：只管开关与档位。dsh-go 面板没有文本输入框，长文本只显示当前值并引导去桌面设置页。
 * 交互沿用待审面板的节奏：options 选择 → actions 应用，改完下一步注入生效。
 */
export function settingsView(state, config = {}, pending = {}) {
  const cfg = config ?? {}
  const sel = pending ?? {}
  const children = []

  const dirty = sel.toggles != null || sel.mode != null || sel.halfLife != null || sel.tempTtl != null
  children.push({
    type: 'callout',
    text: dirty ? '有未应用的改动，点底部「应用设置」生效。' : '改完点底部「应用设置」，下一步注入生效。',
    tone: dirty ? 'warn' : 'info',
  })

  // 开关：勾上的表示开启；草稿优先，标题跟随正在改的选择
  const toggles = [
    { key: 'enabled', label: '记忆总开关', description: '关掉后不再注入任何自述段' },
    { key: 'personaEnabled', label: '人格段注入', description: '关掉只停注入，persona.md 一个字节不动' },
    { key: 'profileEnabled', label: '画像段注入', description: '关掉不再聚合「关于你」' },
  ]
  const onList = Array.isArray(sel.toggles)
    ? sel.toggles
    : toggles.filter((t) => cfg[t.key] !== false).map((t) => t.key)
  children.push({ type: 'text', text: `开关 · 已开 ${onList.length}/${toggles.length}`, tone: 'muted' })
  children.push({
    type: 'options',
    id: 'settings:toggles',
    multi: true,
    options: toggles.map((t) => ({ label: t.label, description: t.description, value: t.key })),
    selected: onList,
  })

  const mode = sel.mode ?? (cfg.memoryMode === 'auto' ? 'auto' : 'approve')
  children.push({ type: 'text', text: `审核模式 · 当前「${mode === 'auto' ? '低风险自动' : '逐条审核'}」`, tone: 'muted' })
  children.push({
    type: 'options',
    id: 'settings:mode',
    options: [
      { label: '逐条审核', description: '提取与注入都要人点头', value: 'approve' },
      { label: '低风险自动', description: '低风险自己定，仍留可回滚账本', value: 'auto' },
    ],
    selected: [mode],
  })

  const half = sel.halfLife ?? String([7, 15, 30, 60].includes(Number(cfg.halfLifeDays)) ? Number(cfg.halfLifeDays) : 30)
  children.push({ type: 'text', text: `事实半衰期 · 当前 ${half} 天（越短忘得越快）`, tone: 'muted' })
  children.push({
    type: 'options',
    id: 'settings:halfLife',
    options: [7, 15, 30, 60].map((d) => ({ label: `${d} 天`, value: String(d) })),
    selected: [half],
  })

  const ttl = sel.tempTtl ?? String([3, 7, 14, 30].includes(Number(cfg.tempTtlDays)) ? Number(cfg.tempTtlDays) : 7)
  children.push({ type: 'text', text: `临时记忆保留 · 当前 ${ttl} 天`, tone: 'muted' })
  children.push({
    type: 'options',
    id: 'settings:tempTtl',
    options: [3, 7, 14, 30].map((d) => ({ label: `${d} 天`, value: String(d) })),
    selected: [ttl],
  })

  children.push({
    type: 'keyValue',
    items: [
      ['每回合上限', `${num(cfg.maxChars, 1600)} 字`],
      ['最多条数', `${num(cfg.maxEntries, 40)} 条`],
    ],
  })
  children.push({
    type: 'actions',
    items: [
      { label: '应用设置', action: 'settings:apply', icon: 'check', style: dirty ? 'primary' : 'plain' },
      { label: '刷新', action: 'settings:refresh', icon: 'refresh', style: 'plain' },
    ],
  })
  children.push({ type: 'text', text: '抬头、写自述时机、交接卡目录是长文本，去桌面/网页设置页改。', tone: 'muted' })
  return { v: 1, type: 'stack', children }
}

/** 视图自检：组件类型、动作 id、体积。测试和运行期都能用。 */
export function auditView(view) {
  const issues = []
  let nodes = 0
  const walk = (node, path) => {
    if (node === null || typeof node !== 'object') {
      issues.push(`${path}：不是对象`)
      return
    }
    nodes += 1
    if (!VIEW_TYPES.has(node.type)) issues.push(`${path}：不认识的组件 ${String(node.type)}`)
    for (const key of ['label', 'title', 'text', 'caption']) {
      if (typeof node[key] === 'string' && node[key].length > MAX_LABEL) issues.push(`${path}.${key}：超过 ${MAX_LABEL} 字`)
    }
    const action = node.action
    const checkAction = (value, where) => {
      if (value && typeof value === 'object' && typeof value.id === 'string' && !ACTION_ID.test(value.id)) {
        issues.push(`${where}：动作 id 不合法 ${value.id}`)
      }
    }
    checkAction(action, `${path}.action`)
    for (const key of ['children', 'items', 'options']) {
      if (Array.isArray(node[key])) {
        node[key].forEach((child, i) => {
          if (key === 'children') walk(child, `${path}.children[${i}]`)
          else if (typeof child === 'string') return
          else if (child && typeof child === 'object') {
            if (typeof child.action === 'string' && !ACTION_ID.test(child.action)) issues.push(`${path}.${key}[${i}].action：动作 id 不合法`)
            if (child.action && typeof child.action === 'object') checkAction(child.action, `${path}.${key}[${i}].action`)
          }
        })
      }
    }
  }
  walk(view, 'view')
  if (nodes > MAX_NODES) issues.push(`组件数 ${nodes} 超过 ${MAX_NODES}`)
  const bytes = Buffer.byteLength(JSON.stringify(view ?? null), 'utf8')
  if (bytes > MAX_BYTES) issues.push(`视图 ${bytes} 字节超过 ${MAX_BYTES}`)
  return { ok: issues.length === 0, issues, nodes, bytes }
}

/**
 * 把面板和胶囊动作接进 dsh-go 桥接。
 *
 * bridge 是宿主注入的 `ctx.dshGo`；deps 由 index.js 提供：
 *   state()          → 当前 state（与 /api/selfnote/state 同一份）
 *   actPending(ids, action) → { ok, done, failed }
 *   togglePin(index) → { ok, pin } | { ok:false, error }
 *   remember(text)  → { ok, count, clipped? } | { ok:false, error }（长按一条回复「记住这句」）
 *   config()       → 当前配置快照（设置面板显示开关状态）
 *   setConfig(patch) → { ok } | { ok:false, error }（设置面板应用）
 * 返回取消函数（宿主 dispose 时调用），没有桥接时返回 null。
 */
export function registerDshGo(bridge, deps = {}) {
  // 空对象也算「没有桥接」：旧版 App 只注入一个空壳时不至于白跑一遍注册
  if (!bridge || typeof bridge !== 'object') return null
  if (typeof bridge.panel !== 'function') return null
  const state = () => {
    try {
      return deps.state?.() ?? {}
    } catch {
      return {}
    }
  }
  let selection = []
  let settingsSel = { toggles: null, mode: null, halfLife: null, tempTtl: null }
  const offs = []

  if (typeof bridge.panel === 'function') {
    bridge.panel('overview', {
      view: () => overviewView(state()),
      actions: {
        'overview:refresh': () => ({ refresh: 'overview' }),
        'overview:settings': () => ({ open: 'panel:settings' }),
        'overview:pending': () => ({ open: 'panel:pending' }),
      },
    })
    bridge.panel('pending', {
      view: () => pendingView(state(), selection),
      actions: {
        'pending:select': (scope, event) => {
          selection = Array.isArray(event?.value?.values) ? event.value.values.map(String) : []
          return { refresh: 'pending' }
        },
        'pending:accept': () => act('accept'),
        'pending:reject': () => act('reject'),
        'pending:defer': () => act('defer'),
      },
    })
    bridge.panel('notes', {
      view: () => notesView(state()),
      actions: {
        'note:pin': (scope, event) => {
          const index = Number(event?.value?.index)
          const outcome = deps.togglePin?.(index) ?? { ok: false, error: '没有提供切换钉住的能力' }
          if (!outcome.ok) return { toast: clip(outcome.error ?? '没改成', 40) }
          return { refresh: 'notes', toast: outcome.pin ? '已钉住' : '已取消钉住' }
        },
      },
    })
    bridge.panel('settings', {
      view: () => settingsView(state(), deps.config?.() ?? {}, settingsSel),
      actions: {
        'settings:toggles': (scope, event) => {
          settingsSel.toggles = Array.isArray(event?.value?.values) ? event.value.values.map(String) : []
          return { refresh: 'settings' }
        },
        'settings:mode': (scope, event) => {
          settingsSel.mode = Array.isArray(event?.value?.values) ? event.value.values[0] : undefined
          return { refresh: 'settings' }
        },
        'settings:halfLife': (scope, event) => {
          settingsSel.halfLife = Array.isArray(event?.value?.values) ? event.value.values[0] : undefined
          return { refresh: 'settings' }
        },
        'settings:tempTtl': (scope, event) => {
          settingsSel.tempTtl = Array.isArray(event?.value?.values) ? event.value.values[0] : undefined
          return { refresh: 'settings' }
        },
        'settings:apply': () => {
          const patch = {}
          if (settingsSel.toggles) {
            const on = settingsSel.toggles
            patch.enabled = on.includes('enabled')
            patch.personaEnabled = on.includes('personaEnabled')
            patch.profileEnabled = on.includes('profileEnabled')
          }
          if (settingsSel.mode) patch.memoryMode = settingsSel.mode
          if (settingsSel.halfLife) patch.halfLifeDays = Number(settingsSel.halfLife)
          if (settingsSel.tempTtl) patch.tempTtlDays = Number(settingsSel.tempTtl)
          if (Object.keys(patch).length === 0) return { toast: '先改一项再应用' }
          const outcome = deps.setConfig?.(patch) ?? { ok: false, error: '没有提供设置能力' }
          if (!outcome.ok) return { toast: clip('没改成：' + (outcome.error ?? '未知原因'), 40) }
          settingsSel = { toggles: null, mode: null, halfLife: null, tempTtl: null }
          return { refresh: 'settings', toast: '已应用，下一步生效' }
        },
        'settings:refresh': () => ({ refresh: 'settings' }),
      },
    })
  }

  function act(kind) {
    const ids = [...selection]
    if (ids.length === 0) return { toast: '先选几条' }
    const outcome = deps.actPending?.(ids, kind) ?? { ok: false, done: [], failed: [], error: '没有提供处置能力' }
    selection = []
    const label = { accept: '采纳', reject: '驳回', defer: '暂缓' }[kind] ?? kind
    if (!outcome.ok && outcome.failed?.length) {
      const first = outcome.failed[0]
      return { refresh: 'pending', toast: clip(`${label}失败：${first.error ?? '未知原因'}`, 40) }
    }
    if (!outcome.ok && outcome.error) return { toast: clip(`${label}失败：${outcome.error}`, 40) }
    return { refresh: 'pending', toast: clip(`${label}了 ${outcome.done?.length ?? ids.length} 条`, 40) }
  }

  // 长按助手回复 →「记住这句」。这是手机上最省事的录入路径：看到说得对的就留一句，
  // 不用切到设置页、也不用打字。只取第一行（一条一句话），超长截断并如实提示。
  if (typeof bridge.on === 'function') {
    const off = bridge.on('remember', (scope) => {
      const raw = String(scope?.message ?? '').trim()
      if (raw === '') return { toast: '没取到正文，长按一条回复再试' }
      const firstLine = raw.split('\n').map((line) => line.trim()).filter((line) => line !== '')[0] ?? raw
      const outcome = deps.remember?.(firstLine) ?? { ok: false, error: '没有写入能力' }
      if (!outcome.ok) return { toast: clip('没记下：' + (outcome.error ?? '未知原因'), 40) }
      const tail = outcome.clipped ? '（已截到一句）' : ''
      return { refresh: 'notes', toast: clip('已记下，自述 ' + (outcome.count ?? '?') + ' 条' + tail, 40) }
    })
    if (typeof off === 'function') offs.push(off)
  }

  return () => {
    for (const off of offs) {
      try {
        off()
      } catch {}
    }
  }
}
