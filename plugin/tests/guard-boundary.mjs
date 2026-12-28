// dsh-node-one 1.7.0 门禁边界回归测试（独立于开源包 src/test.mjs）。
// 覆盖：路径边界判定（1.7.0 修复）——方法节点内直写仍拒，兄弟目录不再误伤。
// 用法：node tests/guard-boundary.mjs
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const target = path.resolve(here, '..', 'index.js')
const mod = await import(pathToFileURL(target).href)

function makeCtx() {
  const tools = new Map()
  const skills = new Map()
  const disposers = []
  const guards = []
  const listeners = {}
  return {
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
      guard(fn) {
        guards.push(fn)
        return () => {
          const i = guards.indexOf(fn)
          if (i >= 0) guards.splice(i, 1)
        }
      },
    },
    skills: {
      register(skill) {
        skills.set(skill.name, skill)
        return () => skills.delete(skill.name)
      },
    },
    effect(fn) {
      const d = fn()
      if (typeof d === 'function') disposers.push(d)
      return d
    },
    get(name) {
      return this._deps[name]
    },
    on(event, listener) {
      listeners[event] = listener
      return () => {
        delete listeners[event]
      }
    },
    dispose() {
      for (const d of disposers.splice(0).reverse()) d()
    },
    _deps: {},
    _guards: guards,
  }
}

const fixture = await fsp.mkdtemp(path.join(os.tmpdir(), 'node-one-boundary-'))
const srcDir = path.join(fixture, '节点一代') // 方法节点（受保护）
const sibling = path.join(fixture, '节点一代_对外发布') // 兄弟发布目录（曾被子串匹配误伤）
await fsp.mkdir(srcDir)
await fsp.mkdir(sibling)
await fsp.writeFile(path.join(srcDir, '00_总纲.md'), '# 总纲\n同一条复现\n五段式声明\n', 'utf8')

const ctx = makeCtx()
await mod.apply(ctx, {
  sourceDir: srcDir,
  storeDir: path.join(fixture, 'store'),
  auto: false,
  guard: true,
  guardTools: true,
  guardQuarantine: true,
  guardReviewer: false,
})
const guard = ctx._guards[0]
assert.ok(guard, 'tool guard registered')

let passed = 0
const check = (name, cond) => {
  assert.ok(cond, name)
  passed += 1
  console.log(`ok ${passed} - ${name}`)
}
const deny = (exec) => typeof guard(exec) === 'string'
const allow = (exec) => guard(exec) === undefined

// 1. 方法节点内直写仍拒绝（核心护栏不退化）
check('write into method node is denied', deny({ name: 'write', arguments: { file_path: path.join(srcDir, '00_总纲.md'), content: 'x' } }))
// 2. shell 命令带方法节点路径仍拒绝
check('shell command touching method node is denied', deny({ name: 'pwsh', arguments: { command: 'Remove-Item ' + path.join(srcDir, 'README.md') } }))
// 3. 写兄弟目录放行（1.7.0 修复主证）
check('write into sibling release dir is allowed', allow({ name: 'write', arguments: { file_path: path.join(sibling, 'README.md'), content: 'x' } }))
// 4. shell 命令带兄弟目录路径放行（真实场景：发布目录 git 操作）
check('shell command touching sibling dir is allowed', allow({ name: 'pwsh', arguments: { command: 'git -C "' + sibling + '" status' } }))
// 5. workdir=兄弟目录 + 普通命令放行
check('shell with sibling workdir is allowed', allow({ name: 'pwsh', arguments: { workdir: sibling, command: 'git status' } }))
// 6. 只读工具提及方法节点路径放行
check('read on method node is allowed', allow({ name: 'read', arguments: { file_path: path.join(srcDir, '00_总纲.md') } }))
// 7. 未知工具提及方法节点路径保守拒绝（fail-closed）
check('unknown tool mentioning method node is conservatively denied', deny({ name: 'mystery_tool', arguments: { path: srcDir } }))

ctx.dispose()
await fsp.rm(fixture, { recursive: true, force: true }).catch(() => {})
console.log(`\nALL PASS (${passed} checks) — target: ${target}`)
