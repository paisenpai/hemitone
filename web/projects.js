// Use existing same-origin storage when upgrading an older installation.
export async function storageName(suffix='') {
  const previous='hemora'+suffix
  try {
    if((await indexedDB.databases()).some(d=>d.name===previous)) return previous
  } catch { /* Storage discovery is optional. */ }
  return 'hemitone'+suffix
}
const database=await storageName()
// Use the original files store unchanged. A separate store holds editor snapshots.
function connect() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(database,2)
    request.onupgradeneeded=()=>{
      for(const name of ['files','projects']) {
        if(!request.result.objectStoreNames.contains(name))
          request.result.createObjectStore(name,name==='projects'?{keyPath:['created','name']}:{autoIncrement:true})
      }
    }
    request.onsuccess=()=>resolve(request.result)
    request.onerror=reject
    request.onblocked=()=>reject(Error('Close other Hemitone tabs and retry.'))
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

export async function confirmAction(title,name,note,action) {
  const dialog=$('removeCopy')
  if(dialog.open) return false
  $('removeTitle').textContent=title
  $('removeName').textContent=name
  $('removeNote').textContent=note
  $('confirmRemove').textContent=action
  dialog.returnValue=''
  const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}))
  dialog.showModal()
  await closed
  return dialog.returnValue==='remove'
}

const stamp=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'})
const starsKey=database+'.starred'
const keyOf=item=>JSON.stringify(item.id)
const audioLimit=24*1024**2
// Bound the extra memory used to identify large files. A renamed copy can
// be relinked, but a different recording of the same size cannot.
export async function audioKey(bytes) {
  const step=2**20
  const hashes=new Uint8Array(Math.ceil(bytes.byteLength/step)*32)
  for(let i=0;i<bytes.byteLength;i+=step) {
    const chunk=new Uint8Array(bytes,i,Math.min(step,bytes.byteLength-i))
    hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256',chunk)),i/step*32)
  }
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',hashes)),n=>n.toString(16).padStart(2,'0')).join('')
}

// Manage only recent imports. Older installations may have explicitly saved
// File objects in this store, which must never be evicted automatically.
function storeRecent(db,entry) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('files','readwrite')
    const store=tx.objectStore('files')
    let used=entry.blob?.size||0,count=1
    const scan=store.openCursor(null,'prev')
    scan.onsuccess=()=>{
      const cursor=scan.result
      if(!cursor) {store.add(entry);return}
      const row=cursor.value
      if(row.recent) {
        if(row.key===entry.key || ++count>100) cursor.delete()
        else if(row.blob) {
          if(used+row.size>audioLimit) cursor.update({...row,blob:null})
          else used+=row.size
        }
      }
      cursor.continue()
    }
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error)
  })
}
export async function rememberImports(imports) {
  const db=await connect()
  try {
    for(const {file,track} of imports) {
      const {name,size,lastModified,type}=file
      const {peaks,sourceKey:key}=track.clips[0]
      const preview=Uint8Array.from({length:180},(_,i)=>{
        const start=Math.floor(i*peaks.length/180)
        return Math.min(255,Math.round(255*Math.max(...peaks.subarray(start,Math.ceil((i+1)*peaks.length/180)))))
      })
      const entry={recent:true,key,name,size,lastModified,type,preview,blob:null}
      if(size<=audioLimit) {
        try {entry.blob=new Blob([await file.arrayBuffer()],{type})}
        catch { /* The original disappeared after decoding. Keep the reference. */ }
      }
      try {await storeRecent(db,entry)}
      catch(error) {
        if(!entry.blob || error.name!=='QuotaExceededError') throw error
        await storeRecent(db,{...entry,blob:null})
      }
    }
  } finally {db.close()}
}

// Only the selected snapshot is read. The list uses existing compound keys.
function mapClips(tracks,convert) {
  return tracks.map(track=>{
    if(track.clips) return {...track,clips:track.clips.map(convert)}
    // Older projects stored the only clip directly on the track.
    const {buffer,peaks,offset,start,length,...settings}=track
    return {...settings,start,length,selected:0,clips:[convert({buffer,peaks,offset,start,length})]}
  })
}
function preview({tracks}) {
  const canvas=$('overview')
  const c=canvas.getContext('2d')
  const {width,height}=canvas
  c.clearRect(0,0,width,height)
  const duration=Math.max(...tracks.map(t=>t.start+t.length))
  const rows=tracks.slice(0,5)
  const lane=height/rows.length
  rows.forEach(({clips,color},row)=>clips.forEach(track=>{
    const {start,length,offset,peaks}=track
    const center=(row+.5)*lane
    const step=peaks.length/track.sourceDuration
    c.fillStyle=color
    const last=Math.ceil((start+length)/duration*width)
    for(let x=Math.floor(start/duration*width);x<last;x+=3) {
      const from=Math.max(0,x/width*duration-start)
      const to=Math.min(length,from+duration*3/width)
      let peak=0
      for(let i=Math.floor((offset+from)*step);i<(offset+to)*step;i++) peak=Math.max(peak,peaks[i]||0)
      const h=1+Math.min(1,Math.sqrt(peak))*lane*.43
      c.fillRect(x,center-h,2,h*2)
    }
  }))
  const time=Math.floor(duration/60)+':'+String(Math.floor(duration%60)).padStart(2,'0')
  return tracks.length+' track'+(tracks.length===1?'':'s')+' · '+time
}

export function projects(snapshot,load,pause,restore,clean,reuse) {
  const library=$('library'),rail=$('rail'),saved=$('saved'),saveAs=$('saveAs')
  const tabs=[...library.querySelectorAll('.categories button')]
  let db,items=[],entries=[],category=0,index=0,token=0,timer,stars=new Set(),busy=false
  let lastSaved
  // Dirty checks must not keep decoded audio alive after its undo entry expires.
  function remember() {
    clean()
    lastSaved=snapshot()
    for(const track of lastSaved.tracks) track.clips=new WeakRef(track.clips)
  }
  const positions=[null,null,null]
  const report=e=>$('storage').textContent=e?.message||'Browser storage unavailable.'
  const close=()=>library.close()
  const selected=()=>entries[index]
  const files=()=>category===2
  function canReplace() {
    const state=snapshot()
    if(!state.tracks.length) return true
    const same=lastSaved && state.name===lastSaved.name && state.master===lastSaved.master &&
      JSON.stringify(state.timing)===JSON.stringify(lastSaved.timing) &&
      state.tracks.length===lastSaved.tracks.length && state.tracks.every((track,i)=>
        Object.keys(track).every(k=>track[k]===(k==='clips'?lastSaved.tracks[i].clips.deref():lastSaved.tracks[i][k])))
    return same || confirmAction('Leave without saving?',state.name,
      'Your unsaved edits will be lost. Cancel to keep editing or save a copy.','Leave')
  }
  function focusEntry(next) {
    clearTimeout(timer)
    const current=++token
    index=Math.max(0,Math.min(entries.length-1,next))
    const item=selected()
    if(!item) return
    positions[category]=keyOf(item)
    saved.style.setProperty('--offset',String(-index))
    rail.setAttribute('aria-activedescendant','item-'+index)
    for(const [i,row] of [...saved.children].entries()) {
      row.setAttribute('aria-selected',String(i===index))
      row.style.setProperty('--distance',String(Math.min(3,Math.abs(i-index))))
    }
    $('storage').textContent=(index+1)+' / '+entries.length
    $('itemName').textContent=$('itemName').title=item.name
    $('favorite').hidden=files()
    $('deleteItem').title=files()?'Remove from Audio files':'Delete saved project'
    $('deleteItem').setAttribute('aria-label',$('deleteItem').title)
    $('favorite').setAttribute('aria-pressed',String(stars.has(keyOf(item))))
    $('openItem').textContent=item.relink?'Locate file…':files()?'Import':'Open'
    $('overview').hidden=files() && !item.preview
    $('overview').getContext('2d').clearRect(0,0,720,180)
    $('summary').textContent=files()?item.size:''
    if(files()) {
      if(item.preview) {
        const ctx=$('overview').getContext('2d')
        ctx.fillStyle='#fa4057'
        item.preview.forEach((v,i)=>{
          const h=1+Math.sqrt(v/255)*84
          ctx.fillRect(i*4,90-h,3,h*2)
        })
        $('summary').textContent=item.size+' · '+(item.relink?'Original or backup required':item.local?'On device':'In current project')
      }
      return
    }
    timer=setTimeout(async()=>{
      try {
        const data=await transact(db,'projects','get',item.id)
        if(token!==current) return
        if(!data) throw Error('Copy unavailable. Reopen Projects to refresh.')
        $('summary').textContent=preview({tracks:mapClips(data.tracks,t=>({...t,sourceDuration:data.sources[t.buffer].planes[0].length/data.sources[t.buffer].rate}))})
      } catch(e) {if(token===current) report(e)}
    },120)
  }
  function show(next=category) {
    clearTimeout(timer)
    token++
    category=(next+tabs.length)%tabs.length
    library.style.setProperty('--collection',String(category))
    tabs.forEach((tab,i)=>tab.setAttribute('aria-pressed',String(i===category)))
    entries=items.filter(item=>item.file===files() && (category!==1 || stars.has(keyOf(item))))
    saved.replaceChildren()
    rail.removeAttribute('aria-activedescendant')
    $('preview').hidden=rail.hidden=!entries.length
    $('noItems').hidden=!!entries.length
    $('storage').textContent=''
    if(!entries.length) {
      $('noItems').querySelector('h3').textContent=['No saved projects','No starred projects','No saved audio files'][category]
      $('firstAction').textContent=category===1?'View recent':category===0 && snapshot().tracks.length?'Save current project':'Import audio'
      tabs[category].focus()
      return
    }
    entries.forEach((item,i)=>{
      const row=document.createElement('div')
      row.id='item-'+i
      row.setAttribute('role','option')
      const mark=document.createElement('span')
      const icon=item.file?tabs[2]:stars.has(keyOf(item))?tabs[1]:$('projects')
      mark.append(icon.querySelector('svg').cloneNode(true))
      const text=document.createElement('div')
      const title=document.createElement('strong')
      title.textContent=title.title=item.name
      const sub=document.createElement('small')
      sub.textContent=item.date
      text.append(title,sub)
      row.append(mark,text)
      row.onclick=()=>{
        if(suppressClick) return
        if(i===index) openItem()
        else {focusEntry(i);rail.focus()}
      }
      saved.append(row)
    })
    focusEntry(entries.findIndex(item=>keyOf(item)===positions[category]))
    rail.focus({preventScroll:true})
  }
  async function refresh() {
    db ??= await connect()
    const keys=await transact(db,'projects','getAllKeys')
    const list=keys.reverse().map(id=>({id,file:false,name:id[1],date:stamp.format(id[0])}))
    const sources=new Map(snapshot().tracks.flatMap(t=>t.clips.filter(c=>c.sourceKey).map(c=>[c.sourceKey,c])))
    const ids=await transact(db,'files','getAllKeys')
    for(const id of ids.reverse()) {
      const file=await transact(db,'files','get',id)
      if(file) list.push({id,file:true,name:file.name,date:stamp.format(file.lastModified),size:(file.size/1048576).toFixed(2)+' MiB',
        key:file.key,preview:file.preview,local:!!file.blob,bytes:file.size,
        relink:file.recent && !file.blob && !sources.has(file.key),source:sources.get(file.key)})
    }
    items=list
    try { stars=new Set(JSON.parse(localStorage.getItem(starsKey)||'[]')) } catch {stars=new Set()}
    show()
  }
  function lock(value) {
    busy=value
    library.querySelectorAll('button').forEach(el=>el.disabled=value)
  }
  async function openItem() {
    if(busy || !selected()) return
    const item=selected()
    if(item.relink) {
      const picker=$('relink')
      picker.value=''
      picker.onchange=async()=>{
        const file=picker.files[0]
        if(!file) return
        picker.value=''
        lock(true)
        try {
          if(file.size!==item.bytes || await audioKey(await file.arrayBuffer())!==item.key)
            return report(Error('Audio differs. Choose a copy of the original.'))
          close()
          load([file])
        } catch {report(Error('File unavailable. Choose another copy.'))}
        finally {lock(false)}
      }
      picker.click()
      return
    }
    if(!item.file && !await canReplace()) return
    lock(true)
    try {
      const data=await transact(db,item.file?'files':'projects','get',item.id)
      if(!data) throw Error('Saved item unavailable.')
      if(item.file) {
        if(item.source) reuse(item.source,item.name)
        else if(!data.recent) load([data],0,false)
        else if(data.blob) load([new File([data.blob],data.name,data)],0,false,data.key)
        else throw Error('File unavailable. Reopen Projects to locate a copy.')
      }
      else {
        const size=data.sources.reduce((n,source)=>n+source.planes.reduce((sum,p)=>sum+p.byteLength,0),0)
        if(size>512*1024**2) throw Error('Project exceeds 512 MiB of decoded audio.')
        const buffers=data.sources.map(({rate,planes})=>{
          const buffer=new AudioBuffer({sampleRate:rate,length:planes[0].length,numberOfChannels:planes.length})
          planes.forEach((p,i)=>buffer.copyToChannel(p,i))
          return buffer
        })
        restore({...data,tracks:mapClips(data.tracks,t=>({...t,buffer:buffers[t.buffer]}))})
        remember()
      }
      close()
    } catch(e) {report(e)}
    finally {lock(false)}
  }
  $('openItem').onclick=openItem
  $('favorite').onclick=()=>{
    const key=keyOf(selected())
    const updated=new Set(stars)
    if(updated.has(key)) updated.delete(key)
    else updated.add(key)
    try {
      localStorage.setItem(starsKey,JSON.stringify([...updated]))
      stars=updated
      show()
    } catch(e) {report(e)}
  }
  $('deleteItem').onclick=async()=>{
    const item=selected()
    if(!item || busy) return
    if(!await confirmAction(item.file?'Remove audio file?':'Delete saved project?',item.name,
      item.file?'The original file and your projects will stay intact.':'This saved copy will be permanently deleted. Your open tracks will stay intact.',
      item.file?'Remove':'Delete')) return
    lock(true)
    try {
      await transact(db,item.file?'files':'projects','delete',item.id)
      const neighbor=entries[index+1]||entries[index-1]
      positions[category]=neighbor?keyOf(neighbor):null
      items=items.filter(x=>x!==item)
      if(!item.file) lastSaved=null
      show()
    } catch(e) {report(e)}
    finally {lock(false)}
  }
  $('leave').onclick=close
  library.oncancel=e=>{if(busy)e.preventDefault()}
  library.onclose=()=>{clearTimeout(timer);token++;items=[];entries=[]}
  $('projects').onclick=async()=>{
    pause()
    saved.replaceChildren()
    $('preview').hidden=$('noItems').hidden=true
    $('storage').textContent='Loading…'
    $('new').hidden=$('saveProject').hidden=!snapshot().tracks.length
    library.showModal()
    lock(true)
    try {await refresh()} catch(e) {report(e)}
    finally {lock(false)}
  }
  $('new').onclick=async()=>{
    if(!await canReplace()) return
    restore({name:'Untitled project',active:0,master:'100',tracks:[]})
    lastSaved=null
    clean()
    close()
  }
  $('firstAction').onclick=()=>{
    if(category===1) show(0)
    else if(category===0 && snapshot().tracks.length) saveCopy()
    else {close();$('files').click()}
  }
  function saveCopy() {
    const state=snapshot()
    pause()
    $('saveError').textContent=''
    $('title').value=state.name==='Untitled project'?state.tracks[0].name.replace(/\.[^.]+$/,'').slice(0,80):state.name
    saveAs.showModal()
    $('title').select()
  }
  $('saveProject').onclick=saveCopy
  $('cancelSave').onclick=()=>saveAs.close()
  saveAs.oncancel=e=>{if($('store').disabled)e.preventDefault()}
  saveAs.querySelector('form').onsubmit=async e=>{
    e.preventDefault()
    if($('store').disabled) return
    const name=$('title').value.trim()
    if(!name) return $('saveError').textContent='Enter a project name.'
    $('store').disabled=$('cancelSave').disabled=true
    try {
      db ??= await connect()
      const state=snapshot()
      const unique=[...new Set(state.tracks.flatMap(t=>t.clips.map(c=>c.buffer)))]
      const sources=unique.map(b=>({rate:b.sampleRate,planes:Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i))}))
      const tracks=mapClips(state.tracks,t=>({...t,buffer:unique.indexOf(t.buffer)}))
      const created=Date.now()
      await transact(db,'projects','add',{...state,name,sources,tracks,created})
      $('name').value=name
      remember()
      positions[0]=JSON.stringify([created,name])
      category=0
      saveAs.close()
      if(library.open) {
        lock(true)
        try {await refresh();$('storage').textContent='Saved locally.'}
        catch(e) {report(e)}
        finally {lock(false)}
      } else {
        $('hint').textContent='Saved locally.'
        $('hint').classList.remove('ready')
      }
    } catch(e) {$('saveError').textContent=e.name==='QuotaExceededError'?'Browser storage full. Export your mix or free space and retry.':e.message||'Could not save project.'}
    finally {$('store').disabled=$('cancelSave').disabled=false}
  }
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s' && !document.querySelector('dialog[open]') && !$('projects').disabled && snapshot().tracks.length) {
      e.preventDefault()
      saveCopy()
    }
  })
  tabs.forEach((tab,i)=>tab.onclick=()=>show(i))
  library.onkeydown=e=>{
    if(busy) return
    const action={
      ArrowLeft:()=>show(category-1),ArrowRight:()=>show(category+1),
      ArrowUp:()=>focusEntry(index-1),ArrowDown:()=>focusEntry(index+1),
      Home:()=>focusEntry(0),End:()=>focusEntry(entries.length-1),
      Enter:()=>openItem()
    }[e.key]
    if(!action || (e.key==='Enter' && e.target!==rail)) return
    e.preventDefault()
    action()
  }
  let wheel=0,lastWheel=0
  $('browse').onwheel=e=>{
    if(busy || e.ctrlKey) return
    e.preventDefault()
    const horizontal=Math.abs(e.deltaX)>Math.abs(e.deltaY)
    const delta=(horizontal?e.deltaX:e.deltaY)*(e.deltaMode?32:1)
    if(e.timeStamp-lastWheel>180 || delta*wheel<0) wheel=0
    lastWheel=e.timeStamp
    wheel+=delta
    if(Math.abs(wheel)<42) return
    if(horizontal) show(category+Math.sign(wheel))
    else focusEntry(index+Math.sign(wheel))
    wheel=0
  }
  let suppressClick=false
  const area=$('browse')
  area.onpointerdown=e=>{
    suppressClick=false
    area.onpointermove=area.onpointerup=area.onpointercancel=null
    if(busy || !e.isPrimary || e.button || e.target.closest('button')) return
    const start=index
    area.onpointermove=move=>{
      if(move.pointerId!==e.pointerId || !(move.buttons&1)) return
      const dx=move.clientX-e.clientX,dy=move.clientY-e.clientY
      if(Math.max(Math.abs(dx),Math.abs(dy))<10) return
      area.setPointerCapture(e.pointerId)
      suppressClick=true
      if(Math.abs(dx)>Math.abs(dy)) return
      const next=Math.min(entries.length-1,Math.max(0,start-Math.round(dy/56)))
      if(next!==index) focusEntry(next)
    }
    area.onpointerup=end=>{
      area.onpointermove=area.onpointerup=area.onpointercancel=null
      const dx=end.clientX-e.clientX
      if(Math.abs(dx)>48 && Math.abs(dx)>Math.abs(end.clientY-e.clientY)) show(category-Math.sign(dx))
    }
    area.onpointercancel=()=>area.onpointermove=area.onpointerup=area.onpointercancel=null
  }
  return saveCopy
}
