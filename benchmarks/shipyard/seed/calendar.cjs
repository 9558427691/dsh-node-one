'use strict'
const follows=(x,y)=>x[3]+(x[1]===y[1]?0:2)<=y[2]
const compare=(a,b)=>b.gain-a.gain || a.cost-b.cost || a.keys.length-b.keys.length || a.keys.localeCompare(b.keys)
function schedule(rows){
 const sorted=rows.slice().sort((x,y)=>x[3]-y[3]||x[0].localeCompare(y[0]))
 const best=[{gain:0,cost:0,keys:''}]
 let blocked=0
 for(let i=0;i<sorted.length;i++){
  const x=sorted[i]
  let limit=0
  for(let j=0;j<i;j++){
   if(follows(sorted[j],x))limit=j+1
   else blocked++
  }
  const prev=best[limit]
  const candidate={gain:prev.gain+x[4],cost:prev.cost+x[5],keys:prev.keys+x[0]}
  best.push([best[i],candidate].sort(compare)[0])
 }
 return {...best.at(-1),blocked}
}
const read=fn=>rows=>fn(schedule(rows))
module.exports={
 B1:rows=>rows.reduce((a,r)=>a+r[4],0),B2:read(x=>x.gain),B3:read(x=>x.keys.split('')),
 B4:read(x=>x.cost),B5:read(x=>x.blocked),B6:rows=>new Set(rows.map(r=>r[1])).size
}
