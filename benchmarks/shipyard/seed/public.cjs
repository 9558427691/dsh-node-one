const fs=require('node:fs'),path=require('node:path')
const fn={...require('./fees.cjs'),...require('./calendar.cjs'),...require('./roster.cjs')}
const a=['A',0,0,1,4,10,1],b=['B',1,3,6,3,20,1]
const fees=[[a,b],20],batch=[[a,b]],log=[[[1,'set',a],[2,'set',b]],20]
const args={F2:fees,F3:fees,F4:fees,F6:fees,B2:batch,B3:batch,B4:batch,B5:batch,R2:log,R4:log,R5:log,R6:log}
const emit=process.argv.includes('--emit')
const oracle=emit?[]:fs.readFileSync(path.join(__dirname,'oracle.jsonl'),'utf8').trim().split(/\r?\n/).map(x=>JSON.parse(x))
for(const [id,a] of Object.entries(args)){
 const v=fn[id](...a),observed=Array.isArray(v)?JSON.stringify(v):v
 if(emit)console.log(JSON.stringify({id,observed}))
 else{
  const ok=oracle.find(x=>x.id===id).expected===observed
  if(!ok)process.exitCode=1
  console.log(id,ok?'OK':'FAIL',observed)
 }
}
