import {rate} from './audio.js'

// .hemitone v1: HEMITONE, uint32 version, uint32 manifest size, SHA-256
// of the UTF-8 manifest, then planar Float32 PCM. All numbers are LE.
const magic='HEMITONE',version=1,headerBytes=48
const maxAudio=512*1024**2,maxManifest=4*1024**2,block=2**19
const littleEndian=new Uint8Array(new Uint16Array([1]).buffer)[0]===1
const invalid='Invalid or damaged Hemitone project.'
function check(ok,message=invalid) {
  if(!ok) throw Error(message)
}
function number(n,min,max,integer=false) {
  check(Number.isFinite(n) && n>=min && n<=max && (!integer || Number.isInteger(n)))
  return n
}
function text(s,limit=1024) {
  check(typeof s==='string' && s.length<=limit)
  return s
}
function boolean(b) {
  check(typeof b==='boolean')
  return b
}
function list(a,limit) {
  check(Array.isArray(a) && a.length>0 && a.length<=limit)
  return a
}

// Both directions use the same allowlist. Never trust imported peaks, local
// library fingerprints, computed track bounds or arbitrary style values.
function points(values,labels=false) {
  check(Array.isArray(values) && values.length<=512)
  let previous=-1
  return values.map(pair=>{
    check(Array.isArray(pair) && pair.length===2)
    const time=number(pair[0],0,86400)
    check(time>previous)
    previous=time
    return [time,labels?text(pair[1],80):number(pair[1],0,2)]
  })
}

function timeline(state,sourceFor) {
  let count=0,duration=0
  const tracks=list(state.tracks,256).map(track=>{
    let end=0
    const clips=list(track.clips,4096).map(c=>{
      check(++count<=4096)
      const {source,frames}=sourceFor(c)
      const start=number(c.start,-1e-8,86400)
      const offset=number(c.offset,-1e-8,frames/rate)
      const length=number(c.length,.5/rate,frames/rate+1e-8)
      check(start>=end-1e-8 && offset+length<=frames/rate+1e-8)
      end=start+length
      const clip={source,start:Math.max(start,0),offset:Math.max(offset,0),length}
      if(c.name!==undefined) clip.name=text(c.name)
      for(const key of ['fadeIn','fadeOut']) if(c[key]!==undefined) clip[key]=number(c[key],0,length+1e-8)
      for(const key of ['inLevel','outLevel']) if(c[key]!==undefined) clip[key]=number(c[key],0,1)
      check((clip.fadeIn||0)+(clip.fadeOut||0)<=length+1e-8)
      return clip
    })
    duration=Math.max(duration,end)
    const start=clips[0].start
    check(/^#[a-f0-9]{6}$/i.test(text(track.color,7)))
    const row={name:text(track.name),color:track.color,clips,start,length:end-start,
      selected:number(track.selected,0,clips.length-1,true),gain:number(track.gain,0,2),
      mute:boolean(track.mute),solo:boolean(track.solo)}
    if(track.pan!==undefined) row.pan=number(track.pan,-1,1)
    if(track.height!==undefined) row.height=number(track.height,158,560,true)
    if(track.automation!==undefined) row.automation=points(track.automation)
    return row
  })
  const {bpm,beats,beatUnit,division,snap}=state.timing
  check(['number','string'].includes(typeof beatUnit) && [1,2,4,8,16,32].includes(Number(beatUnit)))
  check(['bar','beat','1','2','4','8','16','32','64'].includes(division))
  const timing={bpm:number(bpm,20,400,true),beats:number(beats,1,32,true),beatUnit:+beatUnit,division,snap:boolean(snap)}
  const range=state.range
  if(range!==null) {
    check(Array.isArray(range) && range.length===2)
    check(number(range[0],0,duration)<number(range[1],0,duration+1e-8))
  }
  check(/^\d{1,3}$/.test(text(state.master,3)))
  return {name:text(state.name,80),master:String(number(+state.master,0,100)),timing,
    active:number(state.active,0,tracks.length-1,true),cursor:number(state.cursor,0,duration+1e-8),
    range,tracks,...(state.studio===undefined?{}:{studio:{
      markers:points(state.studio.markers,true),limiter:boolean(state.studio.limiter)
    }})}
}

function audioBytes(sources) {
  const bytes=list(sources,1024).reduce((total,s)=>
    total+4*number(s.frames,1,maxAudio/4,true)*number(s.channels,1,2,true),0)
  check(bytes<=maxAudio,'Project exceeds 512 MiB of decoded audio.')
  return bytes
}
function swap(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  for(let i=0;i<bytes.byteLength;i+=4) view.setUint32(i,view.getUint32(i,true))
}
const digest=bytes=>crypto.subtle.digest('SHA-256',bytes)
const checksum=async bytes=>Array.from(new Uint8Array(await digest(bytes)),n=>n.toString(16).padStart(2,'0')).join('')

// Each block is independently checked. Avoid materializing a second copy
// of the entire project while hashing, reading or regenerating waveforms.
export async function packProject(snapshot,signal) {
  signal?.throwIfAborted()
  const ids=new Map(),sources=[]
  // Snapshots saved before timing controls had no grid or selection metadata.
  const state=timeline({...snapshot,cursor:snapshot.cursor??0,range:snapshot.range??null,
    timing:{bpm:120,beats:4,beatUnit:4,division:'8',snap:false,...snapshot.timing}},({buffer})=>{
    if(!ids.has(buffer)) {
      check(buffer.sampleRate===rate,'Unsupported project sample rate.')
      ids.set(buffer,sources.length)
      sources.push({channels:buffer.numberOfChannels,frames:buffer.length})
    }
    return {source:ids.get(buffer),frames:buffer.length}
  })
  audioBytes(sources)
  const parts=[],hashes=[]
  for(const buffer of ids.keys()) for(let channel=0;channel<buffer.numberOfChannels;channel++) {
    for(let start=0;start<buffer.length;start+=block) {
      signal?.throwIfAborted()
      const samples=new Float32Array(Math.min(block,buffer.length-start))
      buffer.copyFromChannel(samples,channel,start)
      for(let i=0;i<samples.length;i++) if(!Number.isFinite(samples[i])) throw Error('Project contains invalid audio samples.')
      if(!littleEndian) swap(samples)
      hashes.push(await checksum(samples))
      parts.push(new Blob([samples]))
    }
  }
  const manifest=new TextEncoder().encode(JSON.stringify({state,sources,hashes}))
  check(manifest.length<=maxManifest,'Project metadata exceeds 4 MiB.')
  const header=new Uint8Array(headerBytes)
  header.set(new TextEncoder().encode(magic))
  const view=new DataView(header.buffer)
  view.setUint32(8,version,true)
  view.setUint32(12,manifest.length,true)
  header.set(new Uint8Array(await digest(manifest)),16)
  signal?.throwIfAborted()
  return new Blob([header,manifest,...parts],{type:'application/octet-stream'})
}

export async function unpackProject(file,signal) {
  signal?.throwIfAborted()
  check(file.size>=headerBytes && file.size<=headerBytes+maxManifest+maxAudio)
  const header=await file.slice(0,headerBytes).arrayBuffer()
  check(new TextDecoder().decode(new Uint8Array(header,0,8))===magic)
  const view=new DataView(header)
  check(view.getUint32(8,true)===version,'Unsupported Hemitone project version.')
  const size=view.getUint32(12,true)
  check(size>0 && size<=maxManifest && headerBytes+size<=file.size)
  signal?.throwIfAborted()
  const manifest=await file.slice(headerBytes,headerBytes+size).arrayBuffer()
  const hash=new Uint8Array(await digest(manifest))
  check(hash.every((n,i)=>n===view.getUint8(16+i)))
  let state,sources,hashes
  try {
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(manifest))
    sources=data.sources
    hashes=data.hashes
    check(headerBytes+size+audioBytes(sources)===file.size)
    check(Array.isArray(hashes) && hashes.length===sources.reduce((n,s)=>n+s.channels*Math.ceil(s.frames/block),0))
    const used=new Set()
    state=timeline(data.state,c=>{
      const source=number(c.source,0,sources.length-1,true)
      used.add(source)
      return {source,frames:sources[source].frames}
    })
    check(used.size===sources.length)
  } catch {throw Error(invalid)}
  let pos=headerBytes+size,index=0
  const decoded=[]
  for(const {frames,channels} of sources) {
    signal?.throwIfAborted()
    const buffer=new AudioBuffer({sampleRate:rate,length:frames,numberOfChannels:channels})
    const peaks=new Float32Array(8192)
    for(let channel=0;channel<channels;channel++) for(let start=0;start<frames;start+=block) {
      signal?.throwIfAborted()
      const end=pos+4*Math.min(block,frames-start)
      const samples=new Float32Array(await file.slice(pos,end).arrayBuffer())
      signal?.throwIfAborted()
      check(await checksum(samples)===hashes[index++])
      if(!littleEndian) swap(samples)
      // Match hemitone_peaks in engine/player.blood across both channels.
      for(let i=0;i<samples.length;i++) {
        const magnitude=Math.abs(samples[i])
        check(Number.isFinite(magnitude))
        const column=Math.floor((start+i)*peaks.length/frames)
        if(magnitude>peaks[column]) peaks[column]=magnitude
      }
      buffer.copyToChannel(samples,channel,start)
      pos=end
    }
    decoded.push({buffer,peaks})
  }
  signal?.throwIfAborted()
  for(const track of state.tracks) track.clips=track.clips.map(({source,...clip})=>({...clip,...decoded[source]}))
  return state
}
