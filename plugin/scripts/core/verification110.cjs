'use strict'

// The project's oracle must be chosen independently of the submitted output.
// Only files already captured in the manifest qualify. Never accept stdout's
// own "expected", "pass", a textual DIFF, or the process status as an oracle.
const fs = require('node:fs')
const path = require('node:path')
const {createHash, randomUUID} = require('node:crypto')
const {TextDecoder} = require('node:util')
const MAX_BYTES = 8 * 1024 * 1024
const MAX_LINE = 65536
const MAX_CASES = 100000
const digest = body => createHash('sha256').update(body).digest('hex')
const utf8 = new TextDecoder('utf-8', {fatal:true})
const value = v => v === null || typeof v === 'boolean' || typeof v === 'string' ||
  (Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v)))
const hasID = r => typeof r?.id === 'string' && r.id.trim() && r.id.length <= 512
const safeName = s => typeof s === 'string' && s.length <= 1024 &&
  !/[\\:\0]/.test(s) && s.split('/').every(x => x && x !== '.' && x !== '..')

function validOptions(a) {
  return !!a && typeof a === 'object' && !Array.isArray(a) &&
    Object.keys(a).every(k => ['mode','expectedCount','oracleFile'].includes(k)) &&
    ['equal','counterexample'].includes(a.mode) &&
    Number.isSafeInteger(a.expectedCount) && a.expectedCount >= 1 && a.expectedCount <= MAX_CASES &&
    (a.oracleFile === undefined || safeName(a.oracleFile))
}

// Restrict reads to regular files in the corresponding lineage and bind bytes
// to their manifest digest, including when replaying many days later.
function readBound(root, relative, metadata) {
  const file = path.join(root, relative)
  if (fs.realpathSync(file) !== path.join(fs.realpathSync(root), relative)) throw Error('unexpected path')
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.size > MAX_BYTES || stat.size !== metadata.size) throw Error('bad size')
  const body = fs.readFileSync(file)
  if (digest(body) !== metadata.sha256) throw Error('digest mismatch')
  return body
}

function oracleFor(dir, point, a) {
  const file = point.files?.find(f => f.path === a.oracleFile)
  if (!file || !safeName(a.oracleFile)) return {reason:'oracle_missing'}
  try {
    const body = readBound(path.join(dir, 'checkpoints', point.id), file.path, file)
    const map = new Map()
    const lines = utf8.decode(body).split(/\r?\n/)
    if (lines.at(-1) === '') lines.pop()
    if (lines.length !== a.expectedCount) return {reason:'oracle_count_mismatch'}
    for (const line of lines) {
      if (Buffer.byteLength(line) > MAX_LINE) throw Error()
      const r = JSON.parse(line)
      if (!hasID(r) || !value(r.expected) || map.has(r.id) || Object.keys(r).length !== 2) throw Error()
      map.set(r.id, r.expected)
    }
    return {map, sha256:file.sha256}
  } catch { return {reason:'oracle_invalid'} }
}

function matches(mode, row, expected) {
  if (mode === 'counterexample') return row.claimed === expected && row.observed !== expected
  return row.observed === expected && (row.claimed === undefined || row.claimed === expected)
}

function collector(dir, point, a) {
  const oracle = oracleFor(dir, point, a)
  const seen = new Set(), records = []
  const c = {expected:a.expectedCount,received:0,checked:0,passed:0,failed:0,missing:a.expectedCount,
    invalid:0,duplicates:0,unexpected:0,truncated:false,complete:false}
  let pending = Buffer.alloc(0), skipping = false, bytes = 0
  function parse(line) {
    c.received++
    if (c.received > MAX_CASES) { c.truncated = true; return }
    let row
    try {
      row = JSON.parse(utf8.decode(line))
      if (!hasID(row) || !value(row.observed) ||
        (a.mode === 'counterexample' && !Object.hasOwn(row, 'claimed')) ||
        (Object.hasOwn(row, 'claimed') && !value(row.claimed)) ||
        Object.keys(row).some(k => !['id','observed','claimed'].includes(k))) throw Error()
    } catch { c.invalid++; return }
    if (!oracle.map) return
    if (!oracle.map.has(row.id)) { c.unexpected++; return }
    if (seen.has(row.id)) { c.duplicates++; return }
    seen.add(row.id)
    const expected = oracle.map.get(row.id)
    const passed = matches(a.mode, row, expected)
    c.checked++
    c.missing--
    if (passed) c.passed++
    else c.failed++
    const record = JSON.stringify({id:row.id,observed:row.observed,claimed:row.claimed,expected,passed})+'\n'
    bytes += Buffer.byteLength(record)
    if (bytes <= MAX_BYTES) records.push(record)
    else c.truncated = true
  }
  function push(chunk) {
    // Work on bytes so split UTF-8 sequences survive arbitrary pipe chunking.
    for (let i = 0; i < chunk.length;) {
      const nl = chunk.indexOf(10, i)
      const part = chunk.subarray(i, nl < 0 ? chunk.length : nl)
      if (!skipping && pending.length + part.length > MAX_LINE) {
        skipping = true
        c.truncated = true
      }
      if (!skipping) pending = pending.length ? Buffer.concat([pending,part]) : part
      if (nl < 0) break
      if (skipping) { c.received++; c.invalid++ }
      else parse(pending)
      skipping = false
      pending = Buffer.alloc(0)
      i = nl+1
    }
  }
  async function finish(processResult) {
    if (skipping) { c.received++; c.invalid++ }
    else if (pending.length) parse(pending)
    let details = null, storeFailed = false
    if (records.length) {
      try {
        const folder = path.join(dir, 'assertions')
        await fs.promises.mkdir(folder, {recursive:true,mode:0o700})
        if (await fs.promises.realpath(folder) !== path.join(await fs.promises.realpath(dir),'assertions')) throw Error()
        const file = 'assertions/'+randomUUID()+'.jsonl'
        const data = Buffer.from(records.join(''))
        await fs.promises.writeFile(path.join(dir,file), data, {flag:'wx',mode:0o600})
        details = {file,bytes:data.length,sha256:digest(data),count:records.length}
      } catch { storeFailed = true }
    }
    const p = processResult
    const interrupted = !p.executed || p.timedOut || p.signal || p.error || p.streamError || !Number.isInteger(p.exitCode)
    const processFailed = !interrupted && !p.passed && c.failed === 0
    c.complete = !!(!interrupted && !processFailed && oracle.map && details && !c.truncated && c.received === c.expected &&
      c.checked === c.expected && details.count === c.expected && !c.invalid && !c.duplicates && !c.unexpected)
    const reason = !p.executed ? 'not_executed' : p.timedOut ? 'timeout' : interrupted ? 'interrupted' :
      oracle.reason || (processFailed ? 'process_failed' : storeFailed ? 'details_unavailable' : c.truncated ? 'details_truncated' :
      c.invalid ? 'invalid_rows' : c.duplicates ? 'duplicate_ids' : c.unexpected ? 'unexpected_ids' :
      !c.complete ? 'missing_rows' : c.failed ? 'assertion_failed' : 'assertions_passed')
    return {assertionMode:a.mode,oracleFile:a.oracleFile,...(oracle.sha256 ? {oracleSha256:oracle.sha256} : {}),
      coverage:c,details,reason,assertionStatus:!p.executed ? 'not_executed' : interrupted ? 'unknown' :
        c.failed ? 'failed' : c.complete ? 'passed' : 'unknown'}
  }
  return {push,finish}
}

function replay(v, dir, point) {
  const c = v.coverage, d = v.details
  try {
    const a = {mode:v.assertionMode,expectedCount:c.expected,oracleFile:v.oracleFile}
    if (!validOptions(a) || !/^cp-\d+$/.test(point.id) || v.snapshotId !== point.id ||
      v.checkpoint !== point.id || v.treeHash !== point.treeHash ||
      v.beforeTreeHash !== point.treeHash || v.afterTreeHash !== point.treeHash ||
      v.stale !== false || v.executed !== true || v.signal !== null || v.timedOut !== false || v.error ||
      v.streamError !== false || v.stored === false || v.passed !== (v.exitCode === 0) ||
      (v.isolation === 'snapshot_copy' && v.copyTreeHash !== point.treeHash) ||
      !['snapshot_copy','source_hash_check'].includes(v.isolation) ||
      !Number.isInteger(v.exitCode) || c.complete !== true || c.checked !== c.expected ||
      c.received !== c.expected || c.missing !== 0 || c.invalid !== 0 || c.duplicates !== 0 ||
      c.unexpected !== 0 || c.truncated !== false || d.count !== c.expected ||
      !/^assertions\/[a-f0-9-]{36}\.jsonl$/.test(d.file)) return false
    const oracle = oracleFor(dir,point,a)
    if (!oracle.map || oracle.sha256 !== v.oracleSha256) return false
    const data = readBound(dir,d.file,{size:d.bytes,sha256:d.sha256})
    const rows = utf8.decode(data).split('\n')
    if (rows.pop() !== '' || rows.length !== d.count) return false
    let passed = 0
    for (const line of rows) {
      const r = JSON.parse(line)
      if (!oracle.map.has(r.id) || r.expected !== oracle.map.get(r.id) || !value(r.observed) ||
          ('claimed' in r && !value(r.claimed)) || (a.mode === 'counterexample' && !('claimed' in r)) ||
          r.passed !== matches(a.mode,r,r.expected)) return false
      oracle.map.delete(r.id)
      if (r.passed) passed++
    }
    return oracle.map.size === 0 && passed === c.passed && rows.length-passed === c.failed &&
      v.assertionStatus === (c.failed ? 'failed' : 'passed')
  } catch { return false }
}

// Process-only historical evidence remains available for human inspection.
// A truncated UI preview does not invalidate independently replayable details.
function checked(v, dir, point) {
  if (!v) return null
  if (!v.assertionMode && !v.assertionStatus && !v.details && !v.coverage && !v.oracleSha256 &&
      v.executed === undefined && v.snapshotId === undefined) {
    return {...v,assertionMode:'process',assertionStatus:'unknown',reason:'legacy_process_only',
      coverage:{complete:false},snapshotId:null,executed:null}
  }
  if (v.assertionMode === 'process' && !v.details && !v.oracleSha256 && !v.coverage?.expected &&
      (v.assertionStatus === 'unknown' || v.assertionStatus === 'not_executed')) {
    return {...v,assertionStatus:v.executed === false ? 'not_executed' : 'unknown'}
  }
  if (replay(v,dir,point)) return {...v,detailsVerified:true}
  return {...v,detailsVerified:false,coverage:{...v.coverage,complete:false},
    reason:v.coverage?.complete || v.assertionStatus === 'passed' ? 'details_unverified' : v.reason,
    assertionStatus:v.assertionStatus === 'failed' && !v.coverage?.complete ? 'failed' :
      v.executed === false ? 'not_executed' : 'unknown'}
}

function acceptable(v, point, status='passed') {
  if (!v || v.stale || v.executed === false || v.assertionStatus === 'not_executed' ||
      v.detailsVerified === false || v.stored === false) return false
  if ((!v.assertionMode || v.assertionMode === 'process') && !v.details && !v.oracleSha256 &&
      !v.coverage?.expected && (!v.assertionStatus || v.assertionStatus === 'unknown')) {
    return v.executed == null || (v.snapshotId === point.id && v.treeHash === point.treeHash &&
      v.beforeTreeHash === point.treeHash && v.afterTreeHash === point.treeHash)
  }
  return ['equal','counterexample'].includes(v.assertionMode) && v.executed === true &&
    v.snapshotId === point.id && v.treeHash === point.treeHash && v.stale === false &&
    v.coverage?.complete === true && v.assertionStatus === status && v.detailsVerified === true
}

module.exports = {validOptions,collector,checked,acceptable,replay}
