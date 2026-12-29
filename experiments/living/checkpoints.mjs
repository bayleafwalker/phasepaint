import {transact} from './records.mjs'

// Legacy localStorage is read only until the first committed write. A
// null record is a durable deletion marker for an older checkpoint.
export function checkpointStore(key){
  if(typeof key!=='string'||!/^phasepaint\.edits\.1\.[0-9a-f]{64}$/.test(key))
    throw Error('Invalid source key')
  function transaction(expected,replacement){
    return transact('phasepaint.edits',key,record=>{
      const saved=record===undefined?localStorage.getItem(key):record
      if(saved!==null&&typeof saved!=='string')throw Error('Damaged checkpoint record')
      if(replacement===undefined)return {snapshot:saved}
      if(saved!==expected)return {snapshot:saved,conflict:true}
      if(replacement!==null&&(typeof replacement!=='string'||replacement.length>1048576))
        throw Error('Invalid checkpoint payload')
      return {snapshot:replacement,write:true}
    })
  }
  return {read:async()=>(await transaction()).snapshot,replace:transaction}
}
