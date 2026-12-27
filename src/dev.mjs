/**
 * dsh-node-one development checkpoints.
 *
 * Explicit, on-demand snapshots of a code directory. Unlike the guarded method
 * node, code directories are never polled. A checkpoint can optionally run one
 * verification command and record the real exit code, duration and bounded
 * output tails as evidence tied to the snapshot's tree hash.
 */

import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import path from 'node:path'

const LINEAGE_SCHEMA = 'node-one-dev-lineage@1'
const CHECKPOINT_SCHEMA = 'node-one-dev-checkpoint@1'
const MAX_NOTE = 500
const DEFAULT_VERIFY_TIMEOUT_MS = 120000
const MAX_VERIFY_TIMEOUT_MS = 300000
const TAIL_BYTES = 8192
const TAIL_CHARS = 2000
const PREVIEW_CHARS = 1200
const REVIEW_FILE_CAP = 20000
const REVIEW_RAW_CAP = 4000
const REVIEW_VERDICTS = new Set(['approve', 'request_changes', 'needs_info'])
const REVIEW_SEVERITIES = new Set(['info', 'low', 'medium', 'high', 'critical'])

// Deliberately conservative: dependencies, build output, VCS metadata, caches,
// and common local-secret filenames never enter a code checkpoint by default.
// Add project-specific names through config.devIgnore. The snapshot store itself
// is excluded structurally (see scanDevelopmentSource).
export const DEFAULT_DEV_IGNORE = [
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.parcel-cache',
  '.pytest_cache',
  '.mypy_cache',
  '__pycache__',
  '.venv',
  'venv',
  '.DS_Store',
  'Thumbs.db',
  '.env',
  '.env.local',
  '.env.development',
  '.env.production',
  '.env.test',
  'id_rsa',
  'id_ed25519',
  '.npmrc',
  '.pypirc',
  '.netrc',
]

function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.floor(n)))
}

function nowIso() {
  return new Date().toISOString()
}

function errorText(err) {
  if (err && typeof err === 'object') return String(err.message || err.code || err)
  return String(err)
}

function codedError(code, message) {
  const err = new Error(message)
  err.code = code
  return err
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

async function sha256File(file) {
  return sha256(await fsp.readFile(file))
}

function comparablePath(value) {
  const resolved = path.resolve(value)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function samePath(a, b) {
  return comparablePath(a) === comparablePath(b)
}

function isInside(parent, child) {
  const rel = path.relative(comparablePath(parent), comparablePath(child))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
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

function appendTail(previous, chunk) {
  const combined = Buffer.concat([previous.buffer, chunk])
  if (combined.length > TAIL_BYTES) {
    return { buffer: combined.subarray(combined.length - TAIL_BYTES), truncated: true }
  }
  return { buffer: combined, truncated: previous.truncated }
}

function tailView(tail) {
  let text = tail.buffer.toString('utf8')
  let truncated = tail.truncated
  if (text.length > TAIL_CHARS) {
    text = text.slice(-TAIL_CHARS)
    truncated = true
  }
  return { text, truncated }
}

function killProcessTree(child) {
  if (!child || !child.pid) return
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      })
      killer.on('error', () => {
        try {
          child.kill()
        } catch {
          /* already gone */
        }
      })
      if (typeof killer.unref === 'function') killer.unref()
    } catch {
      try {
        child.kill()
      } catch {
        /* already gone */
      }
    }
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
    }
  }
}

function runVerification(cwd, command, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now()
    let stdout = { buffer: Buffer.alloc(0), truncated: false }
    let stderr = { buffer: Buffer.alloc(0), truncated: false }
    let child = null
    let timer = null
    let fallback = null
    let settled = false
    let timedOut = false

    function finish({ exitCode = null, signal = null, spawnError = null, forced = false }) {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (fallback) clearTimeout(fallback)
      const out = tailView(stdout)
      const err = tailView(stderr)
      resolve({
        command,
        passed: !timedOut && !spawnError && exitCode === 0,
        exitCode,
        signal: signal || (forced ? 'TIMEOUT' : null),
        timedOut,
        durationMs: Date.now() - started,
        timeoutMs,
        stdoutTail: out.text,
        stderrTail: err.text,
        stdoutTruncated: out.truncated,
        stderrTruncated: err.truncated,
        error: spawnError,
      })
    }

    try {
      child = spawn(command, {
        cwd,
        shell: true,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: process.env,
      })
    } catch (err) {
      finish({ spawnError: errorText(err) })
      return
    }

    if (child.stdout) {
      child.stdout.on('data', (chunk) => {
        stdout = appendTail(stdout, chunk)
      })
    }
    if (child.stderr) {
      child.stderr.on('data', (chunk) => {
        stderr = appendTail(stderr, chunk)
      })
    }
    child.on('error', (err) => finish({ spawnError: errorText(err) }))
    child.on('close', (code, signal) => finish({ exitCode: code, signal }))

    timer = setTimeout(() => {
      timedOut = true
      killProcessTree(child)
      // Normally 'close' arrives after taskkill/the signal. Do not let a
      // grandchild holding inherited pipes hang this tool forever.
      fallback = setTimeout(() => finish({ forced: true }), 4000)
      if (typeof fallback.unref === 'function') fallback.unref()
    }, timeoutMs)
  })
}

export function createDevRuntime(cfg, deps = {}) {
  const devRoot = path.join(cfg.storeDir, 'dev')
  const llm = deps.llm || null
  const agentDefaultModel = deps.agentDefaultModel || null
  const ignore = new Set([...DEFAULT_DEV_IGNORE, ...(cfg.devIgnore || [])])
  let queue = Promise.resolve()
  let lastError = null
  let lastErrorAt = null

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
      console.warn(`[dsh-node-one] dev checkpoint: ${lastError}`)
    } catch {
      /* ignore */
    }
  }

  function lineagePaths(sourceDir) {
    const normalized = comparablePath(sourceDir)
    const key = sha256(normalized).slice(0, 16)
    const dir = path.join(devRoot, key)
    return {
      key,
      dir,
      metaFile: path.join(dir, 'meta.json'),
      manifestDir: path.join(dir, 'manifests'),
      checkpointDir: path.join(dir, 'checkpoints'),
      restoreDir: path.join(dir, 'restores'),
      evidenceFile: path.join(dir, 'evidence.ndjson'),
      reviewsFile: path.join(dir, 'reviews.ndjson'),
      journalFile: path.join(dir, 'journal.ndjson'),
    }
  }

  async function resolveExistingDir(input) {
    if (typeof input !== 'string' || !input.trim()) {
      return { ok: false, code: 'invalid_args', error: 'dir is required (absolute path to a directory)' }
    }
    const raw = input.trim()
    if (!path.isAbsolute(raw)) {
      return { ok: false, code: 'invalid_args', error: 'dir must be an absolute path' }
    }
    let resolved = path.resolve(raw)
    try {
      resolved = await fsp.realpath(resolved)
      const stat = await fsp.stat(resolved)
      if (!stat.isDirectory()) {
        return { ok: false, code: 'source_not_directory', error: `source is not a directory: ${resolved}` }
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return { ok: false, code: 'source_missing', error: `source directory does not exist: ${resolved}` }
      }
      throw err
    }
    return { ok: true, sourceDir: resolved }
  }

  /** Find an existing lineage by a source path even after that source was deleted. */
  async function findLineageByHint(input) {
    if (typeof input !== 'string' || !input.trim() || !path.isAbsolute(input.trim())) return null
    const hint = path.resolve(input.trim())
    let realHint = null
    try {
      realHint = await fsp.realpath(hint)
    } catch {
      /* source may be gone; the lexical path can still match metadata */
    }
    let entries
    try {
      entries = await fsp.readdir(devRoot, { withFileTypes: true })
    } catch (err) {
      if (err && err.code === 'ENOENT') return null
      throw err
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const metaFile = path.join(devRoot, entry.name, 'meta.json')
      let meta
      try {
        meta = await readMeta({ metaFile })
      } catch {
        continue
      }
      if (!meta) continue
      if (samePath(meta.sourceDir, hint) || (realHint && samePath(meta.sourceDir, realHint))) {
        return { sourceDir: meta.sourceDir, lp: lineagePaths(meta.sourceDir), meta }
      }
    }
    return null
  }

  async function readMeta(lp) {
    let raw
    try {
      raw = await fsp.readFile(lp.metaFile, 'utf8')
    } catch (err) {
      if (err && err.code === 'ENOENT') return null
      throw err
    }
    let meta
    try {
      meta = JSON.parse(raw)
    } catch {
      throw codedError('dev_store_corrupt', 'dev lineage metadata is not valid JSON')
    }
    if (!meta || meta.schema !== LINEAGE_SCHEMA || !Array.isArray(meta.checkpoints)) {
      throw codedError('dev_store_corrupt', 'dev lineage metadata schema mismatch')
    }
    return meta
  }

  async function readManifest(lp, id) {
    if (!id) return null
    try {
      return JSON.parse(await fsp.readFile(path.join(lp.manifestDir, `${id}.json`), 'utf8'))
    } catch (err) {
      if (err && err.code === 'ENOENT') return null
      throw err
    }
  }

  async function journal(lp, event) {
    try {
      await fsp.mkdir(lp.dir, { recursive: true })
      await fsp.appendFile(lp.journalFile, `${JSON.stringify({ at: nowIso(), ...event })}\n`, 'utf8')
    } catch {
      /* journal is best-effort */
    }
  }

  async function scanDevelopmentSource(sourceDir) {
    if (isInside(cfg.storeDir, sourceDir)) {
      throw codedError('source_inside_store', 'refuse to checkpoint a directory inside the Node One store')
    }
    const rootStat = await fsp.stat(sourceDir)
    if (!rootStat.isDirectory()) throw codedError('source_not_directory', 'source is not a directory')
    const files = []
    const skipped = []
    let ignoredCount = 0
    let totalBytes = 0
    async function walk(absDir, relDir) {
      const items = await fsp.readdir(absDir, { withFileTypes: true })
      items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      for (const item of items) {
        if (ignore.has(item.name)) {
          ignoredCount += 1
          continue
        }
        const rel = relDir ? `${relDir}/${item.name}` : item.name
        const abs = path.join(absDir, item.name)
        if (samePath(abs, cfg.storeDir)) {
          ignoredCount += 1
          continue
        }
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
        totalBytes += buf.length
        if (files.length + 1 > cfg.devMaxFiles) {
          throw codedError(
            'dev_file_limit_exceeded',
            `checkpoint exceeds devMaxFiles=${cfg.devMaxFiles}; narrow the directory or add devIgnore entries`,
          )
        }
        if (totalBytes > cfg.devMaxTotalBytes) {
          throw codedError(
            'dev_size_limit_exceeded',
            `checkpoint exceeds devMaxTotalBytes=${cfg.devMaxTotalBytes}; narrow the directory or add devIgnore entries`,
          )
        }
        files.push({ path: rel, size: buf.length, sha256: sha256(buf) })
      }
    }
    await walk(sourceDir, '')
    files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    skipped.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    return { files, skipped, ignoredCount }
  }

  /** Caller must hold serialize(). */
  async function createCheckpoint(sourceDir, note) {
    const lp = lineagePaths(sourceDir)
    let meta = await readMeta(lp)
    if (!meta) {
      meta = {
        schema: LINEAGE_SCHEMA,
        sourceDir,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        current: null,
        nextNumber: 1,
        checkpoints: [],
      }
    } else if (!samePath(meta.sourceDir, sourceDir)) {
      throw codedError('dev_lineage_mismatch', 'dev checkpoint lineage belongs to another source directory')
    }
    const cleanNote = String(note ?? '').trim().slice(0, MAX_NOTE)
    const scan = await scanDevelopmentSource(sourceDir)
    const hash = hashOf(scan.files)
    const prev = meta.current ? await readManifest(lp, meta.current) : null
    if (prev && prev.treeHash === hash) {
      return {
        ok: true,
        created: false,
        unchanged: true,
        checkpoint: meta.current,
        treeHash: hash,
        sourceDir,
        fileCount: scan.files.length,
        totalBytes: scan.files.reduce((a, f) => a + f.size, 0),
      }
    }
    const changes = prev
      ? diffFiles(prev, scan.files)
      : { added: scan.files.map((f) => f.path), modified: [], removed: [] }

    let n = Number(meta.nextNumber) || 1
    let id
    for (;;) {
      id = `cp-${String(n).padStart(4, '0')}`
      let clash = meta.checkpoints.some((c) => c.id === id)
      if (!clash) clash = await pathExists(path.join(lp.checkpointDir, id))
      if (!clash) clash = await pathExists(path.join(lp.manifestDir, `${id}.json`))
      if (!clash) break
      n += 1
    }

    await fsp.mkdir(lp.manifestDir, { recursive: true })
    await fsp.mkdir(lp.checkpointDir, { recursive: true })
    await fsp.mkdir(lp.restoreDir, { recursive: true })
    const tmpDir = path.join(lp.checkpointDir, `.tmp-${id}-${randomBytes(4).toString('hex')}`)
    await fsp.mkdir(tmpDir, { recursive: true })
    try {
      for (const f of scan.files) {
        const src = path.join(sourceDir, ...f.path.split('/'))
        const dst = path.join(tmpDir, ...f.path.split('/'))
        await fsp.mkdir(path.dirname(dst), { recursive: true })
        await fsp.copyFile(src, dst)
        if ((await sha256File(dst)) !== f.sha256) {
          throw codedError('checkpoint_verify_failed', `snapshot_verify_failed: ${f.path}`)
        }
      }
      const again = await scanDevelopmentSource(sourceDir)
      if (hashOf(again.files) !== hash) {
        await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
        return {
          ok: true,
          created: false,
          changedDuringSnapshot: true,
          checkpoint: meta.current || null,
          sourceDir,
          message: 'source changed while checkpointing; retry later',
        }
      }
      const createdAt = nowIso()
      const manifest = {
        schema: CHECKPOINT_SCHEMA,
        id,
        createdAt,
        trigger: 'checkpoint',
        note: cleanNote,
        parent: meta.current || null,
        treeHash: hash,
        sourceDir,
        fileCount: scan.files.length,
        totalBytes: scan.files.reduce((a, f) => a + f.size, 0),
        ignoredCount: scan.ignoredCount,
        files: scan.files.map((f) => ({ path: f.path, size: f.size, sha256: f.sha256 })),
        skipped: scan.skipped,
        changes,
      }
      await writeJsonAtomic(path.join(lp.manifestDir, `${id}.json`), manifest)
      await fsp.rename(tmpDir, path.join(lp.checkpointDir, id))
      const summary = {
        id,
        createdAt,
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
      meta.checkpoints.push(summary)
      meta.current = id
      meta.nextNumber = n + 1
      meta.updatedAt = createdAt
      await writeJsonAtomic(lp.metaFile, meta)
      await journal(lp, {
        event: 'checkpoint',
        id,
        parent: summary.parent,
        treeHash: hash,
        files: summary.fileCount,
      })
      return {
        ok: true,
        created: true,
        checkpoint: summary,
        changes,
        previous: summary.parent,
        sourceDir,
        treeHash: hash,
      }
    } catch (err) {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
      if (!(await pathExists(path.join(lp.checkpointDir, id)))) {
        await fsp.rm(path.join(lp.manifestDir, `${id}.json`), { force: true }).catch(() => {})
      }
      throw err
    }
  }

  async function readEvidence(lp, checkpointId) {
    let text
    try {
      text = await fsp.readFile(lp.evidenceFile, 'utf8')
    } catch (err) {
      if (err && err.code === 'ENOENT') return []
      throw err
    }
    const entries = []
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      try {
        const item = JSON.parse(line)
        if (item && item.checkpoint === checkpointId) entries.push(item)
      } catch {
        /* ignore a torn/unknown evidence line; checkpoint data is separate */
      }
    }
    return entries
  }

  async function recordEvidence(lp, checkpointId, treeHash, verification) {
    const entry = {
      at: nowIso(),
      checkpoint: checkpointId,
      treeHash,
      ...verification,
    }
    try {
      await fsp.mkdir(lp.dir, { recursive: true })
      await fsp.appendFile(lp.evidenceFile, `${JSON.stringify(entry)}\n`, 'utf8')
      return { ...entry, stored: true }
    } catch (err) {
      recordError(err)
      return { ...entry, stored: false, storeError: errorText(err) }
    }
  }

  async function checkpoint(args) {
    return serialize(async () => {
      try {
        const a = args && typeof args === 'object' ? args : {}
        const resolved = await resolveExistingDir(a.dir)
        if (!resolved.ok) return resolved
        if (a.verify !== undefined && a.verify !== null && typeof a.verify !== 'string') {
          return { ok: false, code: 'invalid_args', error: 'verify must be a command string' }
        }
        const command = typeof a.verify === 'string' ? a.verify.trim() : ''
        const result = await createCheckpoint(resolved.sourceDir, a.note)
        if (!result || result.ok === false || result.changedDuringSnapshot) return result
        if (!command) return result

        const timeoutMs = clampInt(a.verifyTimeoutMs, DEFAULT_VERIFY_TIMEOUT_MS, 100, MAX_VERIFY_TIMEOUT_MS)
        const raw = await runVerification(resolved.sourceDir, command, timeoutMs)
        const evidence = await recordEvidence(
          lineagePaths(resolved.sourceDir),
          result.created ? result.checkpoint.id : result.checkpoint,
          result.treeHash,
          raw,
        )
        return { ...result, verification: evidence }
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'checkpoint_failed', error: errorText(err) }
      }
    })
  }

  async function history(args) {
    return serialize(async () => {
      try {
        const a = args && typeof args === 'object' ? args : {}
        if (a.dir === undefined || a.dir === null || (typeof a.dir === 'string' && !a.dir.trim())) {
          if (a.checkpoint !== undefined || a.limit !== undefined) {
            return { ok: false, code: 'invalid_args', error: 'dir is required when filtering checkpoints' }
          }
          let entries = []
          try {
            entries = await fsp.readdir(devRoot, { withFileTypes: true })
          } catch (err) {
            if (!err || err.code !== 'ENOENT') throw err
          }
          const lineages = []
          for (const entry of entries) {
            if (!entry.isDirectory()) continue
            const lp = { metaFile: path.join(devRoot, entry.name, 'meta.json') }
            let meta
            try {
              meta = await readMeta(lp)
            } catch {
              continue
            }
            if (!meta) continue
            const last = meta.checkpoints.length ? meta.checkpoints[meta.checkpoints.length - 1] : null
            lineages.push({
              key: entry.name,
              sourceDir: meta.sourceDir,
              current: meta.current || null,
              checkpointCount: meta.checkpoints.length,
              updatedAt: meta.updatedAt || null,
              lastCreatedAt: last ? last.createdAt : null,
              note: last ? last.note : '',
            })
          }
          lineages.sort((x, y) => String(y.updatedAt || '').localeCompare(String(x.updatedAt || '')))
          return { ok: true, lineages }
        }
        let resolved = await resolveExistingDir(a.dir)
        let lp
        let meta
        if (!resolved.ok) {
          if (resolved.code !== 'source_missing') return resolved
          const deletedLineage = await findLineageByHint(a.dir)
          if (!deletedLineage) return resolved
          resolved = { ok: true, sourceDir: deletedLineage.sourceDir }
          lp = deletedLineage.lp
          meta = deletedLineage.meta
        } else {
          lp = lineagePaths(resolved.sourceDir)
          meta = await readMeta(lp)
        }
        if (!meta) {
          return {
            ok: true,
            sourceDir: resolved.sourceDir,
            current: null,
            total: 0,
            checkpoints: [],
          }
        }
        if (typeof a.checkpoint === 'string' && a.checkpoint.trim()) {
          const id = a.checkpoint.trim()
          const m = await readManifest(lp, id)
          if (!m) return { ok: false, code: 'checkpoint_not_found', error: `unknown checkpoint: ${id}` }
          const evidence = await readEvidence(lp, id)
          const reviews = await readReviews(lp, id)
          return {
            ok: true,
            sourceDir: resolved.sourceDir,
            current: meta.current || null,
            total: meta.checkpoints.length,
            checkpoint: m,
            verification: evidence.length ? evidence[evidence.length - 1] : null,
            evidenceCount: evidence.length,
            review: reviews.length ? reviews[reviews.length - 1] : null,
            reviewCount: reviews.length,
          }
        }
        const limit = clampInt(a.limit, 10, 1, 100)
        return {
          ok: true,
          sourceDir: resolved.sourceDir,
          current: meta.current || null,
          total: meta.checkpoints.length,
          checkpoints: meta.checkpoints.slice(-limit).reverse(),
        }
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'checkpoint_history_failed', error: errorText(err) }
      }
    })
  }

  async function restore(args) {
    return serialize(async () => {
      try {
        const a = args && typeof args === 'object' ? args : {}
        let resolved = await resolveExistingDir(a.dir)
        let deletedLineage = null
        if (!resolved.ok) {
          if (resolved.code !== 'source_missing') return resolved
          deletedLineage = await findLineageByHint(a.dir)
          if (!deletedLineage) return resolved
          resolved = { ok: true, sourceDir: deletedLineage.sourceDir }
        }
        const id = typeof a.checkpoint === 'string' ? a.checkpoint.trim() : ''
        if (!id) return { ok: false, code: 'invalid_args', error: 'checkpoint is required' }
        const lp = deletedLineage ? deletedLineage.lp : lineagePaths(resolved.sourceDir)
        const meta = deletedLineage ? deletedLineage.meta : await readMeta(lp)
        if (!meta) return { ok: false, code: 'checkpoint_not_found', error: 'no checkpoints exist for this directory' }
        const m = await readManifest(lp, id)
        if (!m) return { ok: false, code: 'checkpoint_not_found', error: `unknown checkpoint: ${id}` }
        let dest
        if (typeof a.targetDir === 'string' && a.targetDir.trim()) dest = path.resolve(a.targetDir.trim())
        else {
          const stamp = nowIso().replace(/[:.]/g, '-')
          dest = path.join(lp.restoreDir, `${id}-${stamp}`)
        }
        if (isInside(resolved.sourceDir, dest)) {
          return { ok: false, code: 'target_inside_source', error: 'refuse to restore into the live source directory' }
        }
        try {
          const st = await fsp.stat(dest)
          if (!st.isDirectory()) {
            return { ok: false, code: 'target_not_directory', error: 'targetDir exists and is not a directory' }
          }
          const entries = await fsp.readdir(dest)
          if (entries.length > 0) {
            return { ok: false, code: 'target_not_empty', error: 'targetDir exists and is not empty' }
          }
        } catch (err) {
          if (!err || err.code !== 'ENOENT') throw err
        }
        const snapDir = path.join(lp.checkpointDir, id)
        for (const f of m.files) {
          const src = path.join(snapDir, ...f.path.split('/'))
          let st
          try {
            st = await fsp.stat(src)
          } catch {
            return { ok: false, code: 'snapshot_incomplete', error: `snapshot missing file: ${f.path}` }
          }
          if (!st.isFile() || st.size !== f.size) {
            return { ok: false, code: 'snapshot_incomplete', error: `snapshot file changed: ${f.path}` }
          }
          if ((await sha256File(src)) !== f.sha256) {
            return { ok: false, code: 'snapshot_integrity_failed', error: `snapshot hash mismatch: ${f.path}` }
          }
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
        await journal(lp, { event: 'checkpoint_restore', checkpoint: id, to: dest, files: written })
        return {
          ok: true,
          sourceDir: resolved.sourceDir,
          checkpoint: id,
          targetDir: dest,
          fileCount: written,
          treeHash: m.treeHash,
          verified: true,
        }
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'checkpoint_restore_failed', error: errorText(err) }
      }
    })
  }

  function clampNumber(value, min, max) {
    const n = Number(value)
    if (!Number.isFinite(n)) return min
    return Math.max(min, Math.min(max, n))
  }

  async function readReviews(lp, checkpointId) {
    let text
    try {
      text = await fsp.readFile(lp.reviewsFile, 'utf8')
    } catch (err) {
      if (err && err.code === 'ENOENT') return []
      throw err
    }
    const out = []
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      try {
        const item = JSON.parse(line)
        if (!checkpointId || item.checkpoint === checkpointId) out.push(item)
      } catch {
        /* ignore a torn review line */
      }
    }
    return out
  }

  async function recordReview(lp, entry) {
    try {
      await fsp.mkdir(lp.dir, { recursive: true })
      await fsp.appendFile(lp.reviewsFile, `${JSON.stringify(entry)}\n`, 'utf8')
      return { stored: true }
    } catch (err) {
      recordError(err)
      return { stored: false, storeError: errorText(err) }
    }
  }

  async function buildReviewContext(lp, manifest, rc) {
    const budget = rc.maxContextBytes
    const hasParent = Boolean(manifest.parent)
    const changed = hasParent
      ? new Set([...(manifest.changes.added || []), ...(manifest.changes.modified || [])])
      : null
    const removed = hasParent ? (manifest.changes.removed || []) : []
    const snapDir = path.join(lp.checkpointDir, manifest.id)
    const parts = []
    let totalBytes = 0
    let fileCount = 0
    let truncated = false
    const candidates = []
    if (hasParent) {
      for (const f of manifest.files) if (changed.has(f.path)) candidates.push(f)
    } else {
      candidates.push(...manifest.files.slice(0, rc.maxContextFiles))
    }
    for (const f of candidates) {
      if (fileCount >= rc.maxContextFiles) {
        truncated = true
        break
      }
      const src = path.join(snapDir, ...f.path.split('/'))
      let content
      try {
        content = await fsp.readFile(src, 'utf8')
      } catch {
        content = '<unreadable>'
      }
      let body = content
      if (Buffer.byteLength(body, 'utf8') > REVIEW_FILE_CAP) {
        body = body.slice(0, REVIEW_FILE_CAP)
        truncated = true
      }
      const chunk = `\n### ${f.path} (${f.size} bytes)\n${body}\n`
      const chunkBytes = Buffer.byteLength(chunk, 'utf8')
      if (totalBytes + chunkBytes > budget) {
        truncated = true
        break
      }
      parts.push(chunk)
      totalBytes += chunkBytes
      fileCount += 1
    }
    if (removed.length) {
      const chunk = `\n### removed files (paths only)\n${removed.map((p) => `- ${p}`).join('\n')}\n`
      const chunkBytes = Buffer.byteLength(chunk, 'utf8')
      if (totalBytes + chunkBytes <= budget) {
        parts.push(chunk)
        totalBytes += chunkBytes
      } else {
        truncated = true
      }
    }
    const evidence = await readEvidence(lp, manifest.id)
    let evidenceText = ''
    if (evidence.length) {
      const e = evidence[evidence.length - 1]
      evidenceText = `\n### latest verification evidence\ncommand: ${e.command}\nexitCode: ${e.exitCode ?? 'null'} · passed: ${e.passed} · timedOut: ${e.timedOut} · durationMs: ${e.durationMs}\n`
      if (e.stdoutTail) evidenceText += `stdout tail: ${String(e.stdoutTail).slice(0, 1000)}\n`
      if (e.stderrTail) evidenceText += `stderr tail: ${String(e.stderrTail).slice(0, 1000)}\n`
    }
    const evidenceBytes = Buffer.byteLength(evidenceText, 'utf8')
    if (evidenceBytes) {
      if (totalBytes + evidenceBytes <= budget) {
        parts.push(evidenceText)
        totalBytes += evidenceBytes
      } else {
        truncated = true
      }
    }
    return { hasParent, inlinedFiles: fileCount, removedFiles: removed.length, totalBytes, truncated, body: parts.join('') }
  }

  function buildReviewPrompt(manifest, context, focus) {
    const system = [
      'You are an independent, adversarial code and design reviewer. You did not write the code under review.',
      'Assume the author may be wrong. Look for correctness bugs, regressions, security or data-loss risks, weak or missing tests, unclear invariants and maintainability problems.',
      'Be specific and actionable, not flattering. Findings may be written in Chinese or the language of the code.',
      'Return ONLY one JSON object with exactly these keys:',
      '  "verdict": "approve" | "request_changes" | "needs_info"',
      '  "severity": "info" | "low" | "medium" | "high" | "critical"',
      '  "confidence": number from 0 to 1',
      '  "summary": string, one to three sentences',
      '  "findings": array of { "severity": string, "location": string, "issue": string, "suggestion": string }',
      '  "risks": array of strings',
      'No markdown fences, no prose outside the JSON.',
    ].join('\n')
    const lines = [
      `Checkpoint: ${manifest.id}`,
      `treeHash: ${manifest.treeHash}`,
      `parent: ${manifest.parent || '(none — baseline snapshot)'}`,
      `note: ${manifest.note || '-'}`,
    ]
    if (focus) lines.push(`review focus: ${focus}`)
    lines.push(
      context.hasParent ? 'Review this change relative to its parent checkpoint.' : 'Review this baseline snapshot; no parent diff is available.',
      `inlined files: ${context.inlinedFiles} · removed: ${context.removedFiles} · context bytes: ${context.totalBytes}${context.truncated ? ' · TRUNCATED' : ''}`,
      '',
      '--- code and evidence ---',
      context.body || '(no file content was included within the context budget)',
    )
    return { system, user: lines.join('\n') }
  }

  function parseReviewText(text) {
    const t = (text || '').trim()
    let obj = null
    try {
      obj = JSON.parse(t)
    } catch {
      /* try a brace-delimited substring */
    }
    if (!obj) {
      const match = t.match(/\{[\s\S]*\}/)
      if (match) {
        try {
          obj = JSON.parse(match[0])
        } catch {
          obj = null
        }
      }
    }
    if (!obj || typeof obj !== 'object') {
      return {
        parseError: true,
        verdict: 'needs_info',
        severity: 'medium',
        confidence: 0,
        summary: `(unstructured) ${t.slice(0, 800)}`,
        findings: [],
        risks: [],
      }
    }
    const verdict = REVIEW_VERDICTS.has(obj.verdict) ? obj.verdict : 'needs_info'
    const severity = REVIEW_SEVERITIES.has(obj.severity) ? obj.severity : 'medium'
    const confidence = clampNumber(obj.confidence, 0, 1)
    const findings = Array.isArray(obj.findings)
      ? obj.findings
          .slice(0, 50)
          .map((f) => {
            const g = f && typeof f === 'object' ? f : {}
            return {
              severity: REVIEW_SEVERITIES.has(g.severity) ? g.severity : 'medium',
              location: typeof g.location === 'string' ? g.location.slice(0, 300) : '',
              issue: typeof g.issue === 'string' ? g.issue.slice(0, 2000) : String(g.issue || '').slice(0, 2000),
              suggestion: typeof g.suggestion === 'string' ? g.suggestion.slice(0, 2000) : String(g.suggestion || '').slice(0, 2000),
            }
          })
          .filter((f) => f.issue || f.suggestion)
      : []
    const risks = Array.isArray(obj.risks) ? obj.risks.map((x) => String(x).slice(0, 1000)).slice(0, 50) : []
    const summary = typeof obj.summary === 'string' ? obj.summary.slice(0, 2000) : String(obj.summary || '').slice(0, 2000)
    return { parseError: false, verdict, severity, confidence, summary, findings, risks }
  }

  async function collectReviewText(llmService, options) {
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
    if (streamError) throw codedError('review_stream_failed', `reviewer stream failed: ${streamError}`)
    const primary = (textDelta || textBlock).trim()
    return (primary || (reasoningDelta || reasoningBlock).trim())
  }

  async function review(args, signal) {
    return serialize(async () => {
      try {
        const a = args && typeof args === 'object' ? args : {}
        const rc = cfg.reviewer || {}
        if (rc.enabled === false) return { ok: false, code: 'reviewer_disabled', error: 'independent review is disabled (reviewer.enabled=false)' }
        if (!llm || typeof llm.stream !== 'function') return { ok: false, code: 'reviewer_unavailable', error: 'the llm service is not available in this profile' }

        let resolved = await resolveExistingDir(a.dir)
        let deletedLineage = null
        if (!resolved.ok) {
          if (resolved.code !== 'source_missing') return resolved
          deletedLineage = await findLineageByHint(a.dir)
          if (!deletedLineage) return resolved
          resolved = { ok: true, sourceDir: deletedLineage.sourceDir }
        }
        const lp = deletedLineage ? deletedLineage.lp : lineagePaths(resolved.sourceDir)

        let manifest = null
        const requestedId = typeof a.checkpoint === 'string' && a.checkpoint.trim() ? a.checkpoint.trim() : ''
        if (requestedId) {
          manifest = await readManifest(lp, requestedId)
          if (!manifest) return { ok: false, code: 'checkpoint_not_found', error: `unknown checkpoint: ${requestedId}` }
        } else {
          const created = await createCheckpoint(resolved.sourceDir, 'independent review checkpoint')
          if (!created || created.ok === false) return created
          if (created.changedDuringSnapshot) return created
          manifest = await readManifest(lp, created.created ? created.checkpoint.id : created.checkpoint)
          if (!manifest) return { ok: false, code: 'checkpoint_not_found', error: 'checkpoint manifest missing after snapshot' }
        }

        const provider = typeof a.reviewProvider === 'string' && a.reviewProvider.trim() ? a.reviewProvider.trim() : rc.provider
        const model = typeof a.reviewModel === 'string' && a.reviewModel.trim() ? a.reviewModel.trim() : rc.model

        let main = null
        try {
          main = agentDefaultModel && typeof agentDefaultModel.currentSelection === 'function' ? agentDefaultModel.currentSelection() : null
        } catch {
          main = null
        }
        const sameAsMain = Boolean(main && main.provider === provider && main.model === model)
        const independenceWarning = sameAsMain ? `reviewer model ${provider}/${model} equals the agent default model; this is not an independent review` : null

        const context = await buildReviewContext(lp, manifest, rc)
        const focus = typeof a.focus === 'string' ? a.focus.trim().slice(0, 500) : ''
        const { system, user } = buildReviewPrompt(manifest, context, focus)
        // Fold the system instructions into a single user message. The core
        // LLM runtime projects content blocks over `messages`, so a bare
        // `system` string can reach its image/file projection as non-block
        // content; keeping one block-typed user message is the safest shape.
        const userContent = `${system}\n\n${user}`

        const streamOptions = {
          provider,
          model,
          messages: [{ role: 'user', content: [{ type: 'text', text: userContent }] }],
          temperature: rc.temperature,
          maxTokens: rc.maxTokens,
          signal,
        }
        if (rc.reasoningEffort) streamOptions.reasoningEffort = rc.reasoningEffort

        const rawText = await collectReviewText(llm, streamOptions)
        const parsed = parseReviewText(rawText)
        const entry = {
          at: nowIso(),
          checkpoint: manifest.id,
          treeHash: manifest.treeHash,
          provider,
          model,
          independent: !sameAsMain,
          independenceWarning,
          focus,
          verdict: parsed.verdict,
          severity: parsed.severity,
          confidence: parsed.confidence,
          summary: parsed.summary,
          findings: parsed.findings,
          risks: parsed.risks,
          parseError: parsed.parseError,
          contextBytes: context.totalBytes,
          contextTruncated: context.truncated,
          rawText: rawText.slice(0, REVIEW_RAW_CAP),
        }
        const persisted = await recordReview(lp, entry)
        const result = { ok: true, stored: persisted.stored, ...entry }
        if (persisted.storeError !== undefined) result.storeError = persisted.storeError
        return result
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'review_failed', error: errorText(err) }
      }
    })
  }

  async function console(args) {
    return serialize(async () => {
      try {
        let entries = []
        try {
          entries = await fsp.readdir(devRoot, { withFileTypes: true })
        } catch (err) {
          if (!err || err.code !== 'ENOENT') throw err
        }
        const rows = []
        for (const entry of entries) {
          if (!entry.isDirectory()) continue
          const metaFile = path.join(devRoot, entry.name, 'meta.json')
          let meta
          try {
            meta = await readMeta({ metaFile })
          } catch {
            continue
          }
          if (!meta) continue
          const lp = lineagePaths(meta.sourceDir)
          const last = meta.checkpoints.length ? meta.checkpoints[meta.checkpoints.length - 1] : null
          const reviews = await readReviews(lp)
          const latest = reviews.length ? reviews[reviews.length - 1] : null
          rows.push({
            key: entry.name,
            sourceDir: meta.sourceDir,
            current: meta.current || null,
            checkpointCount: meta.checkpoints.length,
            lastCreatedAt: last ? last.createdAt : null,
            reviewCount: reviews.length,
            latestVerdict: latest ? latest.verdict : null,
            latestSeverity: latest ? latest.severity : null,
            latestModel: latest ? `${latest.provider}/${latest.model}` : null,
            latestSummary: latest ? latest.summary : null,
          })
        }
        rows.sort((x, y) => String(y.lastCreatedAt || '').localeCompare(String(x.lastCreatedAt || '')))
        return { ok: true, lineages: rows }
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'console_failed', error: errorText(err) }
      }
    })
  }

  async function guide(args) {
    return serialize(async () => {
      try {
        const a = args && typeof args === 'object' ? args : {}
        const requested = typeof a.topic === 'string' ? a.topic.trim() : ''
        const topic = requested && Object.hasOwn(GUIDE_TOPICS, requested) ? requested : 'start'
        const result = { ok: true, topic, content: GUIDE_TOPICS[topic] }
        if (typeof a.dir === 'string' && a.dir.trim()) {
          let resolved = await resolveExistingDir(a.dir)
          let lp = null
          if (!resolved.ok) {
            if (resolved.code !== 'source_missing') return resolved
            const hint = await findLineageByHint(a.dir)
            if (!hint) return resolved
            resolved = { ok: true, sourceDir: hint.sourceDir }
            lp = hint.lp
          } else {
            lp = lineagePaths(resolved.sourceDir)
          }
          const meta = await readMeta(lp)
          const last = meta && meta.checkpoints.length ? meta.checkpoints[meta.checkpoints.length - 1] : null
          const reviews = lp ? await readReviews(lp) : []
          const latest = reviews.length ? reviews[reviews.length - 1] : null
          const evidence = meta && meta.current ? await readEvidence(lp, meta.current) : []
          const lastEvidence = evidence.length ? evidence[evidence.length - 1] : null
          result.status = {
            sourceDir: resolved.sourceDir,
            current: meta ? meta.current : null,
            checkpointCount: meta ? meta.checkpoints.length : 0,
            lastCreatedAt: last ? last.createdAt : null,
            verification: lastEvidence
              ? { passed: lastEvidence.passed, timedOut: lastEvidence.timedOut, command: lastEvidence.command, exitCode: lastEvidence.exitCode }
              : null,
            review: latest
              ? { verdict: latest.verdict, severity: latest.severity, model: `${latest.provider}/${latest.model}`, summary: latest.summary }
              : null,
          }
        }
        return result
      } catch (err) {
        recordError(err)
        return { ok: false, code: err.code || 'guide_failed', error: errorText(err) }
      }
    })
  }

  return { checkpoint, history, restore, review, console, guide }
}

function renderPaths(lines, label, paths, max = 20) {
  if (!Array.isArray(paths) || !paths.length) return
  const shown = paths.slice(0, max).join(', ')
  const extra = paths.length > max ? ` … +${paths.length - max} more` : ''
  lines.push(`${label}: ${shown}${extra}`)
}

function renderTail(lines, label, text) {
  if (!text) return
  const clipped = text.length > PREVIEW_CHARS ? text.slice(-PREVIEW_CHARS) : text
  lines.push(`${label}${text.length > PREVIEW_CHARS ? ' (tail)' : ''}:`)
  for (const line of clipped.split(/\r?\n/)) lines.push(`  ${line}`)
}

function renderVerification(lines, v) {
  if (!v) return
  const verdict = v.timedOut ? 'TIMEOUT' : v.passed ? 'PASS' : 'FAIL'
  lines.push(
    `verify: ${verdict} · exit ${v.exitCode === null || v.exitCode === undefined ? 'null' : v.exitCode} · ${v.durationMs}ms · ${v.command}`,
  )
  if (v.error) lines.push(`verify error: ${v.error}`)
  if (v.stored === false) lines.push(`verify evidence was not persisted: ${v.storeError || 'unknown error'}`)
  renderTail(lines, 'stdout tail', v.stdoutTail)
  renderTail(lines, 'stderr tail', v.stderrTail)
}

export function renderCheckpoint(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One checkpoint failed: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  let lines
  if (v.created) {
    const c = v.changes || { added: [], modified: [], removed: [] }
    lines = [
      `Checkpoint ${v.checkpoint.id} created for ${v.sourceDir} — ${v.checkpoint.fileCount} files, ${v.checkpoint.totalBytes} bytes; changes: +${c.added.length} ~${c.modified.length} -${c.removed.length}. Parent: ${v.previous || 'none'}. All older checkpoints are kept.`,
    ]
    renderPaths(lines, 'added', c.added)
    renderPaths(lines, 'modified', c.modified)
    renderPaths(lines, 'removed', c.removed)
    if (v.checkpoint.note) lines.push(`note: ${v.checkpoint.note}`)
  } else if (v.changedDuringSnapshot) {
    lines = [`Source was changing while checkpointing; no checkpoint was published. Current: ${v.checkpoint || 'none'}. Retry shortly.`]
  } else {
    lines = [`No content change since ${v.checkpoint}; no new checkpoint created.`]
  }
  renderVerification(lines, v.verification)
  return [{ type: 'text', text: lines.join('\n') }]
}

export function renderCheckpointHistory(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One checkpoint history failed: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  if (v.lineages) {
    if (!v.lineages.length) return [{ type: 'text', text: 'No development checkpoints yet. Create one with node_one_checkpoint({ dir, note?, verify? }).' }]
    const lines = ['Node One development checkpoint lineages:']
    for (const l of v.lineages) {
      lines.push(`${l.current || '(none)'} | ${l.sourceDir} | ${l.checkpointCount} checkpoints | last ${l.lastCreatedAt || '-'}${l.note ? ` | ${l.note}` : ''}`)
    }
    return [{ type: 'text', text: lines.join('\n') }]
  }
  if (v.checkpoint) {
    const m = v.checkpoint
    const lines = [
      `${m.id} · ${m.createdAt} · checkpoint · ${m.fileCount} files · ${m.totalBytes} bytes`,
      `source: ${m.sourceDir}`,
      `treeHash: ${m.treeHash}`,
      `note: ${m.note || '-'}`,
      `changes: +${m.changes.added.length} ~${m.changes.modified.length} -${m.changes.removed.length}`,
    ]
    renderPaths(lines, 'added', m.changes.added)
    renderPaths(lines, 'modified', m.changes.modified)
    renderPaths(lines, 'removed', m.changes.removed)
    if (m.skipped && m.skipped.length) {
      lines.push(`skipped: ${m.skipped.map((s) => `${s.path}(${s.reason})`).join(', ')}`)
    }
    if (typeof m.ignoredCount === 'number') lines.push(`ignored entries: ${m.ignoredCount}`)
    if (v.verification) {
      lines.push(`latest verification (${v.evidenceCount} recorded):`)
      renderVerification(lines, v.verification)
    } else {
      lines.push('verification: none recorded for this checkpoint')
    }
    if (v.review) {
      lines.push(`latest review (${v.reviewCount} recorded) · ${v.review.provider}/${v.review.model} · verdict: ${v.review.verdict} · severity: ${v.review.severity} · confidence: ${v.review.confidence}`)
      if (v.review.summary) lines.push(`  ${v.review.summary}`)
      if (v.review.independenceWarning) lines.push(`  ${v.review.independenceWarning}`)
    } else {
      lines.push('review: none recorded for this checkpoint')
    }
    return [{ type: 'text', text: lines.join('\n') }]
  }
  const cs = v.checkpoints || []
  const lines = [`Node One checkpoints for ${v.sourceDir} · current ${v.current || '(none)'} · total ${v.total}`]
  for (const c of cs) {
    const ch = c.changes || { added: 0, modified: 0, removed: 0 }
    lines.push(`${c.id} | ${c.createdAt} | ${c.fileCount} files | +${ch.added} ~${ch.modified} -${ch.removed}${c.note ? ` | ${c.note}` : ''}`)
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

export function renderCheckpointRestore(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One checkpoint restore failed: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  return [
    {
      type: 'text',
      text: `Restored ${v.checkpoint} into ${v.targetDir} — ${v.fileCount} files, every file hash verified; the live source was not modified.`,
    },
  ]
}

export function renderReview(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One review failed: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  const lines = [
    `Review ${v.checkpoint} (${v.provider}/${v.model}) — verdict: ${v.verdict} · severity: ${v.severity} · confidence: ${v.confidence}`,
  ]
  if (v.independenceWarning) lines.push(`warning: ${v.independenceWarning}`)
  if (v.summary) lines.push(`summary: ${v.summary}`)
  if (Array.isArray(v.findings) && v.findings.length) {
    lines.push(`findings (${v.findings.length}):`)
    for (const f of v.findings.slice(0, 20)) {
      const loc = f.location ? ` [${f.location}]` : ''
      lines.push(`- ${f.severity}${loc}: ${f.issue}`)
      if (f.suggestion) lines.push(`  suggestion: ${f.suggestion}`)
    }
    if (v.findings.length > 20) lines.push(`  … +${v.findings.length - 20} more findings`)
  }
  if (Array.isArray(v.risks) && v.risks.length) lines.push(`risks: ${v.risks.slice(0, 10).join(' | ')}`)
  if (v.parseError) lines.push('note: the reviewer output was not valid JSON; it was recorded as unstructured text')
  if (v.stored === false) lines.push(`note: review was not persisted (${v.storeError || 'unknown error'})`)
  return [{ type: 'text', text: lines.join('\n') }]
}

export function renderConsole(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One console failed: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  const rows = v.lineages || []
  if (!rows.length) return [{ type: 'text', text: 'No development checkpoints yet. Create one with node_one_checkpoint({ dir, note?, verify? }).' }]
  const lines = ['Node One development console:']
  for (const row of rows) {
    lines.push(`${row.current || '(none)'} | ${row.sourceDir} | ${row.checkpointCount} checkpoints | ${row.reviewCount} reviews`)
    if (row.latestVerdict) {
      lines.push(`  latest review: ${row.latestVerdict} · ${row.latestSeverity} · ${row.latestModel} · ${row.latestSummary || '-'}`)
    }
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

const GUIDE_TOPICS = {
  start: [
    '节点一代 · 新手引导（零基础也能用）',
    '',
    '你不必懂编程。你只要把“想做什么”说清楚，AI 会带着你一步步走，并在每一步用大白话解释。整个过程像“游戏存档 + 找人验收”：',
    '',
    '① 说目标：告诉 AI 你想做什么；让 AI 先复述它理解的目标，你确认没跑偏再动手。',
    '② 改前存档：AI 调用 node_one_checkpoint 把当前代码存成“检查点”（像游戏存档，随时能回档）。',
    '③ 最小改动 + 真实验证：AI 只做最小改动，然后跑一条真实测试/命令，把“失败→通过”的结果和这一版代码绑定。',
    '④ 独立评审：AI 调用 node_one_review，请另一个独立的 AI 模型当“评审老师”，挑毛病、给建议；通过就继续，有问题就按 findings 改，再存档、再评审。',
    '',
    '随时可以对 AI 说：',
    '- “我不懂，请用大白话解释下一步”',
    '- “先别改，先给我看方案”',
    '- “这一步帮我存个档”',
    '- “请一个独立模型帮我评审一下”',
    '- “万一改坏了，能回退吗？”（能：node_one_checkpoint_restore 把旧版恢复到新目录，不动你的代码）',
    '',
    '想看其它主题：node_one_guide({ topic: "checkpoint" | "verify" | "review" | "restore" | "glossary" })。',
  ].join('\n'),
  checkpoint: [
    '“检查点”是什么？',
    '',
    '检查点 = 把某个目录的代码“完整存档”，并记下每个文件的指纹（treeHash），以后能精确回到这一版。',
    '',
    '什么时候存？',
    '- 每次动手改之前（before）',
    '- 每次改完并验证之后（after）',
    '- 要交给别人接手、或你要做“可能弄坏”的实验之前',
    '',
    '怎么存？对 AI 说“存个档”，或让它调用：',
    'node_one_checkpoint({ dir: "<代码目录绝对路径>", note: "before: 要修什么" })',
    '',
    '特点：',
    '- 不轮询、不自动改代码；只在你要求时存档。',
    '- 默认跳过 node_modules/dist/build/.git/.env 等依赖、构建产物和密钥文件。',
    '- 旧检查点不自动删除；每存一次都完整保留，磁盘会增长，需要时手动清理。',
    '',
    '看历史/改动：node_one_checkpoint_history({ dir, checkpoint? })。',
  ].join('\n'),
  verify: [
    '“验证”为什么重要？',
    '',
    '“测试通过”不等于“真的对”，但它是目前最诚实的一步：让代码在真实命令下“失败→通过”，而不是嘴上说修好了。',
    '',
    'node_one_checkpoint 支持带上 verify：',
    'node_one_checkpoint({ dir, note: "after: 修复X", verify: "npm test" })',
    '',
    '它会：先存档 → 在目录里真实运行你给的命令 → 记录退出码、耗时、输出尾部；失败也照记，不隐藏。',
    '',
    '怎么读结果：',
    '- verification.passed=true：这条命令这次跑过了。',
    '- verification.passed=false / timedOut：还没通过，别急着说“修好了”。',
    '',
    '对小白最重要的一句：让 AI 用“同一条测试”在改前失败、改后通过；只看到“改后通过”不算数。',
  ].join('\n'),
  review: [
    '“独立评审”是什么？',
    '',
    '让另一个与主智能体不同的模型，读你的代码改动和验证证据，挑毛病、给建议。它像“请另一个老师批改”，而不是自己给自己打分。',
    '',
    '怎么触发：node_one_review({ dir, checkpoint?, focus: "检查正确性和边界情况" })',
    '',
    '结果里看这几个：',
    '- verdict：approve（通过）/ request_changes（要改）/ needs_info（信息不足）',
    '- severity：info/low/medium/high/critical',
    '- confidence：0–1，模型有多确定',
    '- findings：一条条“哪里、什么问题、建议怎么改”',
    '- risks：风险列表',
    '',
    '注意：',
    '- 默认 reviewer 是 deepseek-flash，与主智能体不同，才是“独立”的；',
    '- 若被覆盖成和主智能体同一个模型，结果会带 independenceWarning，就不是独立评审了；',
    '- 它仍是模型评审，不是真人/外部审计。',
  ].join('\n'),
  restore: [
    '“回退”怎么用？',
    '',
    '回退 = 把某个旧检查点恢复到“新的/空目录”，逐文件校验，绝不直接覆盖你的活代码。',
    '',
    '触发：node_one_checkpoint_restore({ dir, checkpoint: "cp-0001", targetDir: "<新的或空目录>" })',
    '',
    '之后：到那个新目录核对文件；用文件工具只把需要的文件拿回来；插件不会自动回写你的活目录。',
    '',
    '什么时候用：改坏了、想回到之前能跑的版本、想对比两个版本。',
  ].join('\n'),
  glossary: [
    '术语表（大白话）',
    '',
    '- 检查点 checkpoint：某时刻代码的完整存档，带指纹。',
    '- treeHash：整棵目录的指纹；内容一变，指纹就变。',
    '- 验证 evidence：真实命令的退出码/耗时/输出，与检查点绑定。',
    '- 评审 review：另一个独立模型给出的结论与 findings。',
    '- verdict：评审结论 approve/request_changes/needs_info。',
    '- findings：评审挑出的具体问题与建议。',
    '- 回退 restore：把旧检查点恢复到新目录。',
    '- 独立模型 independent：与主智能体不同的模型，用于避免“自卖自夸”。',
  ].join('\n'),
}

export function renderGuide(v) {
  if (!v || v.ok === false) {
    return [{ type: 'text', text: `Node One guide failed: ${(v && (v.error || v.code)) || 'unknown error'}` }]
  }
  const lines = [v.content.trim()]
  if (v.status) {
    const s = v.status
    lines.push('', '当前项目状态：', `  目录：${s.sourceDir}`, `  当前检查点：${s.current || '（还没有）'} · 共 ${s.checkpointCount} 个`)
    if (s.verification) {
      const ver = s.verification.timedOut ? '超时' : s.verification.passed ? '通过' : '未通过'
      lines.push(`  最近验证：${ver}（exit ${s.verification.exitCode ?? '-'}）· ${s.verification.command}`)
    } else {
      lines.push('  最近验证：还没有')
    }
    if (s.review) {
      lines.push(`  最近独立评审：${s.review.verdict} · ${s.review.severity} · ${s.review.model}`)
      if (s.review.summary) lines.push(`    ${s.review.summary}`)
    } else {
      lines.push('  最近独立评审：还没有')
    }
    const next = !s.current
      ? '让 AI 先存第一个检查点：node_one_checkpoint({ dir })'
      : !s.review
        ? '让 AI 请独立模型评审：node_one_review({ dir })'
        : s.review.verdict === 'approve'
          ? '可以继续下一步；若要改需求，先让 AI 再存一个检查点。'
          : s.review.verdict === 'request_changes'
            ? '让 AI 按 findings 逐条改，改完存档 + 验证 + 再评审。'
            : '让 AI 补充信息或缩小评审范围后再评审。'
    lines.push(`  建议下一步：${next}`)
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

export const DEV_DEFAULTS = {
  DEFAULT_VERIFY_TIMEOUT_MS,
  MAX_VERIFY_TIMEOUT_MS,
}
