// 生成插件内置的节点一代总纲（method.generated.mjs）。
// 之后用 esbuild 把 源件/index.mjs 与 method.generated.mjs 压成一个 index.js。
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const methodFile = path.resolve(here, '../../../节点一代/00_总纲.md')
const text = await readFile(methodFile, 'utf8')
if (!text.includes('节点一代')) throw new Error('unexpected method source: 节点一代 not found')
await writeFile(
  path.join(here, 'method.generated.mjs'),
  `// generated from 节点一代/00_总纲.md — do not edit\nexport const NODE_METHOD = ${JSON.stringify(text)}\n`,
  'utf8',
)
console.log(`generated method.generated.mjs from ${methodFile} (${text.length} chars)`)
