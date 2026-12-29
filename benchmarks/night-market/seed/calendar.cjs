'use strict'
function B1(arcs){
 const ranges=arcs.flatMap(([a,b])=>a<b?[[a,b]]:[[0,b],[a,1440]])
 return B5(ranges).reduce((n,[s,e])=>n+e-s,0)
}
function B2(slots,k){
 const delta=new Int32Array(1441)
 for(const [s,e] of slots){delta[s]++;delta[e]--}
 let count=0,time=0
 for(let i=0;i<1440;i++){count+=delta[i];if(count>=k)time++}
 return time
}
function B3(slots,t,d){
 const spans=B5(slots)
 let cursor=t
 for(let day=0;day<2;day++){
  for(const [s,e] of spans){
   const start=day*1440+s,end=day*1440+e
   if(cursor>=t+1440)return null
   if(end<=cursor)continue
   if(start>=cursor+d)return cursor
   cursor=end
  }
 }
 return cursor<t+1440?cursor:null
}
function B4(start,step,count,blocks){
 const answer=[]
 const busy=B5(blocks)
 let t=start
 for(const [s,e] of busy){
  while(t<s && answer.length<count){answer.push(t);t+=step}
  if(t>=s && t<e)t=e
 }
 while(t<1440 && answer.length<count){answer.push(t);t+=step}
 return answer
}
function B5(slots){
 const out=[]
 for(const [s,e] of slots.slice().sort((x,y)=>x[0]-y[0])){
  const last=out.at(-1)
  if(!last||last[1]<s)out.push([s,e])
  else last[1]=Math.max(last[1],e)
 }
 return out
}
function B6(rows,k){
 const endpoints=rows.flatMap(([id,s,e])=>[[s,id,1],[e,id,-1]])
 endpoints.sort((a,b)=>a[0]-b[0]||a[2]-b[2])
 let prev=0,minutes=0
 const active=new Set()
 for(const [t,id,kind] of endpoints){
  if(active.size>=k)minutes+=t-prev
  if(kind>0)active.add(id)
  else active.delete(id)
  prev=t
 }
 return minutes
}
function B7(slots,lo,hi){
 let cursor=lo,best=0,found=null
 for(const [s,e] of [...B5(slots),[hi,hi]]){
  const gap=Math.min(s,hi)-cursor
  if(gap>best){best=gap;found=[cursor,cursor+gap]}
  cursor=Math.max(cursor,e)
  if(cursor>=hi)break
 }
 return found
}
function B8(rows,t){
 return [...new Set(rows.filter(([,s,e])=>s<=t&&t<e).map(([id])=>id))].sort()
}
module.exports={B1,B2,B3,B4,B5,B6,B7,B8}
