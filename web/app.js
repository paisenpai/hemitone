import {initLinks} from './link.js'
import {findSilence,editPoints} from './studio.js'
import {processBuffer,rate,schedule,render,tap,fadeLevel} from './audio.js'
import {exportAudio,exportMinutes} from './export.js'
import {quickConvert,mediaDuration} from './quick.js'
import {showSpectrum,normalizeLoudness} from './analysis.js'
import {editBuffer} from './editing.js'
import {menuBar} from './menus.js'
import {recovery} from './recovery.js'
import {projects,audioKey,rememberImports} from './projects.js'

const $ = id => document.getElementById(id)
const icons = {
  link:'M9 15l6-6M10 6l2-2a5.65 5.65 0 0 1 8 8l-2 2M14 18l-2 2a5.65 5.65 0 0 1-8-8l2-2',
  close:'M6 6l12 12M18 6 6 18',
  recent:'M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5M12 7v5l4 2',
  star:'M12 2l3 6.5 7 1-5 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5-5 7-1Z',
  audio:'M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4',
  folder:'M3 19V5h6l2 3h10v11zM3 11h18',
  record:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10a7 7 0 0 0 14 0M12 17v5M8 22h8',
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
  keyboard:'M2 5h20v14H2ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8'
}
icons.in = icons.out+'M10 7v6'
const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[name]+'"/></svg>'
for (const el of document.querySelectorAll('[data-i]')) {
  el.insertAdjacentHTML('afterbegin',icon(el.dataset.i))
  if (el.title) el.setAttribute('aria-label',el.title)
}
const art = document.querySelector('.drop-glass canvas').getContext('2d')
const ruby=art.createLinearGradient(0,0,0,148)
for(const [stop,color] of [[0,'#fff2ef'],[.28,'#ff9b98'],[.55,'#fa3242'],[1,'#a30011']])
  ruby.addColorStop(stop,color)
art.fillStyle=ruby
for(let x=0;x<480;x+=10) {
  const a=(x+3)/480
  const h=3+Math.sin(Math.PI*a)**1.6*(18+44*Math.sin(a*16)**4+8*Math.cos(a*90))
  art.globalAlpha=.15+.85*Math.sin(Math.PI*a)
  art.beginPath()
  art.roundRect(x,74-h,6,2*h,3)
  art.fill()
}
const colors=['#ff5761','#62c7ba','#b69afb','#efad60','#73b7ff']
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x))
const pad=n=>String(n).padStart(2,'0')
function clock(s) {
  const ms=Math.round(s*1000)
  return pad(Math.floor(ms/60000))+':'+pad(Math.floor(ms/1000)%60)+'.'+String(ms%1000).padStart(3,'0')
}
let tracks=[],active=0,cursor=0,range=null,scale=1,side=0
let ctx,playing,loop=false,loading=false,serial=0,applying=false
let playRequest=0,playbackNotice=false
let storedCursor=null,showClipping=false
const past=[],future=[]
const projectLimit=512*1024**2
const bytesOf=b=>b.numberOfChannels*b.length*4
function sourceBytes(list,seen=new Set()) {
  let total=0
  for(const t of list) for(const {buffer} of t.clips) {
    if(seen.has(buffer)) continue
    seen.add(buffer)
    total+=bytesOf(buffer)
  }
  return total
}
function checkBudget(list,extra=0) {
  if(sourceBytes(list)+extra>projectLimit) throw Error('Project limit reached (512 MiB of decoded audio).')
}
function pruneHistory() {
  const seen=new Set()
  let bytes=sourceBytes(tracks,seen)
  for(const stack of [past,future]) {
    for(let i=stack.length-1;i>=0;i--) {
      const extra=sourceBytes(stack[i].tracks,seen)
      if(bytes+extra>projectLimit+128*1024**2) {stack.splice(0,i+1);break}
      bytes+=extra
    }
  }
}
const duration=()=>Math.max(0,...tracks.map(t=>t.start+t.length))
const volume=()=>+$('master').value/100
const hint=(message,forPlayback=false)=>{
  playbackNotice=forPlayback
  $('hint').textContent=message
  $('hint').classList.toggle('ready',message==='Ready')
}
const timingDefaults={bpm:120,beats:4,beatUnit:4,division:'8',snap:false}
const emptyStudio={markers:[],limiter:false}
let studio=emptyStudio
let timing={...timingDefaults}
let drafts,opening=false
const snapshot=()=>({studio,tracks:tracks.map(t=>({...t})),active,cursor,range,name:$('name').value,master:$('master').value,timing:{...timing}})
function useTiming(values) {
  timing={...timingDefaults,...values}
  for(const id of ['bpm','beats','beatUnit','division']) $(id).value=timing[id]
  $('snap').checked=timing.snap
}
const beatSeconds=()=>240/timing.bpm/timing.beatUnit
const barSeconds=()=>beatSeconds()*timing.beats
function interval() {
  if(timing.division==='bar') return barSeconds()
  if(timing.division==='beat') return beatSeconds()
  return 240/timing.bpm/Number(timing.division)
}
function snapTime(time) {
  return timing.snap?Math.round(time/interval())*interval():time
}
function formatTime(time) {
  const ms=Math.round(time*1000)
  return pad(Math.floor(ms/3600000))+':'+clock(ms%3600000/1000)
}
function readTime(text) {
  const parts=text.trim().split(':')
  if(parts.length>3 || !parts.every((s,i)=>i===parts.length-1 ? /^\d+(\.\d{1,3})?$/.test(s) : /^\d+$/.test(s))) return NaN
  if(parts.slice(1).some(s=>Number(s)>=60)) return NaN
  return parts.reduce((time,s)=>time*60+Number(s),0)
}
// Edits, storage and renders use source seconds. Only the preview clock changes.
const playbackRate=()=>$('speed').valueAsNumber
const previewTime=seconds=>seconds/playbackRate()
function syncSelection() {
  const [start,end]=range||[cursor,cursor]
  $('fromTime').value=formatTime(previewTime(start))
  $('toTime').value=formatTime(previewTime(end))
}
for(const field of [$('fromTime'),$('toTime')]) {
  field.onfocus=()=>{pause();field.select()}
  field.onkeydown=e=>{
    if(e.key==='Escape') syncSelection()
    if(e.key==='Enter' || e.key==='Escape') {
      e.preventDefault()
      field.blur()
    }
  }
  field.onchange=()=>{
    const value=readTime(field.value)
    if(!Number.isFinite(value)) {
      hint('Enter seconds or hh:mm:ss.sss')
      return syncSelection()
    }
    const time=clamp(value*playbackRate(),0,duration())
    hint('Ready')
    const [start,end]=range||[cursor,cursor]
    if(field.id==='fromTime') selectTime(time,Math.max(time,end))
    else selectTime(Math.min(time,start),time)
  }
}
$('gridOptions').onchange=e=>{
  const el=e.target
  if(!el.validity.valid || !el.value) return useTiming(timing)
  const value=el.type==='checkbox'?el.checked:el.type==='number'?el.valueAsNumber:el.value
  if(String(timing[el.id])===String(value)) return
  checkpoint()
  timing[el.id]=value
  draw()
}
$('gridOptions').onkeydown=e=>{if(e.key==='Enter') e.target.blur()}
$('timingToggle').onclick=()=>{
  const show=$('timing').classList.toggle('expanded')
  $('timingToggle').setAttribute('aria-expanded',String(show))
}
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
  studio=state.studio??emptyStudio
  useTiming(state.timing)
  levels()
  draw()
}
$('undo').onclick=()=>restore(past,future)
$('redo').onclick=()=>restore(future,past)

function paintCursor() {
  $('cursor').style.left=cursor*scale+'px'
  $('time').value=formatTime(previewTime(cursor))
  const t=tracks[active]
  $('split').disabled=!t || splitIndex(t)<0
}
function update() {
  const t=tracks[active]
  $('selection').hidden=!range
  if (range) {
    $('selection').style.left=range[0]*scale+'px'
    $('selection').style.width=(range[1]-range[0])*scale+'px'
  }
  syncSelection()
  $('trim').disabled=!t || !range || !t.clips.some(c=>intersects(c,range))
  $('undo').disabled=!past.length
  $('redo').disabled=!future.length
  for(const id of ['copy','remove','play','stop','end','start','export','fit']) $(id).disabled=!tracks.length
  $('empty').hidden=!!tracks.length
  $('count').textContent=tracks.length
  $('duration').textContent='Duration '+clock(previewTime(duration()))
  document.querySelectorAll('.track').forEach((row,i)=>{
    row.classList.toggle('active',active===i)
    row.querySelectorAll('.clip').forEach((el,j)=>el.classList.toggle('selected',j===tracks[i].selected))
  })
  paintCursor()
}
function pause() {
  playRequest++
  if(!playing) return
  cancelAnimationFrame(playing.frame)
  for(const src of playing.sources) src.stop()
  playing.output.disconnect()
  if(playing.final!==playing.output) playing.final.disconnect()
  document.querySelectorAll('.meter:not(#inputMeter)').forEach(el=>paintMeter(el,null))
  playing=null
  $('play').innerHTML=icon('play')
  $('play').setAttribute('aria-label','Play (Space)')
  update()
}
function paintMeter(el,meter) {
  if(!el) return
  let peak=-Infinity
  for(let ch=0;ch<2;ch++) {
    let level=0
    if(meter) {
      meter.channels[ch].getFloatTimeDomainData(meter.samples)
      for(const value of meter.samples) level=Math.max(level,Math.abs(value))
      level=meter.peaks[ch]=Math.max(level,meter.peaks[ch]*.82)
    }
    const db=20*Math.log10(level)
    peak=Math.max(peak,db)
    el.children[ch].style.clipPath='inset(0 '+clamp(-db*100/60,0,100)+'% 0 0)'
  }
  el.classList.toggle('hot',peak>=0)
  el.setAttribute('aria-valuenow',Math.max(-60,Math.round(peak)))
  el.title=el.getAttribute('aria-label')+' · '+(peak<-60?'−∞':peak.toFixed(1))+' dBFS'
}
function tick() {
  if(!playing) return
  cursor=playing.from+Math.max(0,ctx.currentTime-playing.when)*playing.speed
  if(ctx.currentTime>=(playing.nextMeter||0)) {
    playing.nextMeter=ctx.currentTime+.035
    paintMeter($('masterMeter'),playing.meter)
    for(const bus of playing.buses.values()) {
      const row=$('tracks').children[bus.index]
      paintMeter(row?.querySelector('.meter'),bus.meter)
      paintMeter($('strips').children[bus.index]?.querySelector('.meter'),bus.meter)
    }
  }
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
// On iOS the default Web Audio route can follow the ringer switch.
function audioSession(type) {
  try {
    const session=navigator.audioSession
    if(session && session.type!==type) session.type=type
  } catch {} // Optional, and some browsers only implement a subset of types.
}
async function resumeAudio() {
  if(!ctx || ctx.state==='closed') {
    ctx=new AudioContext()
    ctx.onstatechange=()=>{
      if(playing && ctx.state!=='running') {
        pause()
        hint('Audio interrupted. Tap Play to resume.',true)
      }
    }
  }
  // An interrupted device can leave resume pending until another gesture.
  let timeout
  try {
    await Promise.race([ctx.resume(),new Promise((_,reject)=>{
      timeout=setTimeout(()=>reject(Error('Audio unavailable. Tap to retry.')),4000)
    })])
    if(ctx.state!=='running') throw Error('Audio interrupted. Tap to retry.')
  } finally {clearTimeout(timeout)}
}
async function play() {
  if(playing || !tracks.length) return
  if(!window.AudioContext) return hint('This browser lacks Web Audio support.')
  const request=++playRequest
  try {
    if(!recorder && !mic.disabled) audioSession('playback')
    await resumeAudio()
    if(request!==playRequest || !tracks.length) return
    const [from,to]=range || [0,duration()]
    if(cursor>=to || cursor<from) cursor=from
    const speed=playbackRate()
    playing={...schedule(ctx,tracks,cursor,to,volume(),speed,true,studio.limiter),from:cursor,to,speed}
  } catch {
    if(request===playRequest) hint('Audio unavailable. Tap Play to retry.',true)
    return
  }
  if(playbackNotice) hint('Ready')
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
  if(playing) {
    playing.output.gain.value=volume()
    for(const [t,{gain,pan}] of playing.buses) {
      gain.gain.value=t.gain
      pan.pan.value=t.pan||0
    }
  }
}
$('master').oninput=levels
$('speed').oninput=()=>{
  $('speedValue').value=playbackRate().toFixed(2)+'×'
  drawRuler($('surface').clientWidth-side)
  tracks.forEach((t,i)=>showTrackInfo($('tracks').children[i].querySelector('small'),t))
  if(!playing) return update()
  // Re-cue future clips as well as the currently audible source.
  cursor=Math.min(playing.to,playing.from+Math.max(0,ctx.currentTime-playing.when)*playing.speed)
  pause()
  play()
}
$('normal').onclick=()=>{$('speed').value=1;$('speed').oninput()}

// History shares immutable clip arrays until an edit replaces one.
const endOf=c=>c.start+c.length
const frame=x=>Math.round(x*rate)/rate
const intersects=(c,[a,b])=>frame(a-c.start)<c.length-.5/rate && frame(b-c.start)>0
function fitFades(c) {
  const total=(c.fadeIn||0)+(c.fadeOut||0)
  if(total<=c.length) return c
  const factor=c.length/total
  return {...c,fadeIn:(c.fadeIn||0)*factor,fadeOut:(c.fadeOut||0)*factor}
}
function sliceClip(c,a,b) {
  const part={...c,start:c.start+a,offset:c.offset+a,length:b-a}
  if(c.fadeIn) {
    part.fadeIn=clamp(c.fadeIn-a,0,b-a)
    part.inLevel=fadeLevel(c,a)
  }
  if(c.fadeOut) {
    part.fadeOut=clamp(b-c.length+c.fadeOut,0,b-a)
    part.outLevel=fadeLevel(c,b)
  }
  // Keep a split inside a ramp continuous at the new seam.
  if(b<c.fadeIn || a>c.length-c.fadeOut) {
    part.inLevel=fadeLevel(c,a)
    part.outLevel=fadeLevel(c,b)
  }
  return part
}
function setClips(track,clips) {
  track.clips=clips
  track.start=clips[0].start
  track.length=endOf(clips.at(-1))-track.start
  track.selected=Math.min(track.selected??0,clips.length-1)
}
function shiftTrack(track,start) {
  setClips(track,track.clips.map(c=>({...c,start:start+(c.start-track.start)})))
}
function newTrack(name,buffer,peaks,start) {
  const t={name,gain:1,mute:false,solo:false,color:colors[serial++%colors.length]}
  setClips(t,[{buffer,peaks,start,offset:0,length:buffer.duration}])
  return t
}
function splitIndex(t) {
  return t.clips.findIndex(c=>frame(cursor-c.start)>0 && frame(cursor-c.start)<c.length-.5/rate)
}
const coarse=matchMedia('(pointer: coarse)')
let waveformLimit=12000
function waveform(canvas,t,color) {
  const w=canvas.width=Math.min(waveformLimit,Math.max(1,Math.ceil(t.length*scale*2)))
  canvas.height=220
  const c=canvas.getContext('2d')
  const step=t.peaks.length/t.buffer.duration
  for(let x=0;x<w;x++) {
    const lo=(t.offset+x*t.length/w)*step
    const hi=(t.offset+(x+1)*t.length/w)*step
    let peak=0
    for(let j=Math.floor(lo);j<hi && j<t.peaks.length;j++) peak=Math.max(peak,t.peaks[j])
    const h=Math.min(106,peak*104)*fadeLevel(t,x*t.length/w)
    c.fillStyle=showClipping && peak>=1?'#ffdb48':color
    c.fillRect(x,109-h,1,2*h+2)
  }
}
function resizeLane(row,t) {
  const grip=document.createElement('div')
  grip.className='grip'
  grip.title='Resize track'
  grip.tabIndex=0
  grip.setAttribute('role','separator')
  grip.setAttribute('aria-label',grip.title)
  grip.setAttribute('aria-valuemin',158)
  grip.setAttribute('aria-valuemax',560)
  const resize=h=>{
    t.height=clamp(Math.round(h),158,560)
    row.style.height=t.height+'px'
    grip.setAttribute('aria-valuenow',t.height)
    if(row.isConnected) drafts.changed()
  }
  if(t.height) resize(t.height)
  grip.onpointerdown=e=>{
    if(e.button!==0) return
    grip.setPointerCapture(e.pointerId)
    const height=row.offsetHeight
    checkpoint()
    grip.onpointermove=ev=>resize(height+ev.clientY-e.clientY)
    grip.onlostpointercapture=()=>{grip.onpointermove=null}
  }
  grip.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown'].includes(e.key)) return
    e.preventDefault()
    checkpoint()
    resize(row.offsetHeight+(e.key==='ArrowDown'?20:-20))
  }
  row.append(grip)
}
function drawMixer() {
  const panel=$('mixer')
  if(!tracks.length) panel.hidden=true
  $('strips').replaceChildren()
  if(panel.hidden) return
  tracks.forEach((t,i)=>{
    const strip=document.createElement('div')
    strip.className='strip'
    strip.style.setProperty('--tone',t.color)
    strip.innerHTML='<div class="title"></div>'+meterMarkup('Mixer '+(i+1)+' peak')+
      '<label>Gain<input type="range" min="0" max="200"><output></output></label>'+
      '<label>Pan<input type="range" min="-100" max="100"><output></output></label>'+
      '<div class="mix"><button>Mute</button><button>Solo</button></div>'
    strip.querySelector('.title').textContent=pad(i+1)+'  '+t.name
    const side=$('tracks').children[i].querySelector('.side')
    strip.querySelectorAll('input').forEach((input,k)=>{
      const key=k?'pan':'gain'
      input.value=Math.round((t[key]||0)*100)
      input.onpointerdown=input.onkeydown=()=>checkpoint()
      const display=()=>input.nextElementSibling.value=k?panLabel(+input.value):input.value+'%'
      input.oninput=()=>{
        t[key]=+input.value/100
        if(!k) {
          side.querySelector('input').value=input.value
          side.querySelector('output').value=input.value+'%'
        } else showTrackInfo(side.querySelector('small'),t)
        display()
        levels()
      }
      display()
    })
    strip.querySelectorAll('button').forEach((button,k)=>{
      button.setAttribute('aria-pressed',t[k?'solo':'mute'])
      button.onclick=()=>side.querySelectorAll('button')[k].click()
    })
    $('strips').append(strip)
  })
}
function panLabel(pan) {
  return pan?(pan<0?'L':'R')+Math.abs(pan):'C'
}
function showTrackInfo(el,t) {
  const channels=t.clips.some(c=>c.buffer.numberOfChannels===2)?'Stereo':'Mono'
  const end='End '+clock(previewTime(endOf(t))).replace(/\.000$/,'')
  const pan=t.pan?' · '+panLabel(Math.round(t.pan*100)):''
  el.title=channels+' · '+end+pan
  el.textContent=side<150?end:el.title
}
function toggleMixer() {
  $('mixer').hidden=!$('mixer').hidden
  drawMixer()
}
$('closeMixer').onclick=toggleMixer
function meterMarkup(label) {
  return '<div class="meter" role="meter" aria-label="'+label+'" aria-valuemin="-60" aria-valuemax="6" aria-valuenow="-60"><i></i><i></i></div>'
}
function drawRuler(span) {
  const pixelsPerSecond=scale*playbackRate()
  const unit=[.1,.2,.5,1,2,5,10,15,30,60,120,300,600,1200,3600,7200,14400].find(x=>x*pixelsPerSecond>=76) || 14400
  $('surface').style.setProperty('--grid',unit*pixelsPerSecond+'px')
  const surface=$('surface')
  surface.classList.toggle('snapping',timing.snap)
  if(timing.snap) {
    // Thin out dense lines when zoomed out without changing edit precision.
    const spacing=(seconds,min)=>seconds*scale*2**Math.max(0,Math.ceil(Math.log2(min/(seconds*scale))))+'px'
    surface.style.setProperty('--division',spacing(interval(),6))
    surface.style.setProperty('--bar',spacing(barSeconds(),24))
  }
  const ticks=$('ticks')
  ticks.replaceChildren()
  for(let j=0;j*unit*pixelsPerSecond/5<span;j++) {
    const tick=document.createElement('span')
    tick.style.left=j*unit*pixelsPerSecond/5+'px'
    if(j%5) tick.className='minor'
    else tick.textContent=clock(j*unit/5).replace(unit<1?/00$/:/\.000$/,'')
    ticks.append(tick)
  }
  for(const [time,label] of studio.markers) {
    if(time>duration()) break
    const flag=document.createElement('button')
    flag.className='marker'
    flag.textContent=label
    flag.title=clock(time)+' · '+label
    flag.style.left=time*scale+'px'
    flag.onpointerdown=e=>e.stopPropagation()
    flag.onclick=()=>jump(time)
    ticks.append(flag)
  }
}
let timelineWidth=0
function draw() {
  pruneHistory()
  const scroll=$('scroll')
  side=document.querySelector('.ruler .side').offsetWidth
  const width=scroll.clientWidth-side
  timelineWidth=width
  scale=Math.min(1200,width/Math.max(duration()*1.08,tracks.length?1:30)*2**Number($('zoom').value))
  const span=Math.max(width,Math.ceil(duration()*scale+width*.12))
  $('surface').style.width=span+side+'px'
  drawRuler(span)
  // Bound aggregate canvas pixels even when many clips share a tiny source.
  const clipCount=tracks.reduce((sum,t)=>sum+t.clips.length,0)
  const pixelBytes=(coarse.matches?32:96)*1024**2
  waveformLimit=Math.min(coarse.matches?4096:12000,Math.max(1,Math.floor(pixelBytes/(220*4*Math.max(1,clipCount)))))
  $('tracks').replaceChildren()
  tracks.forEach((t,i)=>{
    const row=document.createElement('div')
    row.className='row track'
    row.setAttribute('role','group')
    row.setAttribute('aria-label','Track '+(i+1)+' · '+t.name)
    row.style.setProperty('--tone',t.color)
    row.innerHTML='<div class="side"><div class="title"></div><div class="mix"><button>Mute</button><button>Solo</button></div><label><input type="range" min="0" max="200" step="1" aria-label="Track gain"><output></output></label><small></small></div><div class="lane"></div>'
    const get=s=>row.querySelector(s)
    get('.side').insertAdjacentHTML('beforeend',meterMarkup('Track '+(i+1)+' peak'))
    get('.title').textContent=pad(i+1)+'  '+t.name
    get('.title').title=t.name
    showTrackInfo(get('small'),t)
    resizeLane(row,t)
    t.clips.forEach((c,j)=>{
      const clip=document.createElement('div')
      clip.className='clip'
      clip.dataset.index=j
      clip.innerHTML='<div class="handle" tabindex="0" data-tool="move"></div><canvas></canvas><span class="edge" data-tool="left" tabindex="0"></span><span class="edge" data-tool="right" tabindex="0"></span><span class="fade" data-tool="fadeIn" tabindex="0"></span><span class="fade" data-tool="fadeOut" tabindex="0"></span>'
      clip.querySelector('.handle').textContent='⠿  '+(c.name||t.name)
      for(const control of clip.querySelectorAll('[data-tool]')) {
        const tool=control.dataset.tool
        const label=({move:'Move clip',fadeIn:'Fade in',fadeOut:'Fade out'})[tool]||'Trim '+tool+' edge'
        control.title=label+' · Drag or use arrow keys'
        control.setAttribute('aria-label',label+' '+(j+1)+' · '+t.name)
        control.onkeydown=e=>nudge(e,i,j,tool)
      }
      paintClip(clip,c,t,j)
      get('.lane').append(clip)
    })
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
      const strip=$('strips').children[i]
      if(strip) {
        strip.querySelector('input').value=slider.value
        strip.querySelector('output').value=slider.value+'%'
      }
      get('output').textContent=slider.value+'%'
      levels()
      update()
    }
    get('.lane').onpointerdown=e=>gesture(e,i)
    $('tracks').append(row)
  })
  drawMixer()
  update()
  if(!opening) drafts?.changed()
}
function position(event) {
  return Math.max(0,(event.clientX-$('ticks').getBoundingClientRect().left)/scale)
}
function anchor(c,tool) {
  if(tool==='fadeIn') return c.start+(c.fadeIn||0)
  if(tool==='fadeOut') return endOf(c)-(c.fadeOut||0)
  return tool==='right'?endOf(c):c.start
}
function boundsFor(c,t,j) {
  const lo=j?endOf(t.clips[j-1]):0
  const hi=t.clips[j+1]?.start??Infinity
  return {
    move:[lo,Math.min(Math.max(3600,c.start),hi-c.length)],
    left:[Math.max(lo,c.start-c.offset),endOf(c)-1/rate],
    right:[c.start+1/rate,Math.min(hi,c.start+c.buffer.duration-c.offset)],
    fadeIn:[c.start,endOf(c)-(c.fadeOut||0)],
    fadeOut:[c.start+(c.fadeIn||0),endOf(c)]
  }
}
function paintClip(el,c,t,j) {
  el.style.left=c.start*scale+'px'
  el.style.width=Math.max(3,c.length*scale)+'px'
  el.style.setProperty('--fade-in',100*(c.fadeIn||0)/c.length+'%')
  el.style.setProperty('--fade-out',100*(c.fadeOut||0)/c.length+'%')
  for(const tool of ['fadeIn','fadeOut']) el.querySelector('[data-tool='+tool+']').title=(tool==='fadeIn'?'Fade in':'Fade out')+' · '+formatTime(c[tool]||0)
  const limits=boundsFor(c,t,j)
  for(const control of el.querySelectorAll('[data-tool]')) {
    const tool=control.dataset.tool
    const [min,max]=limits[tool]
    const value=anchor(c,tool)
    control.setAttribute('role','slider')
    control.setAttribute('aria-valuemin',Math.min(min,value))
    control.setAttribute('aria-valuemax',Math.max(max,value))
    control.setAttribute('aria-valuenow',value)
    control.setAttribute('aria-valuetext',formatTime(value)+(tool.startsWith('fade')?' · duration '+formatTime(c[tool]||0):''))
    control.setAttribute('aria-description',value.toFixed(3)+' seconds.'+
      (tool==='move'?' Left and right move in time. Up and down change tracks.':''))
  }
  waveform(el.querySelector('canvas'),c,t.color)
}
function adjust(track,j,original,tool,target) {
  const clips=track.clips.slice()
  const lo=j?endOf(clips[j-1]):0
  const hi=clips[j+1]?.start??Infinity
  const c={...original}
  // Bound the edit by adjacent clips and the original source, keeping one sample.
  if(tool==='fadeIn' || tool==='fadeOut') {
    const entering=tool==='fadeIn'
    c[tool]=clamp(frame(entering?target-c.start:endOf(c)-target),0,c.length-(c[entering?'fadeOut':'fadeIn']||0))
    delete c.inLevel
    delete c.outLevel
  } else if(tool==='left') {
    const delta=clamp(Math.round((target-c.start)*rate),
      Math.max(-Math.round(c.offset*rate),Math.ceil((lo-c.start)*rate-1e-6)),Math.round(c.length*rate)-1)/rate
    c.start+=delta
    c.offset+=delta
    c.length-=delta
  } else if(tool==='right') {
    c.length=clamp(Math.round((target-c.start)*rate),1,
      Math.min(c.buffer.length-Math.round(c.offset*rate),Math.floor((hi-c.start)*rate+1e-6)))/rate
  } else c.start=clamp(target,lo,Math.max(lo,Math.min(Math.max(3600,c.start),hi-c.length)))
  clips[j]=fitFades(c)
  setClips(track,clips)
  cursor=anchor(clips[j],tool)
  return clips[j]
}
// Preview a free interval without mutating either track or its undo history.
function placement(source,j,destination,time) {
  const clip=source.clips[j]
  const others=source===destination?source.clips.filter(c=>c!==clip):destination.clips
  let left=0,start=null
  for(let k=0;k<=others.length;k++) {
    const right=k===others.length?Math.max(3600,clip.start):others[k].start-clip.length
    if(right>=left-1e-8) {
      const candidate=clamp(time,left,Math.max(left,right))
      if(start===null || Math.abs(candidate-time)<Math.abs(start-time)) start=candidate
    }
    if(others[k]) left=endOf(others[k])
  }
  if(start===null) return null
  return {source,clip,destination,start}
}
// An outgoing tail and incoming head must overlap, with neither fully contained.
function crossfadePair(track) {
  if(!track) return
  const c=track.clips[track.selected]
  const adjacent=[tracks[tracks.indexOf(track)-1],tracks[tracks.indexOf(track)+1]]
  for(const other of adjacent) {
    if(!other) continue
    for(const d of other.clips) {
      const [a,b]=c.start<d.start?[c,d]:[d,c]
      const overlap=endOf(a)-b.start
      if(overlap>1/rate && overlap<Math.min(a.length,b.length)-1/rate)
        return [[track,c,c===a?'fadeOut':'fadeIn',overlap],[other,d,d===a?'fadeOut':'fadeIn',overlap]]
    }
  }
}
function crossfade(pair) {
  for(const [track,clip,key,overlap] of pair) {
    const opposite=key==='fadeIn'?'fadeOut':'fadeIn'
    const next={...clip,[key]:overlap,[opposite]:Math.min(clip[opposite]||0,clip.length-overlap)}
    delete next.inLevel
    delete next.outLevel
    setClips(track,track.clips.map(c=>c===clip?next:c))
  }
}
let autoFade=false
function place(move) {
  if(!move) return
  const {source,clip,destination,start}=move
  if(!tracks.includes(destination) || !source.clips.includes(clip)) return
  if(source===destination && start===clip.start) return
  checkpoint()
  const rest=source.clips.filter(c=>c!==clip)
  if(rest.length) setClips(source,rest)
  else if(source!==destination) tracks.splice(tracks.indexOf(source),1)
  const moved={...clip,start,name:clip.name||source.name}
  const clips=[...(source===destination?rest:destination.clips),moved].sort((a,b)=>a.start-b.start)
  setClips(destination,clips)
  destination.selected=clips.indexOf(moved)
  const pair=autoFade && crossfadePair(destination)
  if(pair) crossfade(pair)
  active=tracks.indexOf(destination)
  range=null
  cursor=start
  hint('Ready')
}
function nudge(e,i,j,tool) {
  if(tool==='move' && ['ArrowUp','ArrowDown'].includes(e.key)) {
    e.preventDefault()
    const dest=tracks[i+(e.key==='ArrowUp'?-1:1)]
    if(!dest) return
    pause()
    place(placement(tracks[i],j,dest,tracks[i].clips[j].start))
    draw()
    document.querySelector('.track.active .selected .handle').focus()
    return
  }
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  pause()
  checkpoint()
  const t=tracks[i],c=t.clips[j],x=anchor(c,tool)
  const direction=['ArrowRight','ArrowUp'].includes(e.key)?1:-1
  const [min,max]=boundsFor(c,t,j)[tool]
  const next=e.key==='Home'?min:e.key==='End'?max:timing.snap?(direction===1?Math.floor(x/interval()+1e-8)+1:Math.ceil(x/interval()-1e-8)-1)*interval():x+direction*.1
  active=i
  t.selected=j
  range=null
  adjust(t,j,c,tool,next)
  draw()
  document.querySelector('.track.active .selected [data-tool="'+tool+'"]').focus()
}
function gesture(event,i) {
  if(event.button!==0 || !tracks.length || !event.isPrimary) return
  const el=event.currentTarget
  // A touch drag on the ruler scrolls the timeline. Seek only on a tap.
  if(event.pointerType==='touch' && el===$('ticks')) {
    el.onpointerup=e=>{
      if(e.pointerId===event.pointerId && Math.abs(e.clientX-event.clientX)<8) seek(snapTime(position(e)))
    }
    el.onpointercancel=el.onlostpointercapture=()=>{el.onpointerup=null}
    el.setPointerCapture(event.pointerId)
    return
  }
  pause()
  el.setPointerCapture(event.pointerId)
  const t=tracks[i],clip=event.target.closest('.clip'),tool=event.target.dataset.tool
  const x=position(event)
  const j=clip?Number(clip.dataset.index):t.clips.findIndex(c=>x>=c.start && x<endOf(c))
  const original=t.clips[j]
  let changed=false,move=null
  active=i
  if(j>=0) t.selected=j
  range=null
  cursor=Math.min(snapTime(x),duration())
  update()
  el.onpointermove=e=>{
    const at=position(e)
    const threshold=event.pointerType==='touch'?8:3
    if(!changed && Math.abs(at-x)*scale<threshold && (tool!=='move' || Math.abs(e.clientY-event.clientY)<threshold)) return
    if(tool==='move') {
      const rows=Array.from($('tracks').children)
      const index=rows.findIndex(row=>{
        const box=row.getBoundingClientRect()
        return e.clientY>=box.top && e.clientY<box.bottom
      })
      const target=tracks[index]
      move=target?placement(t,j,target,snapTime(original.start+at-x)):null
      rows.forEach((row,k)=>row.classList.toggle('receiving',!!move && k===index && k!==i))
      clip.classList.add('dragging')
      clip.style.transform='translateY('+(move?rows[index].offsetTop-rows[i].offsetTop:0)+'px)'
      clip.style.left=(move?.start??original.start)*scale+'px'
      if(move) cursor=move.start
    } else if(tool) {
      if(!changed) checkpoint()
      const origin=anchor(original,tool)
      const c=adjust(t,j,original,tool,snapTime(origin+at-x))
      paintClip(clip,c,t,j)
    } else {
      const a=Math.min(snapTime(x),duration()),b=Math.min(snapTime(at),duration())
      cursor=Math.min(a,b)
      range=Math.abs(b-a)>.001?[cursor,Math.max(a,b)]:null
    }
    changed=true
    update()
  }
  el.onpointerup=()=>{
    if(move) place(move)
  }
  el.onlostpointercapture=()=>{
    el.onpointerup=null
    if(tool==='move' && changed) {cursor=Math.min(cursor,duration());hint('Ready')}
    el.onpointermove=null
    if(tool && changed) draw()
  }
}
$('ticks').onpointerdown=e=>gesture(e,active)
$('zoom').oninput=draw
$('in').onclick=()=>{$('zoom').stepUp(5);draw()}
$('out').onclick=()=>{$('zoom').stepDown(5);draw()}
$('fit').onclick=()=>{$('zoom').value=0;$('scroll').scrollLeft=0;draw()}
// A status message or mixer can change height while a pointer owns a clip.
const layout=new ResizeObserver(()=>{
  if($('scroll').clientWidth-document.querySelector('.ruler .side').offsetWidth!==timelineWidth) draw()
})
layout.observe($('scroll'))
layout.observe(document.querySelector('.ruler .side'))

function edit(action) {
  pause()
  const t=tracks[active]
  if(range && action==='remove' && !t.clips.some(c=>intersects(c,range))) return hint('The selection misses this track.')
  checkpoint()
  if(action==='copy') {
    tracks.splice(active+1,0,{...t,name:t.name+' copy',color:colors[serial++%colors.length]})
    active++
  } else {
    const split=splitIndex(t)
    const clips=t.clips.flatMap((c,j)=>{
      const part=(a,b)=>sliceClip(c,a,b)
      if(action==='split') {
        if(j!==split) return [c]
        const cut=frame(cursor-c.start)
        return [part(0,cut),part(cut,c.length)]
      }
      if(!range) return j===t.selected?[]:[c]
      const [a,b]=range.map(x=>clamp(frame(x-c.start),0,frame(c.length)))
      if(action==='ripple') {
        const shift=frame(range[1])-frame(range[0])
        const result=[]
        if(a>0) result.push(a>=frame(c.length)?c:part(0,a))
        if(b<frame(c.length)) {
          const tail=part(b,c.length)
          result.push({...tail,start:Math.max(0,tail.start-shift)})
        }
        return result
      }
      if(action==='trim') return b>a? [part(a,b)]:[]
      if(b<=a) return [c]
      return [a>0 && part(0,a),b<frame(c.length) && part(b,c.length)].filter(Boolean)
    })
    if(clips.length) {
      setClips(t,clips)
      if(action==='split') t.selected=split+1
    } else {
      tracks.splice(active,1)
      active=clamp(active,0,Math.max(0,tracks.length-1))
    }
  }
  if(action==='ripple') cursor=range[0]
  range=null
  cursor=Math.min(cursor,duration())
  hint('Ready')
  draw()
}
for(const id of ['remove','split','copy','trim']) $(id).onclick=()=>edit(id)

async function load(files,at=0,remember=true,existingKey) {
  if(loading || recorder) return hint('Finish the current import or recording first.')
  if(!files.length) return
  if(!window.OfflineAudioContext) return hint('This browser lacks Web Audio support.')
  loading=true
  $('add').disabled=$('import').disabled=true
  $('projects').disabled=true
  const newTracks=[],failed=[],imports=[]
  let libraryError=false
  const decoder=new OfflineAudioContext(2,1,rate)
  for (const file of files) {
    hint('Opening '+file.name+'…')
    try {
      if(file.size>256*1024**2) throw Error('File exceeds 256 MiB')
      // Reject known long recordings before allocating their decoded PCM.
      if(file.size>8*1024**2 && await mediaDuration(file)>1201)
        throw Error('Over 20 minutes. Use Quick Convert for longer files.')
      const bytes=await file.arrayBuffer()
      let key=existingKey
      if(remember) {
        try {key=await audioKey(bytes)} catch {libraryError=true}
      }
      const buffer=await decoder.decodeAudioData(bytes)
      if(buffer.numberOfChannels>2 || buffer.duration>1200) throw Error('Use mono or stereo up to 20 minutes')
      checkBudget([...tracks,...newTracks],bytesOf(buffer))
      const peaks=await processBuffer(buffer,'peaks')
      const track=newTrack(file.name,buffer,peaks,at)
      if(key) {
        track.clips[0].sourceKey=key
        if(remember) imports.push({file,track})
      }
      newTracks.push(track)
    } catch(error) {failed.push(file.name+' — '+error.message)}
  }
  try {checkBudget([...tracks,...newTracks])}
  catch(error) {failed.push(error.message);newTracks.length=0}
  if(newTracks.length) {
    pause()
    checkpoint()
    active=tracks.length
    tracks.push(...newTracks)
    range=null
    cursor=at
    draw()
    document.querySelector('.active')?.scrollIntoView({block:'nearest'})
    if(imports.length) {
      try {await rememberImports(imports)} catch {libraryError=true}
    }
  }
  loading=false
  $('add').disabled=$('import').disabled=false
  $('projects').disabled=false
  hint(failed.length?'Could not open '+failed.join(', '):libraryError?'Imported, but Audio files could not be updated.':'Ready')
}
$('files').onchange=()=>{
  importFiles([...$('files').files])
  $('files').value=''
}
function importFiles(files,at=0) {
  if(!files.some(file=>/\.hemitone$/i.test(file.name))) return load(files,at)
  if(files.length!==1) return details('Open one project','Drop a single .hemitone file, then add any other audio.')
  return projectTask('open',files[0])
}
$('add').onclick=$('import').onclick=()=>$('files').click()
const main=document.querySelector('main')
function canOpen() {
  if(loading || recorder || applying || creating) {
    hint('Finish the current operation first.')
    return false
  }
  pause()
  return true
}
const quick=quickConvert(canOpen)
const openLink=initLinks({load,quick,hint,canOpen})
$('quick').onclick=()=>quick()
window.ondragover=e=>{e.preventDefault();main.classList.add('over')}
window.ondragleave=e=>{if(!e.relatedTarget) main.classList.remove('over')}
window.ondrop=e=>{
  e.preventDefault()
  main.classList.remove('over')
  if($('linkDialog').open) return
  if($('converter').open || e.target.closest?.('#quick')) return quick([...e.dataTransfer.files])
  if(document.querySelector('dialog[open]:not(#library)')) return
  const files=[...e.dataTransfer.files]
  if($('library').open && !files.some(file=>/\.hemitone$/i.test(file.name))) return
  importFiles(files,tracks.length && main.contains(e.target)?Math.min(3600,snapTime(position(e))):0)
}
$('help').onclick=()=>$('guide').showModal()
document.onkeydown=e=>{
  if(document.querySelector('dialog[open],#fx:popover-open') || e.target.closest('input,select') || e.altKey || recorder) return
  const key=e.key.toLowerCase()
  if((e.ctrlKey||e.metaKey) && key==='o' && !e.shiftKey) {
    e.preventDefault()
    if(!$('projects').disabled) pickProject()
    return
  }
  if((e.ctrlKey||e.metaKey) && key==='a' && tracks.length) {
    e.preventDefault()
    selectTime(0,duration())
    return
  }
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
  $('exportError').textContent=''
  const mp3=$('format').value==='mp3'
  $('quality').hidden=!mp3
  const batch=$('source').value==='batch'
  $('note').textContent=(batch?'One file per track · ':mp3?'Bitrate in kbps · ':'16-bit PCM · ')+exportMinutes+' min max'
  $('saveLabel').textContent=batch?'Download ZIP':'Download'
}
$('source').onchange=$('format').onchange=options
$('export').onclick=()=>{
  $('source').options[1].disabled=!range
  $('source').value=range?'range':'mix'
  options()
  $('settings').showModal()
}
let exporting=null
function cancelExport() {
  if(exporting) {
    exporting.abort()
    $('note').textContent='Canceling…'
  } else $('settings').close()
}
$('cancel').onclick=cancelExport
$('settings').oncancel=e=>{e.preventDefault();cancelExport()}
$('settings').querySelector('form').onsubmit=async event=>{
  event.preventDefault()
  if(exporting) return
  exporting=new AbortController()
  const button=$('save'),label=$('saveLabel'),idle=label.textContent
  $('exportError').textContent=''
  button.setAttribute('aria-label',idle)
  $('cancel').setAttribute('aria-label','Cancel export')
  $('cancel').focus()
  const progress=(message,fraction)=>{
    if(exporting.signal.aborted) return
    const percent=Math.floor(fraction*100)+'%'
    button.style.setProperty('--fill',percent)
    label.textContent=percent
    $('note').textContent=message
  }
  progress('Rendering',0)
  const controls=$('settings').querySelectorAll('#save,select')
  for(const el of controls) el.disabled=true
  try {
    const mode=$('source').value,format=$('format').value
    const settings={mode,format,limiter:studio.limiter,volume:volume(),channels:+$('channels').value,rate:+$('rate').value,bitrate:+$('bitrate').value}
    const blob=await exportAudio(snapshot().tracks,active,range,settings,exporting.signal,progress)
    progress('Preparing download',1)
    // Let the final fill paint before the native download closes this dialog.
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      await new Promise(resolve=>setTimeout(resolve,230))
    exporting.signal.throwIfAborted()
    const link=document.createElement('a')
    const name=$('name').value.trim()
    const t=mode==='track'?tracks[active]:tracks.length===1?tracks[0]:null
    const base=name && name!=='Untitled project'?name:t?t.name.replace(/\.[^.]+$/,''):'Mix'
    link.download=base+'-hemitone.'+(mode==='batch'?'zip':format)
    link.href=URL.createObjectURL(blob)
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    $('settings').close()
    hint('Exported '+link.download)
  } catch(error) {
    if(exporting.signal.aborted) {
      $('settings').close()
      hint('Export canceled')
    } else {
      $('note').textContent=''
      $('exportError').textContent='Export failed. '+error.message
    }
  } finally {
    exporting=null
    label.textContent=idle
    button.style.removeProperty('--fill')
    button.removeAttribute('aria-label')
    $('cancel').removeAttribute('aria-label')
    for(const el of controls) el.disabled=false
    if($('exportError').textContent) button.focus()
  }
}
draw()

const mic=$('record')
mic.hidden=!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)
let recorder,headphones
$('listen').onclick=()=>$('monitoring').showModal()
function listenLevel() {
  const level=$('listenGain').valueAsNumber
  if(headphones) headphones.gain.setTargetAtTime(level/100,ctx.currentTime,.01)
  $('listenLevel').value=level?level+'%':'Off'
  $('listen').setAttribute('aria-pressed',String(level>0))
}
$('listenGain').oninput=listenLevel
function muteMonitor() {
  $('listenGain').value=0
  listenLevel()
}
$('silenceMic').onclick=muteMonitor
navigator.mediaDevices?.addEventListener?.('devicechange',muteMonitor)
document.addEventListener('visibilitychange',()=>{if(document.hidden) muteMonitor()})
function closeMonitor() {
  $('monitoring').close()
  headphones?.disconnect()
  headphones=null
  muteMonitor()
  $('listen').hidden=true
  $('import').hidden=false
}
function openState(state) {
  checkBudget(state.tracks)
  pause()
  checkpoint()
  tracks=state.tracks
  storedCursor=null
  studio=state.studio??emptyStudio
  useTiming(state.timing)
  active=state.active
  $('name').value=state.name
  $('master').value=state.master
  cursor=state.cursor??0
  range=state.range??null
  levels()
  $('zoom').value=0
  $('scroll').scrollLeft=0
  opening=true
  try {draw()} finally {opening=false}
  hint(tracks.length?'Project opened':'Ready')
}
drafts=recovery(snapshot,openState)
const {saveCopy,canReplace,forget,selectedState}=projects(snapshot,load,pause,openState,drafts.clean,(clip,name)=>{
  checkpoint()
  addBuffer(clip.buffer,clip.peaks,name,0)
  tracks[active].clips[0].sourceKey=clip.sourceKey
  draw()
})
function pickProject() {
  const picker=$('projectFile')
  picker.value=''
  picker.click()
}
$('importProject').onclick=pickProject
$('exportProject').onclick=()=>projectTask('saved')
$('projectFile').onchange=()=>{
  const file=$('projectFile').files[0]
  $('projectFile').value=''
  if(file) projectTask('open',file)
}
function projectFilename(name) {
  const stem=name.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/\.hemitone$/i,'').replace(/[. ]+$/,'')||'Untitled project'
  return (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)?'_':'')+stem+'.hemitone'
}
async function projectTask(action,file) {
  if(loading || applying || creating || recorder || $('projects').disabled)
    return hint('Finish the current operation first.')
  const dialog=$('projectTask'),library=$('library')
  const openingFile=action==='open'
  pause()
  loading=true
  $('projects').disabled=true
  const controller=new AbortController()
  const {signal}=controller
  $('taskName').textContent=openingFile?'Opening project…':'Preparing project…'
  $('projectContents').hidden=openingFile
  dialog.oncancel=dialog.querySelector('form').onsubmit=e=>{
    e.preventDefault()
    controller.abort()
    $('taskName').textContent='Canceling…'
  }
  dialog.showModal()
  try {
    const {unpackProject,packProject}=await import('./portable.js')
    signal.throwIfAborted()
    if(openingFile) {
      // Validate before asking to replace anything. Imported sessions remain
      // drafts until explicitly saved, even when a local name matches.
      const state=await unpackProject(file,signal)
      signal.throwIfAborted()
      dialog.close()
      if(!await canReplace()) return
      if(library.open) library.close()
      openState(state)
      forget()
      drafts.changed()
    } else {
      const state=action==='saved'?await selectedState(signal):snapshot()
      const blob=await packProject(state,signal)
      signal.throwIfAborted()
      const link=document.createElement('a')
      link.download=projectFilename(state.name)
      link.href=URL.createObjectURL(blob)
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
      if(library.open) $('storage').textContent='Exported '+link.download
      else hint('Exported '+link.download)
    }
  } catch(error) {
    dialog.close()
    if(!signal.aborted) details(openingFile?'Cannot open project':'Cannot export project',error.message)
  } finally {
    dialog.close()
    dialog.oncancel=dialog.querySelector('form').onsubmit=null
    loading=false
    $('projects').disabled=false
  }
}
document.addEventListener('input',e=>{
  if(e.target.matches('#name,#master,.track input,.strip input')) drafts.changed()
})
mic.onclick=async()=>{
  if(recorder) {
    if(recorder.state!=='inactive') recorder.stop()
    closeMonitor()
    mic.disabled=true
    return
  }
  if(loading) return hint('Wait for import to finish.')
  pause()
  const at=cursor
  const seconds=Math.min(1195,Math.floor((projectLimit-sourceBytes(tracks))/(rate*8))-5)
  if(seconds<1) return hint('Free project space before recording.')
  let stream,monitor,input,limit
  mic.disabled=true
  $('projects').disabled=$('import').disabled=$('add').disabled=true
  try {
    audioSession('play-and-record')
    // Activate Web Audio in the tap handler before the permission dialog.
    await resumeAudio()
    stream=await navigator.mediaDevices.getUserMedia({audio:true})
    if(ctx.state!=='running') await resumeAudio()
    recorder=new MediaRecorder(stream)
    input=ctx.createMediaStreamSource(stream)
    headphones=ctx.createGain()
    headphones.gain.value=0
    input.connect(headphones).connect(ctx.destination)
    $('import').hidden=true
    $('listen').hidden=false
    listenLevel()
    const meter=tap(ctx,input)
    $('inputMeter').hidden=false
    const started=performance.now()
    let elapsed=-1
    monitor=setInterval(()=>{
      paintMeter($('inputMeter'),meter)
      const second=Math.floor((performance.now()-started)/1000)
      if(second!==elapsed) {
        elapsed=second
        mic.querySelector('span').textContent=clock(second).split('.')[0]
      }
    },50)
    const chunks=[]
    recorder.ondataavailable=e=>chunks.push(e.data)
    limit=setTimeout(()=>{if(recorder?.state==='recording') mic.click()},seconds*1000)
    recorder.onstop=()=>{
      clearTimeout(limit)
      clearInterval(monitor)
      closeMonitor()
      input.disconnect()
      $('inputMeter').hidden=true
      stream.getTracks().forEach(track=>track.stop())
      audioSession('playback')
      const file=new File(chunks,'Recording '+(serial+1),{type:recorder.mimeType})
      recorder=null
      mic.innerHTML=icon('record')+'<span>Record</span>'
      mic.title='Record microphone'
      mic.setAttribute('aria-label',mic.title)
      mic.setAttribute('aria-pressed','false')
      mic.disabled=false
      $('projects').disabled=$('import').disabled=$('add').disabled=false
      if(chunks.length) load([file],at,false)
      else hint('No audio captured.')
    }
    recorder.start(1000)
    mic.innerHTML=icon('stop')+'<span aria-hidden="true">00:00</span>'
    mic.title='Stop recording'
    mic.setAttribute('aria-label',mic.title)
    mic.setAttribute('aria-pressed','true')
    hint('Recording microphone')
  } catch(error) {
    clearTimeout(limit)
    clearInterval(monitor)
    closeMonitor()
    input?.disconnect()
    $('inputMeter').hidden=true
    stream?.getTracks().forEach(track=>track.stop())
    audioSession('playback')
    $('projects').disabled=$('import').disabled=$('add').disabled=false
    recorder=null
    hint('Cannot record. '+error.message)
  } finally {
    mic.disabled=false
  }
}

// Empty workspace only. Draw a field of fine threads, then sample the field
// through the rounded edge of the import control. No continuous render loop.
const motionPreference=matchMedia('(prefers-reduced-motion: reduce)')
let still=false
function syncMotion() {
  $('empty').classList.toggle('paused',still || document.hidden)
}
document.addEventListener('visibilitychange',syncMotion)
syncMotion()
function setupGlass() {
  const panel=document.querySelector('.drop-glass')
  const canvas=$('silk')
  const reduce=matchMedia('(prefers-reduced-transparency: reduce)')
  const interactive=matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)')
  for (const surface of document.querySelectorAll('.group,.drop-glass')) {
    surface.addEventListener('pointermove',e=>{
      if (!interactive.matches || reduce.matches) return
      const rect=surface.getBoundingClientRect()
      surface.style.setProperty('--light-x',e.clientX-rect.left+'px')
      surface.style.setProperty('--light-y',e.clientY-rect.top+'px')
    })
  }
  function paint() {
    const waves=[$('tide'),canvas,$('undertow')]
    if ($('empty').hidden || !canvas.clientWidth || !canvas.clientHeight) {
      for(const surface of waves) surface.width=surface.height=0
      return
    }
    // Cap backing stores on high-DPI screens. Only the stationary layer
    // needs a full-resolution glass rim. CSS moves the other two textures.
    const area=canvas.clientWidth*canvas.clientHeight
    const ratio=Math.min(coarse.matches?1.5:2,devicePixelRatio,Math.sqrt((coarse.matches?800000:2000000)/area))
    const w=canvas.width=Math.round(canvas.clientWidth*ratio)
    const h=canvas.height=Math.round(canvas.clientHeight*ratio)
    const c=canvas.getContext('2d',{willReadFrequently:true})
    c.fillStyle='#0b090d'
    c.fillRect(0,0,w,h)
    const glow=c.createRadialGradient(w*.5,h*.52,0,w*.5,h*.52,Math.max(w,h)*.56)
    glow.addColorStop(0,'#530513')
    glow.addColorStop(.55,'#260810')
    glow.addColorStop(1,'#0b090d')
    c.fillStyle=glow
    c.fillRect(0,0,w,h)
    const mobile=w<h
    const amplitude=Math.min(h*.3,w*.24)
    for(let layer=0;layer<3;layer++) {
      const surface=waves[layer]
      if(surface!==canvas) {
        const density=Math.min(ratio,Math.sqrt((coarse.matches?400000:1000000)/area))
        surface.width=Math.round(canvas.clientWidth*density)
        surface.height=Math.round(canvas.clientHeight*density)
      }
      const ink=surface.getContext('2d')
      ink.save()
      ink.scale(surface.width/w,surface.height/h)
      ink.globalCompositeOperation='lighter'
      const path=new Path2D()
      for(let i=0;i<96;i++) {
        const k=i/95
        for(let j=0;j<=360;j++) {
          const u=j/360
          const x=u*w
          const a=u*8.6+layer*.94+k*.9
          const z=Math.sin(a)*(.62+.42*k)+.34*Math.sin(a*1.8-4*k+layer)
          const y=h*(mobile ? .44 : .49)+amplitude*(z+.75*(k-.5))+(mobile?(u-.5)*h*.63:0)
          if(j===0) path.moveTo(x,y)
          else path.lineTo(x,y)
        }
      }
      ink.lineWidth=ratio*.74
      ink.strokeStyle=['#e719302c','#b3082121','#ff23321a'][layer]
      ink.stroke(path)
      ink.restore()
    }
    c.globalCompositeOperation='source-over'
    if(reduce.matches) return
    const rect=panel.getBoundingClientRect()
    const box=canvas.getBoundingClientRect()
    const x0=Math.round((rect.left-box.left)*ratio)
    const y0=Math.round((rect.top-box.top)*ratio)
    const width=Math.min(w-x0,Math.round(rect.width*ratio))
    const height=Math.min(h-y0,Math.round(rect.height*ratio))
    if(x0<0 || y0<0 || width<=0 || height<=0) return
    const radius=parseFloat(getComputedStyle(panel).borderRadius)*ratio
    const edge=Math.min(radius*.65,24*ratio)
    const src=c.getImageData(x0,y0,width,height)
    const dst=c.createImageData(width,height)
    // Signed distance and outward normal of a rounded rectangle.
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
      const dx=x-width/2,dy=y-height/2
      const qx=Math.abs(dx)-width/2+radius,qy=Math.abs(dy)-height/2+radius
      const ax=Math.max(qx,0),ay=Math.max(qy,0)
      const length=Math.hypot(ax,ay)
      const d=radius-length-Math.min(Math.max(qx,qy),0)
      const k=(y*width+x)*4
      if(d<0 || d>edge) {
        dst.data[k]=src.data[k]
        dst.data[k+1]=src.data[k+1]
        dst.data[k+2]=src.data[k+2]
      } else {
        const nx=Math.sign(dx)*ax/length,ny=Math.sign(dy)*ay/length
        const bend=edge*1.35*(1-d/edge)**3
        const i=(Math.round(y-ny*bend)*width+Math.round(x-nx*bend))*4
        const light=(.5+.5*Math.cos(2*Math.atan2(ny,nx)-1.4))**3
        const shine=light*(150*Math.exp(-d/ratio)+23*Math.exp(-d/(6*ratio)))
        for(let j=0;j<3;j++) dst.data[k+j]=src.data[i+j]+shine
      }
      dst.data[k+3]=255
    }
    c.putImageData(dst,x0,y0)
  }
  const observer=new ResizeObserver(paint)
  observer.observe(panel)
  observer.observe(canvas)
  reduce.addEventListener('change',paint)
}
setupGlass()

function details(title,text) {
  const dialog=$('details')
  dialog.querySelector('h2').textContent=title
  dialog.querySelector('p').textContent=text
  dialog.showModal()
}

// Preview only a short excerpt. Never enqueue a second render while a worker is busy.
function previewEffect(dialog,input,mode) {
  const button=$('effectPreview')
  button.hidden=mode===undefined
  if(button.hidden) return
  pause()
  const track=tracks[active]
  const clip=range?track.clips.find(c=>intersects(c,range)):track.clips[track.selected]
  let source,timer,amplify,running=false,revision=0,pending=false
  const stop=()=>{
    revision++
    clearTimeout(timer)
    running=false
    source?.stop()
    source=null
    button.textContent='Preview'
  }
  async function playExcerpt() {
    if(pending || !running || !input.checkValidity()) return
    const id=revision
    pending=true
    try {
      if(!clip) throw Error('Select audio on the active track.')
      await resumeAudio()
      if(id!==revision) return
      const start=Math.max(clip.start,range?.[0]??clip.start)
      const end=Math.min(endOf(clip),range?.[1]??Infinity,start+4)
      const length=Math.round((end-start)*rate)
      if(length<2) throw Error('Select a longer excerpt.')
      let buffer=ctx.createBuffer(clip.buffer.numberOfChannels,length,rate)
      for(let i=0;i<buffer.numberOfChannels;i++)
        clip.buffer.copyFromChannel(buffer.getChannelData(i),i,Math.round((clip.offset+start-clip.start)*rate))
      const value=input.valueAsNumber
      if(mode===6) {
        amplify=ctx.createGain()
        amplify.gain.value=10**(value/20)
      } else if(mode==='loudness') await normalizeLoudness(buffer,0,length,value)
      else if(mode===20) buffer=await changeSpeed(buffer,0,length,value)
      else if(typeof mode==='string') buffer=await editBuffer(buffer,0,length,mode,value)
      else {
        const result=await processBuffer(buffer,'peaks',null,{from:0,to:length,mode,value})
        result.planes.forEach((plane,i)=>buffer.copyToChannel(plane,i))
      }
      if(id!==revision || !dialog.open) return
      source=ctx.createBufferSource()
      source.buffer=buffer
      const gain=ctx.createGain()
      gain.gain.value=volume()
      if(amplify) source.connect(amplify).connect(gain)
      else source.connect(gain)
      gain.connect(ctx.destination)
      source.onended=()=>{if(id===revision) stop()}
      source.start()
    } catch(error) {
      if(id===revision) {
        stop()
        $('bounds').textContent=error.message
      }
    } finally {
      pending=false
      if(running && id!==revision && dialog.open) refresh()
    }
  }
  function refresh() {
    if(!running) return
    if(amplify && source && input.checkValidity()) {
      amplify.gain.setTargetAtTime(10**(input.valueAsNumber/20),ctx.currentTime,.01)
      return
    }
    revision++
    source?.stop()
    source=null
    clearTimeout(timer)
    timer=setTimeout(playExcerpt,180)
  }
  button.onclick=()=>{
    if(running) return stop()
    if(!input.reportValidity()) return
    running=true
    button.textContent='Stop'
    playExcerpt()
  }
  input.addEventListener('input',refresh)
  dialog.addEventListener('close',()=>{
    stop()
    input.removeEventListener('input',refresh)
    button.onclick=null
  },{once:true})
}

function parameter(title,[label,min,max,value,step],run,mode) {
  const dialog=$('parameter')
  const input=$('amount')
  dialog.querySelector('h2').textContent=title
  dialog.querySelector('span').textContent=label
  Object.assign(input,{min,max,step,value})
  $('bounds').textContent=min+' to '+max
  previewEffect(dialog,input,mode)
  $('dismiss').onclick=()=>dialog.close()
  dialog.querySelector('form').onsubmit=e=>{
    e.preventDefault()
    dialog.close()
    run(input.valueAsNumber)
  }
  dialog.showModal()
  input.select()
}

let previousEffect
function effect(name,mode,settings) {
  const run=value=>applyEffect({name,mode,value})
  return [name,()=>settings?parameter(name,settings,run,mode):run(0)]
}
const groups=[
  ['Volume and Compression',[
    effect('Loudness Normalization','loudness',['Target (LUFS)',-36,-9,-16,.5]),
    effect('Amplify',6,['Gain (dB)',-48,24,3,.1]),
    effect('Compressor',8,['Threshold (dB), 4:1',-60,-1,-18,1]),
    effect('Hard Limiter',7,['Ceiling (dB)',-36,0,-1,.1]),
    effect('Normalize to −1 dB',3)
  ]],
  ['Fading',[effect('Fade in',1),effect('Fade out',2)]],
  ['Pitch and Tempo',[
    effect('Change Tempo','tempo',['Tempo (%)',50,200,110,1]),
    effect('Change Pitch','pitch',['Semitones',-12,12,2,.1]),
    effect('Change Speed and Pitch',20,['Speed (%)',25,400,110,1])
  ]],
  ['EQ and Filters',[
    effect('Bass',12,['Gain (dB) at 220 Hz',-18,18,6,.5]),
    effect('Treble',13,['Gain (dB) at 3.5 kHz',-18,18,4,.5]),
    effect('High-Pass Filter',11,['Cutoff (Hz)',20,12000,100,1]),
    effect('Low-Pass Filter',10,['Cutoff (Hz)',20,12000,4000,1]),
    effect('Notch Filter',17,['Frequency (Hz)',20,16000,60,1])
  ]],
  ['Noise Removal and Repair',[
    effect('Noise Reduction','denoise',['Reduction (dB)',1,30,12,1]),
    effect('Noise Gate',9,['Threshold (dB)',-90,-6,-40,1]),
    effect('Remove DC Offset',18)
  ]],
  ['Delay and Reverb',[
    effect('Echo',16,['Delay (ms)',10,1000,240,1]),
    effect('Reverb',19,['Wet level (%)',1,100,30,1])
  ]],
  ['Distortion and Modulation',[
    effect('Soft Distortion',14,['Drive',1,30,4,1]),
    effect('Tremolo',15,['Frequency (Hz)',.1,20,5,.1])
  ]],
  ['Special',[effect('Invert',5),effect('Reverse',4),effect('Silence',0)]]
]

// Render only the selected interval, then splice it between unchanged samples.
async function changeSpeed(buffer,from,to,speed) {
  const length=Math.round((to-from)*100/speed)
  const total=buffer.length+length-(to-from)
  if(!length || total>600*rate) throw Error('Result must be under 10 minutes.')
  const ctx=new OfflineAudioContext(buffer.numberOfChannels,length,rate)
  const src=ctx.createBufferSource()
  src.buffer=buffer
  src.playbackRate.value=speed/100
  src.connect(ctx.destination)
  src.start(0,from/rate)
  const rendered=await ctx.startRendering()
  const out=new AudioBuffer({numberOfChannels:buffer.numberOfChannels,length:total,sampleRate:rate})
  for(let i=0;i<out.numberOfChannels;i++) {
    const data=buffer.getChannelData(i)
    out.copyToChannel(data.subarray(0,from),i)
    out.copyToChannel(rendered.getChannelData(i),i,from)
    if(to<buffer.length) out.copyToChannel(data.subarray(to),i,from+length)
  }
  return out
}

async function applyEffect(action) {
  const {name,mode,value}=action
  const track=tracks[active]
  if(!track || applying) return
  const targets=range?track.clips.filter(c=>intersects(c,range)):[track.clips[track.selected]]
  if(targets.length!==1) return hint('Select audio within one clip.')
  const t=targets[0],j=track.clips.indexOf(t)
  pause()
  const selection=range
  const offset=Math.round(t.offset*rate)
  const length=Math.min(Math.round(t.length*rate),t.buffer.length-offset)
  const from=Math.max(0,Math.round(((range?.[0]??t.start)-t.start)*rate))
  const to=Math.min(length,Math.round(((range?.[1]??(t.start+t.length))-t.start)*rate))
  if(to-from<2) return hint('Select audio on the active track.')
  applying=true
  const changesLength=mode===20 || mode==='tempo'
  hint(['analyze','spectrogram','spectrum'].includes(mode)?'Analyzing…':'Applying '+name+'…')
  try {
    if(mode==='spectrum'||mode==='spectrogram') {
      await showSpectrum(t.buffer,offset+from,offset+to,mode)
      hint('Ready')
      return
    }
    let buffer=new AudioBuffer({numberOfChannels:t.buffer.numberOfChannels,length,sampleRate:rate})
    for(let i=0;i<buffer.numberOfChannels;i++) t.buffer.copyFromChannel(buffer.getChannelData(i),i,offset)
    let peaks,report
    if(mode==='loudness') {
      report=await normalizeLoudness(buffer,from,to,value)
      peaks=await processBuffer(buffer,'peaks')
    } else if(changesLength || mode==='pitch' || mode==='denoise') {
      buffer=mode===20?await changeSpeed(buffer,from,to,value):await editBuffer(buffer,from,to,mode,value)
      peaks=await processBuffer(buffer,'peaks')
    } else {
      const result=await processBuffer(buffer,'peaks',null,{from,to,mode,value})
      if(mode==='analyze') {
        const db=x=>x?(20*Math.log10(x)).toFixed(2)+' dBFS':'−∞ dBFS'
        hint('Ready')
        return details('Audio statistics',[track.name,'Duration  '+clock((to-from)/rate),'Peak  '+db(result.peak),'RMS  '+db(result.rms),'Samples at or above full scale  '+result.clipped].join('\n'))
      }
      result.planes.forEach((plane,i)=>buffer.copyToChannel(plane,i))
      peaks=result.peaks
    }
    if(!tracks.includes(track) || track.clips[j]!==t) return hint('Track changed. Effect canceled.')
    checkBudget(tracks.map(row=>row===track?{clips:track.clips.filter((_,k)=>k!==j)}:row),bytesOf(buffer))
    pause()
    checkpoint()
    const delta=buffer.duration-t.length
    const clips=track.clips.slice()
    clips[j]=fitFades({...t,buffer,peaks,sourceKey:undefined,offset:0,length:buffer.duration})
    if(changesLength && delta) {
      for(let k=j+1;k<clips.length;k++) clips[k]={...clips[k],start:clips[k].start+delta}
    }
    setClips(track,clips)
    if(changesLength) {
      if(selection && selection===range) range=[t.start+from/rate,t.start+(to+buffer.length-length)/rate]
      cursor=Math.min(cursor,duration())
    }
    previousEffect=action
    hint(name+' applied'+(report?' · '+report:'')+' · Ctrl+Z to undo')
    draw()
  } catch(error) {hint(error.message)}
  finally {
    applying=false
  }
}
function repeatEffect() {
  if(previousEffect) applyEffect(previousEffect)
}
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey) && !e.shiftKey && e.key.toLowerCase()==='r' && tracks.length && !document.querySelector('dialog[open]')) {
    e.preventDefault()
    if(!document.querySelector('#fx:popover-open')) repeatEffect()
  }
})

function jump(time) {
  seek(time)
  const scroll=$('scroll')
  scroll.scrollLeft=cursor*scale-(scroll.clientWidth-side)/2
}
function selectTime(start,end) {
  jump(start)
  range=end>start?[start,end]:null
  update()
}
function selectTrack(i) {
  const t=tracks[i]
  active=i
  selectTime(t.start,t.start+t.length)
  document.querySelector('.track.active').scrollIntoView({block:'nearest'})
}
function changeTracks(change) {
  pause()
  checkpoint()
  change()
  cursor=Math.min(cursor,duration())
  if(range && range[1]>duration()) range=null
  draw()
}

let creating=false
function addBuffer(buffer,peaks,name,start) {
  active=tracks.length
  tracks.push(newTrack(name,buffer,peaks,start))
  cursor=start
  range=null
}

// Render into a new track. If a project or edit changes during rendering,
// discard the pending result rather than applying it to another timeline.
async function createTrack(kind,seconds,channels=1) {
  if(creating || loading || applying || recorder) return
  pause()
  creating=true
  const at=cursor
  const original=tracks.slice()
  const before=snapshot().tracks
  const mixing=kind==='Mixdown'
  try {
    let buffer
    if(mixing) {
      buffer=await render(before,0,duration(),1,channels,rate)
    } else {
      const frames=Math.round(seconds*rate)
      if(kind==='Tone' || kind==='Chirp') {
        const ctx=new OfflineAudioContext(1,frames,rate)
        const oscillator=ctx.createOscillator(),gain=ctx.createGain()
        gain.gain.value=.2
        oscillator.frequency.setValueAtTime(kind==='Tone'?440:100,0)
        if(kind==='Chirp') oscillator.frequency.exponentialRampToValueAtTime(8000,seconds)
        oscillator.connect(gain).connect(ctx.destination)
        oscillator.start()
        buffer=await ctx.startRendering()
      } else {
        buffer=new AudioBuffer({numberOfChannels:channels,length:frames,sampleRate:rate})
        if(kind==='White Noise') {
          const samples=buffer.getChannelData(0)
          for(let i=0;i<samples.length;i++) samples[i]=(Math.random()-.5)*.3
        }
      }
    }
    checkBudget(tracks,bytesOf(buffer))
    const peaks=await processBuffer(buffer,'peaks')
    if(original.length!==tracks.length || tracks.some((t,i)=>t!==original[i] ||
      Object.keys(t).some(key=>t[key]!==before[i][key]))) return hint('Timeline changed. Try again.')
    changeTracks(()=>{
      if(mixing) for(const t of tracks) {t.mute=true;t.solo=false}
      addBuffer(buffer,peaks,kind,mixing?0:at)
    })
    document.querySelector('.track.active').scrollIntoView({block:'nearest'})
  } catch(e) {hint(e.message)}
  finally {creating=false}
}

function pointsDialog(markers) {
  pause()
  const track=tracks[active]
  const initial=markers?studio.markers:track.automation||[]
  editPoints(initial,cursor,markers,points=>{
    if(JSON.stringify(initial)===JSON.stringify(points)) return
    changeTracks(()=>{
      if(markers) studio={...studio,markers:points}
      else track.automation=points
    })
  },jump,duration())
}
function scanClip() {
  pause()
  const track=tracks[active],index=track.selected,clip=track.clips[index]
  findSilence(clip,selectTime,(a,b)=>changeTracks(()=>{
    const clips=track.clips.slice()
    clips[index]={...sliceClip(clip,a,b),start:clip.start}
    setClips(track,clips)
    range=null
    cursor=clip.start
  }))
}

menuBar(()=>{
  const track=tracks[active]
  const pair=crossfadePair(track)
  const unavailable=!track || applying
  const busy=loading || applying || creating || !!recorder
  const click=(label,id,key)=>[label,()=>$(id).click(),key,$(id).disabled || $(id).hidden]
  const change=(label,fn,disabled=false)=>[label,()=>changeTracks(fn),null,!track || disabled]
  const group=(label,rows)=>[label,rows,null,rows.every(row=>!row || row[3])]
  const generator=(name,kind,channels=1)=>[name,()=>parameter(name,['Duration (seconds)',.1,60,3,.1],
    seconds=>createTrack(kind,seconds,channels)),null,busy]
  const pan=(label,value)=>change(label,()=>{track.pan=value})
  const sort=(label,compare)=>change(label,()=>{
    tracks.sort(compare)
    active=tracks.indexOf(track)
  },tracks.length<2)
  const align=(label,position)=>change(label,()=>{
    shiftTrack(track,position)
    cursor=position
    range=null
  })
  const size=(label,height)=>[label,()=>changeTracks(()=>tracks.forEach(t=>{t.height=height}))]
  const selectAll=['All',()=>selectTime(0,duration()),'Ctrl+A',!track]
  const skip=[
    click('Project Start','start','Home'),click('Project End','end','End'),
    ['Track Start',()=>jump(track.start),null,!track],
    ['Track End',()=>jump(track.start+track.length),null,!track],
    ['Selection Start',()=>jump(range[0]),null,!range],
    ['Selection End',()=>jump(range[1]),null,!range]
  ]
  const mute=[
    change(track?.mute?'Unmute Track':'Mute Track',()=>{track.mute=!track.mute}),
    change(track?.solo?'Unsolo Track':'Solo Track',()=>{track.solo=!track.solo}),
    null,
    change('Mute All',()=>tracks.forEach(t=>{t.mute=true})),
    change('Unmute All',()=>tracks.forEach(t=>{t.mute=false;t.solo=false}))
  ]
  const canMix=!busy && duration()<=600 && tracks.some(t=>!t.mute && (t.solo || !tracks.some(x=>x.solo)))
  return {
    File:[
      click('Projects','projects'),['Open Project',pickProject,'Ctrl+O',busy || $('projects').disabled],
      ['Save a Copy',saveCopy,'Ctrl+S',!track || $('projects').disabled],
      ['Export Project',()=>projectTask('current'),null,!track || busy || $('projects').disabled],null,
      click('Import Audio','import'),['Import from Link',()=>openLink(),null,busy],click('Export Audio','export'),['Quick Convert',()=>quick(),null,busy]
    ],
    Edit:[click('Undo','undo','Ctrl+Z'),click('Redo','redo','Ctrl+Shift+Z'),null,click('Split','split','S'),click('Trim to Selection','trim','T'),click('Duplicate','copy','Ctrl+D'),click('Delete','remove','Del'),['Ripple Delete',()=>edit('ripple'),null,!range || !track || busy]],
    Select:[
      selectAll,['None',()=>seek(cursor),null,!range],null,
      group('Tracks',[
        ['Entire Track',()=>selectTrack(active),null,!track],
        ['Previous Track',()=>selectTrack(active-1),null,active===0],
        ['Next Track',()=>selectTrack(active+1),null,active>=tracks.length-1]
      ]),
      group('Region',[
        ['Start to Cursor',()=>selectTime(0,cursor),null,cursor<=0],
        ['Cursor to End',()=>selectTime(cursor,duration()),null,cursor>=duration()],
        ['Stored Cursor to Cursor',()=>selectTime(Math.min(cursor,storedCursor),Math.max(cursor,storedCursor)),null,!track || storedCursor===null || storedCursor>duration() || storedCursor===cursor]
      ]),null,
      ['Store Cursor Position',()=>{storedCursor=cursor;hint('Stored '+clock(previewTime(cursor)))},null,!track],
      ['Recall Cursor Position',()=>jump(storedCursor),null,!track || storedCursor===null || storedCursor>duration()]
    ],
    View:[
      [$('mixer').hidden?'Mixer':'Hide Mixer',toggleMixer,null,!track],
      group('Zoom',[click('Zoom In','in','+'),click('Zoom Out','out','−'),click('Fit Project','fit','F')]),
      group('Track Size',[size('Normal',158),size('Large',220),size('Extra Large',300)]),
      group('Skip to',skip),null,
      [showClipping?'Hide Clipping':'Show Clipping in Waveform',()=>{showClipping=!showClipping;draw()}],
      [still?'Resume Home Waves':'Pause Home Waves',()=>{still=!still;syncMotion()},null,motionPreference.matches]
    ],
    Transport:[
      group('Playing',[click(playing?'Pause':'Play','play','Space'),click('Stop','stop')]),
      group('Recording',[click(recorder?'Finish Recording':'Record','record'),click('Mic Monitoring','listen')]),
      group('Cursor to',skip),
      group('Looping',[click(loop?'Disable Loop':'Enable Loop','loop'),['Loop Selection',()=>{
        if(!loop) $('loop').click()
        pause()
        cursor=range[0]
        play()
      },null,!range]])
    ],
    Tracks:[
      ['Markers and Labels',()=>pointsDialog(true),null,!track || busy],
      ['Volume Automation',()=>pointsDialog(false),null,!track || busy],
      change('Crossfade Overlap',()=>crossfade(pair),!pair),
      [autoFade?'Disable Auto Crossfade':'Enable Auto Crossfade',()=>{autoFade=!autoFade}],null,
      group('Add New',[click('Import Audio','import'),generator('Mono Silence','Silence'),generator('Stereo Silence','Silence',2)]),
      group('Mix',[
        ['Mix to New Stereo Track',()=>createTrack('Mixdown',0,2),null,!canMix],
        ['Mix to New Mono Track',()=>createTrack('Mixdown',0,1),null,!canMix]
      ]),
      click('Duplicate Track','copy'),
      change('Remove Track',()=>{tracks.splice(active,1);active=Math.max(0,Math.min(active,tracks.length-1));range=null}),null,
      group('Mute/Unmute',mute),
      group('Pan',[pan('Left',-1),pan('Center',0),pan('Right',1)]),null,
      group('Align Tracks',[
        align('Start to Zero',0),align('Start to Cursor',cursor),
        change('Align All to Zero',()=>tracks.forEach(t=>shiftTrack(t,0))),
        change('Align End to End',()=>{
          let start=0
          for(const t of tracks) {shiftTrack(t,start);start+=t.length}
          range=null
        },tracks.length<2 || tracks.reduce((sum,t)=>sum+t.length,0)>3600)
      ]),
      group('Sort Tracks',[sort('By Name',(a,b)=>a.name.localeCompare(b.name)),sort('By Start Time',(a,b)=>a.start-b.start)])
    ],
    Generate:[generator('Chirp · 100 Hz to 8 kHz','Chirp'),generator('White Noise','White Noise'),generator('Silence','Silence'),generator('Tone · 440 Hz','Tone')],
    Effect:[[previousEffect?'Repeat '+previousEffect.name:'Repeat Last Effect',repeatEffect,'Ctrl+R',unavailable || !previousEffect],null,...groups.map(([label,rows])=>[label,rows,null,unavailable])],
    Analyze:[
      ['Find Silence',scanClip,null,!track || busy],
      ['Transcribe',async()=>{
        pause()
        const {openTranscript}=await import('./transcribe.js')
        openTranscript({tracks,name:$('name').value,seek:jump,duration:duration(),limiter:studio.limiter})
      },null,!track || busy],
      ['Audio Statistics',()=>applyEffect({mode:'analyze'}),null,unavailable],
      ['Plot Spectrum',()=>applyEffect({mode:'spectrum'}),null,unavailable],
      ['Spectrogram',()=>applyEffect({mode:'spectrogram'}),null,unavailable]
    ],
    Tools:[['Master Limiter',()=>changeTracks(()=>{studio={...studio,limiter:!studio.limiter}}),studio.limiter?'On · −1 dB':'Off',!track || busy],['Reset Master Level',()=>{$('master').value=100;levels()}],change('Reset Track Gain',()=>{track.gain=1})],
    Help:[click('Keyboard Shortcuts','help')]
  }
})

if(!document.documentElement.hasAttribute('data-companion') && location.protocol!=='hemitone:' && location.hostname!=='hemitone.invalid' && 'serviceWorker' in navigator) {
  const notice=$('upgrade')
  notice.querySelector('button').onclick=()=>{notice.hidden=true}
  navigator.serviceWorker.register('./sw.js').then(reg=>{
    const watch=()=>{
      const next=reg.installing
      next?.addEventListener('statechange',()=>{
        if(next.state==='installed' && reg.active) notice.hidden=false
      })
    }
    reg.addEventListener('updatefound',watch)
    watch()
    if(reg.waiting) notice.hidden=false
  }).catch(()=>hint('Offline cache unavailable'))
}
