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
  const finite=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max
  const row=x=>Array.isArray(x)&&x.length===7&&typeof x[0]==='string'&&/^[A-Z]$/.test(x[0])&&finite(x[1],2)&&finite(x[2],48)&&finite(x[3],48)&&x[2]<x[3]&&finite(x[4],50)&&finite(x[5],50)&&finite(x[6],1e9)&&x[6]>0
  const [rows,pool]=args
  if(!Array.isArray(rows)||id[0]!=='B'&&!finite(pool,1e9))return false
  if(id[0]==='R')return rows.length<=30&&rows.every(e=>Array.isArray(e)&&e.length===3&&finite(e[0],9)&&['set','drop'].includes(e[1])&&row(e[2]))&&new Set(rows.map(e=>e[2][0])).size<=12
  return rows.length<=12&&rows.every(row)&&new Set(rows.map(x=>x[0])).size===rows.length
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
