export function transact(database,key,update) {
  return new Promise((resolve,reject)=>{
    const open=globalThis.indexedDB.open(database,1)
    open.onupgradeneeded=()=>open.result.createObjectStore('records')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result
      try {
        const tx=db.transaction('records','readwrite')
        const store=tx.objectStore('records')
        const read=store.get(key)
        let result,failure
        tx.oncomplete=()=>resolve(result)
        tx.onabort=()=>reject(failure||tx.error||Error("Local transaction interrupted"))
        read.onsuccess=()=>{
          try {
            result=update(read.result)
            if(result.write)store.put(result.snapshot,key)
          }catch(error){failure=error;tx.abort()}
        }
      }catch(error){reject(error)}
      finally{db.close()}
    }
  })
}
