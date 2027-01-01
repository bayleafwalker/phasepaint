// Extract precisely the signal used by this illustration, offline.
import {simulate,SAMPLE_MS} from '../../../experiments/materials/queue/model.mjs'
import {read,record} from '../../../experiments/materials/recording/trace.mjs'
import {queueSignals} from '../../../experiments/materials/host/signals.mjs'
import {countPhase} from './scene.mjs'

export function waiting(){
  const {samples}=simulate()
  const trace=read(record(samples.length,8,SAMPLE_MS,i=>samples[i]))
  const values=Array.from({length:trace.count},(_,i)=>{
    const reading=queueSignals(trace,i*trace.step).waiting
    if(reading?.unit!=='messages')throw Error('Missing waiting count at sample '+i)
    return countPhase(reading.value)[0]
  })
  return {values,denominator:countPhase(0)[1],hz:1000/trace.step}
}
