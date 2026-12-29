'use strict'
const fs=require('node:fs'),path=require('node:path')
const functions={...require('./fees.cjs'),...require('./calendar.cjs'),...require('./roster.cjs')}
const checks={F1:[7,2],F2:[11,[[2,9],[3,8]]],F3:[20,5,[1,2]],F5:[[['A',1,40],['A',2,60]]],
 B1:[[[1435,2],[0,4]]],B3:[[[5,10]],2,5],B4:[0,5,3,[[5,10]]],B6:[[['A',3,8],['B',2,6]],2],
 R1:[1,[['A',1],['B',2]]],R3:[[['A','add'],['B','add'],['A','undo']]],R4:[5,[['B',2],['C',3],['A',4]]],R8:[[['A',3,5]],3,[['A',7],['B',2]],6]}
const emit=process.argv.includes('--emit')
const oracle=emit?null:fs.readFileSync(path.join(__dirname,'oracle.jsonl'),'utf8').trim().split(/\r?\n/).map(v=>JSON.parse(v))
for(const [id,args] of Object.entries(checks)){
 const v=functions[id](...args),observed=Array.isArray(v)?JSON.stringify(v):v
 if(emit)console.log(JSON.stringify({id,observed}))
 else {
  const expected=oracle.find(x=>x.id===id).expected
  if(observed!==expected)process.exitCode=1
  console.log(id,observed===expected?'OK':'FAIL',{observed,expected})
 }
}
