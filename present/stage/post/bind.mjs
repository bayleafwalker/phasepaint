// Extract precisely the signal used by this illustration, offline.
import {simulate,SAMPLE_MS} from '../../../experiments/materials/queue/model.mjs'
import {read,record} from '../../../experiments/materials/recording/trace.mjs'
import {queueSignals} from '../../../experiments/materials/host/signals.mjs'
import {makeCapture} from '../../../experiments/materials/host/capture.mjs'
import {countPhase} from './scene.mjs'

function frames(options){
  const {samples}=simulate(options)
  return record(samples.length,8,SAMPLE_MS,i=>samples[i])
}

export function recordings(){
  return {
    retries:makeCapture('Retries',10000,frames()),
    once:makeCapture('One attempt',10000,frames({limit:1})),
  }
}

export function waiting(){
  const trace=read(frames())
  const values=Array.from({length:trace.count},(_,i)=>{
    const reading=queueSignals(trace,i*trace.step).waiting
    if(reading?.unit!=='messages')throw Error('Missing waiting count at sample '+i)
    return countPhase(reading.value)[0]
  })
  return {values,denominator:countPhase(0)[1],hz:1000/trace.step}
}
