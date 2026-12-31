// Use the original files store unchanged. A separate store holds editor snapshots.
function connect() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('hemora',2)
    request.onupgradeneeded=()=>{
      for(const name of ['files','projects']) {
        if(!request.result.objectStoreNames.contains(name))
          request.result.createObjectStore(name,name==='projects'?{keyPath:['created','name']}:{autoIncrement:true})
      }
    }
    request.onsuccess=()=>resolve(request.result)
    request.onerror=reject
    request.onblocked=()=>reject(Error('Close other Hemora tabs and retry.'))
  })
}
function transact(db,table,method,key) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(table,method.startsWith('get')?'readonly':'readwrite')
    const result=tx.objectStore(table)[method](key)
    tx.oncomplete=()=>resolve(result.result)
    tx.onabort=()=>reject(tx.error)
  })
}

const $=id=>document.getElementById(id)
export function projects(snapshot,load,restore) {
  let db
  const report=error=>$('storage').textContent=error?.message || 'Browser storage unavailable.'
  async function list() {
    const root=$('saved')
    root.replaceChildren()
    for(const table of ['projects','files']) {
      const ids=await transact(db,table,'getAllKeys')
      for(const id of ids.reverse()) {
        const row=document.createElement('div')
        const open=document.createElement('button')
        const remove=document.createElement('button')
        const label=table==='projects'?id[1]+' · '+new Date(id[0]).toLocaleString():(await transact(db,table,'get',id)).name
        open.textContent=table==='files'?'Import '+label:label
        remove.textContent='Delete'
        open.onclick=async()=>{
          try {
            const data=await transact(db,table,'get',id)
            if(table==='files') load([data])
            else {
              const buffers=data.sources.map(({rate,planes})=>{
                const buffer=new AudioBuffer({sampleRate:rate,length:planes[0].length,numberOfChannels:planes.length})
                planes.forEach((p,i)=>buffer.copyToChannel(p,i))
                return buffer
              })
              restore({...data,tracks:data.tracks.map(t=>({...t,buffer:buffers[t.buffer]}))})
            }
            $('library').close()
          } catch(e) {report(e)}
        }
        remove.onclick=async()=>{
          if(!confirm('Delete the saved copy of '+label+'?')) return
          try {
            await transact(db,table,'delete',id)
            row.remove()
          } catch(e) {report(e)}
        }
        row.append(open,remove)
        root.append(row)
      }
    }
  }
  $('projects').onclick=async()=>{
    $('title').value=$('name').value
    $('store').disabled=true
    $('storage').textContent='Saved copies stay in this browser.'
    $('library').showModal()
    try {
      db ??= await connect()
      await list()
      $('store').disabled=!snapshot().tracks.length
    } catch(e) {report(e)}
  }
  $('new').onclick=()=>{
    restore({name:'Untitled project',active:0,master:'100',tracks:[]})
    $('library').close()
  }
  $('store').onclick=async()=>{
    $('store').disabled=true
    try {
      const state=snapshot()
      const name=$('title').value.trim() || 'Untitled project'
      const unique=[...new Set(state.tracks.map(t=>t.buffer))]
      const sources=unique.map(b=>({rate:b.sampleRate,planes:Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i))}))
      const tracks=state.tracks.map(t=>({...t,buffer:unique.indexOf(t.buffer)}))
      const created=Date.now()
      await transact(db,'projects','add',{...state,name,sources,tracks,created})
      $('name').value=name
      $('storage').textContent='Saved locally.'
      await list()
    } catch(e) {report(e)}
    finally {$('store').disabled=false}
  }
}
