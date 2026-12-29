import {encode,decode} from './driver.mjs'

// A committed prefix is playable. The auto-increment key survives clear(), so
// a late checkpoint can never recreate a deleted take or touch its successor.
export function openHistory(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('treetuber-willow',1)
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('takes',{autoIncrement:true,keyPath:'id'})
      request.result.createObjectStore('chunks')
    }
    request.onerror=()=>reject(request.error)
    request.onblocked=()=>reject(Error('Close older TreeTuber tabs'))
    request.onsuccess=()=>{
      const db=request.result
      db.onversionchange=()=>db.close()
      resolve(historyStore(db))
    }
  })
}

function historyStore(db){
  const range=id=>IDBKeyRange.bound([id,0],[id,18000])
  function transaction(mode,work){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['takes','chunks'],mode)
      const takes=tx.objectStore('takes'),chunks=tx.objectStore('chunks')
      let result,error
      tx.oncomplete=()=>resolve(result)
      tx.onabort=()=>reject(error||tx.error||Error('Write interrupted'))
      function abort(e){
        error=e
        // A quota failure or explicit interruption may already be aborting.
        try{tx.abort()}catch{reject(e)}
      }
      function read(request,fn){
        request.onsuccess=()=>{
          try{result=fn(request.result)}
          catch(e){abort(e)}
        }
      }
      try{work(takes,chunks,read)}
      catch(e){abort(e)}
    })
  }
  return {
    list:()=>transaction('readonly',(takes,_,read)=>read(takes.getAll(),rows=>rows.reverse())),
    remove:id=>transaction('readwrite',(takes,chunks)=>{
      takes.delete(id)
      chunks.delete(range(id))
    }),
    reset:()=>transaction('readwrite',(takes,chunks)=>{takes.clear();chunks.clear()}),
    load:id=>transaction('readonly',(takes,chunks,read)=>{
      read(takes.get(id),meta=>{
        if(!meta)throw Error('Take deleted in another tab')
        read(chunks.getAll(range(id)),parts=>{
          const frames=[],layouts=[]
          for(const {start,text} of parts){
            if(start!==frames.length)throw Error('Missing checkpoint')
            const part=decode(text)
            frames.push(...part)
            if(part.layouts)layouts.push(...part.layouts)
            else if(part.layout)layouts.push(...Array(part.length).fill(part.layout))
          }
          if(frames.length!==meta.count)throw Error('Incomplete take')
          return decode(encode(frames,undefined,layouts.length?layouts:undefined))
        })
      })
    }),
    // Call once per distinct recording. Serialize checkpoints within the take.
    writer(kind){
      let id,offset=0,chain=Promise.resolve()
      const created=Date.now()
      return (frames,done=false)=>{
        const start=offset,count=frames.length
        const part=frames.slice(start)
        const text=part.length?encode(part,frames.layout,frames.layouts?.slice(start)):null
        offset=count
        chain=chain.then(()=>transaction('readwrite',(takes,chunks,read)=>{
          const meta={kind,created,count,done}
          if(!id){
            read(takes.add(meta),key=>{
              id=key
              chunks.add({start,text},[id,start])
              return key
            })
          }else read(takes.get(id),previous=>{
            if(!previous||previous.count!==start||previous.done)throw Error('Take changed or deleted')
            if(text)chunks.add({start,text},[id,start])
            takes.put({...meta,id})
            return id
          })
        }))
        return chain
      }
    }
  }
}
