import {run} from './ledger.js'
import {apply} from './index.js'
import assert from 'node:assert/strict'
import test from 'node:test'
const extra={kind:'boundary',conclusion:'当前只测了桌面端。',basis:'Chromium 桌面探针记录',impact:'移动端仍需单独验证'}
const call=(...additions)=>run({}, {action:'answer',body:'修复通过。',additions})
test('有边界信息则保留，且不重复',()=>assert.equal(call(extra,extra).answer,'修复通过。\n\n当前只测了桌面端。'))
test('删掉追问和邀请，不新增收尾',()=>{
 for(const conclusion of ['下一步该怎么做？','如果你愿意，我可以继续。','你怎么看','修复通过！'])
 assert.equal(call({...extra,conclusion}).answer,'修复通过。')
})
test('没有增量说明或证据则省略',()=>{
 assert.equal(call({...extra,basis:''},{...extra,impact:''},{...extra,kind:'repeat'}).kept,0)
})
test('用户要求保留的问句不改写',()=>{
 const body='采访原文：你为什么选择这个方案？'
 const r=run({},{action:'answer',body})
 assert.equal(r.answer,body);assert.equal(r.warnings.length,1)
})
test('模拟宿主创建时注入约定，工具无工作区可用',async()=>{
 let created,tool,received
 const ctx={tools:{register:t=>tool=t},skills:{register(){}},on:(name,fn)=>{assert.equal(name,'agent/created');created=fn}}
 apply(ctx)
 await created({agent:{inject:x=>received=x.content[0].text}})
 assert.match(received,/先自行判断/)
 assert.equal((await tool.execute({action:'answer',body:'完成。'})).answer,'完成。')
 created=null;apply(ctx,{answerPolicy:false});assert.equal(created,null)
})

test('保留带限定的结论与正文之间的差异',()=>{
 const body='旧版不支持自动重试。新版的行为如下。'
 const r=run({},{action:'answer',body,additions:[{...extra,conclusion:'支持自动重试。'},{...extra,conclusion:'旧版不支持自动重试！'}]})
 assert.equal(r.answer,body+'\n\n支持自动重试。')
 assert.equal(r.warnings.length,1)
})
test('拒绝换标点复用依据和邀请式收尾',()=>{
 assert.equal(call({...extra,impact:extra.basis+'。'},{...extra,conclusion:'还需要我接着做吗'}).kept,0)
})
