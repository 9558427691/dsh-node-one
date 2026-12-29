'use strict'
function rounded(cents){
 const floor=Math.floor(cents/100)
 const delta=cents-100*floor
 return floor+Number(delta>50 || delta===50 && floor%2===1)
}
function distribute(rows,pool){
 const shares=rows.reduce((n,r)=>n+r[6],0)
 const lines=rows.map(([key,,,,,rate,weight],slot)=>{
  const input=pool*weight
  const whole=Math.floor(input/shares)
  return {key,slot,rate,pay:whole,residual:input-whole*shares}
 })
 const order=lines.slice().sort((a,b)=>b.residual-a.residual||a.key.localeCompare(b.key))
 let rest=pool-lines.reduce((n,r)=>n+r.pay,0)
 for(const r of order)if(rest-->0)r.pay++
 return lines
}
function settle(rows,pool){
 const lines=distribute(rows,pool)
 let carried=0,paid=0
 for(const line of lines){
  const due=line.pay*line.rate+carried
  line.deduction=rounded(due)
  carried=due-line.deduction*100
  paid+=line.deduction
 }
 return {lines,paid}
}
const total=(rows,i)=>rows.reduce((a,b)=>a+b[i],0)
const read=(selector)=>(rows,pool)=>selector(settle(rows,pool),rows,pool)
module.exports={
 F1:read((_,r)=>total(r,6)),F2:read(s=>s.lines.map(x=>x.pay)),
 F3:read(s=>s.lines.map(x=>x.deduction)),F4:read(s=>s.paid),
 F5:read((_,r,p)=>r.length?p:0),F6:read(s=>s.lines.map(x=>x.pay-x.deduction))
}
