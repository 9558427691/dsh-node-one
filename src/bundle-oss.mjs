// bundle-oss.mjs — 无 esbuild、无网络依赖的开源打包：
// 1) 读 ../方法包/00_总纲.md，重新生成 method.generated.mjs（与 build.mjs 同格式）；
// 2) 把 dev.mjs 转成 IIFE 模块（node 内置 require + export 转 const/function + 收集导出）；
// 3) 把 index.mjs 转成 CJS（内联 NODE_METHOD 与 __dev）；
// 4) 输出 plugin/payload.cjs 并复制 src/loader.mjs 为 plugin/index.js；
// 5) 进程内 require 自检 payload.cjs 导出。
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const methodFile = path.join(here, '..', '方法包', '00_总纲.md')
const indexFile = path.join(here, 'index.mjs')
const devFile = path.join(here, 'dev.mjs')
const loaderFile = path.join(here, 'loader.mjs')
const genFile = path.join(here, 'method.generated.mjs')
const outFile = path.join(here, '..', 'plugin', 'payload.cjs')
const pluginIndex = path.join(here, '..', 'plugin', 'index.js')

function replace(re, text, source) {
  if (!re.test(source)) throw new Error('pattern not found: ' + String(re))
  return source.replace(re, text)
}

const method = await readFile(methodFile, 'utf8')
if (!method.includes('节点一代')) throw new Error('unexpected method source: 节点一代 not found')

await writeFile(
  genFile,
  `// generated from 方法包/00_总纲.md — do not edit\nexport const NODE_METHOD = ${JSON.stringify(method)}\n`,
  'utf8',
)

// ---- dev.mjs → IIFE（内部作用域，导出收集返回）----
let dev = await readFile(devFile, 'utf8')
dev = replace(/import \{ spawn \} from 'node:child_process'\r?\n/, "const { spawn } = require('node:child_process')\n", dev)
dev = replace(/import \{ createHash, randomBytes \} from 'node:crypto'\r?\n/, "const { createHash, randomBytes } = require('node:crypto')\n", dev)
dev = replace(/import \{ promises as fsp \} from 'node:fs'\r?\n/, "const fsp = require('node:fs').promises\n", dev)
dev = replace(/import path from 'node:path'\r?\n/, "const path = require('node:path')\n", dev)
if (/^import /m.test(dev)) throw new Error('dev.mjs still contains an import after transform')
dev = dev.replace(/^export async function /gm, 'async function ')
dev = dev.replace(/^export function /gm, 'function ')
dev = dev.replace(/^export const /gm, 'const ')
if (/^export /m.test(dev)) throw new Error('dev.mjs still contains an export after transform')
const devExports = [
  'DEFAULT_DEV_IGNORE',
  'createDevRuntime',
  'renderCheckpoint',
  'renderCheckpointHistory',
  'renderCheckpointRestore',
  'renderReview',
  'renderConsole',
  'renderGuide',
  'DEV_DEFAULTS',
]
const devModule = `const __dev = (() => {\n${dev}\nreturn { ${devExports.join(', ')} };\n})();\n`

// ---- index.mjs → CJS ----
let src = await readFile(indexFile, 'utf8')
src = replace(/import \{ createHash, randomBytes \} from 'node:crypto'\r?\n/, "const { createHash, randomBytes } = require('node:crypto')\n", src)
src = replace(/import \{ promises as fsp \} from 'node:fs'\r?\n/, "const fsp = require('node:fs').promises\n", src)
src = replace(/import path from 'node:path'\r?\n/, "const path = require('node:path')\n", src)
src = replace(/import os from 'node:os'\r?\n/, "const os = require('node:os')\n", src)
src = replace(/import \{ NODE_METHOD \} from '\.\/method\.generated\.mjs'\r?\n/, `const NODE_METHOD = ${JSON.stringify(method)}\n`, src)
src = replace(/import \{\r?\n[\s\S]*?\} from '\.\/dev\.mjs'\r?\n/, "const { DEV_DEFAULTS, createDevRuntime, renderCheckpoint, renderCheckpointHistory, renderCheckpointRestore, renderConsole, renderGuide, renderReview } = __dev;\n", src)
if (/^import /m.test(src)) throw new Error('index.mjs still contains an import after transform')
src = replace(/export const name = 'dsh-node-one'\r?\n/, "const name = 'dsh-node-one'\n", src)
src = replace(/export const inject = \['tools', 'skills'\]\r?\n/, "const inject = ['tools', 'skills']\n", src)
src = replace(/export async function apply\(/, 'async function apply(', src)
if (/^export /m.test(src)) throw new Error('index.mjs still contains an export after transform')

const bundle = `${devModule}${src}\nmodule.exports = { name, inject, apply };\n`

await mkdir(path.dirname(outFile), { recursive: true })
await writeFile(outFile, bundle, 'utf8')
await copyFile(loaderFile, pluginIndex)

// 进程内自检
const { createRequire } = await import('node:module')
const req = createRequire(import.meta.url)
const mod = req(outFile)
if (typeof mod.apply !== 'function') throw new Error('payload.cjs self-check failed: no apply export')
if (mod.name !== 'dsh-node-one') throw new Error('payload.cjs self-check failed: unexpected name export')

console.log(JSON.stringify({
  ok: true,
  payload: outFile,
  bytes: Buffer.byteLength(bundle),
  methodChars: method.length,
  pluginIndex,
}, null, 2))
