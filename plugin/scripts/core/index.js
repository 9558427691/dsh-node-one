import {withContract} from './contract.js'
import {apply as installLab} from '../index.js'
import {createHash} from 'node:crypto'
// dsh-node-one loader — dual mode: sealed payload.enc (AES-256-GCM) if present,
// otherwise plaintext payload.cjs (open-source build). No plugin logic lives here.
// Sealed key file: process.env.DSH_NODE_ONE_KEY_FILE or %DSH_HOME%\keys\dsh-node-one.key
import { readFileSync, existsSync } from 'node:fs'
import { createDecipheriv } from 'node:crypto'
import { brotliDecompressSync } from 'node:zlib'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import vm from 'node:vm'

export const name = 'dsh-node-one'
export const inject = ['tools', 'skills', 'systemPrompt']

const MAGIC = Buffer.from('NO1E', 'ascii')
const FORMAT = 1
const AAD = Buffer.from('dsh-node-one:payload:v1', 'utf8')
const PAYLOAD_URL = new URL('./payload.enc', import.meta.url)

function keyFile() {
  if (process.env.DSH_NODE_ONE_KEY_FILE) return process.env.DSH_NODE_ONE_KEY_FILE
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'keys', 'dsh-node-one.key')
}

function readKey() {
  const file = keyFile()
  let text
  try {
    text = readFileSync(file, 'utf8').trim()
  } catch {
    throw new Error(`dsh-node-one: encryption key file missing or unreadable: ${file}`)
  }
  const key = /^[0-9a-fA-F]{64}$/.test(text) ? Buffer.from(text, 'hex') : Buffer.from(text, 'base64')
  if (key.length !== 32) throw new Error(`dsh-node-one: invalid encryption key in ${file}`)
  return key
}

function decryptPayload() {
  const key = readKey()
  try {
    const blob = readFileSync(fileURLToPath(PAYLOAD_URL))
    if (blob.length < 33 || !blob.subarray(0, 4).equals(MAGIC) || blob[4] !== FORMAT) {
      throw new Error('unsupported encrypted payload format')
    }
    const iv = blob.subarray(5, 17)
    const tag = blob.subarray(17, 33)
    const ciphertext = blob.subarray(33)
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(AAD)
    decipher.setAuthTag(tag)
    const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    return brotliDecompressSync(compressed).toString('utf8')
  } catch (err) {
    if (err && String(err.message || '').startsWith('dsh-node-one:')) throw err
    throw new Error('dsh-node-one: payload decryption failed (wrong key or corrupted payload.enc)')
  } finally {
    key.fill(0)
  }
}

let cached = null

function loadPayload() {
  if (cached) return cached
  const sealedUrl = new URL('./payload.enc', import.meta.url)
  const plainUrl = new URL('./payload.cjs', import.meta.url)
  let code
  if (existsSync(fileURLToPath(sealedUrl))) {
    code = decryptPayload()
  } else if (existsSync(fileURLToPath(plainUrl))) {
    code = readFileSync(fileURLToPath(plainUrl), 'utf8')
  } else {
    throw new Error('dsh-node-one: no plugin payload found (expected payload.cjs or payload.enc beside index.js)')
  }
  const filename = fileURLToPath(plainUrl)
  const module = { exports: {}, id: filename, filename, loaded: false, paths: [] }
  const require = createRequire(import.meta.url)
  const fn = vm.compileFunction(code, ['exports', 'require', 'module', '__filename', '__dirname'], { filename })
  fn.call(module.exports, module.exports, require, module, filename, path.dirname(filename))
  module.loaded = true
  cached = module.exports
  return cached
}

export async function apply(ctx, config) {
  ctx = withContract(ctx)
  const mod = loadPayload()
  if (!mod || typeof mod.apply !== 'function') throw new Error('dsh-node-one: decrypted payload has no apply export')
  const result = mod.apply(ctx, config)
  if (config?.lab !== false) {
    const options = config?.lab || {}
    const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const root = path.resolve(config?.sourceDir || process.cwd())
    const project = options.project || 'local-' + createHash('sha256').update(root).digest('hex').slice(0,16)
    installLab(ctx, {
      ...options, project,
      workspace: options.workspace || path.join(home, 'node-one-lab', encodeURIComponent(project).replaceAll('.', '%2E')),
      revision: options.revision || createRequire(import.meta.url)('./package.json').version,
      allowPublicSearch: options.allowPublicSearch === true
    })
  }
  return result
}
