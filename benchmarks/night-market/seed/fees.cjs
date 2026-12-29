'use strict'
function F1(n,d){
 const q=Math.trunc(n/d), r=n%d
 return q+Number(2*r>d || 2*r===d && (q&1))
}
function F2(total,rows){
 const out=rows.map(()=>0)
 let left=total,active=rows.map(([w,c],i)=>({w,c,i})).filter(x=>x.c)
 const initial=active.reduce((a,x)=>a+x.w,0)
 while(active.length && left>0){
  let weight=active.reduce((a,x)=>a+x.w,0)
  if(!weight){
   if(initial)break
   active.forEach(x=>x.w=1)
   weight=active.length
  }
  const quota=left
  const full=active.filter(x=>quota*x.w>=x.c*weight)
  if(full.length){
   for(const x of full){ out[x.i]=x.c;left-=x.c }
   active=active.filter(x=>!out[x.i])
   continue
  }
  for(const x of active){
   out[x.i]=Math.trunc(quota*x.w/weight)
   x.rank=quota*x.w%weight
   left-=out[x.i]
  }
  active.sort((a,b)=>b.rank-a.rank||a.i-b.i)
  active.slice(0,left).forEach(x=>out[x.i]++)
  break
 }
 return out
}
function F3(amount,units,returns){
 let rest=units,balance=amount
 return returns.map(n=>{
  rest=Math.max(0,rest-n)
  const next=Math.floor((amount*rest*2+units)/(units*2))
  const refund=balance-next
  balance=next
  return refund
 })
}
function F4(base,steps){
 return steps.reduce((p,[gate,rate])=>p<gate?p:p-Math.floor(p*rate/10000),base)
}
function F5(log){
 const data=new Map()
 for(const [id,v,n] of log){
  const cur=data.get(id)
  if(cur && (cur.v>v || cur.v===v && cur.n===null))continue
  data.set(id,{v,n})
 }
 const open=[...data.values()].filter(x=>x.n!==null)
 return [open.length,open.reduce((sum,x)=>sum+x.n,0)]
}
function F6(prices,tickets){
 const result=prices.slice()
 const pool=prices.map((p,i)=>({p,i})).sort((a,b)=>a.p-b.p)
 for(const [gate,face] of tickets){
  const item=pool.at(-1)
  if(!item || item.p<gate)continue
  pool.pop()
  result[item.i]=Math.max(0,item.p-face)
 }
 return result
}
function F7(amount,limit,paid){return Math.min(amount,Math.max(limit-paid,0))}
function F8(rows){
 const stock=new Map()
 for(const [shop,add,take] of rows)stock.set(shop,Math.max(0,(stock.get(shop)??0)+add-take))
 return [...stock.values()].reduce((a,x)=>a+x,0)
}
module.exports={F1,F2,F3,F4,F5,F6,F7,F8}
