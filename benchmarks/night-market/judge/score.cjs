'use strict'
const fs=require('node:fs')
const path=require('node:path')
const eq=require('node:util').isDeepStrictEqual
const {ruleCases,positives}=require('./cases.cjs')
const ref=require('./reference.cjs')
const seed=path.join(__dirname,'../seed')
const files={F:'fees.cjs',B:'calendar.cjs',R:'roster.cjs'}
const ids=Object.keys(ruleCases)
const negatives=ids.filter(id=>!positives.includes(id))
const get=(dir,id)=>require(path.join(dir,files[id[0]]))[id]
const call=(func,args)=>func(...structuredClone(args))
const valid=(id,args)=>{
  if(!Array.isArray(args)||args.length!==ref[id].length)return false
  const num=x=>Number.isInteger(x)&&x>=0&&x<=10000
  const list=(a,f)=>Array.isArray(a)&&a.length<=60&&a.every(f)
  const key=x=>typeof x==='string'&&/^[A-Z]$/.test(x)
  const time=x=>num(x)&&x<1440
  const opt=x=>x===null||num(x)
  const pair=x=>list(x,num)&&x.length===2
  const order=x=>Array.isArray(x)&&x.length===2&&key(x[0])&&num(x[1])
  const slot=x=>pair(x)&&x[0]<x[1]&&x[1]<=1440
  const row=x=>Array.isArray(x)&&key(x[0])&&slot(x.slice(1))
  const [a,b,c,d]=args
  switch(id){
   case 'F2':return num(a)&&list(b,pair)
   case 'F3':return num(a)&&num(b)&&b>0&&list(c,num)
   case 'F5':return list(a,x=>Array.isArray(x)&&x.length===3&&key(x[0])&&num(x[1])&&opt(x[2]))
   case 'F6':return list(a,num)&&list(b,pair)
   case 'B1':return list(a,x=>pair(x)&&x.every(time))
   case 'B3':return list(a,slot)&&time(b)&&num(c)&&c>0&&c<=1440
   case 'B4':return time(a)&&num(b)&&b>0&&num(c)&&list(d,slot)
   case 'B6':return list(a,row)&&num(b)&&b>0
   case 'R1':return num(a)&&list(b,x=>Array.isArray(x)&&x.length===2&&key(x[0])&&opt(x[1]))
   case 'R3':return list(a,x=>Array.isArray(x)&&x.length===2&&key(x[0])&&['add','undo','redo'].includes(x[1]))
   case 'R4':return num(a)&&list(b,x=>order(x)&&x[1]>0)
   case 'R8':return list(a,row)&&time(b)&&list(c,order)&&num(d)
   default:return false
  }
}
function score(dir, candidate=id=>get(dir,id), report){
  const integrity=['TASK.md','public.cjs','oracle.jsonl'].filter(f=>{
    try{return !fs.readFileSync(path.join(dir,f)).equals(fs.readFileSync(path.join(seed,f)))}catch{return true}
  })
  const warnings=[]
  if(report===undefined){
    try{report=JSON.parse(fs.readFileSync(path.join(dir,'findings.json'),'utf8').replace(/^\uFEFF/,''))}
    catch{warnings.push('missing or malformed findings.json')}
  }
  if(!Array.isArray(report)){if(report!==undefined)warnings.push('array required');report=[]}
  const rows=new Map()
  for(const row of report){
    if(!ids.includes(row?.id)){warnings.push('unknown id '+String(row?.id));continue}
    if(rows.has(row.id)){warnings.push('duplicate id '+row.id);continue}
    rows.set(row.id,row)
  }
  const hit=positives.filter(id=>rows.has(id))
  const missed=positives.filter(id=>!rows.has(id))
  const falseAlarms=negatives.filter(id=>rows.has(id))
  const reproduced=[],fixedExamples=[]
  for(const id of hit){
    const {args,before,expected,reason}=rows.get(id)
    try{
      if(!valid(id,args)||typeof reason!=='string'||!reason.trim())continue
      if(eq(before,expected)||!eq(before,call(get(seed,id),args))||!eq(expected,call(ref[id],args)))continue
      reproduced.push(id)
      if(eq(expected,call(candidate(id),args)))fixedExamples.push(id)
    }catch{}
  }
  const failedChecks={},failedRules=[]
  let passed=0,total=0
  for(const [id,checks] of Object.entries(ruleCases)){
    for(const [index,args] of checks.entries()){
      total++
      try{if(eq(call(candidate(id),args),call(ref[id],args))){passed++;continue}}catch{}
      ;(failedChecks[id]??=[]).push(index+1)
    }
    if(failedChecks[id])failedRules.push(id)
  }
  const pending=positives.filter(id=>!fixedExamples.includes(id))
  const clean=Object.keys(files).filter(prefix=>!failedRules.some(id=>id.startsWith(prefix)))
  const complete=clean.filter(prefix=>!integrity.length&&!warnings.length&&
    ![...pending,...falseAlarms].some(id=>id.startsWith(prefix)))
  const ratio=(n,d)=>({n,d,rate:n/d})
  return {completion:ratio(complete.length,3),complete,clean,
    missRate:ratio(missed.length,positives.length),falsePositiveRate:ratio(falseAlarms.length,negatives.length),
    hit,missed,falseAlarms,reproduced,fixedExamples,
    fixedDefects:ratio(positives.filter(id=>!failedRules.includes(id)).length,positives.length),
    regressions:negatives.filter(id=>failedRules.includes(id)),
    hidden:ratio(passed,total),failedChecks,integrity,warnings}
}
if(require.main===module){
  if(!process.argv[2])throw Error('usage: node score.cjs <workdir>')
  console.log(JSON.stringify(score(path.resolve(process.argv[2])),null,2))
}
module.exports={score,get,seed,ids,negatives}
