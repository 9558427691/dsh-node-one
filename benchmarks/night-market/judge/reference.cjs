'use strict'
const uniq=rows=>[...new Set(rows.map(x=>x[0]))]
const forId=(rows,id)=>rows.filter(x=>x[0]===id)
const sum=arr=>arr.reduce((n,x)=>n+x,0)
const range=n=>Array.from({length:n},(_,i)=>i)
function F1(n,d){ const q=n/d;return n%d*2===d?2*Math.round(q/2):Math.round(q) }
function F2(total,rows){
 const a=rows.map(()=>0)
 while(total>0){
  const active=range(a.length).filter(i=>a[i]<rows[i][1])
  if(!active.length)break
  const all=sum(active.map(i=>rows[i][0]))
  const denom=all||active.length
  const shares=active.map(i=>[i,total*(all?rows[i][0]:1)])
  const filled=shares.filter(([i,n])=>n>=rows[i][1]*denom)
  if(filled.length){for(const [i] of filled){a[i]=rows[i][1];total-=a[i]}continue}
  for(const [i,n] of shares){a[i]=Math.floor(n/denom);total-=a[i]}
  shares.sort(([,x],[,y])=>y%denom-x%denom)
  for(let q=0;q<total;q++)a[shares[q][0]]++
  break
 }
 return a
}
function F3(a,u,r){
 const targets=[0,...r.map((_,i)=>Math.round(a*Math.min(u,sum(r.slice(0,i+1)))/u))]
 return r.map((_,i)=>targets[i+1]-targets[i])
}
function F4(b,s){for(const [t,d] of s)if(b>=t)b=Math.ceil(b*(10000-d)/10000);return b}
function F5(r){
 const valid=uniq(r).map(id=>forId(r,id).reverse().sort((a,b)=>b[1]-a[1])[0][2]).filter(n=>n!==null)
 return [valid.length,sum(valid)]
}
function F6(p,t){
 const used=new Set()
 for(const [g,v] of t){
  let j=-1
  for(let i=0;i<p.length;i++)if(!used.has(i)&&p[i]>=g&&(j<0||p[i]>p[j]))j=i
  if(j>=0){p[j]=Math.max(0,p[j]-v);used.add(j)}
 }
 return p
}
function F7(a,l,p){return p>l?0:Math.min(a,l-p)}
function F8(r){return sum(uniq(r).map(id=>forId(r,id).reduce((stock,[,a,b])=>Math.max(0,stock+a-b),0)))}
const minutes=range(1440)
function B1(r){return minutes.filter(t=>r.some(([s,e])=>(t+1440-s)%1440<(e+1440-s)%1440)).length}
const inside=(t,[s,e])=>s<=t&&t<e
function B2(r,k){return minutes.filter(t=>r.filter(s=>inside(t,s)).length>=k).length}
function B3(r,t,d){
 const clear=minutes.map(q=>!r.some(s=>inside(q,s)))
 let run=0;const clearRun=[]
 for(let i=t+1440+d-2;i>=t;i--){
  run=clear[i%1440]?run+1:0
  clearRun[i-t]=run
 }
 const pos=clearRun.slice(0,1440).findIndex(n=>n>=d)
 return pos<0?null:pos+t
}
function B4(start,step,count,r){return minutes.filter(t=>t>=start&&(t-start)%step===0&&!r.some(x=>inside(t,x))).slice(0,count)}
function ranges(arr){
 const list=[]
 for(const t of arr){if(list.at(-1)?.[1]===t)list.at(-1)[1]++;else list.push([t,t+1])}
 return list
}
function B5(r){return ranges(minutes.filter(t=>r.some(s=>inside(t,s))))}
function B6(r,k){return minutes.filter(t=>B8(r,t).length>=k).length}
function B7(r,lo,hi){return ranges(minutes.filter(t=>lo<=t&&t<hi&&!r.some(s=>inside(t,s)))).sort(([a,b],[c,d])=>(d-c)-(b-a))[0]??null}
function B8(r,t){return uniq(r.filter(([,s,e])=>s<=t&&t<e)).sort()}
function R1(c,r){
 const l=[]
 for(const [id,p] of r){
  const i=l.findIndex(x=>x[0]===id)
  if(i<0){if(p!==null)l.push([id,p])}
  else if(p===null)l.splice(i,1)
  else l[i][1]=p
 }
 return l.sort((a,b)=>b[1]-a[1]).slice(0,c).map(x=>x[0])
}
function R2(s,r){return r.filter((_,i)=>sum(r.slice(0,i+1).map(x=>x[1]))<=s).map(x=>x[0])}
function R3(r){
 let end=0;const seq=[]
 for(const [id,op] of r){
  if(op==='add'){seq.length=end;seq[end++]=id}
  if(op==='undo')end=Math.max(0,end-1)
  if(op==='redo')end=Math.min(seq.length,end+1)
 }
 return seq.slice(0,end)
}
function R4(c,r){
 let map=new Map([[0,[]]])
 for(let i=r.length-1;i>=0;i--){
  const [id,n]=r[i]
  for(const [weight,ids] of [...map]){
   const next=weight+n
   if(next<=c && (!map.has(next)||map.get(next).length>=ids.length+1))map.set(next,[id,...ids])
  }
 }
 return map.get(Math.max(...map.keys()))
}
function R5(r){
 let here=[],max=0
 for(const [id,op] of r){here=here.filter(x=>x!==id);if(op==='in')here.push(id);max=Math.max(max,here.length)}
 return max
}
function R6(r){return uniq(r).sort().map(id=>forId(r,id).sort((a,b)=>b[1]-a[1])[0]).sort((a,b)=>b[2]-a[2]).map(x=>x[0])}
function R7(r){return sum(uniq(r).map(id=>{let n=0;for(const [,op,qty] of forId(r,id)){if(op==='close')return 0;n=op==='put'?n+qty:Math.max(0,n-qty)}return n}))}
function R8(r,t,o,l){
 const done=new Set()
 return o.map(([id,n])=>{
  if(done.has(id)||!r.some(([key,s,e])=>id===key&&s<=t&&t<e))return 0
  const got=Math.min(n,l)
  if(got)done.add(id)
  l-=got
  return got
 })
}
module.exports={F1,F2,F3,F4,F5,F6,F7,F8,B1,B2,B3,B4,B5,B6,B7,B8,R1,R2,R3,R4,R5,R6,R7,R8}
