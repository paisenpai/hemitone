import {processBuffer,rate,schedule,render} from './audio.js'
import {projects} from './projects.js'

const $ = id => document.getElementById(id)
const icons = {
  folder:'M3 19V5h6l2 3h10v11zM3 11h18',
  record:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10a7 7 0 0 0 14 0M12 17v5M8 22h8',
  fx:'M3 6h6m4 0h8M3 12h11m4 0h3M3 18h3m4 0h11M9 4v4h4V4ZM14 10v4h4v-4ZM6 16v4h4v-4Z',
  import:'M12 3v13m-6-6 6 6 6-6M3 16v5h18v-5',
  export:'M12 16V3M6 9l6-6 6 6M3 15v6h18v-6',
  plus:'M5 12h14M12 5v14',edit:'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4',
  start:'M5 5v14M19 5 8 12l11 7Z',end:'M19 5v14M5 5l11 7-11 7Z',
  play:'M6 3L21 12 6 21Z',pause:'M6 4h3v16H6ZM15 4h3v16h-3Z',stop:'M5 5h14v14H5Z',
  loop:'M17 2l4 4-4 4M21 6H7a4 4 0 0 0-4 4M7 22l-4-4 4-4M3 18h14a4 4 0 0 0 4-4',
  undo:'M9 5 3 11l6 6M3 11h11q7 0 7 8',redo:'M15 5l6 6-6 6M21 11H10q-7 0-7 8',
  split:'M8 8a3 3 0 1 1-4-4 3 3 0 0 1 4 4ZM8 16a3 3 0 1 0-4 4 3 3 0 0 0 4-4ZM8 8l13 12M8 16 21 4',
  trim:'M6 3v18M18 3v18M3 6h18M3 18h18',
  copy:'M9 9h12v12H9ZM5 15H3V3h12v2',
  remove:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  out:'M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0M15 15l6 6M7 10h6',
  fit:'M3 4v16M21 4v16M6 12h12M9 9l-3 3 3 3m6-6 3 3-3 3',
  shield:'M12 2L3 6v6q1 7 9 10 8-3 9-10V6Z M8 12l3 3 5-6',
  keyboard:'M2 5h20v14H2ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8'
}
icons.in = icons.out+'M10 7v6'
const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[name]+'"/></svg>'
for (const el of document.querySelectorAll('[data-i]')) {
  el.insertAdjacentHTML('afterbegin',icon(el.dataset.i))
  if (el.title) el.setAttribute('aria-label',el.title)
}
const art = document.querySelector('#empty canvas').getContext('2d')
for (let x=0;x<740;x+=8) {
  const a = x/740
  const h = 2+Math.sin(Math.PI*a)**1.6*(26+56*Math.sin(a*16)**4+12*Math.cos(a*90))
  art.fillStyle='rgba(255,63,99,'+(.2+.8*Math.sin(Math.PI*a))+')'
  art.beginPath()
  art.roundRect(x,100-h,4,2*h,2)
  art.fill()
}
const colors=['#fa6485','#56cabe','#b291ff','#efad60','#73b7ff']
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x))
const pad=n=>String(n).padStart(2,'0')
function clock(s) {
  const ms=Math.round(s*1000)
  return pad(Math.floor(ms/60000))+':'+pad(Math.floor(ms/1000)%60)+'.'+String(ms%1000).padStart(3,'0')
}
let tracks=[],active=0,cursor=0,range=null,scale=1,side=0
let ctx,playing,loop=false,loading=false,serial=0
const past=[],future=[]
const duration=()=>Math.max(0,...tracks.map(t=>t.start+t.length))
const volume=()=>+$('master').value/100
const hint=message=>$('hint').textContent=message
const snapshot=()=>({tracks:tracks.map(t=>({...t})),active,cursor,range,name:$('name').value,master:$('master').value})
function checkpoint() {
  past.push(snapshot())
  if (past.length>30) past.shift()
  future.length=0
}
function restore(from,to) {
  if (!from.length) return
  pause()
  to.push(snapshot())
  const state=from.pop()
  ;({tracks,active,cursor,range}=state)
  $('name').value=state.name
  $('master').value=state.master
  levels()
  draw()
}
$('undo').onclick=()=>restore(past,future)
$('redo').onclick=()=>restore(future,past)

function paintCursor() {
  $('cursor').style.left=cursor*scale+'px'
  $('time').value=clock(cursor)
  const t=tracks[active]
  $('split').disabled=!t || cursor<=t.start || cursor>=t.start+t.length
}
function update() {
  const t=tracks[active]
  $('selection').hidden=!range
  if (range) {
    $('selection').style.left=range[0]*scale+'px'
    $('selection').style.width=(range[1]-range[0])*scale+'px'
  }
  $('range').value=(range || [cursor,cursor]).map(clock).join(' – ')
  $('trim').disabled=!t || !range || range[0]>=t.start+t.length || range[1]<=t.start
  $('undo').disabled=!past.length
  $('redo').disabled=!future.length
  for(const id of ['copy','remove','play','stop','end','start','export','fit','effects']) $(id).disabled=!tracks.length
  $('empty').hidden=!!tracks.length
  $('count').textContent=tracks.length
  $('duration').textContent='Duration '+clock(duration())
  document.querySelectorAll('.track').forEach((row,i)=>row.classList.toggle('active',active===i))
  paintCursor()
}
function pause() {
  if(!playing) return
  cancelAnimationFrame(playing.frame)
  for(const {src} of playing.sources) src.stop()
  playing=null
  $('play').innerHTML=icon('play')
  $('play').setAttribute('aria-label','Play (Space)')
  update()
}
function tick() {
  if(!playing) return
  cursor=playing.from+ctx.currentTime-playing.when
  if(cursor>=playing.to) {
    cursor=playing.to
    pause()
    if(loop) {cursor=range?.[0]||0; play()}
    return
  }
  paintCursor()
  const scroll=$('scroll')
  if(cursor*scale>scroll.scrollLeft+scroll.clientWidth-side || cursor*scale<scroll.scrollLeft)
    scroll.scrollLeft=cursor*scale
  playing.frame=requestAnimationFrame(tick)
}
async function play() {
  if(playing || !tracks.length) return
  ctx ??= new AudioContext()
  await ctx.resume()
  if(playing || !tracks.length) return
  const [from,to]=range || [0,duration()]
  if(cursor>=to || cursor<from) cursor=from
  playing={...schedule(ctx,tracks,cursor,to,volume()),from:cursor,to}
  $('play').innerHTML=icon('pause')
  $('play').setAttribute('aria-label','Pause (Space)')
  tick()
}
function seek(time) {
  pause()
  range=null
  cursor=clamp(time,0,duration())
  update()
}
$('play').onclick=()=>playing?pause():play()
$('stop').onclick=$('start').onclick=()=>{seek(0);$('scroll').scrollLeft=0}
$('end').onclick=()=>{seek(duration());$('scroll').scrollLeft=cursor*scale-180}
$('loop').onclick=()=>{$('loop').setAttribute('aria-pressed',String(loop=!loop))}
function levels() {
  $('level').value=$('master').value+'%'
  for(const {gain,t} of playing?.sources||[]) gain.gain.value=volume()*t.gain
}
$('master').oninput=levels

function waveform(canvas,t) {
  const w=canvas.width=Math.min(12000,Math.max(1,Math.ceil(t.length*scale*2)))
  canvas.height=220
  const c=canvas.getContext('2d')
  c.fillStyle=t.color
  const step=t.peaks.length/t.buffer.duration
  for(let x=0;x<w;x++) {
    const lo=(t.offset+x*t.length/w)*step
    const hi=(t.offset+(x+1)*t.length/w)*step
    let peak=0
    for(let j=Math.floor(lo);j<hi && j<t.peaks.length;j++) peak=Math.max(peak,t.peaks[j])
    const h=Math.min(106,peak*104)
    c.fillRect(x,109-h,1,2*h+2)
  }
}
function draw() {
  const scroll=$('scroll')
  side=document.querySelector('.ruler .side').offsetWidth
  const width=scroll.clientWidth-side
  scale=Math.min(1200,width/Math.max(duration()*1.08,tracks.length?1:30)*2**Number($('zoom').value))
  const span=Math.max(width,Math.ceil(duration()*scale+width*.12))
  $('surface').style.width=span+side+'px'
  const unit=[.1,.2,.5,1,2,5,10,15,30,60,120,300,600,1200,3600].find(x=>x*scale>=76) || 3600
  $('surface').style.setProperty('--grid',unit*scale+'px')
  const ticks=$('ticks')
  ticks.replaceChildren()
  for(let j=0;j*unit*scale/5<span;j++) {
    const tick=document.createElement('span')
    tick.style.left=j*unit*scale/5+'px'
    if(j%5) tick.className='minor'
    else tick.textContent=clock(j*unit/5).slice(0,unit<1?7:5)
    ticks.append(tick)
  }
  $('tracks').replaceChildren()
  tracks.forEach((t,i)=>{
    const row=document.createElement('div')
    row.className='row track'
    row.style.setProperty('--tone',t.color)
    row.innerHTML='<div class="side"><div class="title"></div><div class="mix"><button>Mute</button><button>Solo</button></div><label><input type="range" min="0" max="200" step="1" aria-label="Track gain"><output></output></label><small></small></div><div class="lane"><div class="clip"><div class="handle" tabindex="0"></div><canvas></canvas></div></div>'
    const get=s=>row.querySelector(s)
    const clip=get('.clip')
    get('.title').textContent=pad(i+1)+'  '+t.name
    get('.title').title=t.name
    get('.handle').textContent='⠿  '+t.name
    get('.handle').title='Drag to move · Arrow keys to nudge'
    get('small').textContent=(t.buffer.numberOfChannels===1?'Mono':'Stereo')+' · '+clock(t.length).slice(0,5)
    clip.style.left=t.start*scale+'px'
    clip.style.width=Math.max(3,t.length*scale)+'px'
    waveform(get('canvas'),t)
    get('.side').onpointerdown=()=>{active=i;update()}
    row.querySelectorAll('.mix button').forEach((button,j)=>{
      const key=j?'solo':'mute'
      button.setAttribute('aria-pressed',t[key])
      button.onclick=()=>{
        const resume=!!playing
        pause()
        checkpoint()
        t[key]=!t[key]
        draw()
        if(resume) play()
      }
    })
    const slider=get('input')
    slider.value=Math.round(t.gain*100)
    get('output').textContent=slider.value+'%'
    slider.onpointerdown=()=>checkpoint()
    slider.onkeydown=()=>checkpoint()
    slider.oninput=()=>{
      t.gain=slider.value/100
      get('output').textContent=slider.value+'%'
      levels()
      update()
    }
    get('.handle').onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      pause()
      checkpoint()
      t.start=clamp(t.start+(e.key==='ArrowRight'?.1:-.1),0,3600)
      cursor=t.start
      active=i
      range=null
      draw()
      document.querySelectorAll('.handle')[i].focus()
    }
    get('.lane').onpointerdown=e=>gesture(e,i,clip)
    $('tracks').append(row)
  })
  update()
}
function position(event) {
  return Math.max(0,(event.clientX-$('ticks').getBoundingClientRect().left)/scale)
}
function gesture(event,i,clip) {
  if(event.button!==0 || !tracks.length || !event.isPrimary) return
  pause()
  const el=event.currentTarget
  el.setPointerCapture(event.pointerId)
  const t=tracks[i], moving=event.target.classList.contains('handle')
  const x=position(event), original=t.start
  let changed=false
  active=i
  range=null
  cursor=Math.min(x,duration())
  update()
  el.onpointermove=e=>{
    const at=position(e)
    if(!changed && Math.abs(at-x)*scale<3) return
    if(moving) {
      if(!changed) checkpoint()
      t.start=clamp(original+at-x,0,3600)
      clip.style.left=t.start*scale+'px'
      cursor=t.start
    } else {
      const a=Math.min(x,duration()),b=Math.min(at,duration())
      cursor=Math.min(a,b)
      range=Math.abs(b-a)>.001?[cursor,Math.max(a,b)]:null
    }
    changed=true
    update()
  }
  el.onlostpointercapture=()=>{
    el.onpointermove=null
    if(moving && changed) draw()
  }
}
$('ticks').onpointerdown=e=>gesture(e,active)
$('zoom').oninput=draw
$('in').onclick=()=>{$('zoom').stepUp(5);draw()}
$('out').onclick=()=>{$('zoom').stepDown(5);draw()}
$('fit').onclick=()=>{$('zoom').value=0;$('scroll').scrollLeft=0;draw()}
new ResizeObserver(draw).observe($('scroll'))

function edit(action) {
  pause()
  const t=tracks[active]
  const end=t.start+t.length
  const [left,right]=range || [cursor,cursor]
  const a=Math.max(left,t.start), b=Math.min(right,end)
  if(action==='remove' && range && b<=a) return hint('The selection misses this track.')
  checkpoint()
  const part=(start,finish)=>({...t,start,offset:t.offset+start-t.start,length:finish-start})
  let parts=[]
  if(action==='copy') parts=[t,{...t,name:t.name+' copy',color:colors[serial++%colors.length]}]
  else if(action==='trim') parts=[part(a,b)]
  else if(action==='split') parts=[part(t.start,cursor),part(cursor,end)]
  else if(range) {
    if(a>t.start) parts.push(part(t.start,a))
    if(b<end) parts.push(part(b,end))
  }
  tracks.splice(active,1,...parts)
  active=clamp(active+Math.max(0,parts.length-1),0,Math.max(0,tracks.length-1))
  range=null
  cursor=Math.min(cursor,duration())
  hint(tracks.length?'Drag a clip header to move it.':'Ready')
  draw()
}
for(const id of ['remove','split','copy','trim']) $(id).onclick=()=>edit(id)

async function load(files,at=0) {
  if(loading || recorder) return hint('Finish the current import or recording first.')
  if(!files.length) return
  loading=true
  $('add').disabled=$('import').disabled=true
  $('projects').disabled=true
  const newTracks=[],failed=[]
  const decoder=new OfflineAudioContext(2,1,rate)
  for (const file of files) {
    hint('Opening '+file.name+'…')
    try {
      if(file.size>128*1024**2) throw Error('File exceeds 128 MiB')
      const buffer=await decoder.decodeAudioData(await file.arrayBuffer())
      if(buffer.numberOfChannels>2 || buffer.duration>600) throw Error('Use mono or stereo up to 10 minutes')
      const peaks=await processBuffer(buffer,'peaks')
      newTracks.push({name:file.name,buffer,peaks,start:at,offset:0,length:buffer.duration,
        gain:1,mute:false,solo:false,color:colors[serial++%colors.length]})
    } catch(error) {failed.push(file.name+' — '+error.message)}
  }
  if(newTracks.length) {
    pause()
    checkpoint()
    active=tracks.length
    tracks.push(...newTracks)
    range=null
    cursor=at
    draw()
    document.querySelector('.active')?.scrollIntoView({block:'nearest'})
  }
  loading=false
  $('add').disabled=$('import').disabled=false
  $('projects').disabled=false
  hint(failed.length?'Could not open '+failed.join(', '):'Drag the header to move · Drag the wave to select')
}
$('files').onchange=()=>{
  load([...$('files').files])
  $('files').value=''
}
$('add').onclick=$('import').onclick=()=>$('files').click()
const main=document.querySelector('main')
window.ondragover=e=>{e.preventDefault();main.classList.add('over')}
window.ondragleave=e=>{if(!e.relatedTarget) main.classList.remove('over')}
window.ondrop=e=>{
  e.preventDefault()
  main.classList.remove('over')
  load([...e.dataTransfer.files],tracks.length && main.contains(e.target)?Math.min(3600,position(e)):0)
}
$('help').onclick=()=>$('guide').showModal()
document.onkeydown=e=>{
  if(document.querySelector('dialog[open]') || e.target.closest('input,select') || e.altKey || recorder) return
  const key=e.key.toLowerCase()
  if(key===' ' && e.target.closest('button') && e.target.matches(':focus-visible')) return
  const action=(e.ctrlKey||e.metaKey)?{z:e.shiftKey?'redo':'undo',y:'redo',d:'copy'}[key]:
    {' ':'play',home:'start',end:'end',s:'split',t:'trim',delete:'remove',backspace:'remove',f:'fit','+':'in','=':'in','-':'out'}[key]
  if(action && $(action)) {e.preventDefault();$(action).click()}
  if(['arrowleft','arrowright'].includes(key)) {
    e.preventDefault()
    seek(cursor+(key==='arrowright'?1:-1))
  }
}

function options() {
  const mp3=$('format').value==='mp3'
  $('quality').hidden=!mp3
  $('note').textContent=(mp3?'Bitrate in kbps':'16-bit PCM')+' · Maximum 10 minutes. Original files stay unchanged.'
}
$('format').onchange=options
$('export').onclick=()=>{
  $('source').options[1].disabled=!range
  $('source').value=range?'range':'mix'
  options()
  $('settings').showModal()
}
let exporting=false
$('cancel').onclick=()=>$('settings').close()
$('settings').oncancel=e=>{if(exporting)e.preventDefault()}
$('settings').querySelector('form').onsubmit=async event=>{
  event.preventDefault()
  if(exporting) return
  exporting=true
  const controls=$('settings').querySelectorAll('button,select')
  for(const el of controls) el.disabled=true
  try {
    const mode=$('source').value, format=$('format').value
    const t=tracks[active]
    const list=mode==='track'?[{...t,mute:false,solo:false}]:tracks
    const [a,b]=mode==='track'?[t.start,t.start+t.length]:mode==='range'?range:[0,duration()]
    $('note').textContent='Rendering audio…'
    const mix=await render(list,a,b,volume(),+$('channels').value,+$('rate').value)
    $('note').textContent='Encoding '+format.toUpperCase()+'…'
    const bytes=await processBuffer(mix,format,+$('bitrate').value)
    const link=document.createElement('a')
    const name=$('name').value.trim()
    const base=name && name!=='Untitled project'?name:list.length===1?list[0].name.replace(/\.[^.]+$/,''):'Mix'
    link.download=base+'-hemora.'+format
    link.href=URL.createObjectURL(new Blob([bytes],{type:format==='mp3'?'audio/mpeg':'audio/'+format}))
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    $('settings').close()
    hint('Exported '+link.download)
  } catch(error) {
    $('note').textContent='Export failed. '+error.message
  } finally {
    exporting=false
    for(const el of controls) el.disabled=false
  }
}
draw()

$('effects').onclick=()=>{
  pause()
  $('target').textContent=tracks[active].name+' · '+(range?'Selected range':'Entire clip')
  $('fx').showModal()
}
document.querySelectorAll('#choices button').forEach((button,mode)=>{
  button.onclick=async()=>{
    const t=tracks[active]
    const from=Math.max(0,Math.round(((range?.[0]??t.start)-t.start)*rate))
    const to=Math.min(Math.round(t.length*rate),Math.round(((range?.[1]??(t.start+t.length))-t.start)*rate))
    const controls=$('fx').querySelectorAll('button')
    for(const el of controls) el.disabled=true
    $('fx').oncancel=e=>e.preventDefault()
    $('target').textContent='Applying '+button.textContent+'…'
    try {
      const offset=Math.round(t.offset*rate)
      const length=Math.min(Math.round(t.length*rate),t.buffer.length-offset)
      const buffer=new AudioBuffer({numberOfChannels:t.buffer.numberOfChannels,length,sampleRate:rate})
      for(let i=0;i<buffer.numberOfChannels;i++)
        t.buffer.copyFromChannel(buffer.getChannelData(i),i,offset)
      const result=await processBuffer(buffer,'peaks',null,{from,to,mode})
      result.planes.forEach((plane,i)=>buffer.copyToChannel(plane,i))
      checkpoint()
      Object.assign(t,{buffer,peaks:result.peaks,offset:0,length:buffer.duration})
      $('fx').close()
      hint(button.textContent+' applied · Ctrl+Z to undo')
      draw()
    } catch(error) {
      $('target').textContent=error.message
    } finally {
      $('fx').oncancel=null
      for(const el of controls) el.disabled=false
    }
  }
})

const mic=$('record')
mic.hidden=!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)
let recorder
projects(snapshot,load,state=>{
  pause()
  checkpoint()
  tracks=state.tracks
  active=state.active
  $('name').value=state.name
  $('master').value=state.master
  cursor=0
  range=null
  levels()
  $('fit').click()
  draw()
  hint('Project opened')
})
mic.onclick=async()=>{
  if(recorder) {
    recorder.stop()
    mic.disabled=true
    return
  }
  if(loading) return hint('Wait for import to finish.')
  pause()
  const at=cursor
  let stream
  mic.disabled=true
  $('projects').disabled=$('import').disabled=$('add').disabled=true
  try {
    stream=await navigator.mediaDevices.getUserMedia({audio:true})
    const chunks=[]
    recorder=new MediaRecorder(stream)
    recorder.ondataavailable=e=>chunks.push(e.data)
    const limit=setTimeout(()=>{if(recorder?.state==='recording') mic.click()},595000)
    recorder.onstop=()=>{
      clearTimeout(limit)
      stream.getTracks().forEach(track=>track.stop())
      const file=new File(chunks,'Recording '+(serial+1),{type:recorder.mimeType})
      recorder=null
      mic.innerHTML=icon('record')
      mic.title='Record microphone'
      mic.setAttribute('aria-label',mic.title)
      mic.setAttribute('aria-pressed','false')
      mic.disabled=false
      $('projects').disabled=$('import').disabled=$('add').disabled=false
      if(chunks.length) load([file],at)
      else hint('No audio captured.')
    }
    recorder.start(1000)
    mic.innerHTML=icon('stop')
    mic.title='Stop recording'
    mic.setAttribute('aria-label',mic.title)
    mic.setAttribute('aria-pressed','true')
    hint('Recording microphone · Click the red square to finish')
  } catch(error) {
    stream?.getTracks().forEach(track=>track.stop())
    $('projects').disabled=$('import').disabled=$('add').disabled=false
    recorder=null
    hint('Cannot record. '+error.message)
  } finally {
    mic.disabled=false
  }
}
