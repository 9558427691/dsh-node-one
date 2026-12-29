'use strict'
const {B1,B3}=require('./calendar.cjs')
const {F6}=require('./fees.cjs')
function materialize(log){
 const revisions=new Map(),active=new Map()
 let cancelled=0
 for(const [rev,op,item] of log){
  const id=item[0],last=revisions.get(id)
  if(last>rev)continue
  revisions.set(id,rev)
  if(op==='drop'){
   if(active.delete(id))cancelled++
  }else if(last!==rev||active.has(id))active.set(id,item)
 }
 return {rows:[...active.values()],revisions:[...revisions].sort(([a],[b])=>a.localeCompare(b)),cancelled}
}
function audit(log,pool){
 const view=materialize(log)
 const chosen=B3(view.rows)
 const rows=chosen.map(id=>view.rows.find(r=>r[0]===id))
 const net=F6(rows,pool)
 const amounts=new Map(chosen.map((id,i)=>[id,net[i]]))
 return {...view,chosen,awards:view.rows.filter(r=>amounts.has(r[0])).map(r=>[r[0],amounts.get(r[0])])}
}
const read=fn=>(log,pool)=>fn(audit(log,pool))
module.exports={
 R1:read(x=>x.revisions),R2:read(x=>x.rows.map(r=>r[0])),R3:read(x=>B1(x.rows)),
 R4:read(x=>x.chosen),R5:read(x=>x.awards),R6:read(x=>x.cancelled)
}
