'use strict'
function reward(rows,pool){
 const weights=rows.map(x=>BigInt(x[6])),sum=weights.reduce((a,b)=>a+b,0n)
 const pay=weights.map(w=>Number(w*BigInt(pool)/sum))
 const remainders=weights.map(w=>Number(w*BigInt(pool)%sum))
 const order=rows.map((r,i)=>i).sort((a,b)=>remainders[b]-remainders[a]||rows[a][0].localeCompare(rows[b][0]))
 const rest=pool-pay.reduce((a,b)=>a+b,0)
 for(const i of order.slice(0,rest))pay[i]++
 let n=0,prior=0
 const deductions=pay.map((amt,i)=>{
  n+=amt*rows[i][5]
  const rounded=n%100===50?2*Math.round(n/200):Math.round(n/100)
  const d=rounded-prior
  prior=rounded
  return d
 })
 return [Number(sum),pay,deductions,prior,pay.reduce((a,b)=>a+b,0),pay.map((p,i)=>p-deductions[i])]
}
const fit=(a,b)=>a[3]+2*Number(a[1]!==b[1])<=b[2]
function plan(rows){
 const sorted=rows.slice().sort((a,b)=>a[2]-b[2])
 let best={gain:0,cost:0,ids:''}
 function visit(i,prev,gain,cost,ids){
  if(i===sorted.length){
   const a=best
   if(gain>a.gain||gain===a.gain&&(cost<a.cost||cost===a.cost&&(ids.length<a.ids.length||ids.length===a.ids.length&&ids<a.ids)))best={gain,cost,ids}
   return
  }
  const r=sorted[i]
  visit(i+1,prev,gain,cost,ids)
  if(!prev||fit(prev,r))visit(i+1,r,gain+r[4],cost+r[5],ids+r[0])
 }
 visit(0,null,0,0,'')
 let clashes=0
 rows.forEach((r,i)=>rows.slice(0,i).forEach(x=>{if(!fit(r,x)&&!fit(x,r))clashes++}))
 return [rows.reduce((s,r)=>s+r[4],0),best.gain,[...best.ids],best.cost,clashes,new Set(rows.map(r=>r[1])).size]
}
function replay(log,pool){
 const all=[...new Set(log.map(x=>x[2][0]))].sort()
 const rev=[],live=[]
 let cancelled=0
 for(const id of all){
  let last=-1,entry=null
  for(const [i,[v,op,r]] of log.entries()){
   if(r[0]!==id||v<last)continue
   last=v
   if(op==='set')entry={at:entry?.at??i,row:r}
   else if(entry){cancelled++;entry=null}
  }
  rev.push([id,last])
  if(entry)live.push(entry)
 }
 const rows=live.sort((a,b)=>a.at-b.at).map(x=>x.row)
 const b=plan(rows),selected=rows.filter(r=>b[2].includes(r[0]))
 const paid=reward(selected,pool)[5]
 return [rev,rows.map(r=>r[0]),b[0],b[2],selected.map((r,i)=>[r[0],paid[i]]),cancelled]
}
for(let i=0;i<6;i++){
 exports['F'+(i+1)]=(r,p)=>reward(r,p)[i]
 exports['B'+(i+1)]=r=>plan(r)[i]
 exports['R'+(i+1)]=(l,p)=>replay(l,p)[i]
}
