// Test harness for dsh-node-one. Runs against a module path (default: source).
// Usage: node test.mjs [path/to/index.js|index.mjs]
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const target = path.resolve(process.argv[2] || path.join(here, 'index.mjs'))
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
        assert.ok(tool && typeof tool.name === 'string')
        assert.ok(!tools.has(tool.name), `duplicate tool ${tool.name}`)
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
        assert.ok(skill && typeof skill.name === 'string')
        assert.ok(!skills.has(skill.name), `duplicate skill ${skill.name}`)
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
    _tools: tools,
    _skills: skills,
    _guards: guards,
    _listeners: listeners,
  }
}

function makeMockLlm(overrides = {}) {
  const calls = []
  const payload = overrides.payload || {
    verdict: 'request_changes',
    severity: 'high',
    confidence: 0.8,
    summary: 'The change looks risky and under-tested.',
    findings: [{ severity: 'high', location: 'src/feature.js', issue: 'possible regression', suggestion: 'add a regression test' }],
    risks: ['data loss on edge case'],
  }
  return {
    calls,
    stream: async function* (options) {
      calls.push(options)
      const text = overrides.rawText !== undefined ? overrides.rawText : JSON.stringify(payload)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
}

async function call(ctx, name, args = {}) {
  const tool = ctx._tools.get(name)
  assert.ok(tool, `missing tool ${name}`)
  return await tool.execute(args, { signal: new AbortController().signal })
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function waitFor(predicate, label, timeout = 6000) {
  const started = Date.now()
  let last
  while (Date.now() - started < timeout) {
    try {
      last = await predicate()
      if (last) return last
    } catch (err) {
      last = err
    }
    await sleep(40)
  }
  throw new Error(`timeout waiting for ${label} (last=${last})`)
}

async function write(file, text) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  await fsp.writeFile(file, text, 'utf8')
}

async function readIndex(store) {
  return JSON.parse(await fsp.readFile(path.join(store, 'index.json'), 'utf8'))
}

const fixture = await fsp.mkdtemp(path.join(os.tmpdir(), 'node-one-test-'))
const source = path.join(fixture, 'node')
const store = path.join(fixture, 'store')
let ctx1, ctx2, ctx3, ctxReview, ctxDisabled, ctxNoLlm, ctxBad, ctxReasoning
let ctxGate = null, ctxGate2 = null, gateFixture = null
let passed = 0
const step = (name) => {
  passed += 1
  console.log(`ok ${passed} - ${name}`)
}

try {
  assert.equal(mod.name, 'dsh-node-one')
  assert.ok(mod.inject.includes('tools') && mod.inject.includes('skills'))

  await write(path.join(source, 'A.md'), '# 节点一代\n原始 A\n')
  await write(path.join(source, 'sub', 'B.md'), 'B 原始\n')
  await write(path.join(source, 'node_modules', 'ignored.js'), 'should not be captured')
  await write(path.join(source, '.hidden.md'), 'hidden but included\n')
  const sourceBefore = await fsp.readdir(source)

  ctx1 = makeCtx()
  await mod.apply(ctx1, { sourceDir: source, storeDir: store, auto: true, pollMs: 70, debounceMs: 80, guard: false })
  step('apply with auto=true returns and registers resources')

  assert.deepEqual(
    [...ctx1._tools.keys()].sort(),
    [
      'node_one_checkpoint',
      'node_one_checkpoint_history',
      'node_one_checkpoint_restore',
      'node_one_console',
      'node_one_evaluate',
      'node_one_guide',
      'node_one_history',
      'node_one_iterate',
      'node_one_propose',
      'node_one_restore',
      'node_one_review',
      'node_one_status',
    ],
  )
  assert.ok(ctx1._skills.has('node-one'))
  assert.ok(ctx1._skills.get('node-one').content.includes('先加后减法'))
  assert.ok(ctx1._skills.get('node-one').content.includes('node_one_status'))
  assert.ok(ctx1._skills.get('node-one').content.includes('node_one_checkpoint'))
  assert.ok(ctx1._skills.get('node-one').content.includes('node_one_review'))
  assert.ok(ctx1._skills.has('agent-engineer-mentor'))
  assert.ok(ctx1._skills.get('agent-engineer-mentor').content.includes('node_one_guide'))
  step('registers 10 tools + node-one and agent-engineer-mentor skills')

  let st = await call(ctx1, 'node_one_status')
  assert.equal(st.ok, true)
  assert.equal(st.current, 'gen-0001')
  assert.equal(st.generationCount, 1)
  assert.equal(st.pending, false)
  assert.equal(st.fileCount, 3, 'A.md, sub/B.md and .hidden.md; node_modules ignored')
  assert.equal(st.lastSnapshotTrigger, 'baseline')
  step('baseline generation created at first start (ignores node_modules, keeps hidden file)')

  let idx = await readIndex(store)
  assert.equal(idx.schema, 'node-one-store@1')
  assert.equal(idx.generations[0].trigger, 'baseline')
  assert.equal(await fsp.readFile(path.join(store, 'generations', 'gen-0001', 'A.md'), 'utf8'), '# 节点一代\n原始 A\n')

  // --- auto iteration: change one file, wait for automatic generation ---
  const newA = '# 节点一代\n自动迭代后的 A\n'
  await write(path.join(source, 'A.md'), newA)
  await waitFor(async () => (await readIndex(store)).generations.length === 2, 'auto generation')
  st = await call(ctx1, 'node_one_status')
  assert.equal(st.current, 'gen-0002')
  assert.equal(st.lastSnapshotTrigger, 'auto')
  let hist = await call(ctx1, 'node_one_history', { limit: 5 })
  assert.deepEqual(hist.generations.map((g) => g.id), ['gen-0002', 'gen-0001'])
  let detail = await call(ctx1, 'node_one_history', { generation: 'gen-0002' })
  assert.equal(detail.ok, true)
  assert.deepEqual(detail.generation.changes.modified, ['A.md'])
  assert.equal(detail.generation.parent, 'gen-0001')
  assert.equal(await fsp.readFile(path.join(store, 'generations', 'gen-0002', 'A.md'), 'utf8'), newA)
  assert.equal(await fsp.readFile(path.join(store, 'generations', 'gen-0001', 'A.md'), 'utf8'), '# 节点一代\n原始 A\n')
  step('auto iteration: changed file produces gen-0002, gen-0001 backup stays intact')

  ctx1.dispose()
  await sleep(150)

  // --- auto=false: manual iteration with add/modify/remove ---
  ctx2 = makeCtx()
  await mod.apply(ctx2, { sourceDir: source, storeDir: store, auto: false, pollMs: 100, debounceMs: 0, guard: false })
  idx = await readIndex(store)
  assert.equal(idx.generations.length, 2, 'auto=false and unchanged source must not create a generation')
  await write(path.join(source, 'A.md'), '# 节点一代\n手动 A\n')
  await write(path.join(source, 'sub', 'C.md'), 'C 新\n')
  await fsp.rm(path.join(source, 'sub', 'B.md'))
  let it = await call(ctx2, 'node_one_iterate', { note: 'manual add/modify/remove test' })
  assert.equal(it.ok, true)
  assert.equal(it.created, true)
  assert.equal(it.generation.id, 'gen-0003')
  assert.equal(it.generation.trigger, 'manual')
  assert.equal(it.generation.note, 'manual add/modify/remove test')
  assert.deepEqual(it.changes.modified, ['A.md'])
  assert.deepEqual(it.changes.added, ['sub/C.md'])
  assert.deepEqual(it.changes.removed, ['sub/B.md'])
  assert.equal(it.generation.fileCount, 3)
  step('manual iteration captures modify + add + remove and keeps all older generations')

  it = await call(ctx2, 'node_one_iterate')
  assert.equal(it.ok, true)
  assert.equal(it.created, false)
  assert.equal(it.unchanged, true)
  step('manual iteration with no change is a no-op')

  hist = await call(ctx2, 'node_one_history', { limit: 2 })
  assert.deepEqual(hist.generations.map((g) => g.id), ['gen-0003', 'gen-0002'])
  assert.equal(hist.total, 3)
  step('history lists newest first with limit and total')

  // --- restore into fresh directory ---
  const restored = path.join(fixture, 'restored-gen1')
  const r = await call(ctx2, 'node_one_restore', { generation: 'gen-0001', targetDir: restored })
  assert.equal(r.ok, true)
  assert.equal(r.verified, true)
  assert.equal(r.fileCount, 3)
  assert.equal(await fsp.readFile(path.join(restored, 'A.md'), 'utf8'), '# 节点一代\n原始 A\n')
  assert.equal(await fsp.readFile(path.join(restored, 'sub', 'B.md'), 'utf8'), 'B 原始\n')
  await assert.rejects(fsp.stat(path.join(restored, 'sub', 'C.md')))
  // live source untouched
  assert.equal(await fsp.readFile(path.join(source, 'A.md'), 'utf8'), '# 节点一代\n手动 A\n')
  assert.equal(await fsp.readFile(path.join(source, 'sub', 'C.md'), 'utf8'), 'C 新\n')
  step('restore gen-0001 into a fresh directory verifies hashes and leaves live source untouched')

  const r2 = await call(ctx2, 'node_one_restore', { generation: 'gen-0002', targetDir: restored })
  assert.equal(r2.ok, false)
  assert.equal(r2.code, 'target_not_empty')
  const r3 = await call(ctx2, 'node_one_restore', { generation: 'gen-0001', targetDir: source })
  assert.equal(r3.ok, false)
  assert.equal(r3.code, 'target_inside_source')
  const r4 = await call(ctx2, 'node_one_restore', { generation: 'gen-9999', targetDir: path.join(fixture, 'never') })
  assert.equal(r4.ok, false)
  assert.equal(r4.code, 'generation_not_found')
  const r5 = await call(ctx2, 'node_one_restore', { generation: 'gen-0001' })
  assert.equal(r5.ok, true)
  assert.ok(r5.targetDir.startsWith(path.join(store, 'restores')))
  await assert.rejects(fsp.stat(path.join(fixture, 'never')))
  step('restore rejects non-empty target, live source, unknown generation; default target lives under storeDir/restores')

  // plugin never wrote into the live source directory
  const sourceAfter = (await fsp.readdir(source)).sort()
  assert.deepEqual(sourceAfter, sourceBefore.slice().sort())
  step('live source directory has no plugin-created entries')

  const entries = (await fsp.readdir(path.join(store, 'generations'))).sort()
  assert.deepEqual(entries, ['gen-0001', 'gen-0002', 'gen-0003'])
  assert.ok((await fsp.readFile(path.join(store, 'journal.ndjson'), 'utf8')).trim().split('\n').length >= 4)
  step('generations directory contains only immutable gen-* dirs; journal recorded snapshots/restores')
  const nodeJournalBeforeDev = (await fsp.readFile(path.join(store, 'journal.ndjson'), 'utf8')).trim().split('\n').length

  // --- development checkpoints: explicit code snapshots + real verification evidence ---
  const devSource = path.join(fixture, 'repo')
  const verifyCommand = `"${process.execPath}" check.mjs`
  await write(path.join(devSource, 'src', 'app.js'), 'export const answer = 42\n')
  await write(path.join(devSource, 'value.txt'), 'broken\n')
  await write(path.join(devSource, 'src', 'keep.js'), 'export const keep = true\n')
  await write(
    path.join(devSource, 'check.mjs'),
    [
      "import { readFileSync } from 'node:fs'",
      "const value = readFileSync('value.txt', 'utf8').trim()",
      'console.log(`value=${value}`)',
      "if (value !== 'fixed') {",
      '  console.error(`not fixed yet: ${value}`)',
      '  process.exit(3)',
      '}',
      "console.log('fixed verified')",
      '',
    ].join('\n'),
  )
  await write(path.join(devSource, 'node_modules', 'dep.js'), 'ignored dependency\n')
  await write(path.join(devSource, 'dist', 'bundle.js'), 'ignored build output\n')
  await write(path.join(devSource, '.git', 'config'), 'ignored vcs metadata\n')
  await write(path.join(devSource, '.env'), 'SECRET=must-not-be-copied\n')

  let cp = await call(ctx2, 'node_one_checkpoint', { dir: devSource, note: 'baseline before fix' })
  assert.equal(cp.ok, true)
  assert.equal(cp.created, true)
  assert.equal(cp.checkpoint.id, 'cp-0001')
  assert.equal(cp.checkpoint.note, 'baseline before fix')
  assert.equal(cp.checkpoint.fileCount, 4, 'app.js, keep.js, value.txt, check.mjs')
  assert.deepEqual(cp.changes.added, ['check.mjs', 'src/app.js', 'src/keep.js', 'value.txt'])
  const devLineages = await fsp.readdir(path.join(store, 'dev'))
  assert.equal(devLineages.length, 1)
  const lineageDir = path.join(store, 'dev', devLineages[0])
  assert.equal(await fsp.readFile(path.join(lineageDir, 'checkpoints', 'cp-0001', 'src', 'app.js'), 'utf8'), 'export const answer = 42\n')
  assert.equal(await fsp.readFile(path.join(lineageDir, 'checkpoints', 'cp-0001', 'value.txt'), 'utf8'), 'broken\n')
  await assert.rejects(fsp.stat(path.join(lineageDir, 'checkpoints', 'cp-0001', '.env')))
  await assert.rejects(fsp.stat(path.join(lineageDir, 'checkpoints', 'cp-0001', 'node_modules')))
  await assert.rejects(fsp.stat(path.join(lineageDir, 'checkpoints', 'cp-0001', 'dist')))
  await assert.rejects(fsp.stat(path.join(lineageDir, 'checkpoints', 'cp-0001', '.git')))
  let cpDetail = await call(ctx2, 'node_one_checkpoint_history', { dir: devSource, checkpoint: 'cp-0001' })
  assert.equal(cpDetail.ok, true)
  assert.equal(cpDetail.checkpoint.schema, 'node-one-dev-checkpoint@1')
  assert.ok(cpDetail.checkpoint.ignoredCount >= 4)
  assert.equal(cpDetail.verification, null)
  step('dev checkpoint: baseline captures source, ignores dependencies/build/VCS/.env, no verification run')

  let noChangeCp = await call(ctx2, 'node_one_checkpoint', { dir: devSource, note: 'should not create' })
  assert.equal(noChangeCp.ok, true)
  assert.equal(noChangeCp.created, false)
  assert.equal(noChangeCp.unchanged, true)
  assert.equal(noChangeCp.checkpoint, 'cp-0001')
  step('dev checkpoint: unchanged directory reuses current checkpoint without an empty copy')

  // Change code; run the same real command that will pass after the fix.
  await write(path.join(devSource, 'value.txt'), 'broken-again\n')
  await fsp.rm(path.join(devSource, 'src', 'app.js'))
  await write(path.join(devSource, 'src', 'feature.js'), 'export const feature = 1\n')
  let failedCp = await call(ctx2, 'node_one_checkpoint', {
    dir: devSource,
    note: 'after: broken state must fail verification',
    verify: verifyCommand,
    verifyTimeoutMs: 15000,
  })
  assert.equal(failedCp.ok, true)
  assert.equal(failedCp.created, true)
  assert.equal(failedCp.checkpoint.id, 'cp-0002')
  assert.deepEqual(failedCp.changes.added, ['src/feature.js'])
  assert.deepEqual(failedCp.changes.modified, ['value.txt'])
  assert.deepEqual(failedCp.changes.removed, ['src/app.js'])
  assert.equal(failedCp.verification.stored, true)
  assert.equal(failedCp.verification.passed, false)
  assert.equal(failedCp.verification.exitCode, 3)
  assert.equal(failedCp.verification.timedOut, false)
  assert.equal(failedCp.verification.command, verifyCommand)
  assert.match(failedCp.verification.stdoutTail, /value=broken-again/)
  assert.match(failedCp.verification.stderrTail, /not fixed yet: broken-again/)
  assert.ok(failedCp.verification.durationMs >= 0)
  const failedRendered = ctx2._tools.get('node_one_checkpoint').output.render({}, failedCp)[0].text
  assert.match(failedRendered, /Checkpoint cp-0002 created/)
  assert.match(failedRendered, /verify: FAIL · exit 3/)
  assert.match(failedRendered, /not fixed yet: broken-again/)
  const failedDetail = await call(ctx2, 'node_one_checkpoint_history', { dir: devSource, checkpoint: 'cp-0002' })
  assert.equal(failedDetail.ok, true)
  assert.equal(failedDetail.evidenceCount, 1)
  assert.equal(failedDetail.verification.passed, false)
  assert.equal(failedDetail.verification.exitCode, 3)
  assert.equal(failedDetail.checkpoint.parent, 'cp-0001')
  assert.match(ctx2._tools.get('node_one_checkpoint_history').output.render({}, failedDetail)[0].text, /latest verification \(1 recorded\)/)
  assert.equal((await fsp.readFile(path.join(lineageDir, 'evidence.ndjson'), 'utf8')).trim().split('\n').length, 1)
  step('dev checkpoint: cp-0002 records real FAIL evidence, bounded tails and add/modify/remove paths')

  // The fix: the exact same command now exits 0; both evidence points remain.
  await write(path.join(devSource, 'value.txt'), 'fixed\n')
  let passedCp = await call(ctx2, 'node_one_checkpoint', {
    dir: devSource,
    note: 'after: fix verified',
    verify: verifyCommand,
    verifyTimeoutMs: 15000,
  })
  assert.equal(passedCp.ok, true)
  assert.equal(passedCp.created, true)
  assert.equal(passedCp.checkpoint.id, 'cp-0003')
  assert.equal(passedCp.verification.passed, true)
  assert.equal(passedCp.verification.exitCode, 0)
  assert.match(passedCp.verification.stdoutTail, /fixed verified/)
  const passedDetail = await call(ctx2, 'node_one_checkpoint_history', { dir: devSource, checkpoint: 'cp-0003' })
  assert.equal(passedDetail.verification.passed, true)
  const failedStill = await call(ctx2, 'node_one_checkpoint_history', { dir: devSource, checkpoint: 'cp-0002' })
  assert.equal(failedStill.verification.passed, false)
  step('dev checkpoint: same command passes after fix (cp-0003); earlier FAIL evidence is preserved')

  // A hanging command is bounded and recorded as TIMEOUT without losing the checkpoint.
  await write(path.join(devSource, 'value.txt'), 'fixed-again\n')
  const hangCommand = `"${process.execPath}" -e "setTimeout(()=>{},10000)"`
  let timedOutCp = await call(ctx2, 'node_one_checkpoint', {
    dir: devSource,
    note: 'timeout probe',
    verify: hangCommand,
    verifyTimeoutMs: 100,
  })
  assert.equal(timedOutCp.ok, true)
  assert.equal(timedOutCp.created, true)
  assert.equal(timedOutCp.checkpoint.id, 'cp-0004')
  assert.equal(timedOutCp.verification.passed, false)
  assert.equal(timedOutCp.verification.timedOut, true)
  assert.notEqual(timedOutCp.verification.exitCode, 0, 'timed-out command must not look successful')
  assert.ok(timedOutCp.verification.durationMs < 6000, 'timeout must bound a hanging verification')
  assert.match(ctx2._tools.get('node_one_checkpoint').output.render({}, timedOutCp)[0].text, /verify: TIMEOUT/)
  step('dev checkpoint: hanging verification times out, process tree is terminated, checkpoint and TIMEOUT evidence persist')

  // Restore into a fresh directory; the live code directory keeps the current (fixed) content.
  const devRestore = path.join(fixture, 'restored-dev-cp2')
  const dr = await call(ctx2, 'node_one_checkpoint_restore', { dir: devSource, checkpoint: 'cp-0002', targetDir: devRestore })
  assert.equal(dr.ok, true)
  assert.equal(dr.verified, true)
  assert.equal(dr.fileCount, 4)
  assert.equal(await fsp.readFile(path.join(devRestore, 'value.txt'), 'utf8'), 'broken-again\n')
  assert.ok(await fsp.stat(path.join(devRestore, 'src', 'feature.js')))
  await assert.rejects(fsp.stat(path.join(devRestore, 'src', 'app.js')))
  await assert.rejects(fsp.stat(path.join(devRestore, '.env')))
  await assert.rejects(fsp.stat(path.join(devRestore, 'node_modules')))
  assert.equal(await fsp.readFile(path.join(devSource, 'value.txt'), 'utf8'), 'fixed-again\n')
  assert.equal(await fsp.readFile(path.join(devSource, 'src', 'keep.js'), 'utf8'), 'export const keep = true\n')
  assert.equal((await call(ctx2, 'node_one_checkpoint_restore', { dir: devSource, checkpoint: 'cp-0002', targetDir: devRestore })).code, 'target_not_empty')
  assert.equal((await call(ctx2, 'node_one_checkpoint_restore', { dir: devSource, checkpoint: 'cp-0001', targetDir: devSource })).code, 'target_inside_source')
  assert.equal((await call(ctx2, 'node_one_checkpoint_restore', { dir: devSource, checkpoint: 'cp-9999', targetDir: path.join(fixture, 'never-dev') })).code, 'checkpoint_not_found')
  let defaultRestore = await call(ctx2, 'node_one_checkpoint_restore', { dir: devSource, checkpoint: 'cp-0001' })
  assert.equal(defaultRestore.ok, true)
  assert.ok(defaultRestore.targetDir.startsWith(path.join(lineageDir, 'restores')))
  assert.match(ctx2._tools.get('node_one_checkpoint_restore').output.render({}, defaultRestore)[0].text, /Restored cp-0001/)
  step('dev checkpoint restore: fresh target verified, live source untouched, unsafe targets and unknown ids rejected')

  // Development checkpoint writes never entered any node method generation or source directory.
  const afterDevSource = (await fsp.readdir(devSource)).sort()
  assert.ok(afterDevSource.includes('value.txt') && !afterDevSource.includes('.checkpoint'))
  const devRealPath = await fsp.realpath(devSource)
  await fsp.rm(devSource, { recursive: true, force: true })
  let lineageList = await call(ctx2, 'node_one_checkpoint_history', {})
  assert.equal(lineageList.ok, true)
  assert.equal(lineageList.lineages.length, 1)
  assert.equal(lineageList.lineages[0].checkpointCount, 4)
  assert.equal(lineageList.lineages[0].sourceDir, devRealPath)
  // History and restore still work by path after the live source directory is gone.
  let devList = await call(ctx2, 'node_one_checkpoint_history', { dir: devSource, limit: 2 })
  assert.equal(devList.ok, true)
  assert.deepEqual(devList.checkpoints.map((c) => c.id), ['cp-0004', 'cp-0003'])
  assert.equal(devList.total, 4)
  const afterDeleteRestore = await call(ctx2, 'node_one_checkpoint_restore', {
    dir: devSource,
    checkpoint: 'cp-0003',
    targetDir: path.join(fixture, 'restored-after-source-delete'),
  })
  assert.equal(afterDeleteRestore.ok, true)
  assert.equal(await fsp.readFile(path.join(afterDeleteRestore.targetDir, 'value.txt'), 'utf8'), 'fixed\n')
  assert.match(ctx2._tools.get('node_one_checkpoint_history').output.render({}, devList)[0].text, /cp-0004 \|/)
  let nodeStill = await call(ctx2, 'node_one_status')
  assert.equal(nodeStill.current, 'gen-0003')
  assert.equal(nodeStill.generationCount, 3)
  assert.equal((await fsp.readFile(path.join(store, 'journal.ndjson'), 'utf8')).trim().split('\n').length, nodeJournalBeforeDev)
  step('dev checkpoints leave method generations/journal unchanged; history and restore still work after source deletion')

  // --- independent multi-model review ---
  const reviewSource = path.join(fixture, 'review-repo')
  await write(path.join(reviewSource, 'src', 'feature.js'), 'export const x = 1\n')
  await write(path.join(reviewSource, 'README.md'), '# review repo\n')
  const reviewStore = path.join(fixture, 'store-review')

  const mockLlm = makeMockLlm()
  ctxReview = makeCtx()
  ctxReview._deps.llm = mockLlm
  ctxReview._deps.agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-v4-pro' }) }
  await mod.apply(ctxReview, {
    sourceDir: path.join(fixture, 'missing-method'),
    storeDir: reviewStore,
    auto: false,
    guard: false,
    reviewer: { enabled: true, provider: 'deepseek-account', model: 'deepseek-flash' },
  })
  await call(ctxReview, 'node_one_checkpoint', { dir: reviewSource, note: 'baseline' })
  await write(path.join(reviewSource, 'src', 'feature.js'), 'export const x = 2\n')
  const cp2 = await call(ctxReview, 'node_one_checkpoint', { dir: reviewSource, note: 'change that needs review' })
  assert.equal(cp2.ok, true)
  assert.equal(cp2.created, true)
  const reviewed = await call(ctxReview, 'node_one_review', { dir: reviewSource, checkpoint: cp2.checkpoint.id, focus: 'check for regressions' })
  assert.equal(reviewed.ok, true)
  assert.equal(reviewed.verdict, 'request_changes')
  assert.equal(reviewed.severity, 'high')
  assert.equal(reviewed.confidence, 0.8)
  assert.equal(reviewed.provider, 'deepseek-account')
  assert.equal(reviewed.model, 'deepseek-flash')
  assert.equal(reviewed.independent, true)
  assert.equal(reviewed.independenceWarning, null)
  assert.equal(reviewed.findings.length, 1)
  assert.equal(reviewed.stored, true)
  assert.equal(mockLlm.calls.length, 1)
  assert.equal(mockLlm.calls[0].provider, 'deepseek-account')
  assert.equal(mockLlm.calls[0].model, 'deepseek-flash')
  const promptText = mockLlm.calls[0].messages[0].content[0].text
  assert.ok(promptText.includes('independent, adversarial'))
  assert.ok(promptText.includes(cp2.checkpoint.id))
  assert.ok(promptText.includes('src/feature.js'))
  assert.equal((await fsp.readFile(path.join(reviewStore, 'dev', (await fsp.readdir(path.join(reviewStore, 'dev')))[0], 'reviews.ndjson'), 'utf8')).trim().split('\n').length, 1)
  let reviewedDetail = await call(ctxReview, 'node_one_checkpoint_history', { dir: reviewSource, checkpoint: cp2.checkpoint.id })
  assert.equal(reviewedDetail.reviewCount, 1)
  assert.equal(reviewedDetail.review.verdict, 'request_changes')
  step('node_one_review calls an independent reviewer model and persists structured verdict/findings')

  // Overriding the reviewer model to equal the agent default must warn (not independent).
  const notIndependent = await call(ctxReview, 'node_one_review', { dir: reviewSource, checkpoint: cp2.checkpoint.id, reviewModel: 'deepseek-v4-pro' })
  assert.equal(notIndependent.ok, true)
  assert.equal(notIndependent.model, 'deepseek-v4-pro')
  assert.equal(notIndependent.independent, false)
  assert.ok(notIndependent.independenceWarning)
  const consoleView = await call(ctxReview, 'node_one_console')
  assert.equal(consoleView.ok, true)
  assert.equal(consoleView.lineages.length, 1)
  assert.equal(consoleView.lineages[0].reviewCount, 2)
  assert.equal(consoleView.lineages[0].latestVerdict, 'request_changes')
  step('reviewer override equal to the agent model is flagged; node_one_console lists the lineage and latest review')

  // Reviewer disabled by configuration.
  ctxDisabled = makeCtx()
  ctxDisabled._deps.llm = makeMockLlm()
  await mod.apply(ctxDisabled, { sourceDir: path.join(fixture, 'missing'), storeDir: path.join(fixture, 'store-disabled'), auto: false, guard: false, reviewer: { enabled: false } })
  const disabledReview = await call(ctxDisabled, 'node_one_review', { dir: reviewSource })
  assert.equal(disabledReview.ok, false)
  assert.equal(disabledReview.code, 'reviewer_disabled')
  step('reviewer disabled by configuration returns reviewer_disabled')

  // No llm service available.
  ctxNoLlm = makeCtx()
  await mod.apply(ctxNoLlm, { sourceDir: path.join(fixture, 'missing'), storeDir: path.join(fixture, 'store-no-llm'), auto: false, guard: false })
  const noLlmReview = await call(ctxNoLlm, 'node_one_review', { dir: reviewSource })
  assert.equal(noLlmReview.ok, false)
  assert.equal(noLlmReview.code, 'reviewer_unavailable')
  step('reviewer without an llm service returns reviewer_unavailable')

  // Malformed reviewer output degrades to needs_info and is still recorded.
  const badLlm = makeMockLlm({ rawText: 'this is not json' })
  ctxBad = makeCtx()
  ctxBad._deps.llm = badLlm
  ctxBad._deps.agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-v4-pro' }) }
  await mod.apply(ctxBad, { sourceDir: path.join(fixture, 'missing'), storeDir: path.join(fixture, 'store-bad'), auto: false, guard: false })
  const badReview = await call(ctxBad, 'node_one_review', { dir: reviewSource })
  assert.equal(badReview.ok, true)
  assert.equal(badReview.parseError, true)
  assert.equal(badReview.verdict, 'needs_info')
  assert.ok(badReview.summary.includes('unstructured'))
  step('malformed reviewer output is recorded as unstructured needs_info instead of failing')

  // Reasoning-only reviewer output still yields a parsed verdict via the reasoning fallback.
  const reasoningLlm = makeMockLlm()
  reasoningLlm.stream = async function* (options) {
    reasoningLlm.calls.push(options)
    const text = JSON.stringify({ verdict: 'approve', severity: 'low', confidence: 0.9, summary: 'looks fine', findings: [], risks: [] })
    yield { type: 'block-start', index: 0, blockType: 'reasoning' }
    yield { type: 'reasoning-delta', index: 0, text }
    yield { type: 'block-end', index: 0, block: { type: 'reasoning', text } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  ctxReasoning = makeCtx()
  ctxReasoning._deps.llm = reasoningLlm
  ctxReasoning._deps.agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-v4-pro' }) }
  await mod.apply(ctxReasoning, { sourceDir: path.join(fixture, 'missing'), storeDir: path.join(fixture, 'store-reasoning'), auto: false, guard: false })
  const reasoningReview = await call(ctxReasoning, 'node_one_review', { dir: reviewSource })
  assert.equal(reasoningReview.ok, true)
  assert.equal(reasoningReview.verdict, 'approve')
  assert.equal(reasoningReview.parseError, false)
  step('reasoning-only reviewer output is parsed via the reasoning fallback')

  // --- beginner guide ---
  const guideStart = await call(ctxReview, 'node_one_guide', { topic: 'start' })
  assert.equal(guideStart.ok, true)
  assert.equal(guideStart.topic, 'start')
  assert.ok(guideStart.content.includes('独立评审'))
  const guideGlossary = await call(ctxReview, 'node_one_guide', { topic: 'glossary' })
  assert.ok(guideGlossary.content.includes('检查点'))
  const guideUnknown = await call(ctxReview, 'node_one_guide', { topic: 'not-a-topic' })
  assert.equal(guideUnknown.topic, 'start')
  const guideStatus = await call(ctxReview, 'node_one_guide', { dir: reviewSource, topic: 'start' })
  assert.equal(guideStatus.ok, true)
  assert.equal(guideStatus.status.current, 'cp-0002')
  assert.equal(guideStatus.status.review.verdict, 'request_changes')
  assert.equal(guideStatus.status.review.model, 'deepseek-account/deepseek-v4-pro')
  assert.match(ctxReview._tools.get('node_one_guide').output.render({}, guideStatus)[0].text, /建议下一步：/)
  step('node_one_guide returns plain-language topics and a per-directory status with a next-step suggestion')

  ctx2.dispose()

  // --- missing source: plugin still loads, tools report gracefully ---
  ctx3 = makeCtx()
  await mod.apply(ctx3, { sourceDir: path.join(fixture, 'missing'), storeDir: path.join(fixture, 'store3'), auto: false, guard: false })
  st = await call(ctx3, 'node_one_status')
  assert.equal(st.ok, true)
  assert.equal(st.exists, false)
  assert.equal(st.configured, true)
  assert.equal(st.current, null)
  const it3 = await call(ctx3, 'node_one_iterate')
  assert.equal(it3.ok, false)
  assert.equal(it3.code, 'source_missing')
  step('missing source: plugin loads, status reports exists=false, iterate returns source_missing')

  // ==== 1.5.0 写入门禁与自动激活 ====
  gateFixture = await fsp.mkdtemp(path.join(os.tmpdir(), 'node-one-gate-'))
  const gateSource = path.join(gateFixture, 'node')
  const gateStore = path.join(gateFixture, 'store')
  const gateMethod = '# 角色方法 · 节点一代\n\n## 护栏\n同一条复现\n修复者不签自己的单\n五段式声明\n现实债\n先加后减法\n接力页\n'
  await write(path.join(gateSource, '00_总纲.md'), gateMethod)

  ctxGate = makeCtx()
  await mod.apply(ctxGate, {
    sourceDir: gateSource,
    storeDir: gateStore,
    auto: true,
    pollMs: 60,
    debounceMs: 40,
    guard: true,
    guardTools: true,
    guardQuarantine: true,
    guardReviewer: false,
  })
  const stGate = await call(ctxGate, 'node_one_status')
  assert.equal(stGate.ok, true)
  assert.equal(stGate.guard.enabled, true)
  assert.equal(stGate.current, 'gen-0001')
  step('gate apply: guard enabled with baseline generation and guard status reported')

  const guardFn = ctxGate._guards[0]
  assert.ok(guardFn, 'tool guard registered')
  assert.equal(typeof guardFn({ name: 'write', arguments: { file_path: path.join(gateSource, '00_总纲.md'), content: 'x' } }), 'string')
  assert.equal(typeof guardFn({ name: 'pwsh', arguments: { command: 'Remove-Item ' + path.join(gateSource, 'README.md') } }), 'string')
  assert.equal(guardFn({ name: 'node_one_propose', arguments: { path: '00_总纲.md', content: 'x', claim: 'c', evidence: 'e' } }), undefined)
  assert.equal(guardFn({ name: 'read', arguments: { file_path: path.join(gateSource, '00_总纲.md') } }), undefined)
  assert.equal(guardFn({ name: 'write', arguments: { file_path: path.join(gateFixture, 'elsewhere.md'), content: 'x' } }), undefined)
  step('tool guard denies direct writes into the method node; allows reads, node_one_* tools and other dirs')

  const badContent = gateMethod.replace('同一条复现', '复现可以放宽')
  const bad = await call(ctxGate, 'node_one_propose', { path: '00_总纲.md', content: badContent, claim: '弱化护栏', evidence: '无' })
  assert.equal(bad.ok, true)
  assert.equal(bad.approved, false)
  assert.equal(bad.verdict, 'reject')
  assert.ok(bad.findings.some((f) => f.check === 'missing_guardrail'))
  assert.equal(await fsp.readFile(path.join(gateSource, '00_总纲.md'), 'utf8'), gateMethod)
  assert.equal((await readIndex(gateStore)).generations.length, 1, 'rejected proposal must not create a generation')
  step('propose rejects guardrail removal; live node untouched, no new generation')

  const poll = await call(ctxGate, 'node_one_propose', {
    path: '00_总纲.md',
    content: gateMethod + '\n参考 https://example.com 与直播间经验\n',
    claim: '加参考',
    evidence: '无',
  })
  assert.equal(poll.approved, false)
  assert.ok(poll.findings.some((f) => f.check === 'instance_pollution'))
  step('propose rejects instance pollution (urls, project names)')

  const goodContent = gateMethod + '\n## 新增小节\n由评估通过的自我迭代写入。\n'
  const good = await call(ctxGate, 'node_one_propose', {
    path: '00_总纲.md',
    content: goodContent,
    note: 'gate test approved',
    claim: '新增一节，声明清晰',
    scope: '方法包',
    evidence: '五段式齐全',
    gaps: '未外部验证',
    trigger: '外部验证后复核',
  })
  assert.equal(good.ok, true)
  assert.equal(good.approved, true)
  assert.equal(good.generation.trigger, 'approved')
  assert.equal(await fsp.readFile(path.join(gateSource, '00_总纲.md'), 'utf8'), goodContent)
  assert.equal((await readIndex(gateStore)).generations.length, 2)
  step('clean proposal passes evaluation, is written and self-iterates (评估通过 → 自我迭代)')

  await write(path.join(gateSource, '00_总纲.md'), '被外部写入的危险内容\n')
  const qs = await waitFor(async () => {
    const s = await call(ctxGate, 'node_one_status')
    return s.guard && s.guard.lastQuarantine ? s : null
  }, 'quarantine of foreign write')
  assert.equal(qs.guard.lastQuarantine.restored, true)
  assert.equal(await fsp.readFile(path.join(gateSource, '00_总纲.md'), 'utf8'), goodContent)
  assert.equal((await readIndex(gateStore)).generations.length, 2, 'quarantined write must not create a generation')
  const qPending = JSON.parse(await fsp.readFile(path.join(gateStore, 'pending', 'index.json'), 'utf8'))
  const qProp = qPending.proposals.find((p) => p.kind === 'quarantine' && p.status === 'pending')
  assert.ok(qProp, 'quarantine creates a pending proposal')
  step('foreign direct write is quarantined as a pending proposal and the node restored to the last generation')

  const ev = await call(ctxGate, 'node_one_evaluate', { id: qProp.id, content: goodContent + '\n## 隔离提案重评通过\n' })
  assert.equal(ev.ok, true)
  assert.equal(ev.approved, true)
  assert.equal(ev.generation.trigger, 'approved')
  assert.equal((await readIndex(gateStore)).generations.length, 3)
  step('node_one_evaluate re-evaluates a quarantined proposal and self-iterates on approval')

  const events = { injected: 0, followed: 0 }
  const fakeAgent = {
    inject: () => {
      events.injected += 1
    },
    followup: () => {
      events.followed += 1
    },
  }
  await ctxGate._listeners['agent/created']({ agent: fakeAgent, source: 'startup' })
  assert.equal(events.injected, 1)
  assert.equal(events.followed, 1)
  await ctxGate._listeners['agent/created']({ agent: fakeAgent, source: 'resume' })
  assert.equal(events.injected, 2)
  assert.equal(events.followed, 1, 'followup only on startup by default')
  await ctxGate._listeners['agent/created']({ agent: fakeAgent, source: 'compact' })
  assert.equal(events.injected, 3)
  assert.equal(events.followed, 1)
  step('activation hook injects on every agent creation and follows up on startup (打开即开始调用)')

  ctxGate.dispose()
  await sleep(150)
  ctxGate2 = makeCtx()
  await mod.apply(ctxGate2, { sourceDir: gateSource, storeDir: gateStore, auto: false, guard: true, guardQuarantine: true, guardReviewer: false })
  await write(path.join(gateSource, '00_总纲.md'), gateMethod)
  const itG = await call(ctxGate2, 'node_one_iterate', { note: 'should be blocked' })
  assert.equal(itG.ok, false)
  assert.equal(itG.code, 'needs_evaluation')
  ctxGate2.dispose()
  step('manual iterate with guard on refuses unevaluated changes (needs_evaluation)')

  ctx3.dispose()
  console.log(`\nALL PASS (${passed} checks) — target: ${target}`)
} finally {
  try {
    ctx1 && ctx1.dispose()
  } catch {}
  try {
    ctx2 && ctx2.dispose()
  } catch {}
  try {
    ctx3 && ctx3.dispose()
  } catch {}
  try {
    ctxReview && ctxReview.dispose()
  } catch {}
  try {
    ctxDisabled && ctxDisabled.dispose()
  } catch {}
  try {
    ctxNoLlm && ctxNoLlm.dispose()
  } catch {}
  try {
    ctxBad && ctxBad.dispose()
  } catch {}
  try {
    ctxReasoning && ctxReasoning.dispose()
  } catch {}
  try {
    ctxGate && ctxGate.dispose()
  } catch {}
  try {
    ctxGate2 && ctxGate2.dispose()
  } catch {}
  await fsp.rm(fixture, { recursive: true, force: true }).catch(() => {})
  if (gateFixture) await fsp.rm(gateFixture, { recursive: true, force: true }).catch(() => {})
}
