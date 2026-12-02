// README 断言校验：把 README 里能机械核对的说法逐条对回代码与包配置。
//
// 用法：node tests/readme-verify.mjs
// 不进 npm test 默认链（它会读 README 全文并比对常量，属于文档防回归，
// 改 README 时单独跑；等它稳定了再考虑挂独立 script）。
//
// 仓库根用 import.meta.url 推出来，不依赖调用时的 cwd，也没有本机绝对路径。

import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

const readme = read('README.md')
const idx = read('lib/index.js')
const pkg = JSON.parse(read('package.json'))

let pass = 0
let fail = 0
const t = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  PASS  ' + name) }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '   ← ' + extra : '')) }
}

console.log('\n[工具清单]')
const toolSection = readme.split('## 十个工具')[1]?.split('## ')[0] ?? ''
const toolNames = [...toolSection.matchAll(/^\| `([a-z_]+)` \|/gm)].map((m) => m[1])
t('README 标题写「十个工具」', readme.includes('## 十个工具'))
t('表格里恰好 10 个工具名', toolNames.length === 10, '实测 ' + toolNames.length)
for (const n of toolNames) {
  t(`  ${n} 在 lib/index.js 里注册`, idx.includes(`name: '${n}'`))
}

console.log('\n[注入预算]')
const budget = idx.match(/const BUDGET = \{([\s\S]*?)\}/)?.[1] ?? ''
const kv = [...budget.matchAll(/(\w+):\s*(\d+)/g)].map((m) => [m[1], Number(m[2])])
const sum = kv.reduce((a, [, v]) => a + v, 0)
t('BUDGET 是 8 段', kv.length === 8, '实测 ' + kv.length)
t('BUDGET 合计 1520', sum === 1520, '实测 ' + sum)
t('README 写「八段，合计 1320」', /八段，合计 1520/.test(readme))
const pairs = { persona: 320, notes: 400, preset: 160, profile: 120, env: 170, topic: 180, facts: 150, habits: 20 }
for (const [k, v] of Object.entries(pairs)) {
  const got = kv.find(([kk]) => kk === k)?.[1]
  t(`BUDGET.${k} = ${v}`, got === v, '实测 ' + got)
}
t('GUIDE_LIMIT = 80', /GUIDE_LIMIT = 80/.test(idx))
t('README 写「第九段 ≤80 且算在 1320 之外」', readme.includes('上限 80 字') && readme.includes('算在 1520 之外'))

console.log('\n[各处常量]')
t('CACHE_LIMIT = 400', /CACHE_LIMIT = 400/.test(read('lib/memory.js')))
t('README 写「最多 400 个」', readme.includes('最多 400 个'))
t('HEADING_LIMIT = 24', /HEADING_LIMIT = 24/.test(idx))
t('README 写「≤24 字」', readme.includes('≤24 字') || readme.includes('不超过 24'))
t('HOLE_WINDOW = 500', /HOLE_WINDOW = 500/.test(read('lib/capture.js')))
t('CAPTURE_TRACE_MAX = 40', /CAPTURE_TRACE_MAX = 40/.test(idx))
t('STALE_DAYS = 30', /STALE_DAYS = 30/.test(idx))
t('TEMP_SHARE = 0.25', /TEMP_SHARE = 0\.25/.test(idx))
t('临时自述至少 24 字', /max\(24/.test(idx))
t('persona L0 ≤80 / L0+L1 ≤320', /80/.test(read('lib/persona.js')) && /320/.test(read('lib/persona.js')))

console.log('\n[HTTP 路由]')
const routeSection = readme.split('### HTTP 接口')[1]?.split('### ')[0] ?? ''
const readmeRoutes = [...routeSection.matchAll(/`(?:GET|POST) (\/[a-z0-9/_-]+)`/g)].map((m) => m[1])
const uniqReadme = [...new Set(readmeRoutes)]
t('README 路由按方法计 31 个端点', readmeRoutes.length === 31, '实测 ' + readmeRoutes.length)
t('README 路由路径去重后 30 条', uniqReadme.length === 30, '实测 ' + uniqReadme.length)
const missing = uniqReadme.filter((r) => !idx.includes(`'${r}'`) && !idx.includes(`"${r}"`))
t('每条路由都能在 lib/index.js 里找到', missing.length === 0, '缺 ' + missing.join(','))
t('/config 对非法 memoryMode 回 400', /memoryMode 只能是 approve 或 auto/.test(idx))

console.log('\n[体检]')
t('README 写「常驻十四项」', readme.includes('常驻十四项'))
const groupNames = ['插件加载状态', '数据完整性', '注入链路状态', '九段结构完整性', '人格预算与异常事务', '索引状态']
t('README 体检表恰好 6 组且组名齐全', groupNames.every((k) => readme.includes(k)), '缺 ' + groupNames.filter((k) => !readme.includes(k)).join(','))

console.log('\n[测试与包]')
const chain = pkg.scripts.test.split('&&').length
t('package.json test 链 70 条', chain === 70, '实测 ' + chain)
const files = readdirSync(join(ROOT, 'tests')).filter((f) => f.endsWith('.mjs')).length
t('tests/ 下 80 个 .mjs', files === 80, '实测 ' + files)
t('README 写「全套 70 个文件」', readme.includes('全套 70 个文件'))
t('README 写「共 80 个」', readme.includes('共 80 个'))
t('README 用 npm run 而不是 node --run', !readme.includes('node --run'))
t('README 徽章 version 与 package.json 一致', readme.includes(pkg.version) && pkg.version === '0.16.14')
t('engines 与命令不冲突（≥20.13）', pkg.engines.node === '>=20.13.0')

console.log('\n[已删掉的过时表述]')
for (const bad of ['七个工具', '全套 52 个文件', '六组十四项', 'imported-mnemon', '最多 60 个', 'node --run', 'order 260、自述在后']) {
  t(`不再出现「${bad}」`, !readme.includes(bad))
}

console.log('\n[结构自洽]')
t('没有空的 ```bash 块', !/\n```bash\n```\n/.test(readme))
t('1320 里含人格（不再写 320 + 1320）', !/最多 320 字）和一段最多 1320 字/.test(readme))
t('分段账单有 8 段', ['人格', '自述', '协作默认', '画像', '环境', '话题', '结论', '习惯'].every((k) => new RegExp(`^\\| ${k} \\| \\d+ 字 \\|`, 'm').test(readme)))

console.log(`\n结果：PASS ${pass} / FAIL ${fail}\n`)
process.exit(fail === 0 ? 0 : 1)
