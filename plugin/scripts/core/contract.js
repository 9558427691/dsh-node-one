// The DSH host validates the raw value before JSON.stringify or output.render.
export function normalize(value, at = '$', seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return Object.is(value,-0) ? 0 : value
  if (typeof value !== 'object' || seen.has(value) ||
      (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))) {
    throw new TypeError('invalid output at ' + at)
  }
  seen.add(value)
  try {
    if (Array.isArray(value)) return Array.from(value,(entry,i)=>normalize(entry,at+'['+i+']',seen))
    // Optional object fields may be absent. Never drop array elements or convert bad metrics to null.
    return Object.fromEntries(Object.entries(value).filter(([,v]) => v !== undefined)
      .map(([k,v]) => [k,normalize(v,at+'.'+k,seen)]))
  } finally { seen.delete(value) }
}
export function withContract(ctx) {
  const service = ctx.tools
  const tools = new Proxy(service, {get(target,key) {
    if (key === 'register') return spec => target.register({
      ...spec,
      async execute(...args) {
        const raw = await spec.execute(...args)
        try { return normalize(raw) }
        catch (error) { return {ok:false,code:'invalid_result',error:error.message} }
      }
    })
    const v=target[key]
    return typeof v === 'function' ? v.bind(target) : v
  }})
  return new Proxy(ctx,{get(target,key) {
    if (key === 'tools') return tools
    const v=target[key]
    return typeof v === 'function' ? v.bind(target) : v
  }})
}
