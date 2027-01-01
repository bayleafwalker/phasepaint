import {operationSchemas as drawingOperations} from './diagram.mjs'
const string={type:'string'}, integer={type:'integer'}, object={type:'object'}
const list=items=>({type:'array',items})
const choice=(...values)=>({enum:values})
const schema=(properties,required=['project'])=>({type:'object',properties,required,additionalProperties:false})
const project={type:'string',pattern:'^[a-zA-Z0-9_-]{1,64}$'}
const select={project,revision:integer,proposal:{type:'string',minLength:1}}
const view={phases:{type:'object',additionalProperties:list(integer)},cue:string,ms:{type:'number'},snapshot:string}
const base={project,revision:integer,digest:string}
const operation={oneOf:[
  ...drawingOperations,
  schema({op:choice('set'),id:string,field:choice('clock','color','path','rect','coverage','seed','poses'),value:{}},['op','id','field','value']),
  schema({id:string,set:object},['id','set'])
]}
export const schemas={
  discover:schema({preview:choice('frame','loop'),query:string,compatibleWith:list(string),editable:{type:'boolean'}},[]),
  open:schema({project,bundle:object,example:choice('harbour','station','mail','blank'),kind:choice('painting','diagram'),source:object}),
  generate:schema({project,recipe:choice('station'),brief:string,light:string,flakes:integer},['project','recipe','brief']),
  inspect:schema({...select,...view,pixel:list(integer),nextChange:{type:'boolean'},clock:string,region:list(integer)}),
  edit:schema({...base,mode:choice('restricted','structure'),intent:string,operations:list(operation),protect:list({oneOf:[string,list(integer)]}),cue:string},
    ['project','revision','digest','intent','operations']),
  render:schema({...select,...view,mode:choice('frame','sheet','diff','heatmap','loop','ownership'),target:string,before:integer,crop:list(integer),scale:integer}),
  review:schema({...select,...view,candidates:list(object),target:string,budget:integer,before:integer,maxCrops:integer,verifyPlayback:{type:'boolean'}}),
  history:schema({...base,proposal:string,action:choice('list','accept','reject','undo','restore','branch'),
    to:integer,destination:project,actor:choice('artist','agent','synthetic'),reason:string}),
  export:schema({...select,...view,format:choice('source','portable','corpus','bundle')})
}

// Validate the same small JSON Schema subset for CLI, SDK and MCP.
function matches(s,v) {
  if(s.oneOf) return s.oneOf.filter(option=>matches(option,v)).length===1
  if(s.enum) return s.enum.includes(v)
  if(s.type==='integer') return Number.isSafeInteger(v)
  if(s.type==='array') return Array.isArray(v)&&v.every(item=>matches(s.items,item))
  if(s.type==='object') return v!==null && typeof v==='object' && !Array.isArray(v) &&
    (s.required??[]).every(k=>Object.hasOwn(v,k)) &&
    Object.entries(v).every(([k,item])=>Object.hasOwn(s.properties??{},k)
      ? matches(s.properties[k],item)
      : s.additionalProperties!==false && matches(s.additionalProperties??{},item))
  return !s.type || (typeof v===s.type && (!s.minLength || v.length>=s.minLength) && (!s.pattern || new RegExp(s.pattern).test(v)))
}
export function check(tool,args) {
  if(!Object.hasOwn(schemas,tool)) throw Error('Unknown tool')
  const s=schemas[tool]
  if(!matches(s,args)) {
    const invalid=Object.keys(args??{}).filter(k=>!Object.hasOwn(s.properties,k)||!matches(s.properties[k],args[k]))
    const missing=s.required.filter(k=>!Object.hasOwn(args??{},k))
    throw Error('Invalid '+tool+' arguments: '+[...invalid,...missing].join(', '))
  }
}
