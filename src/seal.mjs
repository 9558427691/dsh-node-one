// Seal a CJS plugin payload into payload.enc:
//   magic "NO1E" (4) | format u8 = 1 | iv (12) | gcm tag (16) | ciphertext
// plaintext = brotli(CJS bundle); cipher = AES-256-GCM, AAD = dsh-node-one:payload:v1
//
// Key is a random 32-byte value stored OUTSIDE the plugin package at:
//   %DSH_HOME%\keys\dsh-node-one.key   (hex, 64 chars + newline)
// or the path in DSH_NODE_ONE_KEY_FILE. The key is never written into the package.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { brotliCompressSync, brotliDecompressSync, constants as zlibConstants } from 'node:zlib'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const [inputFile, outputFile, keyFileArg] = process.argv.slice(2)
if (!inputFile || !outputFile) {
  console.error('usage: node seal.mjs <payload.cjs> <payload.enc> [keyFile]')
  process.exit(2)
}

const dshHome = process.env.DSH_HOME || path.join(homedir(), '.dsh')
const keyFile = keyFileArg || process.env.DSH_NODE_ONE_KEY_FILE || path.join(dshHome, 'keys', 'dsh-node-one.key')

function loadOrCreateKey(file) {
  if (existsSync(file)) {
    const text = readFileSync(file, 'utf8').trim()
    const key = /^[0-9a-fA-F]{64}$/.test(text) ? Buffer.from(text, 'hex') : Buffer.from(text, 'base64')
    if (key.length !== 32) throw new Error(`invalid key in ${file}: expected 32 bytes (64 hex chars)`)
    return { key, created: false }
  }
  mkdirSync(path.dirname(file), { recursive: true })
  const key = randomBytes(32)
  writeFileSync(file, `${key.toString('hex')}\n`, { encoding: 'utf8', mode: 0o600 })
  return { key, created: true }
}

const { key, created } = loadOrCreateKey(keyFile)
const plain = readFileSync(inputFile)
const compressed = brotliCompressSync(plain, {
  params: {
    [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
    [zlibConstants.BROTLI_PARAM_SIZE_HINT]: plain.length,
  },
})
const iv = randomBytes(12)
const AAD = Buffer.from('dsh-node-one:payload:v1', 'utf8')
const cipher = createCipheriv('aes-256-gcm', key, iv)
cipher.setAAD(AAD)
const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()])
const tag = cipher.getAuthTag()
const magic = Buffer.from('NO1E', 'ascii')
const header = Buffer.alloc(5)
magic.copy(header, 0)
header[4] = 1
const blob = Buffer.concat([header, iv, tag, ciphertext])
writeFileSync(outputFile, blob)

// round-trip self-check
const check = readFileSync(outputFile)
if (!check.subarray(0, 4).equals(magic) || check[4] !== 1) throw new Error('sealed header check failed')
const d = createDecipheriv('aes-256-gcm', key, check.subarray(5, 17))
d.setAAD(AAD)
d.setAuthTag(check.subarray(17, 33))
const round = brotliDecompressSync(Buffer.concat([d.update(check.subarray(33)), d.final()]))
if (!round.equals(plain)) throw new Error('round-trip verification failed')

const sha = (b) => createHash('sha256').update(b).digest('hex')
console.log(JSON.stringify({
  ok: true,
  input: { bytes: plain.length, sha256: sha(plain) },
  compressedBytes: compressed.length,
  encrypted: { file: outputFile, bytes: blob.length, sha256: sha(blob) },
  key: { file: keyFile, created, bytes: key.length, fingerprint: sha(key).slice(0, 12) },
  algorithm: 'aes-256-gcm + brotli',
}, null, 2))
