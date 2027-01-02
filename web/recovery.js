import {storageName,confirmAction} from './projects.js'
const database=await storageName('-recovery')
// A draft owns one small timeline record and immutable audio sources.
// Commit both in one transaction so a failed write leaves the previous edit intact.
const $=id=>document.getElementById(id)
function openDB() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(database,1)
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('drafts')
      request.result.createObjectStore('audio')
    }
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
function transaction(db,mode,run) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['drafts','audio'],mode)
    let result
    tx.oncomplete=()=>resolve(result?.())
    tx.onabort=()=>reject(tx.error)
    try {result=run(tx.objectStore('drafts'),tx.objectStore('audio'))}
    catch(error) {tx.abort();reject(error)}
  })
}
function remove(db,id) {
  return transaction(db,'readwrite',(drafts,audio)=>{
    drafts.delete(id)
    audio.delete(IDBKeyRange.bound([id],[id,[]]))
  })
}
function claim(id) {
  if(!navigator.locks) return Promise.resolve(()=>{})
  return new Promise((resolve,reject)=>{
    navigator.locks.request('hemitone:'+id,{ifAvailable:true},lock=>{
      if(!lock) return resolve(null)
      return new Promise(release=>resolve(release))
    }).catch(reject)
  })
}
export function recovery(snapshot,restore) {
  const panel=$('recovery'),chooser=$('drafts'),status=$('autosave')
  const ids=new WeakMap()
  const key=obj=>{
    if(!ids.has(obj)) ids.set(obj,crypto.randomUUID())
    return ids.get(obj)
  }
  let db,id=crypto.randomUUID(),release,stored=new Set(),timer,version=0,dirty=false
  let queue=Promise.resolve()
  // Navigation alone should never turn a manually saved project into a draft.
  function signature(state) {
    const {tracks,name,master,timing}=state
    return JSON.stringify([name,master,timing,tracks.map(({clips,selected,...t})=>[t,key(clips)])])
  }
  let previous=signature(snapshot())
  function message(text,error=false) {
    status.title=''
    status.textContent=text
    status.classList.toggle('failed',error)
  }
  function failure(error) {
    message(error?.name==='QuotaExceededError'?'Autosave full':'Autosave failed',true)
    status.title='Export your audio or free browser storage. Your last successful save is unchanged.'
  }
  async function list() {
    const drafts=await transaction(db,'readonly',store=>{
      const request=store.getAll()
      return ()=>request.result
    })
    const held=await navigator.locks?.query()
    chooser.replaceChildren()
    for(const draft of drafts.sort((a,b)=>b.updated-a.updated)) {
      if(draft.id===id || held?.held.some(lock=>lock.name==='hemitone:'+draft.id)) continue
      const name=draft.state.name==='Untitled project'?draft.state.tracks[0].name:draft.state.name
      chooser.add(new Option(name+' · '+new Date(draft.updated).toLocaleString(),draft.id))
    }
    panel.hidden=!chooser.length || !!snapshot().tracks.length
  }
  async function write(state) {
    if(!state.tracks.length) {
      if(stored.size) await remove(db,id)
      stored.clear()
      return
    }
    const sources=new Map()
    const tracks=state.tracks.map(t=>({...t,clips:t.clips.map(({buffer,peaks,...clip})=>{
      const source=key(buffer)
      sources.set(source,{buffer,peaks})
      return {...clip,source}
    })}))
    await transaction(db,'readwrite',(drafts,audio)=>{
      for(const [source,{buffer,peaks}] of sources) {
        if(stored.has(source)) continue
        const planes=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
        audio.put({rate:buffer.sampleRate,planes,peaks},[id,source])
      }
      for(const source of stored) if(!sources.has(source)) audio.delete([id,source])
      drafts.put({id,updated:Date.now(),state:{...state,tracks}},id)
    })
    stored=new Set(sources.keys())
  }
  function flush() {
    clearTimeout(timer)
    timer=null
    if(!dirty) return
    dirty=false
    const current=version
    queue=queue.then(async()=>{
      if(version!==current) return
      if(!db) db=await openDB()
      if(!release) release=await claim(id)
      if(!release) throw Error('Draft already in use')
      if(version!==current) return
      const state=snapshot()
      await write(state)
      if(current===version) message(state.tracks.length?'Autosaved':'Local processing')
    }).catch(e=>{
      if(current===version) {dirty=true;failure(e)}
    })
  }
  function changed() {
    const state=snapshot(),next=signature(state)
    if(previous===next) return
    previous=next
    panel.hidden=!!state.tracks.length || !chooser.length
    version++
    dirty=true
    message('Saving…')
    // Throttle continuous drags, and flush early when leaving the tab.
    timer??=setTimeout(flush,500)
  }
  function clean() {
    previous=signature(snapshot())
    panel.hidden=!!snapshot().tracks.length || !chooser.length
    clearTimeout(timer)
    timer=null
    dirty=false
    const current=++version
    queue=queue.then(async()=>{
      if(stored.size) await remove(db,id)
      stored.clear()
      if(version===current) message('Local processing')
    }).catch(failure)
  }
  async function choose(discard) {
    $('recoveryError').textContent=''
    const chosen=chooser.value
    if(!chosen || snapshot().tracks.length) return
    if(discard && !await confirmAction('Discard recovery copy?',chooser.selectedOptions[0].textContent,
      'This removes the autosaved edits from this device. Saved projects stay intact.','Discard')) return
    $('recover').disabled=$('discard').disabled=true
    let unlock
    try {
      await queue
      unlock=await claim(chosen)
      if(!unlock) return await list()
      if(discard) {
        await remove(db,chosen)
        return await list()
      }
      const [draft,keys,values]=await transaction(db,'readonly',(drafts,audio)=>{
        const range=IDBKeyRange.bound([chosen],[chosen,[]])
        const record=drafts.get(chosen),keys=audio.getAllKeys(range),values=audio.getAll(range)
        return ()=>[record.result,keys.result,values.result]
      })
      if(!draft) return await list()
      const sources=new Map()
      for(const [i,{rate,planes,peaks}] of values.entries()) {
        const buffer=new AudioBuffer({sampleRate:rate,length:planes[0].length,numberOfChannels:planes.length})
        planes.forEach((p,j)=>buffer.copyToChannel(p,j))
        const source=keys[i][1]
        ids.set(buffer,source)
        sources.set(source,{buffer,peaks})
      }
      const tracks=draft.state.tracks.map(t=>({...t,clips:t.clips.map(({source,...clip})=>{
        if(!sources.has(source)) throw Error('Missing recovery audio')
        return {...clip,...sources.get(source)}
      })}))
      if(snapshot().tracks.length || $('projects').disabled) return
      restore({...draft.state,tracks})
      previous=signature(snapshot())
      release?.()
      release=unlock
      unlock=null
      id=chosen
      stored=new Set(sources.keys())
      chooser.remove(chooser.selectedIndex)
      panel.hidden=true
      message('Recovered')
    } catch(e) {
      $('recoveryError').textContent='Could not open this draft.'
    } finally {
      unlock?.()
      $('recover').disabled=$('discard').disabled=false
    }
  }
  $('recover').onclick=()=>choose(false)
  $('discard').onclick=()=>choose(true)
  document.addEventListener('visibilitychange',()=>{if(document.hidden) flush()})
  window.addEventListener('pagehide',flush)
  queue=openDB().then(async connection=>{
    db=connection
    release=await claim(id)
    await list()
  }).catch(failure)
  return {changed,clean}
}
