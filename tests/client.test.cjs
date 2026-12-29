'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const source = fs.readFileSync(require.resolve('../plugin/client.js'),'utf8')
const settle = () => new Promise(resolve => setImmediate(resolve))

// A synchronous hook renderer to test the module contract and the event handlers.
// Native focus, layout and dialog stacking still require the desktop app.
async function fixture(){
  let cursor = 0, init = true, Panel, spec, module, dialogOpen = false
  const data = [], updates = [], refs = {
    10:{type:'object',dict:{nodeOneRevision:9}},
    9:{type:'union',list:[7,8,6,5],meta:{default:'r0005'}}
  }
  for(const [number,id,version] of [[7,'r0001','1.8.0'],[8,'r0002','1.12.1'],[6,'r0003','1.12.1'],[5,'r0005','1.12.2']]){
    refs[number]={type:'const',value:id,meta:{nodeOne:{id,version,verified:number!==7,note:'记录 '+number,changed:12,time:'2026-12-29T01:02:03.000Z'}}}
  }
  const form={ns:'node-entry',revision:18,value:{nodeOneRevision:'r0005'},schema:{refs,uid:10}}
  const settings={
    describe:async()=>({ok:true,value:{writable:true,namespaces:[{ns:'other'},form]}}),
    update:async(ns,patch,revision)=>{
      updates.push([ns,{...patch},revision])
      form.value={...patch};form.revision++
      return {ok:true}
    }
  }
  const React={
    createElement:(type,props,...children)=>{
      if(type==='dialog')props.ref.current={
        get open(){return dialogOpen},showModal(){dialogOpen=true},close(){dialogOpen=false}
      }
      if(type==='input'&&props.ref)props.ref.current={focus(){}}
      return {type,props:props||{},children:children.flat().filter(v=>!!v)}
    },
    useState:v=>{
      const i=cursor++
      if(init)data[i]=v
      return [data[i],x=>{data[i]=x}]
    },
    useRef:v=>{
      const i=cursor++
      if(init)data[i]={current:v}
      return data[i]
    },
    useEffect:fn=>{if(init)fn()}
  }
  vm.runInNewContext(source,{window:{__ModuleLoader__:{load:def=>{module=def}}}})
  assert.equal(module.id,'dsh-node-one')
  const extension=module.factory(name=>{assert.equal(name,'react');return React})
  assert.ok(extension.inject.includes('remote:settings'))
  extension.apply({slots:{
    inject:(key,fn)=>{assert.equal(key,'plugins.tab');fn()},
    register:(s,p)=>{spec=s;Panel=p}
  },remote:{settings}})
  assert.equal(spec.label(),'节点一代 · 技能')
  function render(){
    cursor=0
    const tree=Panel()
    init=false
    const elements=[]
    function visit(node){if(typeof node==='object'){elements.push(node);node.children.forEach(visit)}}
    visit(tree)
    const checkbox=elements.find(n=>n.props.type==='checkbox')
    const radios=elements.filter(n=>n.props.type==='radio')
    const button=label=>elements.find(n=>n.type==='button'&&n.children.includes(label))
    return {checkbox,radios,button,dialog:elements.find(n=>n.type==='dialog'),alerts:elements.filter(n=>n.props.role==='alert')}
  }
  const open=async()=>{render().checkbox.props.onChange({target:{checked:true}});await settle();return render()}
  render();await settle()
  return {render,open,form,settings,updates,visible:()=>dialogOpen}
}
test('默认关闭，勾选后弹窗，同版多记录可选，Esc 和取消不会改设置',async()=>{
  const f=await fixture()
  assert.equal(f.render().checkbox.props.checked,false)
  assert.equal(f.visible(),false)
  let panel=await f.open()
  assert.ok(f.visible()&&panel.checkbox.props.checked)
  assert.deepEqual(panel.radios.map(n=>[n.props.value,n.props.disabled]),[['r0005',true],['r0003',false],['r0002',false],['r0001',true]])
  assert.ok(panel.button('确认切换').props.disabled)
  panel.dialog.props.onCancel({preventDefault(){}})
  assert.equal(f.visible(),false)
  assert.equal(f.render().checkbox.props.checked,false)
  panel=await f.open()
  panel.radios[1].props.onChange()
  f.render().button('取消').props.onClick()
  assert.equal(f.render().checkbox.props.checked,false)
  assert.equal(f.updates.length,0)
})
test('确认切换仅写一次，附修订号并回读配置后复位',async()=>{
  const f=await fixture()
  const panel=await f.open()
  panel.radios[2].props.onChange()
  const submit=f.render().button('确认切换').props
  assert.equal(submit.disabled,false)
  await Promise.all([submit.onClick(),submit.onClick()])
  assert.deepEqual(f.updates,[['node-entry',{nodeOneRevision:'r0002'},18]])
  assert.equal(f.visible(),false)
  assert.equal(f.render().checkbox.props.checked,false)
  assert.equal(f.render().radios[2].props.disabled,true)
})
test('冲突和回读不一致均保留弹窗并要求刷新，禁止盲重试',async()=>{
  for(const ok of [false,true]){
    const f=await fixture()
    f.settings.update=async()=>({ok,error:{message:'revision conflict'}})
    const panel=await f.open()
    panel.radios[1].props.onChange()
    await f.render().button('确认切换').props.onClick()
    assert.equal(f.visible(),true)
    const next=f.render()
    assert.equal(next.alerts.length,1)
    assert.equal(next.button('确认切换').props.disabled,true)
    assert.equal(next.radios.length,0)
  }
})
test('只读模式禁用所有版本，丢失元数据时停止操作',async()=>{
  const f=await fixture()
  f.settings.describe=async()=>({ok:true,value:{writable:false,namespaces:[f.form]}})
  const first=await f.open()
  assert.equal(first.radios.length,4)
  assert.ok(first.radios.every(n=>n.props.disabled))
  first.button('取消').props.onClick()
  f.settings.describe=async()=>({ok:true,value:{writable:true,namespaces:[]}})
  const second=await f.open()
  assert.equal(second.radios.length,0)
  assert.equal(second.alerts.length,1)
})
