import {run} from '../index.mjs'
import {example} from '../painting.mjs'

// Keep the trial undecided so another reviewer can reproduce the choice,
// inspect each view and decide on the actual saved proposal.
export async function makeLampStudy(project='lamps') {
  const path=offset=>Array.from({length:8},(_,j)=>[(offset+j)%8,0])
  const source=example()
  source.layers.find(l=>l.id==='lamp').path=path(0)
  const {revision,digest}=await run('open',{project,kind:'painting',source})
  const checks=[
    {kind:'owner',pixel:[2,4],phases:{tide:[0,8],watch:[0,8]},visible:'lamp'},
    {kind:'owner',pixel:[7,4],phases:{tide:[1,8],watch:[5,8]},visible:'lamp'}
  ]
  for(let i=1;i<16;++i) {
    const clock=i<8?'tide':'watch'
    await run('edit',{project,revision,digest,intent:'Follow '+clock+' from pose '+(i%8+1),
      checks,protect:['water','post'],operations:[
        {op:'set',id:'lamp',field:'clock',value:clock},
        {op:'set',id:'lamp',field:'path',value:path(i)}
      ]})
  }
  const {proposals}=await run('history',{project,detail:'summary'})
  return run('review',{project,revision,candidates:proposals.map(p=>p.view),target:'lamp',
    budget:2,checks,verifyPlayback:true})
}
