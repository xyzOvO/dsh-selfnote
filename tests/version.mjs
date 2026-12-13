/**
 * 版本号只有一个来源：package.json。
 *
 * 发版时最容易出的错不是代码坏了，是「README 写 0.14.4、npm 是 0.14.5、设置页写 0.14.3」——
 * 三处各写一个字符串，改两处漏一处没人发现。这条测试把三处钉在一起，
 * 不一致就红在发版之前，而不是红在用户嘴里。
 *
 * 跑法：node tests/version.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

/* 1. package.json 自己得像个版本号 */
assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'package.json 的 version 要写成 x.y.z')

/* 2. README 徽章跟着 package.json 走 */
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
const badges = [...readme.matchAll(/badge\/version-([0-9]+\.[0-9]+\.[0-9]+)-/g)].map((m) => m[1])
assert.ok(badges.length > 0, 'README 里应该有 version 徽章')
for (const badge of badges) assert.equal(badge, pkg.version, `README 徽章写的是 ${badge}，package.json 是 ${pkg.version}`)

/* 3. lib/ 里不许再手写版本号 —— 一律 import VERSION */
const libDir = new URL('../lib/', import.meta.url)
const offenders = []
for (const name of readdirSync(libDir)) {
  if (!name.endsWith('.js')) continue
  const text = readFileSync(new URL(name, libDir), 'utf8')
  // 允许出现的是模块内部的数据格式版本（INDEX_VERSION / CACHE_VERSION），不是发行版本号
  const hits = [...text.matchAll(/['"`](\d+\.\d+\.\d+)['"`]/g)].map((m) => m[1])
  for (const hit of hits) {
    // 只认「像发行版本号且等于当前版本」的那种写死；数据格式版本号不受管
    if (hit === pkg.version) offenders.push(`lib/${name} 写死了 ${hit}`)
  }
}
assert.deepEqual(offenders, [], '这些地方别手写发行版本号，改成 import { VERSION }：\n' + offenders.join('\n'))

/* 4. 运行期读出来的版本要和文件一致（readPackageVersion 的返回值就是它） */
const { VERSION } = await import('../lib/index.js')
assert.equal(VERSION, pkg.version, 'VERSION 必须等于 package.json 的 version')

/* 5. README tests 徽章的文件数要和 package.json test 链一致（审查 F1：徽章 52 / 实际 58 各写各的） */
const testFileCount = (pkg.scripts.test.match(/node tests\//g) || []).length
const testBadges = [...readme.matchAll(/badge\/tests-(\d+)%20files-/g)].map((m) => Number(m[1]))
assert.ok(testBadges.length > 0, 'README 里应该有 tests 徽章')
for (const n of testBadges) {
  assert.equal(n, testFileCount, `README tests 徽章写 ${n} files，package.json test 链实际有 ${testFileCount} 个测试文件`)
}

/* 6. DSH 兼容性区间（2026-12-14 用 semver 7.8.6 实测）：
 *    必须写成三段 OR 才能同时覆盖 0.2.x 老版本与 0.3.0-rc.x prerelease；
 *    一段式 `>=0.2.2-rc.5 <0.4.0` 在 semver 默认口径下匹配不了 0.3.0-rc.1。
 *    实测覆盖 0.2.2-rc.5 ~ 0.3.5 全绿，0.4.0 排除，includePrerelease 两口径一致。 */
const DSH_RANGE = '>=0.2.2-rc.5 <0.2.3-0 || >=0.2.3-0 <0.3.0-0 || >=0.3.0-0 <0.4.0-0'
assert.equal(pkg.engines && pkg.engines.dsh, DSH_RANGE, 'engines.dsh 被改动了；新值必须重新实测 0.2.2-rc.5~0.3.5 全覆盖')

/* 7. react peer 同时容纳 React 18（老 DSH）与 React 19（0.2.3-alpha.2+ 的 DSH），
 *    否则老用户通过插件市场升级后会 peer 冲突。 */
assert.equal(pkg.peerDependencies.react, '^18.3.1 || ^19.3.1', 'react peer 必须兼容 18 与 19，不能写死 18')

console.log(`版本号一致性：package.json / README 徽章 / VERSION 三处都是 ${pkg.version}`)
console.log(`（根目录 ${root}）`)
