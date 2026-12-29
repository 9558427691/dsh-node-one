// Browser half of dsh-node-one. All writes go through the Host settings service.
window.__ModuleLoader__.load({
  id: 'dsh-node-one',
  factory(require) {
    const React = require('react')
    const { createElement: h, useState, useRef, useEffect } = React
    const title = '节点一代 · 技能'
    const field = 'nodeOneRevision'
    const text = (value, fallback = '') => typeof value === 'string' && value.trim() ? value.trim() : fallback
    const errorText = (err) => text(err?.message, '暂时无法访问 DSH 的版本设置，请重新加载后再试。')

    function decode(response) {
      if (!response?.ok) throw Error(errorText(response?.error))
      const { writable, namespaces } = response.value
      const candidates = []
      for (const form of namespaces || []) {
        const schema = form.schema
        if (!schema?.refs || !form.ns || !Number.isSafeInteger(form.revision)) continue
        const resolve = ref => typeof ref === 'object' ? ref : schema.refs[ref]
        const root = resolve(schema.uid)
        const pick = resolve(root?.dict?.[field])
        if (pick?.type !== 'union' || !Array.isArray(pick.list)) continue
        const rows = pick.list.map(k => resolve(k)).map(entry => {
          const data = entry?.meta?.nodeOne
          if (entry?.type !== 'const' || !data || data.id !== entry.value ||
            !/^r[0-9]+$/.test(entry.value) || !text(data.version)) return null
          const asDate = new Date(data.time)
          const date = Number.isFinite(asDate.getTime())
            ? asDate.toLocaleDateString('zh-CN', {year:'numeric',month:'2-digit',day:'2-digit'}) : '日期未记录'
          return {
            id: data.id, version: data.version, note: text(data.note, text(entry.meta.description, '未填写变更摘要')),
            changed: Number.isSafeInteger(data.changed) && data.changed >= 0 ? data.changed : null,
            verified: data.verified === true, date
          }
        }).filter(Boolean)
        if (!rows.length) continue
        if (new Set(rows.map(r => r.id)).size !== rows.length) throw Error('版本记录编号重复，暂时无法切换。')
        const current = form.value?.[field] ?? pick.meta?.default
        if (!rows.some(r => r.id === current)) throw Error('未识别当前版本记录，请先检查本地版本清单。')
        candidates.push({ ns:form.ns, revision:form.revision, writable:writable === true, current,
          rows:rows.sort((a,b) => Number(b.id.slice(1))-Number(a.id.slice(1))) })
      }
      if (candidates.length !== 1) throw Error(candidates.length ? '存在多个版本配置，请先核对启用的节点一代实例。' : '尚未找到节点一代的版本记录。请重载插件后重试。')
      return candidates[0]
    }
    function feature(row) {
      if (!row) return ''
      switch (row.version) {
        case '1.8.0': return '保留检查点、独立评审、写入保护与早期实验室。'
        case '1.12.0': return '支持任务分流与原生接管。默认验证可能报返回格式错误。'
        case '1.12.1': return '修复验证回执和门禁，支持只评估模式与每周反馈。'
        case '1.12.2': return '提供图形化版本选择，可按同一版本的不同记录切换。'
        default: return row.note
      }
    }

    const css = [
      '.none-ver{--nv-fg:var(--dsw-alias-label-primary,#172f34);--nv-sub:var(--dsw-alias-label-secondary,#53666d);--nv-rule:var(--dsw-alias-border-l3,#dce3e5);--nv-bg:var(--dsw-alias-bg-l1,#fff);--nv-accent:var(--dsw-alias-state-business-primary,#145bb0);font-size:14px;line-height:1.6;color:var(--nv-fg);max-width:820px;margin:0 auto}',
      '.none-ver *{box-sizing:border-box}.none-ver h2,.none-ver h3,.none-ver p{margin:0}.none-ver h2{font-size:19px;line-height:1.45}.none-ver h3{font-size:16px}.none-ver p{font-size:13px;overflow-wrap:anywhere}.none-ver .nv-sub{color:var(--nv-sub)}',
      '.none-ver .nv-box{border:1px solid var(--nv-rule);border-radius:14px;background:var(--nv-bg);padding:18px;margin-top:14px}.none-ver .nv-status,.none-ver .nv-line,.none-ver .nv-head,.none-ver .nv-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.none-ver .nv-head,.none-ver .nv-actions{justify-content:space-between}.none-ver .nv-status{padding-top:12px}.none-ver .nv-line{font-weight:600;font-size:15px;gap:10px;cursor:pointer}.none-ver .nv-box>p{margin:4px 0 0 28px}',
      '.none-ver input{width:18px;height:18px;accent-color:var(--nv-accent);margin:0;flex-shrink:0}.none-ver button{font:inherit;font-size:13px;cursor:pointer;border:1px solid var(--nv-rule);border-radius:8px;background:transparent;color:inherit;min-height:34px;padding:5px 14px}.none-ver .nv-confirm{background:var(--nv-accent);color:#fff;border-color:transparent}.none-ver button[disabled]{cursor:default;opacity:.5}.none-ver :focus-visible{outline:2px solid var(--nv-accent);outline-offset:3px}',
      '.none-ver dialog{padding:0;width:min(570px,calc(100vw - 28px));max-height:89vh;max-height:89dvh;border:1px solid var(--nv-rule);border-radius:18px;color:var(--nv-fg);background:var(--nv-bg);box-shadow:0 18px 64px #0003;overflow:hidden;line-height:1.55;font:inherit}.none-ver dialog[open]{display:flex;flex-direction:column}.none-ver dialog::backdrop{background:rgba(11,23,38,.44)}',
      '.none-ver .nv-intro,.none-ver .nv-foot{padding:17px 20px}.none-ver .nv-list{min-height:0;overflow-y:auto;padding:3px 20px 12px;display:grid;gap:8px;overscroll-behavior:contain}.none-ver .nv-row{display:flex;gap:12px;align-items:flex-start;cursor:pointer;padding:12px 14px;border-radius:11px;border:1px solid var(--nv-rule)}.none-ver .nv-row input{margin-top:3px}.none-ver .nv-row[data-off=true]{cursor:default}.none-ver .nv-row[data-picked=true],.none-ver .nv-row[data-off=false]:hover{border-color:var(--nv-accent);background:color-mix(in srgb,var(--nv-accent) 6%,transparent)}',
      '.none-ver .nv-copy{min-width:0;flex:1}.none-ver .nv-key{display:inline-block;font-size:12px;letter-spacing:.03em;font-variant-numeric:tabular-nums}.none-ver .nv-tag{font-size:12px;font-weight:600;color:var(--nv-accent);border:1px solid currentColor;border-radius:5px;padding:0 5px}.none-ver .nv-msg{font-size:13px;margin-top:10px}.none-ver .nv-error{color:var(--dsw-alias-state-error-primary,#b4482a);overflow-wrap:anywhere}.none-ver .nv-foot{border-top:1px solid var(--nv-rule)}.none-ver .nv-actions{margin-top:12px;justify-content:flex-end}.none-ver .nv-date{font-size:12px;margin-top:3px}',
      '@media(prefers-color-scheme:dark){.none-ver{--nv-fg:var(--dsw-alias-label-primary,#e9edf3);--nv-bg:var(--dsw-alias-bg-l1,#20252a);--nv-sub:var(--dsw-alias-label-secondary,#b7c3cc);--nv-rule:var(--dsw-alias-border-l3,#435360);--nv-accent:var(--dsw-alias-state-business-primary,#6ca9ff)}.none-ver .nv-error{color:#ff9a80}.none-ver .nv-confirm{color:#10223a}}',
      '@media(max-width:520px){.none-ver .nv-intro,.none-ver .nv-foot{padding:12px}.none-ver .nv-list{padding:2px 12px 10px}.none-ver .nv-row{padding:9px;gap:8px}.none-ver .nv-box{padding:12px}.none-ver .nv-actions button{flex:1}}'
    ].join('\n')

    function apply(ctx) {
      function Panel() {
        const [model, setModel] = useState(null)
        const [open, setOpen] = useState(false)
        const [pick, setPick] = useState('')
        const [loading, setLoading] = useState(false)
        const [saving, setSaving] = useState(false)
        const [error, setError] = useState('')
        const [notice, setNotice] = useState('')
        const dialog = useRef(null), trigger = useRef(null), seq = useRef(0), busy = useRef(false)
        const read = async () => decode(await ctx.remote.settings.describe())
        const reload = async () => {
          if (busy.current) return
          const sid = ++seq.current
          setLoading(true);setError('');setPick('')
          try {
            const next = await read()
            if (sid === seq.current) setModel(next)
          } catch (err) {
            if (sid === seq.current) { setModel(null);setError(errorText(err)) }
          } finally { if (sid === seq.current) setLoading(false) }
        }
        useEffect(() => {
          reload()
          return () => { ++seq.current }
        },[])
        const close = () => {
          if (busy.current) return
          setOpen(false);setPick('');setError('')
          if (dialog.current?.open) dialog.current.close()
          trigger.current?.focus()
        }
        const show = () => {
          if (busy.current || open) return
          setNotice('')
          if (!dialog.current?.showModal) { setError('当前客户端不支持版本选择弹窗，请更新 DSH。');return }
          dialog.current.showModal()
          setOpen(true)
          reload()
        }
        const current = model?.rows.find(r => r.id === model.current)
        const chosen = model?.rows.find(r => r.id === pick)
        const allowed = open && !loading && !saving && model?.writable && chosen?.verified && chosen.id !== model.current
        const save = async () => {
          if (!allowed || busy.current) return
          busy.current = true
          const sid = ++seq.current
          setSaving(true);setError('')
          try {
            const response = await ctx.remote.settings.update(model.ns,{[field]:chosen.id},model.revision)
            if (!response?.ok) throw Error(errorText(response?.error))
            // A plugin restart can temporarily remove the settings namespace.
            let fresh
            for (let retry=0;retry<6;retry++) {
              try { fresh=await read(); break }
              catch (err) {
                if (retry===5 || sid!==seq.current) throw err
                await new Promise(resolve=>setTimeout(resolve,100*(retry+1)))
              }
            }
            if (sid !== seq.current) return
            if (fresh.ns !== model.ns || fresh.current !== chosen.id) throw Error('已提交，但回读的版本不一致。')
            setModel(fresh)
            setNotice('已保存 '+chosen.version+' · '+chosen.id+'。如当前会话未刷新，请重载插件后查看节点状态。')
            busy.current = false
            close()
          } catch (err) {
            if (sid === seq.current) {
              setError(errorText(err)+' 请刷新记录，核对状态后再决定是否重试。')
              setPick('');setModel(null)
            }
          } finally { busy.current = false; if (sid === seq.current) setSaving(false) }
        }
        const rowView = row => {
          const active = row.id === model.current
          const disabled = !model.writable || !row.verified || active || saving || loading
          return h('label',{key:row.id,className:'nv-row','data-off':String(disabled),'data-picked':String(row.id === pick)},
            h('input',{type:'radio',name:'node-one-version',value:row.id,checked:row.id===pick,disabled,onChange:()=>setPick(row.id)}),
            h('div',{className:'nv-copy'},
              h('div',{className:'nv-status',style:{paddingTop:0}},
                h('strong',null,row.version), h('span',{className:'nv-key nv-sub'},row.id),
                active && h('span',{className:'nv-tag'},'当前'),
                !row.verified && h('span',{className:'nv-error'},'未通过校验')),
              h('p',null,row.note),
              h('p',{className:'nv-date nv-sub'},row.date+' · '+(row.changed===null?'变更数量未记录':row.changed+' 个文件变动'))))
        }
        const message = error && h('p',{className:'nv-error nv-msg',role:'alert'},error)
        const refresh = h('button',{type:'button',disabled:loading||saving,onClick:reload},loading?'读取中…':'刷新记录')
        return h('section',{className:'none-ver','aria-label':title},
          h('style',null,css),
          h('div',{className:'nv-head'},h('h2',null,title),refresh),
          h('div',{className:'nv-status nv-sub'},current?'当前配置　'+current.version+' · '+current.id:loading?'正在读取本地版本…':'尚未确认当前版本'),
          h('div',{className:'nv-box'},
            h('label',{className:'nv-line'},h('input',{ref:trigger,type:'checkbox',checked:open,'aria-haspopup':'dialog',onChange:e=>e.target.checked?show():close()}),'切换版本'),
            h('p',{className:'nv-sub'},'勾选后查看历史记录。仅在确认后保存，退出时自动取消勾选。')),
          !open && message,
          notice && h('p',{className:'nv-msg',role:'status'},notice),
          h('dialog',{ref:dialog,'aria-labelledby':'node-one-versions-title',onCancel:e=>{e.preventDefault();close()},onClose:()=>{if (!dialog.current?.open && open)close()}},
            h('div',{className:'nv-intro'},h('h2',{id:'node-one-versions-title'},'选择节点一代版本'),
              h('p',{className:'nv-sub'},'同一版本可有多次变更，请按记录编号选择。')),
            h('div',{className:'nv-list',role:'radiogroup','aria-label':'可用版本','aria-busy':loading},
              loading?h('p',{role:'status'},'正在核验版本记录…'):model?.rows.map(rowView),
              !loading && !model && refresh,
              model && !model.writable && h('p',{className:'nv-error'},'当前配置只读，无法保存。'),
              message),
            h('div',{className:'nv-foot'},
              chosen?h('p',null,h('strong',null,'将切换到 '+chosen.version+' · '+chosen.id+'　'),feature(chosen)):
                h('p',{className:'nv-sub'},'选择历史记录可查看功能说明。切换版本保留方法正文和工作台账。'),
              h('div',{className:'nv-actions'},
                h('button',{type:'button',disabled:saving,onClick:close},'取消'),
                h('button',{type:'button',className:'nv-confirm',disabled:!allowed,onClick:save},saving?'正在保存…':'确认切换')))))
      }
      ctx.slots.inject('plugins.tab',()=>ctx.slots.register({name:'plugins.tab',id:'node-one-skills',order:26,label:()=>title}, Panel))
    }
    return { name:'dsh-node-one', inject:['slots','remote','remote:settings'], apply }
  }
})
