import {connect,inspect,download} from './bridge.js'
import {confirmAction} from './projects.js'

const $=id=>document.getElementById(id)
const batchLimit=512*1024**2

function duration(seconds) {
  if(!Number.isFinite(seconds)) return ''
  const time=Math.round(seconds)
  return Math.floor(time/60)+':'+String(time%60).padStart(2,'0')
}

function makeRow(item,update) {
  const row=document.createElement('li')
  row.innerHTML='<label><input type="checkbox" checked><span><b></b><small></small></span><output aria-live="off"></output></label>'
  const check=row.querySelector('input'),title=row.querySelector('b')
  const detail=row.querySelector('small'),progress=row.querySelector('output')
  const track=item.title||'Track '+item.index
  title.textContent=title.title=track
  check.onchange=update
  function show(state,message='') {
    row.dataset.state=state
    progress.style.removeProperty('--fill')
    detail.textContent=message||[item.artist,item.album].filter(Boolean).join(' · ')
    progress.textContent=state==='done'?'Ready':state==='working'?'Starting':duration(item.duration)
  }
  show('ready')
  return {row,check,progress,show,item,track}
}

export function initLinks({load,quick,canOpen}) {
  const dialog=$('linkDialog'),form=$('linkForm'),setup=$('linkSetup')
  const url=$('linkUrl'),playlist=$('linkPlaylist'),preview=$('linkInspect')
  const results=$('linkResults'),all=$('linkAll'),list=$('linkItems')
  const target=$('linkTarget'),quality=$('linkQuality')
  const run=$('linkRun'),cancel=$('linkCancel'),proceed=$('linkContinue')
  const status=$('linkStatus'),error=$('linkError')
  let rows=[],controller,session
  const selected=()=>rows.filter(r=>r.check.checked)
  const ready=()=>rows.filter(r=>r.file)
  const maxSeconds=()=>target.value==='editor'?1200:7200

  function reset() {
    rows=[]
    list.replaceChildren()
    results.hidden=run.hidden=proceed.hidden=true
    preview.classList.add('primary')
    status.textContent=error.textContent=''
    url.removeAttribute('aria-invalid')
  }
  function update() {
    const count=selected().length
    const done=ready().length
    const available=100-$('queue').children.length
    all.checked=count===rows.length
    all.indeterminate=count>0 && count<rows.length
    const limit=maxSeconds()
    const tooLong=selected().some(r=>r.item.duration>limit)
    const full=target.value==='quick' && count>available
    if(tooLong) status.textContent=limit===1200?'For tracks over 20 minutes, choose Quick convert.':'Choose tracks up to 120 minutes long.'
    else if(full) status.textContent='Quick convert has room for '+available+' more files.'
    else status.textContent=count+' selected · '+(limit/60)+' min max per track'
    run.disabled=!count || tooLong || full || count===done
    run.hidden=count===done && done>0
    run.textContent=done?'Retry':'Import'+(count>1?' '+count+' tracks':'')
    run.classList.toggle('primary',!done)
    proceed.hidden=!done
    proceed.textContent='Open '+done+(done===1?' track':' tracks')
    preview.disabled=url.disabled=playlist.disabled=quality.disabled=!!done
    $('linkArtLabel').hidden=target.value!=='quick'
    $('linkArt').disabled=!!done
    target.disabled=$('converter').open || !!done
    all.disabled=!!done
    for(const row of rows) row.check.disabled=!!row.file
  }
  function busy(value) {
    cancel.hidden=!value
    for(const input of form.elements) input.disabled=value
    run.hidden=value || !rows.length
    proceed.hidden=true
    if(value) cancel.focus()
    else if(rows.length) update()
  }
  function choose() {
    for(const row of rows) if(!row.file) row.show('ready')
    update()
  }
  url.oninput=playlist.onchange=reset
  target.onchange=quality.onchange=choose
  all.onchange=()=>{
    for(const row of rows) row.check.checked=all.checked
    choose()
  }

  form.onsubmit=async event=>{
    event.preventDefault()
    if(controller || preview.disabled) return
    reset()
    const source=url.value.trim()
    let parsed
    try {parsed=new URL(source)} catch {}
    if(!parsed || !['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
      url.setAttribute('aria-invalid','true')
      error.textContent='Enter an HTTP or HTTPS media link without credentials.'
      return url.focus()
    }
    const job=controller=new AbortController()
    busy(true)
    status.textContent='Reading media details…'
    try {
      const data=await inspect(source,{playlist:playlist.checked,signal:job.signal})
      job.signal.throwIfAborted()
      if(!data.items.length) throw Error('No audio found at this link.')
      $('linkTitle').textContent=data.title||'Playlist'
      $('linkSelection').hidden=data.items.length<2
      rows=data.items.map(item=>makeRow(item,update))
      list.replaceChildren(...rows.map(r=>r.row))
      results.hidden=false
      preview.classList.remove('primary')
      status.textContent=''
    } catch(e) {
      status.textContent=job.signal.aborted?'Preview canceled.':''
      if(!job.signal.aborted) error.textContent=e.message
    } finally {
      controller=null
      busy(false)
      if(!rows.length) url.focus()
      else if(rows.length>1) all.focus()
      else quality.focus()
    }
  }

  function close() {
    session=null
    dialog.close()
    form.reset()
    setup.querySelector('details').open=false
    reset()
    busy(false)
  }
  async function dismiss() {
    if(controller) return controller.abort()
    if(ready().length && !await confirmAction('Discard downloaded audio?',$('linkTitle').textContent,
      'Close without opening the completed tracks.','Discard')) return
    close()
  }
  dialog.oncancel=e=>{e.preventDefault();dismiss()}
  $('linkClose').onclick=dismiss
  cancel.onclick=()=>controller?.abort()

  function openReady() {
    const files=[],tags=new Map()
    for(const {file,item,track} of ready()) {
      files.push(file)
      tags.set(file,{Title:track.slice(0,240),Artist:item.artist?.slice(0,240)||'',Album:item.album?.slice(0,240)||'',cover:file.cover||null})
    }
    const convert=target.value==='quick'
    close()
    if(convert) quick(files,tags)
    else load(files)
  }
  proceed.onclick=openReady
  run.onclick=async()=>{
    if(controller || run.disabled) return
    const job=controller=new AbortController()
    const todo=selected().filter(r=>!r.file)
    let remaining=batchLimit-ready().reduce((sum,r)=>sum+r.file.size,0)
    busy(true)
    for(const row of todo) row.show('ready')
    for(const [i,row] of todo.entries()) {
      if(job.signal.aborted) break
      row.show('working')
      row.row.scrollIntoView({block:'nearest'})
      let announced=-1
      const announce=percent=>{
        const step=Math.floor(percent/25)*25
        if(step!==announced) {
          announced=step
          status.textContent='Track '+(i+1)+' of '+todo.length+' · '+step+'% · '+row.track
        }
      }
      announce(0)
      try {
        if(remaining<=0) throw Error('Import up to 512 MiB at a time.')
        const file=await download(url.value.trim(),{
          index:playlist.checked?row.item.index:null,quality:quality.value,title:row.track,artwork:target.value==='quick' && $('linkArt').checked,
          maxBytes:remaining,maxSeconds:maxSeconds(),signal:job.signal,
          onProgress:percent=>{
            if(job.signal.aborted) return
            announce(percent)
            const value=Math.floor(percent)+'%'
            row.progress.style.setProperty('--fill',value)
            row.progress.textContent=percent>=100?'Preparing':value
          }
        })
        job.signal.throwIfAborted()
        if(file.size>remaining) throw Error('Import up to 512 MiB at a time.')
        remaining-=file.size
        row.file=file
        row.show('done',file.coverUnavailable?'Cover art was unavailable.':'')
      } catch(e) {
        row.show('failed',job.signal.aborted?'Canceled':e.message)
      }
    }
    controller=null
    busy(false)
    const missing=ready().filter(r=>r.file.coverUnavailable).length
    if(ready().length===selected().length && !missing) return openReady()
    status.textContent=(job.signal.aborted?'Canceled · ':'')+ready().length+' of '+selected().length+' ready'+(missing?' · No cover art for '+missing:'')
    run.textContent='Retry'
    todo.find(r=>!r.file)?.row.scrollIntoView({block:'nearest'})
    ;(proceed.hidden?run:proceed).focus()
  }

  $('linkCopy').onclick=async()=>{
    try {
      await navigator.clipboard.writeText('hemitone serve')
      status.textContent='Command copied.'
    } catch {status.textContent='Select the command to copy it manually.'}
  }
  async function open() {
    if(dialog.open || !canOpen()) return
    const current=session={}
    form.hidden=setup.hidden=true
    target.value=$('converter').open?'quick':'editor'
    dialog.showModal()
    let local=false
    if(location.hostname==='127.0.0.1') {
      status.textContent='Checking local connection…'
      try {local=await connect()} catch {local=false}
      if(session!==current) return
      status.textContent=local || !document.documentElement.hasAttribute('data-companion')?'':'Session unavailable. Reopen the current terminal link.'
    }
    setup.hidden=local
    form.hidden=!local
    if(local) url.focus()
  }
  $('linkHome').onclick=$('quickLink').onclick=open
  return open
}
