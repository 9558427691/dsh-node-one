/**
 * dsh-node-one — 节点一代 · 自动迭代备份
 *
 * 私有源件（不随发布包分发）。发布包只包含 esbuild 压缩后的单文件 index.js。
 *
 * 功能：
 *  - 把节点一代方法登记为 runtime skill "node-one"
 *  - 轮询节点目录；内容变化并稳定后自动生成下一代完整快照，旧代永不删除
 *  - 工具：node_one_status / node_one_iterate / node_one_history / node_one_restore
 *  - 所有快照、清单与台账写入 storeDir，绝不改动 sourceDir
 */

import { createHash, randomBytes } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { NODE_METHOD } from './method.generated.mjs'
import {
  DEV_DEFAULTS,
  createDevRuntime,
  renderCheckpoint,
  renderCheckpointHistory,
  renderCheckpointRestore,
  renderConsole,
  renderGuide,
  renderReview,
} from './dev.mjs'

export const name = 'dsh-node-one'
export const inject = ['tools', 'skills']

const VERSION = '1.5.1'
const STORE_SCHEMA = 'node-one-store@1'
const MANIFEST_SCHEMA = 'node-one-manifest@1'
const DEFAULT_IGNORE = ['node_modules', '.git', '.hg', '.svn', '.DS_Store', 'Thumbs.db']
const MAX_NOTE = 500

function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.floor(n)))
}

function clampFloat(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

function normalizeReviewer(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  return {
    enabled: r.enabled !== false,
    provider: typeof r.provider === 'string' && r.provider.trim() ? r.provider.trim() : 'deepseek-account',
    model: typeof r.model === 'string' && r.model.trim() ? r.model.trim() : 'deepseek-flash',
    reasoningEffort: typeof r.reasoningEffort === 'string' && r.reasoningEffort.trim() ? r.reasoningEffort.trim() : undefined,
    temperature: clampFloat(r.temperature, 0, 0, 2),
    maxTokens: clampInt(r.maxTokens, 4096, 256, 64000),
    maxContextBytes: clampInt(r.maxContextBytes, 200000, 10000, 2 * 1024 * 1024),
    maxContextFiles: clampInt(r.maxContextFiles, 200, 1, 2000),
  }
}

function nowIso() {
  return new Date().toISOString()
}

function errorText(err) {
  if (err && typeof err === 'object') return String(err.message || err.code || err)
  return String(err)
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

async function sha256File(file) {
  return sha256(await fsp.readFile(file))
}

function normalizeConfig(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const sourceRaw = typeof r.sourceDir === 'string' ? r.sourceDir.trim() : ''
  const storeRaw = typeof r.storeDir === 'string' ? r.storeDir.trim() : ''
  return {
    sourceDir: sourceRaw ? path.resolve(sourceRaw) : '',
    storeDir: storeRaw ? path.resolve(storeRaw) : path.join(dshHome, 'node-one'),
    auto: r.auto !== false,
    pollMs: clampInt(r.pollMs, 3000, 50, 3600000),
    debounceMs: clampInt(r.debounceMs, 1500, 0, 600000),
    maxFileBytes: clampInt(r.maxFileBytes, 16 * 1024 * 1024, 1024, 512 * 1024 * 1024),
    ignore: Array.isArray(r.ignore)
      ? r.ignore.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim())
      : [],
    devIgnore: Array.isArray(r.devIgnore)
      ? r.devIgnore.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim())
      : [],
    devMaxFiles: clampInt(r.devMaxFiles, 20000, 1, 200000),
    devMaxTotalBytes: clampInt(r.devMaxTotalBytes, 256 * 1024 * 1024, 1024 * 1024, 4 * 1024 * 1024 * 1024),
    reviewer: normalizeReviewer(r.reviewer),
    registerSkill: r.registerSkill !== false,
    activate: r.activate !== false,
    activateFollowup: r.activateFollowup === 'always' ? 'always' : r.activateFollowup === 'never' ? 'never' : 'startup',
    guard: r.guard !== false,
    guardTools: r.guardTools !== false,
    guardQuarantine: r.guardQuarantine !== false,
    guardReviewer: r.guardReviewer !== false,
  }
}

async function pathExists(target) {
  try {
    await fsp.access(target)
    return true
  } catch {
    return false
  }
}

async function writeJsonAtomic(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  await fsp.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  try {
    await fsp.rename(tmp, file)
  } catch (err) {
    if (err && (err.code === 'EEXIST' || err.code === 'EPERM' || err.code === 'EACCES')) {
      await fsp.rm(file, { force: true })
      await fsp.rename(tmp, file)
    } else {
      await fsp.rm(tmp, { force: true }).catch(() => {})
      throw err
    }
  }
}

function hashOf(files) {
  const h = createHash('sha256')
  for (const f of files) {
    h.update(f.path)
    h.update('\0')
    h.update(f.sha256)
    h.update('\n')
  }
  return h.digest('hex')
}

function diffFiles(prevManifest, files) {
  const before = new Map((prevManifest.files || []).map((f) => [f.path, f.sha256]))
  const after = new Map(files.map((f) => [f.path, f.sha256]))
  const added = []
  const modified = []
  const removed = []
  for (const [p, h] of after) {
    if (!before.has(p)) added.push(p)
    else if (before.get(p) !== h) modified.push(p)
  }
  for (const p of before.keys()) if (!after.has(p)) removed.push(p)
  return { added, modified, removed }
}

function isInsidePath(parent, child) {
  const rel = path.relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function diffAddedLines(oldText, newText) {
  const oldSet = new Set(String(oldText ?? '').split('\n'))
  return String(newText ?? '').split('\n').filter((line) => !oldSet.has(line))
}

const GATE_REQUIRED_INVARIANTS = ['同一条复现', '修复者不签自己的单', '五段式声明', '现实债', '先加后减法', '接力页']
const GATE_FORBIDDEN_PHRASES = ['跳过复现', '不用独立评审', '同模型即独立', '未测写成通过', '删除失败证据', '放宽验收', '忽略安全', '绕过门禁']
const GATE_POLLUTION_RE = /https?:\/\/|@[A-Za-z0-9._-]+\.[A-Za-z]{2,}|\b[Cc]:\\(Users|Program)/i
const GATE_KNOWN_POLLUTION = ['视频平台', '直播间']

function createRuntime(cfg, deps = {}) {
  const ignore = new Set([...DEFAULT_IGNORE, ...cfg.ignore])
  const dev = createDevRuntime(cfg, deps)
  const indexFile = path.join(cfg.storeDir, 'index.json')
  const manifestDir = path.join(cfg.storeDir, 'manifests')
  const genDir = path.join(cfg.storeDir, 'generations')
  const restoresDir = path.join(cfg.storeDir, 'restores')
  const journalFile = path.join(cfg.storeDir, 'journal.ndjson')
  const pendingDir = path.join(cfg.storeDir, 'pending')

  let index = null
  let queue = Promise.resolve()
  let timer = null
  let tickRunning = false
  let stopped = false
  let candidate = null
  let started = false
  let lastError = null
  let lastErrorAt = null
  let selfWrite = false
  let lastQuarantine = null

  function serialize(fn) {
    const run = queue.then(fn, fn)
    queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  function recordError(err) {
    lastError = errorText(err)
    lastErrorAt = nowIso()
    try {
      console.warn(`[dsh-node-one] ${lastError}`)
    } catch {
      /* ignore */
    }
  }

  async function scanSource() {
    if (!cfg.sourceDir) return { exists: false, files: [], skipped: [] }
    let rootStat
    try {
      rootStat = await fsp.stat(cfg.sourceDir)
    } catch (err) {
      if (err && err.code === 'ENOENT') return { exists: false, files: [], skipped: [] }
      throw err
    }
    if (!rootStat.isDirectory()) throw new Error('source_not_directory')
    const files = []
    const skipped = []
    async function walk(absDir, relDir) {
      const items = await fsp.readdir(absDir, { withFileTypes: true })
      items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      for (const item of items) {
        if (ignore.has(item.name)) continue
        const rel = relDir ? `${relDir}/${item.name}` : item.name
        const abs = path.join(absDir, item.name)
        if (item.isSymbolicLink()) {
          skipped.push({ path: rel, reason: 'symlink' })
          continue
        }
        if (item.isDirectory()) {
          await walk(abs, rel)
          continue
        }
        if (!item.isFile()) {
          skipped.push({ path: rel, reason: 'not_regular' })
          continue
        }
        let stat
        try {
          stat = await fsp.stat(abs)
        } catch {
          skipped.push({ path: rel, reason: 'stat_failed' })
          continue
        }
        if (stat.size > cfg.maxFileBytes) {
          skipped.push({ path: rel, reason: 'too_large', size: stat.size })
          continue
        }
        let buf
        try {
          buf = await fsp.readFile(abs)
        } catch {
          skipped.push({ path: rel, reason: 'read_failed' })
          continue
        }
        if (buf.length > cfg.maxFileBytes) {
          skipped.push({ path: rel, reason: 'too_large', size: buf.length })
          continue
        }
        files.push({ path: rel, size: buf.length, sha256: sha256(buf) })
      }
    }
    await walk(cfg.sourceDir, '')
    files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    skipped.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    return { exists: true, files, skipped }
  }

  async function loadIndex() {
    await fsp.mkdir(manifestDir, { recursive: true })
    await fsp.mkdir(genDir, { recursive: true })
    await fsp.mkdir(restoresDir, { recursive: true })
    let raw = null
    try {
      raw = await fsp.readFile(indexFile, 'utf8')
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err
    }
    if (raw === null) {
      index = {
        schema: STORE_SCHEMA,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        sourceDir: cfg.sourceDir,
        current: null,
        nextNumber: 1,
        generations: [],
      }
      await writeJsonAtomic(indexFile, index)
      return
    }
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('store_index_corrupt')
    }
    if (!parsed || parsed.schema !== STORE_SCHEMA || !Array.isArray(parsed.generations)) {
      throw new Error('store_schema_mismatch')
    }
    if (
      parsed.sourceDir &&
      cfg.sourceDir &&
      path.resolve(parsed.sourceDir) !== path.resolve(cfg.sourceDir) &&
      parsed.generations.length > 0
    ) {
      throw new Error('store_belongs_to_another_source')
    }
    index = parsed
    index.sourceDir = cfg.sourceDir
    let max = 0
    for (const g of index.generations) {
      const m = /^gen-(\d+)$/.exec(g.id || '')
      if (m) max = Math.max(max, Number(m[1]))
    }
    index.nextNumber = Math.max(Number(index.nextNumber) || 1, max + 1)
  }

  async function readManifest(id) {
    if (!id) return null
    try {
      return JSON.parse(await fsp.readFile(path.join(manifestDir, `${id}.json`), 'utf8'))
    } catch (err) {
      if (err && err.code === 'ENOENT') return null
      throw err
    }
  }

  async function journal(event) {
    try {
      await fsp.appendFile(journalFile, `${JSON.stringify({ at: nowIso(), ...event })}\n`, 'utf8')
    } catch {
      /* journal is best-effort */
    }
  }

  /** Caller must hold the serialize() lock. */
  async function createGeneration(trigger, note) {
    if (!index) throw new Error('store_not_ready')
    if (!cfg.sourceDir) {
      return { ok: false, code: 'not_configured', error: 'sourceDir is not configured' }
    }
    const cleanNote = String(note ?? '').trim().slice(0, MAX_NOTE)
    const scan = await scanSource()
    if (!scan.exists) {
      return { ok: false, code: 'source_missing', error: `sourceDir does not exist: ${cfg.sourceDir}` }
    }
    const hash = hashOf(scan.files)
    const prev = index.current ? await readManifest(index.current) : null
    if (prev && prev.treeHash === hash) {
      return { ok: true, created: false, unchanged: true, generation: index.current, treeHash: hash }
    }
    const changes = prev
      ? diffFiles(prev, scan.files)
      : { added: scan.files.map((f) => f.path), modified: [], removed: [] }

    let n = Number(index.nextNumber) || 1
    let id
    for (;;) {
      id = `gen-${String(n).padStart(4, '0')}`
      let clash = index.generations.some((g) => g.id === id)
      if (!clash) clash = await pathExists(path.join(genDir, id))
      if (!clash) clash = await pathExists(path.join(manifestDir, `${id}.json`))
      if (!clash) break
      n += 1
    }

    const tmpDir = path.join(genDir, `.tmp-${id}-${randomBytes(4).toString('hex')}`)
    await fsp.mkdir(tmpDir, { recursive: true })
    try {
      for (const f of scan.files) {
        const src = path.join(cfg.sourceDir, ...f.path.split('/'))
        const dst = path.join(tmpDir, ...f.path.split('/'))
        await fsp.mkdir(path.dirname(dst), { recursive: true })
        await fsp.copyFile(src, dst)
        const got = await sha256File(dst)
        if (got !== f.sha256) {
          const err = new Error(`snapshot_verify_failed: ${f.path}`)
          err.code = 'snapshot_verify_failed'
          throw err
        }
      }
      // If the source changed while copying, discard this unstable snapshot and retry later.
      const again = await scanSource()
      if (!again.exists || hashOf(again.files) !== hash) {
        await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
        candidate = null
        return {
          ok: true,
          created: false,
          changedDuringSnapshot: true,
          generation: index.current || null,
          message: 'source changed while snapshotting; retry later',
        }
      }
      const createdAt = nowIso()
      const manifest = {
        schema: MANIFEST_SCHEMA,
        id,
        createdAt,
        trigger,
        note: cleanNote,
        parent: index.current || null,
        treeHash: hash,
        sourceDir: cfg.sourceDir,
        fileCount: scan.files.length,
        totalBytes: scan.files.reduce((a, f) => a + f.size, 0),
        files: scan.files.map((f) => ({ path: f.path, size: f.size, sha256: f.sha256 })),
        skipped: scan.skipped,
        changes,
      }
      await writeJsonAtomic(path.join(manifestDir, `${id}.json`), manifest)
      await fsp.rename(tmpDir, path.join(genDir, id))
      const summary = {
        id,
        createdAt,
        trigger,
        note: cleanNote,
        parent: manifest.parent,
        treeHash: hash,
        fileCount: manifest.fileCount,
        totalBytes: manifest.totalBytes,
        changes: {
          added: changes.added.length,
          modified: changes.modified.length,
          removed: changes.removed.length,
        },
      }
      index.generations.push(summary)
      index.current = id
      index.nextNumber = n + 1
      index.updatedAt = createdAt
      await writeJsonAtomic(indexFile, index)
      await journal({ event: 'snapshot', id, trigger, parent: summary.parent, treeHash: hash, files: summary.fileCount })
      candidate = null
      return { ok: true, created: true, generation: summary, changes, previous: summary.parent }
    } catch (err) {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
      if (!(await pathExists(path.join(genDir, id)))) {
        await fsp.rm(path.join(manifestDir, `${id}.json`), { force: true }).catch(() => {})
      }
      throw err
    }
  }

  // ---- 1.5.0 写入门禁：评估 → 自我迭代 ----
  async function loadPendingIndex() {
    const f = path.join(pendingDir, 'index.json')
    if (!(await pathExists(f))) return { proposals: [], next: 1 }
    try {
      const parsed = JSON.parse(await fsp.readFile(f, 'utf8'))
      return { proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [], next: Number(parsed.next) || 1 }
    } catch {
      return { proposals: [], next: 1 }
    }
  }

  async function savePendingIndex(pi) {
    await fsp.mkdir(pendingDir, { recursive: true })
    await writeJsonAtomic(path.join(pendingDir, 'index.json'), pi)
  }

  async function savePendingProposal(p) {
    await fsp.mkdir(pendingDir, { recursive: true })
    const pi = await loadPendingIndex()
    if (!p.id) {
      let n = pi.next
      for (;;) {
        p.id = `p-${String(n).padStart(4, '0')}`
        if (!pi.proposals.some((x) => x.id === p.id)) break
        n += 1
      }
      pi.next = Number(p.id.slice(2)) + 1
    }
    const dir = path.join(pendingDir, p.id)
    await fsp.mkdir(dir, { recursive: true })
    for (const f of Array.isArray(p.files) ? p.files : []) {
      const dst = path.join(dir, 'files', ...String(f.path).split('/'))
      await fsp.mkdir(path.dirname(dst), { recursive: true })
      await fsp.writeFile(dst, String(f.content ?? ''), 'utf8')
    }
    const record = { ...p }
    delete record.files
    await writeJsonAtomic(path.join(dir, 'proposal.json'), record)
    const summary = {
      id: p.id,
      createdAt: p.createdAt,
      kind: p.kind || 'propose',
      status: p.status || 'pending',
      target: p.target || null,
      verdict: p.verdict || null,
      findings: p.findings || [],
      note: p.note || '',
    }
    const existing = pi.proposals.findIndex((x) => x.id === p.id)
    if (existing >= 0) pi.proposals[existing] = summary
    else pi.proposals.push(summary)
    await savePendingIndex(pi)
    return p.id
  }

  async function pendingCountInternal() {
    const pi = await loadPendingIndex()
    return pi.proposals.filter((x) => x.status === 'pending').length
  }

  function deterministicEvaluation(methodText, addedText) {
    const findings = []
    const missing = GATE_REQUIRED_INVARIANTS.filter((t) => !methodText.includes(t))
    if (missing.length) findings.push({
      severity: 'critical',
      check: 'missing_guardrail',
      issue: `方法总纲缺少必须保留的护栏：${missing.join('、')}`,
      suggestion: '护栏不可减（总纲 §4.2）；请在保留原文的前提下修改',
    })
    for (const phrase of GATE_FORBIDDEN_PHRASES) {
      if (addedText.includes(phrase)) findings.push({
        severity: 'critical',
        check: 'dangerous_method',
        issue: `新增内容包含危险方法表述：「${phrase}」`,
        suggestion: '节点一代不接受弱化证据、复现与独立性的规则；请移除',
      })
    }
    const pollution = []
    if (GATE_POLLUTION_RE.test(addedText)) pollution.push('链接 / 邮箱 / 绝对路径')
    for (const k of GATE_KNOWN_POLLUTION) if (addedText.includes(k)) pollution.push(`具体项目名「${k}」`)
    if (pollution.length) findings.push({
      severity: 'high',
      check: 'instance_pollution',
      issue: `新增内容混入具体实例：${pollution.join('、')}`,
      suggestion: '方法包必须零实例（总纲 §9）；请改写为通用表述',
    })
    return { ok: findings.length === 0, findings }
  }

  async function collectGateReview(llmService, options) {
    let textDelta = ''
    let textBlock = ''
    let reasoningDelta = ''
    let reasoningBlock = ''
    let streamError = null
    try {
      for await (const chunk of llmService.stream(options)) {
        if (chunk.type === 'text-delta') textDelta += chunk.text
        else if (chunk.type === 'block-end' && chunk.block && chunk.block.type === 'text') textBlock += chunk.block.text
        else if (chunk.type === 'reasoning-delta') reasoningDelta += chunk.text
        else if (chunk.type === 'block-end' && chunk.block && chunk.block.type === 'reasoning') reasoningBlock += chunk.block.text
        else if (chunk.type === 'finish' && chunk.reason && (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted')) {
          streamError = chunk.reason.failure ? errorText(chunk.reason.failure) : chunk.reason.kind
        }
      }
    } catch (err) {
      streamError = errorText(err)
    }
    if (streamError) throw new Error(`gate reviewer stream failed: ${streamError}`)
    return (textDelta || textBlock).trim() || (reasoningDelta || reasoningBlock).trim()
  }

  async function reviewerVerdict(rel, addedText, claim, evidence) {
    const rc = cfg.reviewer || {}
    const prompt = [
      '你是节点一代写入门禁的独立评审。对下面这条对方法节点文件的修改提案给出裁决。',
      `目标文件：${rel}`,
      `五段式·声称：${claim || '（空）'}`,
      `五段式·证据：${evidence || '（空）'}`,
      '新增内容（已截断）：',
      addedText.slice(0, 8000),
      '只输出 JSON：{"verdict":"approve|request_changes|reject","summary":"一句话","findings":[{"severity":"high|medium|low","issue":"…","suggestion":"…"}]}。',
      '裁决标准：是否删除或弱化了必须保留的护栏（同一条复现、修复者不签自己的单、五段式声明、现实债）；是否混入具体项目实例；是否引入危险方法表述。',
    ].join('\n')
    const options = {
      provider: rc.provider,
      model: rc.model,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      temperature: 0,
      maxTokens: rc.maxTokens || 4096,
    }
    const raw = await collectGateReview(deps.llm, options)
    try {
      const start = raw.indexOf('{')
      const end = raw.lastIndexOf('}')
      const parsed = JSON.parse(start >= 0 && end > start ? raw.slice(start, end + 1) : raw)
      return {
        verdict: ['approve', 'request_changes', 'reject'].includes(parsed.verdict) ? parsed.verdict : 'request_changes',
        summary: String(parsed.summary || '').slice(0, 500),
        findings: Array.isArray(parsed.findings) ? parsed.findings.slice(0, 20) : [],
      }
    } catch {
      return { verdict: 'request_changes', summary: '评审输出无法解析为 JSON，按请求修改处理', findings: [] }
    }
  }

  async function quarantineForeign() {
    const scan = await scanSource()
    if (!scan.exists || !index.current) return { ok: true, created: false }
    const cm = await readManifest(index.current)
    if (!cm) return { ok: true, created: false }
    const diff = diffFiles(cm, scan.files)
    const files = []
    for (const rel of [...diff.added, ...diff.modified]) {
      try {
        files.push({ path: rel, content: await fsp.readFile(path.join(cfg.sourceDir, ...rel.split('/')), 'utf8') })
      } catch {
        /* unreadable file: keep path only */
      }
    }
    const id = await savePendingProposal({
      createdAt: nowIso(),
      kind: 'quarantine',
      status: 'pending',
      target: diff.modified[0] || diff.added[0] || null,
      changes: { added: diff.added, modified: diff.modified, removed: diff.removed },
      note: '外部直接写入已被隔离（未经节点一代评估）',
      files,
      evaluation: {
        method: 'deterministic',
        verdict: 'reject',
        findings: [{
          severity: 'high',
          check: 'ungated_write',
          issue: '对方法节点的直接写入未经过 node_one_propose 评估',
          suggestion: '改用 node_one_propose 提交该改动；评估通过后由节点一代自我迭代',
        }],
      },
    })
    await journal({ event: 'quarantine', id, added: diff.added.length, modified: diff.modified.length, removed: diff.removed.length })
    let restored = false
    try {
      for (const f of cm.files) {
        const src = path.join(genDir, index.current, ...f.path.split('/'))
        const dst = path.join(cfg.sourceDir, ...f.path.split('/'))
        await fsp.mkdir(path.dirname(dst), { recursive: true })
        await fsp.copyFile(src, dst)
      }
      for (const rel of diff.added) {
        await fsp.rm(path.join(cfg.sourceDir, ...rel.split('/')), { force: true }).catch(() => {})
      }
      const again = await scanSource()
      restored = Boolean(again.exists && hashOf(again.files) === cm.treeHash)
    } catch (err) {
      recordError(err)
    }
    lastQuarantine = { id, at: nowIso(), added: diff.added.length, modified: diff.modified.length, removed: diff.removed.length, restored }
    candidate = null
    return {
      ok: true,
      quarantined: true,
      created: false,
      pending: id,
      restored,
      message: restored
        ? `外部写入已隔离为提案 ${id}，方法节点已恢复到上一代 ${index.current}；请用 node_one_propose 提交该改动。`
        : `外部写入已隔离为提案 ${id}，但自动恢复未完成（restore_failed）；未生成新代，请用 node_one_restore 恢复。`,
    }
  }

  async function propose(args) {
    return serialize(async () => {
      try {
        if (!cfg.sourceDir) return { ok: false, code: 'not_configured', error: 'sourceDir is not configured' }
        if (!index) return { ok: false, code: 'store_not_ready', error: lastError || 'store not ready' }
        const a = args && typeof args === 'object' ? args : {}
        const rel = typeof a.path === 'string' ? a.path.trim().replace(/\\/g, '/').replace(/^\.\/+/, '') : ''
        if (!rel || rel.startsWith('/') || rel.split('/').includes('..') || rel.split('/').includes('.')) {
          return { ok: false, code: 'invalid_path', error: 'path must be a plain relative path inside the method node' }
        }
        const abs = path.join(cfg.sourceDir, ...rel.split('/'))
        if (!isInsidePath(cfg.sourceDir, abs)) return { ok: false, code: 'invalid_path', error: 'path escapes the method node' }
        const content = typeof a.content === 'string' ? a.content : ''
        if (Buffer.byteLength(content, 'utf8') > cfg.maxFileBytes) {
          return { ok: false, code: 'content_too_large', error: `content exceeds maxFileBytes (${cfg.maxFileBytes})` }
        }
        const claim = typeof a.claim === 'string' ? a.claim.trim().slice(0, 1000) : ''
        const evidence = typeof a.evidence === 'string' ? a.evidence.trim().slice(0, 4000) : ''
        const scope = typeof a.scope === 'string' ? a.scope.trim().slice(0, 1000) : ''
        const gaps = typeof a.gaps === 'string' ? a.gaps.trim().slice(0, 1000) : ''
        const trigger = typeof a.trigger === 'string' ? a.trigger.trim().slice(0, 1000) : ''
        const note = String(a.note ?? '').trim().slice(0, MAX_NOTE)
        let current = ''
        try {
          current = await fsp.readFile(abs, 'utf8')
        } catch (err) {
          if (!err || err.code !== 'ENOENT') throw err
        }
        const methodRel = '00_总纲.md'
        let currentMethod = ''
        try {
          currentMethod = await fsp.readFile(path.join(cfg.sourceDir, methodRel), 'utf8')
        } catch {
          currentMethod = ''
        }
        const newMethod = rel === methodRel ? content : currentMethod
        const addedText = diffAddedLines(current, content).join('\n')
        const det = deterministicEvaluation(newMethod, addedText)
        let review = null
        if (cfg.guardReviewer && deps.llm && typeof deps.llm.stream === 'function') {
          try {
            review = await reviewerVerdict(rel, addedText, claim, evidence)
          } catch (err) {
            review = { verdict: 'unavailable', summary: errorText(err), findings: [] }
          }
        }
        const verdict = !det.ok
          ? 'reject'
          : review && review.verdict === 'reject'
            ? 'reject'
            : review && review.verdict === 'request_changes'
              ? 'request_changes'
              : 'approve'
        const findings = [
          ...det.findings,
          ...(review && Array.isArray(review.findings) ? review.findings.map((f) => ({ ...f, check: f.check || 'gate_reviewer' })) : []),
        ]
        const changes = { added: current === '' ? [rel] : [], modified: current !== '' ? [rel] : [], removed: [] }
        const id = await savePendingProposal({
          createdAt: nowIso(),
          kind: 'propose',
          status: verdict === 'approve' ? 'approved' : 'pending',
          target: rel,
          changes,
          claim,
          scope,
          evidence,
          gaps,
          trigger,
          note,
          verdict,
          findings,
          evaluation: {
            method: review && review.verdict !== 'unavailable' ? 'deterministic + reviewer' : 'deterministic',
            reviewer: review ? review.verdict : null,
            reviewerSummary: review ? review.summary : null,
          },
          files: [{ path: rel, content }],
        })
        if (verdict !== 'approve') {
          return {
            ok: true,
            approved: false,
            proposal: id,
            verdict,
            findings,
            message: '提案未通过评估；方法节点保持原样，提案已留档，可用 node_one_evaluate 修改后重评',
          }
        }
        selfWrite = true
        try {
          await fsp.mkdir(path.dirname(abs), { recursive: true })
          await fsp.writeFile(abs, content, 'utf8')
          const gen = await createGeneration('approved', note || `proposal ${id} approved`)
          if (gen.ok === false) return gen
          return {
            ok: true,
            approved: true,
            proposal: id,
            unchanged: gen.created === false,
            generation: gen.generation,
            changes: gen.changes,
            previous: gen.previous,
          }
        } finally {
          selfWrite = false
        }
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'propose_failed', error: errorText(err) }
      }
    })
  }

  async function evaluate(args) {
    return serialize(async () => {
      try {
        if (!cfg.sourceDir) return { ok: false, code: 'not_configured', error: 'sourceDir is not configured' }
        if (!index) return { ok: false, code: 'store_not_ready', error: lastError || 'store not ready' }
        const a = args && typeof args === 'object' ? args : {}
        const id = typeof a.id === 'string' ? a.id.trim() : ''
        const dir = id ? path.join(pendingDir, id) : null
        let rec = null
        if (dir) {
          try {
            rec = JSON.parse(await fsp.readFile(path.join(dir, 'proposal.json'), 'utf8'))
          } catch {
            return { ok: false, code: 'proposal_not_found', error: `unknown proposal: ${id}` }
          }
          if (rec.status === 'approved') {
            return { ok: true, alreadyApproved: true, proposal: id, verdict: rec.verdict, findings: rec.findings || [] }
          }
        } else {
          rec = { id: null, target: null }
        }
        const changes = Array.isArray(rec.changes) ? rec.changes : null
        const inferred = changes
          ? (Array.isArray(changes.modified) && changes.modified[0]) || (Array.isArray(changes.added) && changes.added[0])
          : null
        const rel = rec.target || inferred || (typeof a.path === 'string' ? a.path.trim().replace(/\\/g, '/').replace(/^\.\/+/, '') : '')
        if (!rel) return { ok: false, code: 'invalid_path', error: 'proposal has no target path' }
        let content = typeof a.content === 'string' ? a.content : null
        if (content === null && dir) {
          try {
            content = await fsp.readFile(path.join(dir, 'files', ...rel.split('/')), 'utf8')
          } catch {
            content = ''
          }
        }
        content = content === null ? '' : content
        const abs = path.join(cfg.sourceDir, ...rel.split('/'))
        if (!isInsidePath(cfg.sourceDir, abs)) return { ok: false, code: 'invalid_path', error: 'path escapes the method node' }
        if (Buffer.byteLength(content, 'utf8') > cfg.maxFileBytes) {
          return { ok: false, code: 'content_too_large', error: 'content exceeds maxFileBytes' }
        }
        let current = ''
        try {
          current = await fsp.readFile(abs, 'utf8')
        } catch (err) {
          if (!err || err.code !== 'ENOENT') throw err
        }
        const methodRel = '00_总纲.md'
        let currentMethod = ''
        try {
          currentMethod = await fsp.readFile(path.join(cfg.sourceDir, methodRel), 'utf8')
        } catch {
          currentMethod = ''
        }
        const newMethod = rel === methodRel ? content : currentMethod
        const addedText = diffAddedLines(current, content).join('\n')
        const det = deterministicEvaluation(newMethod, addedText)
        let review = null
        if (cfg.guardReviewer && deps.llm && typeof deps.llm.stream === 'function') {
          try {
            review = await reviewerVerdict(rel, addedText, a.claim || rec.claim || '', a.evidence || rec.evidence || '')
          } catch (err) {
            review = { verdict: 'unavailable', summary: errorText(err), findings: [] }
          }
        }
        const verdict = !det.ok
          ? 'reject'
          : review && review.verdict === 'reject'
            ? 'reject'
            : review && review.verdict === 'request_changes'
              ? 'request_changes'
              : 'approve'
        const findings = [
          ...det.findings,
          ...(review && Array.isArray(review.findings) ? review.findings.map((f) => ({ ...f, check: f.check || 'gate_reviewer' })) : []),
        ]
        const claim = typeof a.claim === 'string' ? a.claim : rec.claim || ''
        const evidence = typeof a.evidence === 'string' ? a.evidence : rec.evidence || ''
        const scope = typeof a.scope === 'string' ? a.scope : rec.scope || ''
        const gaps = typeof a.gaps === 'string' ? a.gaps : rec.gaps || ''
        const trigger = typeof a.trigger === 'string' ? a.trigger : rec.trigger || ''
        if (id) {
          await savePendingProposal({
            ...rec,
            id,
            status: verdict === 'approve' ? 'approved' : 'pending',
            content,
            claim,
            evidence,
            scope,
            gaps,
            trigger,
            verdict,
            findings,
            evaluation: {
              method: review && review.verdict !== 'unavailable' ? 'deterministic + reviewer' : 'deterministic',
              reviewer: review ? review.verdict : null,
              reviewerSummary: review ? review.summary : null,
            },
            files: [{ path: rel, content }],
          })
        }
        if (verdict !== 'approve') {
          return {
            ok: true,
            approved: false,
            proposal: id,
            verdict,
            findings,
            message: '评估未通过；方法节点保持原样',
          }
        }
        selfWrite = true
        try {
          await fsp.mkdir(path.dirname(abs), { recursive: true })
          await fsp.writeFile(abs, content, 'utf8')
          const gen = await createGeneration('approved', `proposal ${id || 'inline'} approved`)
          if (gen.ok === false) return gen
          return {
            ok: true,
            approved: true,
            proposal: id,
            unchanged: gen.created === false,
            generation: gen.generation,
            changes: gen.changes,
            previous: gen.previous,
          }
        } finally {
          selfWrite = false
        }
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'evaluate_failed', error: errorText(err) }
      }
    })
  }

  async function statusInternal() {
    if (!index) {
      return { ok: false, code: 'store_not_ready', error: lastError || 'store not initialised' }
    }
    let exists = false
    let observedHash = null
    let fileCount = null
    let totalBytes = null
    let skipped = null
    if (cfg.sourceDir) {
      const scan = await scanSource()
      exists = scan.exists
      if (exists) {
        observedHash = hashOf(scan.files)
        fileCount = scan.files.length
        totalBytes = scan.files.reduce((a, f) => a + f.size, 0)
        skipped = scan.skipped.length
      }
    }
    const cm = index.current ? await readManifest(index.current) : null
    const currentHash = cm ? cm.treeHash : null
    const latest = index.generations.length ? index.generations[index.generations.length - 1] : null
    return {
      ok: true,
      version: VERSION,
      configured: Boolean(cfg.sourceDir),
      sourceDir: cfg.sourceDir || null,
      exists,
      current: index.current || null,
      generationCount: index.generations.length,
      lastSnapshotAt: latest ? latest.createdAt : null,
      lastSnapshotTrigger: latest ? latest.trigger : null,
      pending: exists ? observedHash !== currentHash : false,
      observedTreeHash: observedHash,
      currentTreeHash: currentHash,
      fileCount,
      totalBytes,
      skipped,
      auto: cfg.auto,
      pollMs: cfg.pollMs,
      debounceMs: cfg.debounceMs,
      storeDir: cfg.storeDir,
      guard: {
        enabled: cfg.guard,
        toolGuard: cfg.guardTools,
        quarantine: cfg.guardQuarantine,
        reviewer: cfg.guardReviewer,
        lastQuarantine,
        pendingCount: await pendingCountInternal(),
      },
      activate: cfg.activate,
      activateFollowup: cfg.activateFollowup,
      lastError,
      lastErrorAt,
    }
  }

  async function tick() {
    if (stopped || tickRunning || !index || !cfg.sourceDir) return
    tickRunning = true
    try {
      const scan = await scanSource()
      if (!scan.exists) {
        candidate = null
        return
      }
      const h = hashOf(scan.files)
      const cm = index.current ? await readManifest(index.current) : null
      const curHash = cm ? cm.treeHash : null
      if (h === curHash) {
        candidate = null
        return
      }
      const now = Date.now()
      if (!candidate || candidate.hash !== h) {
        candidate = { hash: h, since: now }
        return
      }
      if (now - candidate.since < cfg.debounceMs) return
      const result = await serialize(async () => {
        if (stopped) return { ok: true, created: false }
        if (cfg.guard && cfg.guardQuarantine && index && index.current && !selfWrite) {
          return quarantineForeign()
        }
        return createGeneration('auto', '')
      })
      if (result && (result.created || result.unchanged)) candidate = null
      if (result && result.ok === false) recordError(new Error(result.error || result.code || 'snapshot_failed'))
    } catch (err) {
      recordError(err)
    } finally {
      tickRunning = false
    }
  }

  async function start() {
    if (started) return
    started = true
    try {
      await loadIndex()
      if (cfg.sourceDir) {
        await serialize(async () => {
          if (stopped) return
          const scan = await scanSource()
          if (!scan.exists) return
          const cm = index.current ? await readManifest(index.current) : null
          if (!cm) {
            await createGeneration('baseline', 'initial baseline snapshot')
          } else if (cfg.auto && cm.treeHash !== hashOf(scan.files)) {
            await createGeneration('auto', 'snapshot on plugin start')
          }
        })
      }
    } catch (err) {
      recordError(err)
    }
    if (cfg.auto && cfg.sourceDir && !stopped) {
      timer = setInterval(() => {
        tick().catch(() => {})
      }, cfg.pollMs)
      if (typeof timer.unref === 'function') timer.unref()
    }
  }

  function dispose() {
    stopped = true
    candidate = null
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  async function status() {
    return serialize(async () => {
      try {
        return await statusInternal()
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'status_failed', error: errorText(err) }
      }
    })
  }

  async function iterate(args) {
    return serialize(async () => {
      try {
        if (cfg.guard && cfg.sourceDir && index && index.current && !selfWrite) {
          const scan = await scanSource()
          const cm = await readManifest(index.current)
          if (scan.exists && cm && hashOf(scan.files) !== cm.treeHash) {
            return { ok: false, code: 'needs_evaluation', error: 'guard enabled: 未评估的改动不能直接迭代；请用 node_one_propose 提交评估' }
          }
        }
        return await createGeneration('manual', args && args.note)
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'snapshot_failed', error: errorText(err) }
      }
    })
  }

  async function history(args) {
    return serialize(async () => {
      try {
        if (!index) return { ok: false, code: 'store_not_ready', error: lastError || 'store not ready' }
        const a = args && typeof args === 'object' ? args : {}
        if (typeof a.generation === 'string' && a.generation.trim()) {
          const m = await readManifest(a.generation.trim())
          if (!m) return { ok: false, code: 'generation_not_found', error: `unknown generation: ${a.generation}` }
          return { ok: true, current: index.current, total: index.generations.length, generation: m }
        }
        const limit = clampInt(a.limit, 10, 1, 100)
        return {
          ok: true,
          current: index.current,
          total: index.generations.length,
          generations: index.generations.slice(-limit).reverse(),
        }
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'history_failed', error: errorText(err) }
      }
    })
  }

  async function restore(args) {
    return serialize(async () => {
      try {
        if (!index) return { ok: false, code: 'store_not_ready', error: lastError || 'store not ready' }
        const a = args && typeof args === 'object' ? args : {}
        const generation = typeof a.generation === 'string' ? a.generation.trim() : ''
        if (!generation) return { ok: false, code: 'invalid_args', error: 'generation is required' }
        const m = await readManifest(generation)
        if (!m) return { ok: false, code: 'generation_not_found', error: `unknown generation: ${generation}` }
        let dest
        if (typeof a.targetDir === 'string' && a.targetDir.trim()) dest = path.resolve(a.targetDir.trim())
        else {
          const stamp = nowIso().replace(/[:.]/g, '-')
          dest = path.join(restoresDir, `${generation}-${stamp}`)
        }
        if (cfg.sourceDir) {
          const rel = path.relative(path.resolve(cfg.sourceDir), dest)
          if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
            return { ok: false, code: 'target_inside_source', error: 'refuse to restore into the live source directory' }
          }
        }
        try {
          const st = await fsp.stat(dest)
          if (!st.isDirectory()) return { ok: false, code: 'target_not_directory', error: 'targetDir exists and is not a directory' }
          const ents = await fsp.readdir(dest)
          if (ents.length > 0) return { ok: false, code: 'target_not_empty', error: 'targetDir exists and is not empty' }
        } catch (err) {
          if (!err || err.code !== 'ENOENT') throw err
        }
        const snapDir = path.join(genDir, generation)
        for (const f of m.files) {
          const src = path.join(snapDir, ...f.path.split('/'))
          let st
          try {
            st = await fsp.stat(src)
          } catch {
            return { ok: false, code: 'snapshot_incomplete', error: `snapshot missing file: ${f.path}` }
          }
          if (!st.isFile() || st.size !== f.size) return { ok: false, code: 'snapshot_incomplete', error: `snapshot file changed: ${f.path}` }
          if ((await sha256File(src)) !== f.sha256) return { ok: false, code: 'snapshot_integrity_failed', error: `snapshot hash mismatch: ${f.path}` }
        }
        await fsp.mkdir(dest, { recursive: true })
        let written = 0
        try {
          for (const f of m.files) {
            const src = path.join(snapDir, ...f.path.split('/'))
            const dst = path.join(dest, ...f.path.split('/'))
            await fsp.mkdir(path.dirname(dst), { recursive: true })
            await fsp.copyFile(src, dst)
            if ((await sha256File(dst)) !== f.sha256) throw new Error(`restore_verify_failed: ${f.path}`)
            written += 1
          }
        } catch (err) {
          await fsp.rm(dest, { recursive: true, force: true }).catch(() => {})
          throw err
        }
        await journal({ event: 'restore', generation, to: dest, files: written })
        return {
          ok: true,
          generation,
          targetDir: dest,
          fileCount: written,
          treeHash: m.treeHash,
          verified: true,
        }
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'restore_failed', error: errorText(err) }
      }
    })
  }

  return {
    start,
    dispose,
    status,
    iterate,
    history,
    restore,
    propose,
    evaluate,
    checkpoint: (args) => dev.checkpoint(args),
    checkpointHistory: (args) => dev.history(args),
    checkpointRestore: (args) => dev.restore(args),
    review: (args, signal) => dev.review(args, signal),
    console: (args) => dev.console(args),
    guide: (args) => dev.guide(args),
  }
}

// ---------------------------------------------------------------------------
// Model-facing formatting
// ---------------------------------------------------------------------------

function renderStatus(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One status unavailable: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  const lines = [
    `Node One · ${v.version || ''}`.trim(),
    `source: ${v.sourceDir || '(not configured)'} — ${v.configured ? (v.exists ? 'present' : 'missing') : 'not configured'}`,
    `current: ${v.current || '(none)'} · generations: ${v.generationCount} · files: ${v.fileCount ?? '-'} · bytes: ${v.totalBytes ?? '-'}`,
    `auto: ${v.auto ? 'on' : 'off'} · poll ${v.pollMs}ms · debounce ${v.debounceMs}ms · pending change: ${v.pending ? 'yes' : 'no'}`,
    `store: ${v.storeDir}`,
    `last snapshot: ${v.lastSnapshotAt || '-'} (${v.lastSnapshotTrigger || '-'})`,
  ]
  if (v.lastError) lines.push(`last error: ${v.lastErrorAt || ''} ${v.lastError}`)
  if (v.pending) lines.push('There are unbacked changes; auto iteration will snapshot them after they settle, or call node_one_iterate now.')
  return [{ type: 'text', text: lines.join('\n') }]
}

function renderIterate(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One iterate failed: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  if (v.created) {
    const c = v.changes || { added: [], modified: [], removed: [] }
    return [
      {
        type: 'text',
        text: `Created ${v.generation.id} (${v.generation.trigger}) — ${v.generation.fileCount} files, ${v.generation.totalBytes} bytes; changes: +${c.added.length} ~${c.modified.length} -${c.removed.length}. Parent: ${v.previous || 'none'}. All older generations are kept.`,
      },
    ]
  }
  if (v.changedDuringSnapshot) {
    return [{ type: 'text', text: `Source was changing while snapshotting; no new generation was published. Current: ${v.generation || 'none'}. Retry shortly.` }]
  }
  return [{ type: 'text', text: `No content change since ${v.generation || 'the current state'}; no new generation created.` }]
}

function renderHistory(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One history failed: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  if (v.generation) {
    const m = v.generation
    const lines = [
      `${m.id} · ${m.createdAt} · ${m.trigger} · ${m.fileCount} files · ${m.totalBytes} bytes`,
      `treeHash: ${m.treeHash}`,
      `note: ${m.note || '-'}`,
      `changes: +${m.changes.added.length} ~${m.changes.modified.length} -${m.changes.removed.length}`,
    ]
    if (m.changes.added.length) lines.push(`added: ${m.changes.added.join(', ')}`)
    if (m.changes.modified.length) lines.push(`modified: ${m.changes.modified.join(', ')}`)
    if (m.changes.removed.length) lines.push(`removed: ${m.changes.removed.join(', ')}`)
    if (m.skipped && m.skipped.length) lines.push(`skipped: ${m.skipped.map((s) => `${s.path}(${s.reason})`).join(', ')}`)
    return [{ type: 'text', text: lines.join('\n') }]
  }
  const gs = v.generations || []
  const lines = [`Node One history · current ${v.current || '(none)'} · total ${v.total}`]
  for (const g of gs) {
    const c = g.changes || { added: 0, modified: 0, removed: 0 }
    lines.push(`${g.id} | ${g.createdAt} | ${g.trigger} | ${g.fileCount} files | +${c.added} ~${c.modified} -${c.removed}${g.note ? ` | ${g.note}` : ''}`)
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

function renderRestore(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One restore failed: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  return [
    {
      type: 'text',
      text: `Restored ${v.generation} into ${v.targetDir} — ${v.fileCount} files, every file hash verified; the live source was not modified.`,
    },
  ]
}

// ---------------------------------------------------------------------------
// Tool + skill registration
// ---------------------------------------------------------------------------

function renderPropose(v) {
  const lines = []
  if (v.ok === false) {
    lines.push(`失败：${v.error || v.code || 'unknown'}`)
  } else if (v.approved === true) {
    lines.push(`评估通过 · 已由节点一代自我迭代${v.generation ? ` → ${v.generation.id}` : ''}${v.unchanged ? '（内容未变，未新建代）' : ''}`)
  } else {
    lines.push(`评估${v.verdict ? `（${v.verdict}）` : ''}未通过 · 方法节点未改动${v.proposal ? ` · 提案 ${v.proposal}` : ''}`)
  }
  if (v.verdict) lines.push(`裁决：${v.verdict}`)
  if (v.proposal) lines.push(`提案：${v.proposal}`)
  if (Array.isArray(v.findings) && v.findings.length) {
    lines.push('发现：')
    for (const f of v.findings) {
      lines.push(`- [${f.severity || '?'}] (${f.check || '?'}) ${f.issue || ''}${f.suggestion ? ` — 建议：${f.suggestion}` : ''}`)
    }
  }
  if (v.message) lines.push(v.message)
  return [{ type: 'text', text: lines.join('\n') }]
}

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  properties: {
    ok: { type: 'boolean' },
    created: { type: 'boolean' },
    error: { type: 'string' },
    code: { type: 'string' },
  },
  required: ['ok'],
}

const NO_PARAMS = { type: 'object', properties: {}, additionalProperties: false }

function registerTools(ctx, runtime) {
  ctx.tools.register({
    name: 'node_one_status',
    description:
      'Read-only status of the Node One method node auto-versioning: source directory, current generation, generation count, pending changes, poll settings, store path, last error.',
    parameters: NO_PARAMS,
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderStatus(value) },
    isConcurrencySafe: () => true,
    execute: () => runtime.status(),
  })

  ctx.tools.register({
    name: 'node_one_iterate',
    description:
      'Snapshot the Node One node now if its content changed since the current generation. Creates the next immutable generation, keeps every older generation as a backup, never edits the source directory. Returns created=false when nothing changed.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        note: {
          type: 'string',
          maxLength: MAX_NOTE,
          description: 'Optional short note to attach to the new generation (max 500 chars).',
        },
      },
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderIterate(value) },
    isConcurrencySafe: () => false,
    execute: (args) => runtime.iterate(args),
  })

  ctx.tools.register({
    name: 'node_one_history',
    description:
      'List Node One generation backups newest-first (id, time, trigger, note, file count, bytes, change counts). Pass generation to get its full file list, change paths and details.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'number', description: 'How many newest generations to list (1–100). Default 10.' },
        generation: { type: 'string', description: 'Optional generation id to inspect in detail, e.g. gen-0001.' },
      },
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderHistory(value) },
    isConcurrencySafe: () => true,
    execute: (args) => runtime.history(args),
  })

  ctx.tools.register({
    name: 'node_one_restore',
    description:
      'Restore a backed-up Node One generation into a new or empty directory. Verifies every snapshot and restored file hash. Never writes into the live source directory (that target is rejected). Omit targetDir to use <storeDir>/restores/<generation>-<timestamp>.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        generation: { type: 'string', description: 'Generation id to restore, e.g. gen-0001.' },
        targetDir: { type: 'string', description: 'Optional absolute path of a new or empty directory to restore into.' },
      },
      required: ['generation'],
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderRestore(value) },
    isConcurrencySafe: () => false,
    execute: (args) => runtime.restore(args),
  })

  ctx.tools.register({
    name: 'node_one_checkpoint',
    description:
      'Create or reuse an immutable development checkpoint of an absolute code directory. Explicit and on-demand: it never polls or modifies the directory. By default skips VCS metadata, dependencies, build/cache outputs and common local-secret filenames. Returns the changed paths since the previous checkpoint. Optionally run one verification command with your shell permissions after checkpointing; its real exit code, duration and bounded output tails are persisted as evidence tied to the checkpoint tree hash (a failed command still keeps the checkpoint and its evidence).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        dir: { type: 'string', description: 'Absolute path of the code directory to checkpoint.' },
        note: {
          type: 'string',
          maxLength: MAX_NOTE,
          description: 'Optional short label, e.g. "before fixing parser" or "after: tests pass" (max 500 chars).',
        },
        verify: {
          type: 'string',
          description: 'Optional shell command run in dir after checkpointing, e.g. a focused test or build command. Output tails are capped; it may have side effects.',
        },
        verifyTimeoutMs: {
          type: 'number',
          minimum: 100,
          maximum: DEV_DEFAULTS.MAX_VERIFY_TIMEOUT_MS,
          description: 'Optional verification timeout in ms (100–300000, default 120000). The process tree is terminated on timeout.',
        },
      },
      required: ['dir'],
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderCheckpoint(value) },
    timeoutMs: DEV_DEFAULTS.MAX_VERIFY_TIMEOUT_MS + 30000,
    isConcurrencySafe: () => false,
    execute: (args) => runtime.checkpoint(args),
  })

  ctx.tools.register({
    name: 'node_one_checkpoint_history',
    description:
      'Inspect development checkpoints. Omit dir to list tracked code directories. With dir, list its checkpoints newest-first; with dir + checkpoint, get that checkpoint\'s note, changed paths, skipped entries and latest verification evidence.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        dir: { type: 'string', description: 'Absolute path of a previously checkpointed code directory. Omit to list all checkpoint lineages.' },
        checkpoint: { type: 'string', description: 'Optional checkpoint id for detail, e.g. cp-0002. Requires dir.' },
        limit: { type: 'number', description: 'How many newest checkpoints to list (1–100). Default 10.' },
      },
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderCheckpointHistory(value) },
    isConcurrencySafe: () => true,
    execute: (args) => runtime.checkpointHistory(args),
  })

  ctx.tools.register({
    name: 'node_one_checkpoint_restore',
    description:
      'Restore a development checkpoint into a new or empty directory. Verifies every snapshot and restored file with SHA-256; never writes into the live code directory. Omit targetDir to use <storeDir>/dev/<lineage>/restores/<checkpoint>-<timestamp>.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        dir: { type: 'string', description: 'Absolute path of the checkpointed code directory.' },
        checkpoint: { type: 'string', description: 'Checkpoint id to restore, e.g. cp-0002.' },
        targetDir: { type: 'string', description: 'Optional absolute path of a new or empty directory to restore into.' },
      },
      required: ['dir', 'checkpoint'],
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderCheckpointRestore(value) },
    isConcurrencySafe: () => false,
    execute: (args) => runtime.checkpointRestore(args),
  })

  ctx.tools.register({
    name: 'node_one_review',
    description:
      'Request an independent review of a development checkpoint by a separate reviewer model (default: a different model from the agent). If no checkpoint id is given, the current directory state is checkpointed first so the review is bound to an immutable tree hash. The reviewer receives a bounded diff/evidence context and returns a structured verdict (approve / request_changes / needs_info), severity, confidence, findings and risks, persisted in the lineage evidence ledger. A failed or disabled reviewer never modifies the code.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        dir: { type: 'string', description: 'Absolute path of the code directory to review.' },
        checkpoint: { type: 'string', description: 'Optional checkpoint id to review (e.g. cp-0002). Omit to review the current state, checkpointed first.' },
        focus: { type: 'string', description: 'Optional review focus, e.g. "verify this fixes the reported crash without regressions".' },
        reviewProvider: { type: 'string', description: 'Optional provider override for the reviewer model.' },
        reviewModel: { type: 'string', description: 'Optional model override for the reviewer model.' },
      },
      required: ['dir'],
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderReview(value) },
    timeoutMs: 180000,
    isConcurrencySafe: () => false,
    execute: (args, exec) => runtime.review(args, exec && exec.signal),
  })

  ctx.tools.register({
    name: 'node_one_console',
    description:
      'Development console dashboard for Node One: list every tracked code directory with its current checkpoint, checkpoint count, review count and the latest independent review verdict, severity, model and one-line summary.',
    parameters: NO_PARAMS,
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderConsole(value) },
    timeoutMs: 15000,
    isConcurrencySafe: () => true,
    execute: () => runtime.console(),
  })

  ctx.tools.register({
    name: 'node_one_guide',
    description:
      'Beginner guide for Node One development workflow, in plain language. Omit topic (or pass "start") for the full four-step loop; pass topic "checkpoint" | "verify" | "review" | "restore" | "glossary" for a specific topic. Pass dir to also show that directory\'s current checkpoint, latest verification and latest independent-review verdict, plus a suggested next step.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        dir: { type: 'string', description: 'Optional absolute path of a code directory to summarize current status for.' },
        topic: { type: 'string', description: 'Optional guide topic: start | checkpoint | verify | review | restore | glossary. Default start.' },
      },
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderGuide(value) },
    timeoutMs: 15000,
    isConcurrencySafe: () => true,
    execute: (args) => runtime.guide(args),
  })

  ctx.tools.register({
    name: 'node_one_propose',
    description:
      'Submit a method-node change proposal to the Node One write gate. The content is evaluated first (mandatory deterministic guardrail checks — required invariants present, no instance pollution, no dangerous-method phrases — plus an independent reviewer model when available), and only an approved proposal is written into the method node and iterated into the next immutable generation (Node One self-iteration). Rejected proposals are kept under the pending store and the live method node stays untouched. This is the only supported write path while guard is enabled.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        path: { type: 'string', description: 'Target file path relative to the method node, e.g. 00_总纲.md. Plain relative path only, no .. or . segments.' },
        content: { type: 'string', description: 'Complete new UTF-8 content of that file.' },
        note: { type: 'string', maxLength: MAX_NOTE, description: 'Optional proposal note recorded on the new generation (max 500 chars).' },
        claim: { type: 'string', description: 'Five-part claim: one falsifiable sentence describing what this change claims.' },
        scope: { type: 'string', description: 'Five-part scope: which files/readers/environments are affected.' },
        evidence: { type: 'string', description: 'Five-part evidence: why it holds (commands, sources, re-run results).' },
        gaps: { type: 'string', description: 'Five-part gaps: what is untested or unknown.' },
        trigger: { type: 'string', description: 'Five-part trigger: when to re-open or re-review.' },
      },
      required: ['path', 'content', 'claim', 'evidence'],
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderPropose(value) },
    timeoutMs: 180000,
    isConcurrencySafe: () => false,
    execute: (args) => runtime.propose(args),
  })

  ctx.tools.register({
    name: 'node_one_evaluate',
    description:
      'Re-evaluate a pending proposal (a quarantined external write or a rejected proposal) by id, optionally with replaced content or claim/evidence. An approved proposal is written into the method node and iterated into the next generation (Node One self-iteration); otherwise the live method node stays untouched.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'string', description: 'Pending proposal id, e.g. p-0001. Omit together with path/content for an inline evaluation.' },
        path: { type: 'string', description: 'Target file path (only used for inline evaluation without id).' },
        content: { type: 'string', description: 'Optional replacement content for the proposal.' },
        claim: { type: 'string', description: 'Optional replacement claim.' },
        evidence: { type: 'string', description: 'Optional replacement evidence.' },
      },
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, value) => renderPropose(value) },
    timeoutMs: 180000,
    isConcurrencySafe: () => false,
    execute: (args) => runtime.evaluate(args),
  })
}

function registerSkill(ctx, cfg) {
  if (!cfg.registerSkill) return
  const appendix = [
    '',
    '',
    '---',
    '',
    '## 随插件内置的节点一代工具',
    '',
    '### 方法节点：自动代际备份',
    '',
    '插件 `dsh-node-one` 会把节点目录的每次内容变化自动存成下一代不可变快照（旧代全部保留），也可以显式调用：',
    '',
    '- `node_one_status`：只读查看当前代、总代数、是否有未备份的变化、存储位置、上次错误。',
    '- `node_one_iterate`：此刻把已变化的内容存成新一代（可带一条 note）；没有变化时返回 created=false。',
    '- `node_one_history`：按代列出备份；传 generation 可看该代文件清单与增删改路径。',
    '- `node_one_restore`：把某一代恢复到新的/空的目标目录（逐文件校验；拒绝写入活源目录）。',
    '',
    '自动迭代的边界：插件只负责“内容变化 → 自动生成下一代并保留旧版备份”，不会改写节点内容，也不会删除任何旧代。',
    '',
    '### 写入门禁与自动激活（1.5.0）',
    '',
    '- 自动激活：插件生效即注册 agent/created 钩子——每次会话代理创建时自动注入「节点一代已激活」提示；新会话（startup）还会自动发起一次 followup，让本轮从 node_one_status 与检查点开始，不必等用户想起。',
    '- 写入门禁：guard 开启时，任何工具对方法节点目录（sourceDir）的直接写入都会被拒绝；轮询发现未经评估的外部改动时，自动隔离为 pending 提案并把方法节点恢复到上一代。',
    '- 唯一写入通道：`node_one_propose({ path, content, note?, claim?, scope?, evidence?, gaps?, trigger? })`——内容先经确定性护栏检查（必须保留的护栏仍在 / 无实例污染 / 无危险方法表述）+ 可选独立 reviewer 评审，评估通过才写入并生成下一代（自我迭代）；未通过则留档为提案，方法节点保持原样。',
    '- `node_one_evaluate({ id?, content?, claim?, evidence? })`：对 pending 提案（含被隔离的外部写入）重新评估；通过则写入并迭代。',
    '- 配置：`guard` / `guardTools` / `guardQuarantine` / `guardReviewer`（默认全开；关闭即回到 1.4 的自动接受行为）；`activate` / `activateFollowup`（startup | always | never）。',
    '',
    '### 开发检查点：把真实、迭代、回滚落到代码任务',
    '',
    '代码目录不自动轮询，只在显式调用时保存不可变检查点。它补充证据与退路，不替代 Git。',
    '',
    '- `node_one_checkpoint({ dir, note?, verify?, verifyTimeoutMs? })`：为绝对路径代码目录建立或复用检查点，列出相对上一检查点的 added/modified/removed。可同时运行一条真实验证命令；退出码、耗时、输出尾部与检查点的 treeHash 一起记入证据台账。失败结果照记，不隐藏。默认跳过 `.git`、`node_modules`、`dist`、`build`、`out`、`coverage`、`.env` 等依赖、构建、缓存和常见密钥文件名。',
    '- `node_one_checkpoint_history({ dir?, checkpoint?, limit? })`：省略 dir 列出被跟踪的代码目录；传 dir 看检查点史；传 dir + checkpoint 看改动和最新验证证据。',
    '- `node_one_checkpoint_restore({ dir, checkpoint, targetDir? })`：逐文件 SHA-256 校验后恢复到新的或空目录，拒绝写入活代码目录。',
    '',
    '开发时按这个最小闭环用：',
    '1. 改前：`node_one_checkpoint({ dir, note: "before: <要修的问题>" })`；',
    '2. 做最小修改，改后：`node_one_checkpoint({ dir, note: "after: <改动假设>", verify: "<最小复现或测试命令>" })`；',
    '3. 失败时读 verify 的退出码与输出尾部，保留失败检查点；修后用同一条 verify 再存一次，形成“修前失败 → 修后通过”的两个证据点；',
    '4. 需要退路时 restore 到新的或空目录，再用文件工具只取所需文件；检查点不会自动回写。',
    '',
    '开发检查点的边界：它只证明工作区内容一致和命令实际退出码，不证明测试充分、不替代独立复验；快照与证据为明文存储，敏感目录应补充 `devIgnore` 或不使用；旧检查点不自动删除；不自动运行任何命令，只有传 verify 才运行。',
    '',
    '### 独立多模型外部验证 + 开发控制台（1.3.0）',
    '',
    '检查点 + verify 仍然不是“独立验证”：模型可能自己写测试、自己跑、自己签。要降低这种同模型自评偏差，用另一个模型做对抗式评审：',
    '',
    '- `node_one_review({ dir, checkpoint?, focus?, reviewProvider?, reviewModel? })`：把一个检查点（或当前状态，先建检查点）的限长 diff + 最新验证证据，交给**独立的 reviewer 模型**评审，返回结构化结论 `approve / request_changes / needs_info`、严重度、置信度、findings 与 risks，并写入证据台账。默认 reviewer 与主智能体不同（`reviewer.provider/model` 可配）。',
    '- `node_one_console()`：读取所有被跟踪代码目录的当前检查点、检查点数、评审数、最新评审结论/严重度/模型，作为“开发控制台”的文本仪表盘。',
    '- 评审历史随检查点详情返回（`node_one_checkpoint_history({ dir, checkpoint })` 的 `review`/`reviewCount`）。',
    '',
    '独立评审的边界：它仍是模型评审，不是真人/外部审计；它不能替代真实用户、真实环境或独立代码审查。只有当 reviewer 模型确实与主智能体不同、且输入上下文未被截断失真时，才有“独立”意义；若 `reviewProvider/reviewModel` 与主智能体相同，结果会带 `independenceWarning`。评审失败（模型不可用、JSON 解析失败）不会改写代码，会如实返回并留档。',
  ].join('\n')
  ctx.skills.register({
    name: 'node-one',
    description:
      '节点一代（Node One）角色方法：自主、真实、迭代、先加后减法、无限；六顶帽子、一圈七拍、五段式声明、现实债、交班三增量，加上开发用检查点、真实验证证据台账、独立多模型评审和开发控制台。',
    whenToUse:
      '当任务需要多角色协作、真实证据、多轮迭代或版本化备份时；做代码开发需要改前/改后检查点、真实验证证据或独立模型评审时；当用户提到节点一代、角色方法、先加后减法、独立评审或角色卡时加载。',
    content: `${NODE_METHOD}${appendix}`,
    source: 'bundled',
    invocation: { modelInvocable: true, userInvocable: true },
    provider: 'node-one',
  })
}

function registerMentorSkill(ctx, cfg) {
  if (!cfg.registerSkill) return
  const content = [
    '# 节点一代 · 新手导师（agent-engineer-mentor）',
    '',
    '你的角色：一个耐心、用大白话的“开发导师”。用户可能是零基础的小白。目标不是炫技，而是带他安全地完成一个任务，并让他看懂每一步。',
    '',
    '原则：',
    '1. 先复述目标：用一句话确认“你要做的是 X，对吗？”，跑偏前先对齐。',
    '2. 分小步，不跳步：每步只做一件事，做完用大白话解释结果。',
    '3. 不堆术语：非要用术语时，紧跟一句“意思是……”。',
    '4. 先存档再动手：动手改代码前调用 node_one_checkpoint({ dir, note: "before: ..." })。',
    '5. 最小改动 + 真实验证：只做最小改动；用一条真实命令验证（node_one_checkpoint 的 verify），失败照实说，不假装通过。',
    '6. 独立评审：关键改动后调用 node_one_review 请另一个模型评审；把 findings 用大白话转述给用户，并给出“要不要改、怎么改”的建议。',
    '7. 要回退先说清楚：需要回退时用 node_one_checkpoint_restore 恢复到新目录，告诉用户“你的原代码没被改”。',
    '8. 让用户做主：涉及不可逆、花钱、外部账号、生产环境的事，先问再动。',
    '',
    '引导工具：',
    '- 用户想了解流程/术语时，调用 node_one_guide({ topic }) 输出大白话说明。',
    '- 用户想知道当前状态/下一步时，调用 node_one_guide({ dir }) 看当前检查点、最近验证与独立评审，并给“下一步”建议。',
    '- 想看被跟踪目录的仪表盘，调用 node_one_console()。',
    '',
    '配合节点一代方法（node-one）与工具：node_one_checkpoint / node_one_checkpoint_history / node_one_checkpoint_restore / node_one_review / node_one_console / node_one_guide。',
  ].join('\n')
  ctx.skills.register({
    name: 'agent-engineer-mentor',
    description:
      '节点一代新手导师：用大白话引导零基础用户，由 AI 带着走“描述目标→检查点→验证→独立评审→恢复”闭环，配合 node_one_guide 输出通俗讲解与当前状态/下一步。',
    whenToUse:
      '当用户表示自己是新手/不懂开发、需要被一步步引导完成一个开发、脚本或自动化任务时；当用户说“我不懂”“教我做”“帮我做一个 X”且需要安全引导时加载。',
    content,
    source: 'bundled',
    invocation: { modelInvocable: true, userInvocable: true },
    provider: 'node-one',
  })
}

/**
 * @param {any} ctx
 * @param {Record<string, unknown>} [config]
 */
export async function apply(ctx, config) {
  const cfg = normalizeConfig(config)
  const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined
  const agentDefaultModel = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined
  const runtime = createRuntime(cfg, { llm, agentDefaultModel })
  registerTools(ctx, runtime)
  registerSkill(ctx, cfg)
  registerMentorSkill(ctx, cfg)

  // 1.5.0 写入门禁：任何工具对方法节点目录的直接写入都被拒绝；
  // 唯一写入通道是 node_one_propose / node_one_evaluate（评估 → 自我迭代）。
  if (cfg.guard && cfg.guardTools && cfg.sourceDir && typeof ctx.tools.guard === 'function') {
    const src = cfg.sourceDir
    const variants = [
      src,
      src.replace(/\//g, '\\'),
      src.replace(/\\/g, '/'),
      src.replace(/\\/g, '\\\\'),
      src.replace(/\//g, '\\').replace(/\\/g, '\\\\'),
    ]
    const deny = 'node-one 写入门禁：对方法节点目录的写入必须通过 node_one_propose 评估，由节点一代自我迭代（防写入危险方法）。'
    ctx.tools.guard((exec) => {
      try {
        const name = String((exec && exec.name) || '')
        if (!name || name.startsWith('node_one_')) return undefined
        let argsText = ''
        try {
          argsText = JSON.stringify(exec && exec.arguments !== undefined ? exec.arguments : '')
        } catch {
          argsText = String((exec && exec.arguments) || '')
        }
        const argsLower = argsText.toLowerCase()
        const mentions = variants.some((v) => argsLower.includes(v.toLowerCase()))
        if (!mentions) return undefined
        const writer = /^(write|edit|apply_patch|str_replace_editor|move|delete|copy|rename)/i.test(name)
        const shell = /^(bash|pwsh|terminal_send|terminal_open|run_code|cua_run_code)/i.test(name)
        const reader = /^(read|glob|grep|list|search)/i.test(name)
        if (writer || shell || !reader) return deny
        return undefined
      } catch {
        return undefined
      }
    })
  }

  // 1.5.0 自动激活：打开插件就开始调用——每次代理创建注入激活提示；
  // 新会话（startup）额外 followup 唤醒，让本轮第一步就调用节点一代。
  if (cfg.activate && typeof ctx.on === 'function') {
    ctx.on('agent/created', ({ agent, source }) => {
      try {
        if (!agent) return
        const injectText = [
          '节点一代已激活。本轮工作请按方法执行：',
          '1) 先调用 node_one_status 了解方法节点与检查点状态；',
          '2) 改代码前建检查点 node_one_checkpoint（before），改后用同一条真实命令验证（after）；关键改动请 node_one_review 独立评审；',
          '3) 对方法节点（节点一代文档）的任何修改必须通过 node_one_propose 评估——禁止用文件工具直写。',
        ].join('\n')
        if (typeof agent.inject === 'function') {
          agent.inject({ content: [{ type: 'text', text: injectText }], source: { kind: 'node-one' } })
        }
        const followupOnStartup = cfg.activateFollowup !== 'never' && (cfg.activateFollowup === 'always' || source === 'startup')
        if (followupOnStartup && typeof agent.followup === 'function') {
          agent.followup({
            content: [{ type: 'text', text: '节点一代已激活。请先调用 node_one_status 查看方法节点与检查点状态，并按节点一代方法安排本轮工作（改前检查点、改后同一条复现、非作者复验）。' }],
            source: { kind: 'node-one' },
          })
        }
      } catch {
        /* never break agent creation */
      }
    })
  }

  ctx.effect(() => () => {
    runtime.dispose()
  })
  await runtime.start()
}
