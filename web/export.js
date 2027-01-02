import {withAudioWorker,render} from './audio.js'

export const exportMinutes=60
export async function encode(job,settings,signal,progress) {
  const {format,channels,rate,bitrate,volume}=settings
  const pcm=format==='wav' || format==='aiff'
  const frames=Math.round((job.to-job.from)*rate)
  const limit=(job.read?120:exportMinutes)*60
  if(frames<1 || frames>rate*limit) throw Error('Choose audio up to '+limit/60+' minutes for '+format.toUpperCase()+'.')
  const step=rate*10
  const parts=[]
  await withAudioWorker(async process=>{
    for(let i=0;i<frames;i+=step) {
      signal.throwIfAborted()
      const next=Math.min(frames,i+step)
      progress('Rendering',i/frames)
      const mix=job.read?await job.read(i,next):await render(job.tracks,job.from+i/rate,job.from+next/rate,volume,channels,rate,settings.limiter)
      signal.throwIfAborted()
      progress('Encoding',(i+next)/2/frames)
      const bytes=await process(mix,{format,bitrate,final:next===frames})
      if(format==='flac' && !i) {
        // STREAMINFO stores the low 32 bits of the sample count at offset 22.
        new DataView(bytes.buffer,bytes.byteOffset).setUint32(22,frames)
      }
      if(pcm && !i) {
        const view=new DataView(bytes.buffer,bytes.byteOffset)
        const size=frames*channels*2
        if(format==='wav') {
          view.setUint32(4,size+36,true)
          view.setUint32(40,size,true)
        } else {
          view.setUint32(4,size+46)
          view.setUint32(22,frames)
          view.setUint32(42,size+8)
        }
      }
      parts.push(new Blob([pcm && i?bytes.subarray(format==='wav'?44:54):bytes]))
    }
  },signal)
  return new Blob(parts,{type:format==='mp3'?'audio/mpeg':'audio/'+format})
}

// ZIP store mode avoids recompressing encoded audio or buffering the whole archive in JS.
const table=Uint32Array.from({length:256},(_,n)=>{
  for(let k=0;k<8;k++) n=(n>>>1)^((n&1)?0xedb88320:0)
  return n
})
async function checksum(blob,signal) {
  const reader=blob.stream().getReader()
  let crc=-1
  try {
    for(;;) {
      signal.throwIfAborted()
      const {done,value}=await reader.read()
      if(done) return ~crc
      for(const byte of value) crc=(crc>>>8)^table[(crc^byte)&255]
    }
  } finally {
    if(signal.aborted) await reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
}
function record(size) {
  const view=new DataView(new ArrayBuffer(size))
  return {bytes:view.buffer,u16:(i,n)=>view.setUint16(i,n,true),u32:(i,n)=>view.setUint32(i,n,true)}
}
export async function archive(entries,signal) {
  const files=[],directory=[]
  let offset=0,length=0
  for(const {name,blob} of entries) {
    const text=new TextEncoder().encode(name)
    const crc=await checksum(blob,signal)
    const local=record(30),central=record(46)
    local.u32(0,0x04034b50)
    central.u32(0,0x02014b50)
    central.u16(4,20)
    for(const [header,i] of [[local,4],[central,6]]) {
      header.u16(i,20)
      header.u16(i+2,0x800)
      header.u16(i+8,33)
      header.u32(i+10,crc)
      header.u32(i+14,blob.size)
      header.u32(i+18,blob.size)
      header.u16(i+22,text.length)
    }
    central.u32(42,offset)
    files.push(local.bytes,text,blob)
    directory.push(central.bytes,text)
    offset+=30+text.length+blob.size
    length+=46+text.length
  }
  const end=record(22)
  end.u32(0,0x06054b50)
  end.u16(8,entries.length)
  end.u16(10,entries.length)
  end.u32(12,length)
  end.u32(16,offset)
  return new Blob([...files,...directory,end.bytes],{type:'application/zip'})
}

export async function exportAudio(tracks,active,range,settings,signal,status) {
  const {mode,format}=settings
  const batch=mode==='batch'
  const solo=t=>({tracks:[{...t,mute:false,solo:false}],from:t.start,to:t.start+t.length,name:t.name})
  const [from,to]=mode==='range'?range:[0,Math.max(...tracks.map(t=>t.start+t.length))]
  const jobs=batch?tracks.map(solo):mode==='track'?[solo(tracks[active])]:[{tracks,from,to}]
  const entries=[]
  let total=0
  for(const [i,job] of jobs.entries()) {
    const prefix=batch?(i+1)+' / '+jobs.length+' · ':''
    const blob=await encode(job,settings,signal,(stage,f)=>{
      const fraction=batch ? .95*(i+f)/jobs.length : f
      status(prefix+stage+' '+Math.floor(f*100)+'%',fraction)
    })
    if(!batch) return blob
    total+=blob.size
    if(total>1024**3 || jobs.length>65535) throw Error('Batch exceeds 1 GiB or 65,535 tracks.')
    const title=job.name.replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100)
    entries.push({name:String(i+1).padStart(2,'0')+' '+title+'.'+format,blob})
  }
  status('Packing ZIP…',.95)
  return archive(entries,signal)
}
