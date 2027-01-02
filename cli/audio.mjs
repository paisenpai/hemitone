import {editFilters} from './editing.mjs'
import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {link,lstat,mkdtemp,readFile,unlink,rmdir} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {endianness} from 'node:os'

const rates=['32000','44100','48000']
const pcm=[...rates,'8000','16000','22050','24000','88200','96000','192000']
export const formats={
  wav:{codec:'pcm_s16le',rates:pcm},aiff:{codec:'pcm_s16be',rates:pcm},flac:{codec:'flac',rates:pcm},
  mp3:{codec:'libmp3lame',rates,max:320},ogg:{codec:'libvorbis',rates,max:320},
  m4a:{codec:'aac',rates,max:320},aac:{codec:'aac',rates,max:320},
  opus:{codec:'libopus',rates:['48000'],max:256}
}

// Exclude network protocols and playlist demuxers. Never invoke a shell.
const local=['-v','error','-protocol_whitelist','file','-format_whitelist',
  'wav,aiff,flac,mp3,ogg,mov,mp4,m4a,3gp,3g2,mj2,aac,matroska,webm,asf']
export const decode=input=>['-nostdin','-xerror',...local,'-i',input,'-map','0:a:0','-vn','-sn','-dn']
// One CLI invocation owns the queue. Wait for the active child's stdio to
// close before unlinking its partial output, particularly on Windows.
export const job=new AbortController()
export function run(tool,args,onData,signal=job.signal) {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const child=spawn(tool,args,{stdio:['ignore','pipe','pipe'],windowsHide:true})
    const stop=()=>child.kill('SIGKILL')
    signal.addEventListener('abort',stop,{once:true})
    let diagnostic='',failure
    child.on('error',err=>{failure=err.code==='ENOENT'?Error(tool+' missing. Install FFmpeg and FFprobe on PATH.'):err})
    child.stderr.on('data',chunk=>{diagnostic=(diagnostic+chunk).slice(-2048)})
    child.stdout.on('data',chunk=>{
      if(!onData || failure || signal.aborted) return
      try {onData(chunk)} catch(e) {failure=e;stop()}
    })
    child.on('close',code=>{
      signal.removeEventListener('abort',stop)
      if(signal.aborted) reject(signal.reason)
      else if(failure) reject(failure)
      else if(code!==0) reject(Error(tool+' failed: '+(diagnostic.trim()||'no usable audio')))
      else resolve()
    })
  })
}
export async function probe(file,signal) {
  let raw=''
  await run('ffprobe',[...local,'-select_streams','a:0','-show_entries',
    'stream=codec_name,sample_rate,channels:format=duration','-of','json','-i',file],chunk=>{
      if(raw.length+chunk.length>1024**2) throw Error('FFprobe metadata exceeds 1 MiB.')
      raw+=chunk
    })
  const data=JSON.parse(raw),stream=data.streams?.[0]
  if(!stream?.channels || !(+stream.sample_rate>0)) throw Error('No audio stream in '+file)
  return {durationSeconds:Number(data.format?.duration)||null,codec:stream.codec_name,sampleRate:+stream.sample_rate,channels:stream.channels}
}

// Find only the outer quiet regions. Stream the scan so even long pauses in
// the middle survive and no reversed copy of the whole file is held in RAM.
async function bounds(input,channels) {
  let first=-1,last=-1,index=0,tail=Buffer.alloc(0)
  const threshold=10**(-50/20)
  await run('ffmpeg',[...decode(input),'-f','f32le','pipe:1'],chunk=>{
    const data=tail.length?Buffer.concat([tail,chunk]):chunk
    let i=0
    for(;i+4<=data.length;i+=4,index++) {
      if(Math.abs(data.readFloatLE(i))>threshold) {
        if(first<0) first=index
        last=index
      }
    }
    tail=data.subarray(i)
  })
  if(first<0) throw Error('No signal above -50 dBFS to trim.')
  return 'atrim=start_sample='+Math.floor(first/channels)+':end_sample='+(Math.floor(last/channels)+1)+',asetpts=PTS-STARTPTS'
}

export async function convert({input,output,format,channels,rate,bitrate,edits,filter,tags,cover,checkSource}) {
  const conflict=()=>Error('Output exists: '+output+'. Choose another --output path.')
  try {await lstat(output);throw conflict()} catch(e) {if(e.code!=='ENOENT') throw e}
  const source=await probe(input)
  const spec=formats[format]
  const count=channels || String(Math.min(2,source.channels))
  const hz=rate || (spec.rates.includes(String(source.sampleRate))?String(source.sampleRate):'48000')
  const dir=await mkdtemp(join(dirname(output),'.hemitone-'))
  const temp=join(dir,'audio.'+format)
  try {
    const args=cover
      ? ['-nostdin','-xerror',...local,'-i',input,'-protocol_whitelist','file','-f',cover.type+'_pipe','-i',cover.path,
        '-map','0:a:0','-map','1:v:0','-c:v','copy','-disposition:v:0','attached_pic']
      : decode(input)
    args.push('-abort_on','empty_output','-map_metadata','-1','-map_chapters','-1',
      '-ac',count,'-ar',hz,'-c:a',spec.codec)
    for(const [key,value] of Object.entries(tags??{})) args.push('-metadata',key+'='+value)
    const filters=editFilters(edits,source.sampleRate)
    if(edits?.trim) filters.unshift(await bounds(input,source.channels))
    if(filter) filters.push(filter)
    if(filters.length) args.push('-af',filters.join(','))
    if(format==='flac') args.push('-sample_fmt','s16')
    if(bitrate) args.push('-b:a',bitrate)
    await run('ffmpeg',[...args,'-n',temp])
    const result=await probe(temp)
    job.signal.throwIfAborted()
    checkSource?.(input)
    // Publish a complete file atomically, even if another process won the name.
    try {await link(temp,output)} catch(e) {
      if(e.code==='EEXIST') throw conflict()
      if(['ENOTSUP','EPERM','EOPNOTSUPP'].includes(e.code))
        throw Error('Cannot create output. Choose a writable directory that supports hard links.')
      throw e
    }
    return {input,output,format,...result}
  } finally {
    await unlink(temp).catch(e=>{if(e.code!=='ENOENT') throw e})
    await rmdir(dir)
  }
}

export async function analyze({input}) {
  const meta=await probe(input)
  const packaged=new URL('./runtime/engine.wasm',import.meta.url)
  const wasm=await readFile(existsSync(packaged)?packaged:new URL('../web/engine.wasm',import.meta.url))
  const {instance:{exports:e}}=await WebAssembly.instantiate(wasm)
  e.__wasm_call_ctors?.()
  const block=16384,ptr=e.blood_alloc((block+1)*4,16)
  if(!ptr) throw Error('Audio engine allocation failed.')
  const samples=new Float32Array(e.memory.buffer,ptr,block)
  const dest=ptr+block*4
  const peak=new Float32Array(e.memory.buffer,dest,1)
  peak[0]=0
  let total=0,energy=0,clippedSamples=0,tail=Buffer.alloc(0)
  const float=endianness()==='LE'?'f32le':'f32be'
  await run('ffmpeg',[...decode(input),'-f',float,'pipe:1'],chunk=>{
    const bytes=tail.length?Buffer.concat([tail,chunk]):chunk
    const end=bytes.length-bytes.length%4
    tail=bytes.subarray(end)
    for(let pos=0;pos<end;pos+=block*4) {
      const n=Math.min(block,(end-pos)/4)
      new Uint8Array(e.memory.buffer,ptr,n*4).set(bytes.subarray(pos,pos+n*4))
      if(!e.hemitone_peaks(ptr,n,dest,1,0,n)) throw Error('Peak measurement failed.')
      for(let i=0;i<n;i++) {
        const value=samples[i]
        energy+=value*value
        if(Math.abs(value)>=1) clippedSamples++
      }
      total+=n
    }
  })
  if(!total || tail.length || total%meta.channels || !Number.isFinite(energy)) throw Error('Invalid or empty decoded audio.')
  const db=x=>x===0?null:20*Math.log10(x)
  return {input,...meta,durationSeconds:total/meta.channels/meta.sampleRate,
    peakDbfs:db(peak[0]),rmsDbfs:db(Math.sqrt(energy/total)),clippedSamples}
}
