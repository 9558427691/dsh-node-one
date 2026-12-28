#!/usr/bin/env node
import {execute} from './learning/connect.js'
import {run} from './ledger.js'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const json=file=>JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
function request(conf,input,extra){
  if(conf==='answer')return run({},{...json(!input||input==='-'?0:input),action:'answer'})
  if(!conf||conf==='help')return run({},{action:'help',topic:input})
  const cfg=json(conf)
  for(const key of ['workspace','lineage'])if(cfg[key])cfg[key]=resolve(dirname(resolve(conf)),cfg[key])
  if(input==='report'){
    const snapshot=run(cfg,{action:'status'})
    const html=readFileSync(fileURLToPath(new URL('./lab.html',import.meta.url)),'utf8')
    const target=resolve(extra||'lab.local.html')
    const encoded=JSON.stringify(snapshot).replaceAll('<','\\u003c')
    writeFileSync(target,html.replace('/*SNAPSHOT*/null',()=>encoded),{flag:'wx',mode:0o600})
    return {ok:true,target,notice:'包含项目数据的本地只读快照，请勿直接公开'}
  }
  if(input==='export'){
    const {packet}=run(cfg,{action:'skill_export',id:extra,label:process.argv[5]})
    return packet
  }
  let a
  if(!input)a={action:'status'}
  else if(input==='-')a=json(0)
  else if(input==='harvest')a={action:input,actor:extra,scope:process.argv.slice(5).find(x=>x!=='--online'),online:process.argv.slice(5).includes('--online')}
  else if(input==='help')a={action:input,topic:extra}
  else if(['inspect','history'].includes(input))a={action:input,id:extra}
  else if(['brief','route','handoff','catalog','recall'].includes(input))a={action:input,scope:extra,situation:process.argv[5]}
  else if(input==='radar')return execute(cfg,{action:input,scope:extra})
  else if(['status','signals','review_plan'].includes(input))a={action:input}
  else a=json(input)
  return execute(cfg,a)
}
try{
 const value=await request(...process.argv.slice(2))
 process.stdout.write(JSON.stringify(value,null,2)+'\n')
}catch(e){
 console.error(JSON.stringify({ok:false,error:e.message}))
 process.exitCode=1
}
