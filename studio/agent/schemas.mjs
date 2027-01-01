import {operationSchemas as drawingOperations} from './diagram.mjs'
import {maskSchema,resultSchema} from './jobs/mask.mjs'
import {stateSchema} from './timing.mjs'
const string={type:'string'}, integer={type:'integer'}, object={type:'object'}
const list=items=>({type:'array',items})
const choice=(...values)=>({enum:values})
const schema=(properties,required=['project'])=>({type:'object',properties,required,additionalProperties:false})
const project={type:'string',pattern:'^[a-zA-Z0-9_-]{1,64}$'}
const select={project,revision:integer,proposal:{type:'string',minLength:1}}
const view={phases:{type:'object',additionalProperties:list(integer)},cue:string,ms:{type:'number'},snapshot:string,state:stateSchema}
const base={project,revision:integer,digest:string}
const pin={type:'string',pattern:'^[a-f0-9]{64}$'}
const candidate={oneOf:[
  schema({revision:integer,digest:pin},['revision']),
  schema({proposal:select.proposal,revision:integer,digest:pin,candidateDigest:pin},['proposal']),
  {type:'object',properties:{version:choice(2)},required:['version']},
  {type:'object',properties:{format:choice('phasepaint.composition/1')},required:['format']}
]}
const direction=schema({id:string,driver:string,motion:choice('smooth','pulse'),tone:choice('bright','quiet')},
  ['id','driver','motion','tone'])
const bool={type:'boolean'}
const nullableString={oneOf:[string,choice(null)]}
const pair={...list(integer),minItems:2,maxItems:2}
const include={...list(string),minItems:1,maxItems:31}
const phases={type:'object',additionalProperties:pair}
const atom={oneOf:[string,integer,bool,choice(null)]}
const signalFields=choice('period','propagation','margin','measuredMargin','nextVoltage','action','violation','recovery')
const checks={...list({oneOf:[
  schema({kind:choice('driver'),target:string,clock:nullableString},['kind','target','clock']),
  schema({kind:choice('owner'),pixel:pair,phases,visible:nullableString,includes:list(string)},['kind','pixel','phases','visible']),
  schema({kind:choice('light'),target:string,pixel:pair,phases,contributor:nullableString,source:string,
    reason:choice('responds','covered','outside-footprint','same-colour')},['kind','target','pixel','phases','reason']),
  schema({kind:choice('event'),id:string,phases,active:bool},['kind','id','phases','active']),
  schema({kind:choice('signal'),state:stateSchema,cue:string,ms:{type:'number'},field:signalFields,value:atom},['kind','field','value']),
  schema({kind:choice('object'),target:string,cue:string,ms:{type:'number'},state:stateSchema,snapshot:string,
    field:choice('text','visible','from','to','description','value'),value:atom},['kind','target','field','value'])
]}),minItems:1,maxItems:16}
const protect=list({oneOf:[string,list(integer)]})
const plate=schema({png:string,id:string,clocks:{...list(string),minItems:1,maxItems:8},
  colors:integer,size:pair},['png','id','clocks'])
const selection=schema({rect:{...list(integer),minItems:4,maxItems:4},coverage:string},['rect'])
const lift=schema({...selection.properties,id:string,clock:string,path:{...list(pair),minItems:2,maxItems:384},
  protect,checks,requestDigest:pin,png:string},['rect','id','clock','path'])
const motion=schema({id:string,slots:integer,selection,observations:{
  ...list(schema({phases,png:string},['phases','png'])),minItems:1,maxItems:768
},protect,checks},['id','slots','observations'])
const operation={oneOf:[
  ...drawingOperations,
  schema({op:choice('useMaterial'),material:object,id:string,at:list(integer),before:string,clock:string,
    source:string,receiver:string,occludedBy:list(string)},['op','material','id','at']),
  schema({op:choice('addLayer'),layer:object,before:string},['op','layer']),
  schema({op:choice('removeLayer','unbind'),id:string},['op','id']),
  schema({op:choice('bindLight'),id:string,intensity:{type:'number'},unlit:string},
    ['op','id','intensity','unlit']),
  schema({op:choice('bindReflection'),id:string,source:string,receiver:string,attenuation:{type:'number'},
    occludedBy:list(string),distortion:object,projection:choice('mirror','spill')},['op','id','source','receiver','attenuation']),
  schema({op:choice('set'),id:string,field:choice('clock','color','path','rect','coverage','seed','poses','intensity','unlit','attenuation','distortion'),value:{}},['op','id','field','value']),
  schema({id:string,set:object},['id','set'])
]}
export const schemas={
  discover:schema({preview:choice('frame','loop'),query:string,compatibleWith:list(string),editable:{type:'boolean'},
    scope:choice('examples','saved','all')},[]),
  open:schema({project,bundle:object,example:choice('harbour','station','mail','blank','platform','night-train','last-reach','timing'),kind:choice('painting','diagram'),source:object}),
  generate:schema({...base,recipe:choice('station','platform','night-train','mask','plate','translation','lift'),brief:string,light:string,flakes:integer,plate,motion,lift,
    action:choice('queue','pull','status','cancel','retry','finish'),job:string,mask:maskSchema,result:resultSchema},['project','recipe']),
  inspect:schema({...select,...view,detail:choice('full','focus'),target:string,pixel:list(integer),pixels:list(list(integer)),
    nextChange:{type:'boolean'},clock:string,region:list(integer),over:choice('full-cycle'),budget:integer}),
  edit:schema({...base,mode:choice('restricted','structure'),intent:string,operations:list(operation),protect,cue:string,checks},
    ['project','revision','digest','intent','operations']),
  render:schema({...select,...view,mode:choice('frame','sheet','diff','heatmap','loop','ownership'),target:string,before:integer,crop:list(integer),scale:integer,
    moments:list(view.phases),delay:integer}),
  review:schema({...select,...view,candidates:{...list(candidate),maxItems:15},target:string,budget:integer,before:integer,maxCrops:integer,estimate:{type:'boolean'},
    verifyPlayback:{type:'boolean'},directions:list(direction),checks}),
  history:schema({...base,proposal:string,action:choice('list','accept','reject','undo','restore','branch','remember','forget'),
    name:project,target:string,include,description:string,detail:choice('full','summary'),
    to:integer,destination:project,actor:choice('artist','agent','synthetic'),reason:string}),
  export:schema({...select,...view,target:string,include,format:choice('source','portable','corpus','bundle','living','player','material')})
}

// Validate the same small JSON Schema subset for CLI, SDK and MCP.
function matches(s,v) {
  if(s.oneOf) return s.oneOf.filter(option=>matches(option,v)).length===1
  if(s.enum) return s.enum.includes(v)
  if(s.type==='integer') return Number.isSafeInteger(v)
  if(s.type==='array') return Array.isArray(v)&&v.length>=(s.minItems??0)&&
    v.length<=(s.maxItems??Infinity)&&v.every(item=>matches(s.items,item))
  if(s.type==='object') return v!==null && typeof v==='object' && !Array.isArray(v) &&
    (s.required??[]).every(k=>Object.hasOwn(v,k)) &&
    Object.entries(v).every(([k,item])=>Object.hasOwn(s.properties??{},k)
      ? matches(s.properties[k],item)
      : s.additionalProperties!==false && matches(s.additionalProperties??{},item))
  return !s.type || (typeof v===s.type && (!s.minLength || v.length>=s.minLength) && (!s.pattern || new RegExp(s.pattern).test(v)))
}
export function check(tool,args) {
  if(!Object.hasOwn(schemas,tool)) throw Error('Unknown tool')
  if(tool==='review'&&args?.candidates?.length>15) throw Error('Expected up to 15 alternatives')
  const s=schemas[tool]
  if(!matches(s,args)) {
    const invalid=Object.keys(args??{}).filter(k=>!Object.hasOwn(s.properties,k)||!matches(s.properties[k],args[k]))
    const missing=s.required.filter(k=>!Object.hasOwn(args??{},k))
    throw Error('Invalid '+tool+' arguments: '+[...invalid,...missing].join(', '))
  }
  if(tool!=='generate'||args.recipe==='mask') return
  if(['plate','translation','lift'].includes(args.recipe)) {
    const required=['project','recipe','brief',...(args.recipe==='plate'?['plate']:
      ['revision','digest',args.recipe==='translation'?'motion':'lift'])]
    if(Object.keys(args).length!==required.length || required.some(k=>!Object.hasOwn(args,k)) ||
        !args.brief.trim() || args.brief.length>1024)
      throw Error(args.recipe+' requires only '+required.join(', ')+' with a brief of 1–1024 characters')
    if(args.recipe==='lift' && (Object.hasOwn(args.lift,'png')!==Object.hasOwn(args.lift,'requestDigest')))
      throw Error('A replacement needs both png and requestDigest')
    return
  }
  if(args.brief===undefined||Object.keys(args).some(k=>!['project','recipe','brief','light','flakes'].includes(k)))
    throw Error('Painting recipes require a brief and accept only light and flakes')
}
