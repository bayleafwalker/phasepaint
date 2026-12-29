// Named bookmarks are JSON data. Edition descriptions and migration plans come
// from the host, never from a bookmark. All output is built before application.
function check(ok,message){
  if(!ok)throw new RangeError(message)
}
const own=Object.hasOwn
function record(value){
  check(value && [Object.prototype,null].includes(Object.getPrototypeOf(value)) &&
    typeof value==='object','Expected a record')
  return Object.keys(value)
}
function exact(obj,keys){
  check(record(obj).length===keys.length && keys.every(k=>own(obj,k)),'Unexpected or missing fields')
}
function name(id){
  check(typeof id==='string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(id) &&
    !own(Object.prototype,id),'Invalid name')
}
function list(items,max){
  check(Array.isArray(items)&&items.length>0&&items.length<=max,'Invalid name list')
  for(const item of items)name(item)
  check(new Set(items).size===items.length,'Repeated name')
}
function uint(value,max=Number.MAX_SAFE_INTEGER){
  check(Number.isSafeInteger(value)&&value>=0&&value<=max,'Value outside range')
}
function schema(s){
  exact(s,['painting','edition','hz','end','clocks','fields'])
  name(s.painting)
  name(s.edition)
  uint(s.hz)
  check(s.hz>0,'Missing rate')
  uint(s.end)
  list(s.clocks,64)
  const keys=record(s.fields).sort()
  list(keys,128)
  for(const key of keys){
    const type=s.fields[key]
    exact(type,['unit','max','nullable'])
    name(type.unit)
    uint(type.max)
    check(typeof type.nullable==='boolean','Invalid nullability')
  }
  return keys
}
function validate(type,value){
  if(value!==null || !type.nullable)uint(value,type.max)
  return value
}
export function bookmark(s,sample,controls){
  const keys=schema(s)
  uint(sample,s.end)
  exact(controls,keys)
  return {version:1,painting:s.painting,edition:s.edition,sample,
    controls:Object.fromEntries(keys.map(k=>[k,validate(s.fields[k],controls[k])]))}
}
export function restore(s,data){
  exact(data,['version','painting','edition','sample','controls'])
  check(data.version===1&&data.painting===s.painting&&data.edition===s.edition,'Different bookmark version or edition')
  return bookmark(s,data.sample,data.controls)
}

// Clock i in the destination reads clock clockSources[i] from the source.
// An identity between editions is still a decision pinned to two revisions.
export function migrate(source,target,data,plan){
  const saved=restore(source,data)
  const targets=schema(target)
  exact(plan,['painting','from','to','route','retire','add'])
  check(source.painting===target.painting && source.painting===plan.painting &&
    plan.from===source.edition && plan.to===target.edition && plan.from!==plan.to,'Wrong migration path')
  check(source.hz===target.hz && source.end===target.end,'Timeline changed')
  const clockSources=target.clocks.map(k=>source.clocks.indexOf(k))
  check(clockSources.length===source.clocks.length&&!clockSources.includes(-1),'Clock set changed')
  for(const map of [plan.route,plan.retire]){
    for(const k of record(map))check(own(saved.controls,k),'Unknown source '+k)
  }
  const controls=Object.create(null),changes=[]
  function assign(k,value){
    check(own(target.fields,k),'Unknown target '+k)
    check(!own(controls,k),'Multiple writers for '+k)
    controls[k]=value
  }
  for(const [key,value] of Object.entries(saved.controls)){
    if(own(plan.retire,key)){
      const reason=plan.retire[key]
      check(!own(plan.route,key)&&!own(target.fields,key)&&typeof reason==='string'&&
        reason.trim().length>0&&reason.length<=256,'Invalid retirement '+key)
      changes.push({kind:'retire',key,value,reason})
      continue
    }
    const names=own(plan.route,key)?plan.route[key]:[key]
    list(names,128)
    check(!own(target.fields,key)||names.includes(key),'Cannot replace retained control '+key)
    for(const k of names){
      assign(k,value)
      const a=source.fields[key],b=target.fields[k]
      check(a.unit===b.unit&&a.max===b.max&&a.nullable===b.nullable,'Incompatible control '+key)
    }
    if(names.length>1||names[0]!==key)
      changes.push({kind:names.length>1?'split':'rename',key,to:[...names].sort(),value})
  }
  for(const key of record(plan.add).sort()){
    assign(key,plan.add[key])
    changes.push({kind:'add',key,value:plan.add[key]})
  }
  for(const key of targets)check(own(controls,key),'Missing initial value for '+key)
  return {saved:bookmark(target,saved.sample,controls),clockSources,changes}
}

// A single canonical spelling rejects duplicate JSON members, trailing data
// and alternate encodings that could identify the same setting differently.
export function fragment(s,data){
  return '#named1.'+encodeURIComponent(JSON.stringify(restore(s,data)))
}
export function parseFragment(s,text){
  check(typeof text==='string'&&text.length<=16384&&text.startsWith('#named1.'),'Invalid named fragment')
  let data
  try{data=JSON.parse(decodeURIComponent(text.slice(8)))}
  catch{throw new RangeError('Malformed named fragment')}
  const saved=restore(s,data)
  check(fragment(s,saved)===text,'Noncanonical named fragment')
  return saved
}
