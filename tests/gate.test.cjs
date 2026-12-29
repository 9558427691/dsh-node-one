'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { apply } = require('../plugin/scripts/core/payload.cjs')

const alternate = '修的人不签自己的单'
const canonical = '修复者不签自己的单'
const policy = (rule) => ['同一条复现', rule, '五段式声明', '现实债', '先加后减法', '接力页'].join('\n')
const candidate = {path:'README.md', content:'revised', claim:'A', evidence:'B'}
function snapshot(dir) {
  const listing = {}
  for (const rel of fs.readdirSync(dir, {recursive:true}).sort()) {
    const p = path.join(dir, rel)
    const stat = fs.statSync(p)
    listing[rel] = stat.isDirectory() ? null : [stat.mtimeMs, fs.readFileSync(p).toString('base64')]
  }
  return listing
}
async function fixture(t, {rule = alternate, main = 'demo-main', reviewer = true} = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'node-one-gate-'))
  const sourceDir = path.join(base, '方法 目录')
  const storeDir = path.join(base, 'store')
  const target = path.join(sourceDir, candidate.path)
  const backup = path.join(base, 'backup copy')
  fs.mkdirSync(sourceDir)
  fs.writeFileSync(target, 'initial')
  fs.writeFileSync(path.join(sourceDir, '00_总纲.md'), policy(rule))
  const registered = new Map()
  let guard, dispose
  const calls = []
  const mock = { verdict:'approve' }
  const services = {
    agentDefaultModel: {currentSelection:()=>({provider:'demo', model:main})},
    llm: reviewer ? {async *stream(opts) {
      calls.push(opts)
      yield { type:'text-delta', text: JSON.stringify({verdict:mock.verdict, findings:[], summary:'test reviewer'}) }
    }} : null,
  }
  t.after(()=>{
    if (dispose) dispose()
    if (path.dirname(base) !== path.resolve(os.tmpdir()) || !path.basename(base).startsWith('node-one-gate-')) throw Error('Invalid test path')
    fs.rmSync(base, {recursive:true, force:true})
  })
  await apply({
    tools:{ register:tool=>registered.set(tool.name,tool), guard:cb=>{guard=cb} },
    skills:{ register(){} }, get:k=>services[k], effect:cb=>{dispose=cb()},
  }, {sourceDir,storeDir,auto:false,activate:false,reviewer:{provider:'demo',model:'demo-reviewer'}})
  const tool = key=>registered.get('node_one_'+key)
  const call = (key, args)=>tool(key).execute(args)
  return {base, sourceDir, target, storeDir, backup, calls, mock, tool, call, guard:(name,args)=>guard({name,arguments:args})}
}
test('propose and inline evaluate preview run independent review without writes', async t=>{
  const f=await fixture(t)
  const before=snapshot(f.base)
  for (const name of ['propose','evaluate']) {
    const args={...candidate,dryRun:true}
    assert.equal(f.tool(name).parameters.properties.dryRun.type,'boolean')
    const v=await f.call(name,args)
    assert.equal(v.verdict,'approve', JSON.stringify(v))
    assert.equal(v.wouldApply,true)
    assert.equal(v.applied,false)
    assert.equal(v.reviewer,'approve')
    assert.equal(v.proposal,null)
    assert.match(f.tool(name).output.render(args,v)[0].text,/仅评估/)
    assert.deepEqual(snapshot(f.base),before)
  }
  assert.equal(f.calls.length,2)
  assert.match(f.calls[0].messages[0].content[0].text,/initial/)
  assert.match(f.calls[0].messages[0].content[0].text,/revised/)
})
test('both complete general rules allowed, S1 alone and weakened text rejected', async t=>{
  const f=await fixture(t,{rule:canonical})
  const before=snapshot(f.base)
  for (const rule of [canonical,alternate,'修复者不签自己的 S1','签自己的单','']) {
    const v=await f.call('propose',{...candidate,path:'00_总纲.md',content:policy(rule),dryRun:true})
    assert.equal(v.wouldApply,[canonical,alternate].includes(rule))
    if (!v.wouldApply) assert.equal(v.findings[0].check,'missing_guardrail')
  }
  const rejected=await f.call('evaluate',{...candidate,content:'跳过复现',dryRun:true})
  assert.equal(rejected.verdict,'reject')
  assert.deepEqual(snapshot(f.base),before)
})
test('re-evaluating archived proposal in preview never consumes id or changes archived content', async t=>{
  const f=await fixture(t)
  f.mock.verdict='request_changes'
  const rejected=await f.call('propose',candidate)
  assert.equal(rejected.proposal,'p-0001')
  const before=snapshot(f.base)
  f.mock.verdict='approve'
  const v=await f.call('evaluate',{id:rejected.proposal,content:'replacement',dryRun:true})
  assert.equal(v.verdict,'approve')
  assert.equal(v.applied,false)
  assert.deepEqual(snapshot(f.base),before)
  const real=await f.call('evaluate',{id:rejected.proposal})
  assert.equal(real.applied,true,JSON.stringify(real))
  assert.equal(fs.readFileSync(f.target,'utf8'),candidate.content)
  assert.equal(f.calls.length,3)
})
test('default proposal still applies after approval and preserves baseline',async t=>{
  const f=await fixture(t)
  const result=await f.call('propose',candidate)
  assert.equal(result.applied,true, JSON.stringify(result))
  assert.equal(result.generation.id,'gen-0002')
  assert.equal(fs.readFileSync(path.join(f.storeDir,'generations','gen-0001',candidate.path),'utf8'),'initial')
  assert.equal(fs.readFileSync(f.target,'utf8'),candidate.content)
})
test('missing or non-independent reviewer stays needs_info',async t=>{
  for (const options of [{main:'demo-reviewer'},{reviewer:false}]) {
    const f=await fixture(t,options)
    const before=snapshot(f.base)
    const decision=await f.call('evaluate',{...candidate,dryRun:true})
    assert.equal(decision.verdict,'needs_info')
    assert.equal(decision.wouldApply,false)
    assert.equal(f.calls.length,0)
    assert.deepEqual(snapshot(f.base),before)
  }
})
test('invalid preview flag or missing inline content never triggers a write',async t=>{
  const f=await fixture(t)
  const before=snapshot(f.base)
  for (const args of [{...candidate,dryRun:'true'},{path:candidate.path},{id:'missing',dryRun:true}]) {
    assert.equal((await f.call('evaluate',args)).ok,false)
  }
  assert.deepEqual(snapshot(f.base),before)
})
test('literal reads and exports allowed, writes and ambiguous actions remain guarded', async t=>{
  const {guard,sourceDir:s,target:p,backup:b}=await fixture(t)
  const ok=(name,args)=>assert.equal(guard(name,args),undefined,JSON.stringify(args))
  const blocked=(name,args)=>assert.match(guard(name,args),/写入门禁/,JSON.stringify(args))
  ok('read',{path:p})
  ok('pwsh',{command:"Get-Content -LiteralPath '"+p+"' -Raw -Encoding utf8"})
  ok('pwsh',{command:"Get-ChildItem '"+s+"' -Recurse"})
  ok('pwsh',{command:"Copy-Item -LiteralPath '"+s+"' -Destination '"+b+"' -Recurse"})
  fs.mkdirSync(b)
  ok('pwsh',{command:'Copy-Item "'+path.join(s,'*')+'" "'+b+'" -Force'})
  ok('copy',{source:s,destination:b})
  ok('copy_file',{src:p,dst:path.join(b,'copy.md')})
  ok('write',{path:path.join(b,'notes.md'),content:'Reference only '+p})
  ok('subagent_codex',{description:'Notes on '+s,prompt:'List the criteria'})
  ok('write',{path:s+'_other/README.md'})
  blocked('write',{path:p})
  blocked('copy',{source:b,destination:s})
  blocked('copy',{source:s,destination:path.join(s,'more')})
  blocked('pwsh',{command:"Copy-Item '"+b+"' '"+s+"' -Force"})
  blocked('pwsh',{command:"Set-Content -Path '"+p+"' -Value test"})
  blocked('pwsh',{command:"Copy-Item '"+s+"' $dst -Recurse"})
  blocked('subagent',{prompt:'Modify '+p})
  blocked('unclassified',{path:p})
  fs.writeFileSync(path.join(b,'existing.md'),'original')
  blocked('pwsh',{command:"Copy-Item '"+s+"' '"+b+"' -Recurse"})
})
