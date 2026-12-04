import assert from 'node:assert/strict'

const analyze = await import('../lib/analyze.js')

let pass = 0
const check = (name, fn) => {
  try {
    fn()
    pass += 1
    console.log(`  ok ${name}`)
  } catch (err) {
    console.log(`  FAIL ${name} —— ${err.message}`)
    process.exitCode = 1
  }
}

console.log('7. 会话提取预筛')

check('明确的记忆信号能命中', () => {
  assert.ok(analyze.isWorthExtracting('以后都先给结论，别铺垫') > 0)
  assert.ok(analyze.isWorthExtracting('记住：这个项目不要用 as any') > 0)
  assert.ok(analyze.isWorthExtracting('每次改完都要跑一遍测试') > 0)
})

check('普通对话不命中', () => {
  assert.equal(analyze.isWorthExtracting('这个函数在哪'), 0)
  assert.equal(analyze.isWorthExtracting(''), 0)
  assert.equal(analyze.isWorthExtracting('嗯'), 0)
})

check('多个信号叠加时分数更高', () => {
  const one = analyze.isWorthExtracting('以后别用这个')
  const two = analyze.isWorthExtracting('记住，以后别用这个，每次都要检查')
  assert.ok(two > one, `${two} 应大于 ${one}`)
})

check('collectMaterial 按分数排序并截断', () => {
  const sessions = [{ id: 's1' }, { id: 's2' }]
  const io = {
    readSession: (id) => ({
      records: id === 's1'
        ? [{ index: 1, text: '这个函数在哪', date: '2026-12-01' }, { index: 2, text: '记住，以后别用 any', date: '2026-12-01' }]
        : [{ index: 1, text: '记住，每次改完都跑测试，别再忘', date: '2026-12-02' }],
    }),
  }
  const r = analyze.collectMaterial({ sessions, io, limit: 1 })
  assert.equal(r.ok, true)
  assert.equal(r.total, 2, '两条有信号的应都被收集')
  assert.equal(r.items.length, 1, 'limit 生效')
  assert.ok(/记住，每次/.test(r.items[0].quote), '分高的排前面')
  assert.equal(r.items[0].sessionId, 's2')
})

check('读不到的会话跳过，不抛错', () => {
  const io = { readSession: () => { throw new Error('解压失败') } }
  const r = analyze.collectMaterial({ sessions: [{ id: 'bad' }, { id: 'ok' }], io })
  assert.equal(r.ok, true)
  assert.equal(r.items.length, 0)
  assert.ok(Array.isArray(r.skipped))
  assert.equal(r.skipped.length, 2)
})

check('没有会话时明说没材料，不装作成功', () => {
  const r = analyze.collectMaterial({ sessions: [], io: {} })
  assert.equal(r.ok, false)
  assert.ok(/没有/.test(r.error ?? ''))
})

check('quote 截断，不把整段会话塞进来', () => {
  const io = { readSession: () => ({ records: [{ index: 1, text: '记住' + '很长的内容'.repeat(60) }] }) }
  const r = analyze.collectMaterial({ sessions: [{ id: 's1' }], io })
  assert.equal(r.items.length, 1)
  assert.ok(r.items[0].quote.length <= 200)
})

check('超长来源视为不完整，材料预筛直接挡掉', () => {
  const io = { readSession: () => ({ records: [{ index: 1, text: '记住' + '很长的内容'.repeat(300) }] }) }
  const r = analyze.collectMaterial({ sessions: [{ id: 's1' }], io })
  assert.equal(r.items.length, 0)
  assert.ok(r.skipped.some((x) => x.reason === 'incomplete-source'), JSON.stringify(r.skipped))
})

console.log(`\n${pass} 项通过`)
process.exit(process.exitCode ?? 0)
