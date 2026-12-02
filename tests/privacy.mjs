import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, extname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

/*
 * 红线守卫：这家插件会发到公开仓库和 npm。
 * 库内知识、个人隐私、本机路径、令牌，一个都不能跟着出去。
 * 这条测试扫的就是「会出去的东西」——仓库里的文本文件与 npm 包白名单。
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SELF = fileURLToPath(import.meta.url)

/* 这些是本地工作区，不进公开仓库，扫了只会误报 */
/* 只跳过真正的构建/依赖目录。.handover 曾经被跳过的理由是「本地工作区不进公开仓库」，
   但 0.16.14 那次它确实进了公开仓库，还带上了本机用户名——所以这里不再跳过。 */
const SKIP_DIRS = new Set(['node_modules', '.git', '.superpowers', 'coverage', 'dist'])
const EXT = new Set(['.js', '.mjs', '.cjs', '.json', '.md', '.txt', '.yml', '.yaml', '.sh', '.ts'])

/* 规则写成字符串再编译，免得这条测试把自己扫出来 */
const RULES = [
  { name: 'Windows 用户目录', re: new RegExp('[A-Za-z]:[\\\\/]{1,2}Users[\\\\/]{1,2}[A-Za-z0-9_.-]+') },
  { name: 'MSYS 用户目录', re: new RegExp('/c/Users/[A-Za-z0-9_.-]+') },
  { name: '家目录下的真实文档路径', re: new RegExp('/(?:Users|home)/[A-Za-z0-9_.-]+/(?:Documents|Desktop|Downloads)') },
  { name: '私人笔记库路径', re: new RegExp('[A-Za-z]:[\\\\/]{1,2}[^\\\\/\\s]{0,8}笔记') },
  { name: 'Obsidian 库路径', re: new RegExp('[A-Za-z]:[\\\\/]{1,2}[^\\\\/\\s]{0,8}Obsidian') },
  { name: '私人知识库路径', re: new RegExp('[A-Za-z]:[\\\\/]{1,2}[^\\\\/\\s]{0,8}LLM-Wiki') },
  { name: 'GitHub 令牌', re: new RegExp('\\bgh[pousr]_[A-Za-z0-9]{20,}') },
  { name: 'npm 令牌', re: new RegExp('\\bnpm_[A-Za-z0-9]{20,}') },
  { name: '模型服务密钥', re: new RegExp('\\bsk-[A-Za-z0-9]{20,}') },
  { name: '邮箱地址', re: new RegExp('[A-Za-z0-9._%+-]+@(?:qq|163|126|gmail|outlook|hotmail)\\.[A-Za-z.]+') },
]

/* 本机专有字面量（用户名、私人库绝对路径）不能写进源码：放 .privacy-denylist（已 gitignore），
   这里只读它、把每行当字面量加进规则。没有这个文件时（CI 或别人 clone）自动跳过。 */
const DENYLIST = join(ROOT, '.privacy-denylist')
if (existsSync(DENYLIST)) {
  for (const raw of readFileSync(DENYLIST, 'utf8').split(/\r?\n/)) {
    const term = raw.trim()
    if (!term || term.startsWith('#')) continue
    RULES.push({ name: '本机 denylist 命中', re: new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
  }
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (EXT.has(extname(name)) && full !== SELF) out.push(full)
  }
  return out
}

/* 1. 会被提交/发布的文件里不该有本机路径、令牌、邮箱
 * 口径：`git ls-files`（已跟踪）+ `git ls-files --others --exclude-standard`（未跟踪但没被 ignore）
 * ——正好等于「下次 commit 会带走的东西」。旧版按目录 walking 并跳过 .handover，等于闭眼放行。 */
function publishableFiles() {
  const run = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean)
  let list
  try {
    list = [...run(['ls-files', '-z']), ...run(['ls-files', '-z', '--others', '--exclude-standard'])]
  } catch {
    return walk(ROOT) // 没装 git 时退回整目录扫
  }
  return list
    .map((rel) => join(ROOT, rel))
    .filter((full) => EXT.has(extname(full)) && full !== SELF && existsSync(full) && statSync(full).isFile())
}

const files = publishableFiles()
const hits = []
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  for (const rule of RULES) {
    const hit = text.match(rule.re)
    if (hit) hits.push(relative(ROOT, file).replace(/\\/g, '/') + ' → ' + rule.name + '：' + hit[0])
  }
}
assert.equal(hits.length, 0, '会被提交/发布的文件里出现了这些：\n' + hits.join('\n'))
console.log('1. 扫过 ' + files.length + ' 个会被提交/发布的文件：本机路径、令牌、邮箱零命中')

/* 2. 发布包白名单：只出插件本体与说明文件，测试、文档、交接卡一律不进包 */
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
assert.ok(Array.isArray(pkg.files) && pkg.files.length > 0, 'files 白名单不能空')
assert.ok(pkg.files.includes('lib'), '白名单里得有 lib')
for (const entry of pkg.files) assert.ok(existsSync(join(ROOT, entry)), '白名单里的 ' + entry + ' 不存在')
for (const entry of pkg.files) {
  for (const forbidden of ['docs', 'tests', '.handover', '.superpowers', 'node_modules']) {
    assert.ok(!entry.startsWith(forbidden), entry + ' 不该进发布包（' + forbidden + ' 是本地内容）')
  }
}
console.log('2. 发布包白名单：' + pkg.files.join('、') + '（不含测试、文档、交接卡）')

/* 3. 插件代码只许用 dshHome() 一类通用定位，不许写死谁的家目录 */
const libFiles = walk(join(ROOT, 'lib'))
assert.ok(libFiles.length > 0, 'lib 目录不该是空的')
const pinned = libFiles.filter((file) => RULES[0].re.test(readFileSync(file, 'utf8')) || RULES[1].re.test(readFileSync(file, 'utf8')))
assert.equal(pinned.length, 0, '这些文件写死了本机家目录：' + pinned.map((f) => relative(ROOT, f)).join('、'))
console.log('3. lib/ 下 ' + libFiles.length + ' 个文件都走 dshHome()/DSH_* 定位，没有写死的家目录')

console.log('3 项全部通过')
