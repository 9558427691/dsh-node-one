import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

test('命令行按中文范围研究并生成只读简报',t=>{
 const dir=mkdtempSync(join(tmpdir(),'node-lab-cli-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const config=join(dir,'config.json')
 writeFileSync(config,JSON.stringify({workspace:'./data',project:'fixture',revision:'dev'}))
 const cli=fileURLToPath(new URL('./cli.mjs',import.meta.url))
 const call=(args,input)=>JSON.parse(execFileSync(process.execPath,[cli,config,...args],{input,encoding:'utf8'}))
 call(['-'],JSON.stringify({action:'gap_open',actor:'tester',id:'G',scope:'验收',title:'测试验收',evidence:'fixture'}))
 assert.equal(call(['radar','其他']).opportunities.length,0)
 assert.equal(call(['harvest','tester','其他']).action,'idle')
 assert.equal(call(['harvest','tester','验收']).seq,2)
 const report=call(['brief','验收'])
 assert.match(report.answer,/尚未对照/)
 assert.equal(report.seq,2)
 assert.equal(call(['brief','其他']).records.length,0)
 assert.equal(call(['status']).seq,2)
})
