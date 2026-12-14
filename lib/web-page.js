/**
 * Web 控制台独立页：`GET /api/selfnote/page` 直接把这一页吐给浏览器。
 *
 * 为什么要自己出一页，而不是复用 DSH 的设置面板：
 *   DSH Web 前端没有任何 URL 路由（`window.location` 在入口 bundle 里出现 0 次，
 *   也没有 pushState / hash / 查询参处理），设置面板是应用内部状态驱动的。
 *   所以「打开某个设置页的地址」这条路在宿主侧不存在，只能由插件自己给页面。
 *
 * 边界（有意为之，别慢慢长成第二个桌面面板）：
 *   - 只做「看和改」：概览、自述、人格、记忆、待审、纠错。
 *   - 不做图表、动画、拖拽、多语言；不引任何外部资源（离线可用）。
 *   - 所有用户内容一律走 textContent，不拼 innerHTML —— 记忆里就是用户原话。
 */

const STYLE = `
:root{
  --bg:#0f1115;--panel:#171a21;--panel2:#1e222b;--line:#2a2f3a;
  --fg:#e6e8ee;--dim:#9aa3b2;--dim2:#6b7383;
  --accent:#5b9dff;--ok:#3fb950;--warn:#d29922;--bad:#f85149;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);
  font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}
header{position:sticky;top:0;z-index:5;background:rgba(15,17,21,.94);
  backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.hd{max-width:1080px;margin:0 auto;padding:14px 20px 0;display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}
.title{font-size:17px;font-weight:600;letter-spacing:.02em}
.ver{font-size:12px;color:var(--dim2)}
.spacer{flex:1}
.tabs{max-width:1080px;margin:0 auto;padding:8px 20px 0;display:flex;gap:2px;flex-wrap:wrap}
.tab{border:0;background:transparent;color:var(--dim);padding:8px 12px;border-radius:8px 8px 0 0;
  cursor:pointer;font:inherit;border-bottom:2px solid transparent}
.tab:hover{color:var(--fg);background:var(--panel)}
.tab[aria-selected=true]{color:var(--fg);border-bottom-color:var(--accent);background:var(--panel)}
main{max-width:1080px;margin:0 auto;padding:20px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:14px}
.card h2{margin:0 0 12px;font-size:14px;font-weight:600;color:var(--dim);letter-spacing:.04em;text-transform:uppercase}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}
.stat{background:var(--panel2);border-radius:10px;padding:10px 12px}
.stat b{display:block;font-size:20px;font-weight:600;font-variant-numeric:tabular-nums}
.stat span{font-size:12px;color:var(--dim)}
.bar{height:6px;background:var(--panel2);border-radius:3px;overflow:hidden;margin-top:6px}
.bar i{display:block;height:100%;background:var(--accent);border-radius:3px}
.bar i.hot{background:var(--warn)}
.bar i.full{background:var(--bad)}
.seg{display:grid;grid-template-columns:92px 1fr 112px;gap:10px;align-items:center;padding:5px 0}
.seg .nm{color:var(--dim);font-size:13px}
.seg .num{text-align:right;font-size:12px;color:var(--dim2);font-variant-numeric:tabular-nums}
textarea,input[type=text]{width:100%;background:var(--bg);color:var(--fg);border:1px solid var(--line);
  border-radius:8px;padding:9px 10px;font:inherit;resize:vertical}
textarea:focus,input:focus{outline:none;border-color:var(--accent)}
button{background:var(--panel2);color:var(--fg);border:1px solid var(--line);border-radius:8px;
  padding:6px 12px;font:inherit;cursor:pointer}
button:hover{border-color:var(--accent)}
button.primary{background:var(--accent);border-color:var(--accent);color:#0b1220;font-weight:600}
button.danger:hover{border-color:var(--bad);color:var(--bad)}
button:disabled{opacity:.45;cursor:default}
.badge{display:inline-block;font-size:11px;padding:1px 7px;border-radius:999px;
  border:1px solid var(--line);color:var(--dim);vertical-align:middle}
.badge.core{color:#c9a6ff;border-color:#4b3a6b}
.badge.stable{color:var(--accent);border-color:#2c4468}
.badge.temp{color:var(--warn);border-color:#5a4a1f}
.badge.pin{color:var(--ok);border-color:#25492f}
.item{border-top:1px solid var(--line);padding:12px 0}
.item:first-of-type{border-top:0}
.item .txt{white-space:pre-wrap;word-break:break-word}
.item .meta{font-size:12px;color:var(--dim2);margin-top:4px}
.empty{color:var(--dim2);padding:10px 0}
pre{background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:12px;
  white-space:pre-wrap;word-break:break-word;font:12.5px/1.65 ui-monospace,Consolas,monospace;
  max-height:420px;overflow:auto;margin:0}
#toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:var(--panel2);
  border:1px solid var(--line);border-radius:10px;padding:10px 16px;font-size:13px;
  box-shadow:0 8px 24px rgba(0,0,0,.4);opacity:0;pointer-events:none;transition:opacity .18s}
#toast.on{opacity:1}
#toast.err{border-color:var(--bad);color:#ffb4ae}
footer{max-width:1080px;margin:0 auto;padding:6px 20px 40px;color:var(--dim2);font-size:12px}
.hint{color:var(--dim2);font-size:12px}
`

const SCRIPT = `
(function(){
  var API = '/api/selfnote';
  var TOKEN = (typeof window !== 'undefined' && window.__DSH_SELFNOTE_TOKEN__) || '';
  var S = { state: null, tab: 'overview', editing: -1, busy: '', batch: [] };

  function api(path, body) {
    var headers = { 'content-type': 'application/json' };
    if (TOKEN) headers['x-selfnote'] = TOKEN;
    var opts = body === undefined
      ? { method: 'GET', headers: headers }
      : { method: 'POST', headers: headers, body: JSON.stringify(body) };
    return fetch(API + path, opts).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null } catch (e) {}
        if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = String(v);
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2).toLowerCase(), v);
      // 布尔属性必须走 property：setAttribute('disabled', false) 会写出 disabled="false"，
      // 浏览器只认「属性在不在」，结果就是 disabled:false 的按钮全变成不可点。
      else if (typeof v === 'boolean') { if (k in el) el[k] = v; else if (v) el.setAttribute(k, ''); }
      else el.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) append1(el, arguments[i]);
    return el;
  }

  function append1(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append1(el, x) }); return }
    el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }

  var toastTimer = 0;
  function toast(msg, isErr) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.className = isErr ? 'on err' : 'on';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = '' }, 2600);
  }

  function setBusy(id) { S.busy = id; render(); }
  function clearBusy() { S.busy = ''; render(); }

  function run(id, promise, okText) {
    setBusy(id);
    return promise.then(function (r) {
      // 后端用 HTTP 200 + ok:false 表达「请求做完了，但某几条没生效」（/pending/act 的明细在 failed[]）。
      // 只认 HTTP 状态会把「点了没反应」画成「已采纳」，所以这里显式判 ok。
      var bad = !!(r && r.ok === false);
      var badText = bad
        ? String((r.failed && r.failed[0] && r.failed[0].error) || r.error || '操作没有生效')
        : '';
      var fresh = r && r.heading ? (S.state = r) : api('/state').then(function (s) { S.state = s });
      return Promise.resolve(fresh).then(function () {
        if (bad) throw new Error(badText);
        toast(okText || '已保存');
      });
    }).catch(function (e) { toast(e.message || String(e), true) })
      .then(function () { clearBusy() });
  }

  function pct(a, b) { return b > 0 ? Math.min(100, Math.round(a / b * 100)) : 0 }

  /* ---------- 概览 ---------- */
  function viewOverview(s) {
    var b = s.budget || {};
    var segs = (s.injection && s.injection.segments) || [];
    var segRows = segs.map(function (g) {
      var p = pct(g.chars, g.limit);
      return h('div', { class: 'seg' },
        h('div', { class: 'nm' }, g.label || g.key),
        h('div', { class: 'bar' }, h('i', { class: p >= 100 ? 'full' : p >= 85 ? 'hot' : '', style: 'width:' + p + '%' })),
        h('div', { class: 'num' }, g.chars + ' / ' + g.limit)
      );
    });
    var total = b.total || 0, limit = b.limit || 0, tp = pct(total, limit);
    var facts = s.facts || {};
    return h('div', null,
      h('div', { class: 'card' },
        h('div', { class: 'grid' },
          h('div', { class: 'stat' }, h('b', null, s.entries || 0), h('span', null, '条自述')),
          h('div', { class: 'stat' }, h('b', null, s.pending || 0), h('span', null, '条待审')),
          h('div', { class: 'stat' }, h('b', null, (facts.approved || []).length), h('span', null, '条已确认记忆')),
          h('div', { class: 'stat' }, h('b', null, facts.retiredCount || 0), h('span', null, '条已退役'))
        )
      ),
      h('div', { class: 'card' },
        h('h2', null, '注入预算'),
        h('div', { class: 'seg' },
          h('div', { class: 'nm' }, '合计'),
          h('div', { class: 'bar' }, h('i', { class: tp >= 100 ? 'full' : tp >= 85 ? 'hot' : '', style: 'width:' + tp + '%' })),
          h('div', { class: 'num' }, total + ' / ' + limit)
        ),
        h('div', { style: 'height:6px' }),
        h('div', null, segRows),
        h('div', { class: 'hint', style: 'margin-top:8px' }, '注入改动由会话侧生效；这里改的是盘上内容，下一回合自然重算。')
      ),
      h('div', { class: 'card' },
        h('h2', null, '当前注入全文'),
        h('pre', { text: (s.injection && s.injection.text) || '（当前没有注入内容）' })
      )
    );
  }

  /* ---------- 自述 ---------- */
  function noteEditor(n) {
    var text = h('textarea', { rows: '4' });
    text.value = n.text;
    var tierSel = h('select', { style: 'background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:6px' });
    ['stable', 'core', 'temp'].forEach(function (t) {
      var o = h('option', { value: t }, t);
      if (n.tier === t) o.selected = true;
      tierSel.appendChild(o);
    });
    return h('div', null,
      text,
      h('div', { class: 'row', style: 'margin-top:8px' },
        tierSel,
        h('button', { class: 'primary', disabled: S.busy === 'note-' + n.index,
          onclick: function () { run('note-' + n.index, api('/note/update', { index: n.index, text: text.value, tier: tierSel.value }), '已更新这条自述'); S.editing = -1; } }, '保存'),
        h('button', { onclick: function () { S.editing = -1; render(); } }, '取消')
      )
    );
  }

  function viewNotes(s) {
    var list = (s.notes || []).map(function (n) {
      var editing = S.editing === n.index;
      var head = h('div', { class: 'row' },
        h('span', { class: 'badge ' + (n.tier || 'stable') }, n.tier || 'stable'),
        n.pin ? h('span', { class: 'badge pin' }, '钉住') : null,
        n.expired ? h('span', { class: 'badge' }, '已过期') : null,
        h('span', { class: 'hint' }, '#' + n.index + ' · ' + (n.date || '')),
        h('span', { class: 'spacer', style: 'flex:1' }),
        editing ? null : h('button', { onclick: function () { S.editing = n.index; render(); } }, '编辑'),
        editing ? null : h('button', { disabled: S.busy === 'meta-' + n.index,
          onclick: function () { run('meta-' + n.index, api('/note/meta', { index: n.index, pin: !n.pin }), n.pin ? '已取消钉住' : '已钉住'); } }, n.pin ? '取消钉住' : '钉住'),
        editing ? null : h('button', { class: 'danger', disabled: S.busy === 'del-' + n.index,
          onclick: function () {
            if (!confirm('删除这条自述？会归档到 archive 目录。')) return;
            run('del-' + n.index, api('/note/delete', { index: n.index }), '已删除');
          } }, '删除')
      );
      return h('div', { class: 'item' }, head,
        editing ? noteEditor(n) : h('div', { class: 'txt', style: 'margin-top:6px' }, n.text));
    });

    var addText = h('textarea', { rows: '3', placeholder: '写一句以后还要用的话……' });
    var addTier = h('select', { style: 'background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:6px' });
    ['stable', 'core', 'temp'].forEach(function (t) { addTier.appendChild(h('option', { value: t }, t)) });
    var addPin = h('input', { type: 'checkbox' });

    return h('div', null,
      h('div', { class: 'card' },
        h('h2', null, '新增一条'),
        addText,
        h('div', { class: 'row', style: 'margin-top:8px' },
          addTier,
          h('label', { class: 'row', style: 'gap:6px' }, addPin, h('span', { class: 'hint' }, '钉住')),
          h('button', { class: 'primary', disabled: S.busy === 'note-add', onclick: function () {
            var t = addText.value.trim();
            if (t === '') return toast('内容不能为空', true);
            run('note-add', api('/note', { text: t, tier: addTier.value, pin: addPin.checked }), '已添加').then(function () { addText.value = '' });
          } }, '添加')
        )
      ),
      h('div', { class: 'card' },
        h('h2', null, '自述（' + (s.notes || []).length + ' 条）'),
        list.length ? h('div', null, list) : h('div', { class: 'empty' }, '还没有自述。')
      )
    );
  }

  /* ---------- 人格 ---------- */
  function viewPersona(s) {
    var p = s.persona || {};
    var l0 = h('textarea', { rows: '4' }); l0.value = p.l0 || '';
    var l1 = h('textarea', { rows: '8' }); l1.value = p.l1 || '';
    var l2 = h('textarea', { rows: '10' }); l2.value = p.l2 || '';
    return h('div', null,
      h('div', { class: 'card' },
        h('h2', null, 'L0 身份（限 ' + (p.l0Limit || 0) + ' 字，现 ' + (p.l0Chars || 0) + '）'),
        l0
      ),
      h('div', { class: 'card' },
        h('h2', null, 'L1 稳定偏好（限 ' + (p.l1Limit || 0) + ' 字，现 ' + (p.l1Chars || 0) + '）'),
        l1
      ),
      h('div', { class: 'card' },
        h('h2', null, 'L2 细节（限 ' + (p.l2Limit || 0) + ' 字，现 ' + (p.l2Chars || 0) + '）'),
        l2,
        h('div', { class: 'row', style: 'margin-top:10px' },
          h('button', { class: 'primary', disabled: S.busy === 'persona', onclick: function () {
            run('persona', api('/persona', { l0: l0.value, l1: l1.value, l2: l2.value }), '人格已保存');
          } }, '保存三段'),
          h('span', { class: 'hint' }, '三段一起提交；只改一段也照样发全部现值。')
        )
      )
    );
  }

  /* ---------- 记忆 ---------- */
  function factRow(f) {
    var editing = S.editing === 'f:' + f.id;
    var txt = h('textarea', { rows: '3' }); txt.value = f.text;
    return h('div', { class: 'item' },
      h('div', { class: 'row' },
        (f.tags || []).map(function (t) { return h('span', { class: 'badge' }, t) }),
        h('span', { class: 'hint' }, 'hit ' + (f.hitCount || 0) + ' · ' + (f.status || '')),
        h('span', { style: 'flex:1' }),
        editing ? null : h('button', { onclick: function () { S.editing = 'f:' + f.id; render(); } }, '改'),
        editing ? null : h('button', { class: 'danger', disabled: S.busy === 'f-' + f.id, onclick: function () {
          run('f-' + f.id, api('/fact', { id: f.id, status: 'retired' }), '已退役');
        } }, '退役')
      ),
      editing
        ? h('div', { style: 'margin-top:8px' }, txt,
            h('div', { class: 'row', style: 'margin-top:8px' },
              h('button', { class: 'primary', disabled: S.busy === 'f-' + f.id, onclick: function () {
                if (S.busy) return;
                run('f-' + f.id, api('/fact', { id: f.id, text: txt.value }), '已保存');
                S.editing = -1;
              } }, '保存'),
              h('button', { onclick: function () { S.editing = -1; render(); } }, '取消')))
        : h('div', { class: 'txt', style: 'margin-top:6px' }, f.text),
      h('div', { class: 'meta' }, f.source || '')
    );
  }

  function viewFacts(s) {
    var f = s.facts || {};
    var approved = f.approved || [];
    var candidates = f.candidates || [];
    return h('div', null,
      h('div', { class: 'card' },
        h('h2', null, '已确认（' + approved.length + '）'),
        approved.length ? h('div', null, approved.map(factRow)) : h('div', { class: 'empty' }, '还没有已确认的记忆。')
      ),
      h('div', { class: 'card' },
        h('h2', null, '候选（' + candidates.length + '）'),
        candidates.length
          ? h('div', null, candidates.map(function (c) {
              return h('div', { class: 'item' },
                h('div', { class: 'txt' }, c.text),
                h('div', { class: 'meta' }, (c.tags || []).join(' · ') + ' · ' + (c.status || '')));
            }))
          : h('div', { class: 'empty' }, '没有候选。')
      )
    );
  }

  /* ---------- 待审 ---------- */
  function viewPending(s) {
    var items = s.pendingItems || [];
    var mode = s.memoryMode === 'auto' ? '自动（够条件直接落）' : '手动审核';
    return h('div', null,
      h('div', { class: 'card' },
        h('h2', null, '待审 ' + items.length + ' 条 · 当前模式：' + mode),
        items.length ? h('div', null, items.map(function (it) {
          var ev = it.evidence || {};
          return h('div', { class: 'item' },
            h('div', { class: 'row' },
              h('span', { class: 'badge' }, it.sourceLabel || it.source || ''),
              it.action ? h('span', { class: 'badge' }, it.action) : null,
              h('span', { class: 'hint' }, it.createdAt || ''),
              h('span', { style: 'flex:1' }),
              h('button', { class: 'primary', disabled: S.busy === 'p-' + it.id, onclick: function () {
                run('p-' + it.id, api('/pending/act', { ids: [it.id], action: 'accept' }), '已采纳');
              } }, '采纳'),
              h('button', { disabled: S.busy === 'p-' + it.id, onclick: function () {
                run('p-' + it.id, api('/pending/act', { ids: [it.id], action: 'reject' }), '已驳回');
              } }, '驳回'),
              h('button', { disabled: S.busy === 'p-' + it.id, onclick: function () {
                run('p-' + it.id, api('/pending/act', { ids: [it.id], action: 'defer' }), '已暂缓');
              } }, '暂缓')
            ),
            it.title ? h('div', { class: 'txt', style: 'margin-top:6px;font-weight:600' }, it.title) : null,
            h('div', { class: 'txt', style: 'margin-top:4px' }, it.text || ''),
            ev.quote ? h('div', { class: 'meta' }, '出处：' + ev.quote) :
              (ev.sessionId ? h('div', { class: 'meta' }, '出处：' + ev.sessionId + ' #' + ev.index) : null)
          );
        })) : h('div', { class: 'empty' }, '没有待审条目。')
      )
    );
  }

  /* ---------- 纠错 ---------- */
  function viewCorrections(s) {
    var c = s.corrections || {};
    var items = c.items || [];
    return h('div', { class: 'card' },
      h('h2', null, '纠错记录（' + (c.total || 0) + ' 条，未使用 ' + (c.unused || 0) + '）'),
      items.length ? h('div', null, items.map(function (it) {
        return h('div', { class: 'item' },
          h('div', { class: 'row' },
            it.used ? h('span', { class: 'badge pin' }, '已用') : h('span', { class: 'badge' }, '未用'),
            h('span', { class: 'hint' }, (it.at || '') + ' · ' + (it.strength || '')),
            h('span', { style: 'flex:1' })
          ),
          h('div', { class: 'txt', style: 'margin-top:6px' }, it.quote || ''),
          h('div', { class: 'meta' }, (it.session || '') + (it.idx ? ' #' + it.idx : ''))
        );
      })) : h('div', { class: 'empty' }, '没有纠错记录。')
    );
  }

  var TABS = [
    ['overview', '概览', viewOverview],
    ['notes', '自述', viewNotes],
    ['persona', '人格', viewPersona],
    ['facts', '记忆', viewFacts],
    ['pending', '待审', viewPending],
    ['corrections', '纠错', viewCorrections]
  ];

  function render() {
    var s = S.state;
    var nav = document.getElementById('tabs');
    nav.textContent = '';
    TABS.forEach(function (t) {
      nav.appendChild(h('button', {
        class: 'tab',
        'aria-selected': String(S.tab === t[0]),
        onclick: function () { S.tab = t[0]; S.editing = -1; render(); }
      }, t[1] + (t[0] === 'pending' && s && s.pending ? ' ' + s.pending : '')));
    });
    var main = document.getElementById('main');
    main.textContent = '';
    if (!s) { main.appendChild(h('div', { class: 'empty' }, '读取中……')); return }
    var view = TABS.filter(function (t) { return t[0] === S.tab })[0] || TABS[0];
    main.appendChild(view[2](s));
  }

  function load() {
    return api('/state').then(function (s) {
      S.state = s;
      document.getElementById('ver').textContent = 'v' + (s.version || '?');
      render();
    }).catch(function (e) {
      document.getElementById('main').textContent = '读不到状态：' + (e.message || e);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('refresh').addEventListener('click', function () {
      load().then(function () { toast('已刷新') });
    });
    load();
  });
})();
`

/**
 * 渲染整页 HTML。只接受纯数据，不拼用户内容 —— 用户内容全部走浏览器端 textContent。
 */
export function renderWebPage() {
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>AI 记忆 · Web 控制台</title><style>' + STYLE + '</style></head><body>' +
    '<header><div class="hd"><span class="title">AI 记忆</span>' +
    '<span class="ver" id="ver"></span><span class="spacer" style="flex:1"></span>' +
    '<button id="refresh">刷新</button></div>' +
    '<div class="tabs" id="tabs"></div></header>' +
    '<main id="main"></main>' +
    '<footer>这一页由 selfnote 插件直接提供，只监听本机回环地址；改动写入磁盘，下一回合注入自然重算。</footer>' +
    '<div id="toast"></div>' +
    '<script>' + SCRIPT + '</script></body></html>'
  )
}
