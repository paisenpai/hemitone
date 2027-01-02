import {parseArgs} from 'node:util'
import {existsSync} from 'node:fs'
import {stat,writeFile} from 'node:fs/promises'
import {resolve,extname} from 'node:path'
import {endianness} from 'node:os'
import {convert,decode,probe,run} from './audio.mjs'

function usage(message) {
  throw Object.assign(Error(message+' Run hemitone --help.'),{usage:true})
}

export async function pro([command,...args]) {
  const normalize=command==='normalize'
  const index=args.indexOf('--lufs')
  if(index>=0 && /^-\d/.test(args[index+1])) args.splice(index,2,'--lufs='+args[index+1])
  let options
  try {
    options=parseArgs({args,allowPositionals:true,options:{
      output:{type:'string',short:'o'},json:{type:'boolean'},lufs:{type:'string'}
    }})
  } catch(e) {usage(e.message)}
  const {values:v,positionals}=options
  if(positionals.length!==1) usage('Supply one input file.')
  for(const path of [...positionals,v.output]) {
    if(path!==undefined && (!path || /^[a-z][a-z0-9+.-]*:\/\//i.test(path) || /^[\\/]{2}/.test(path)))
      usage('Use local file paths only.')
  }
  const input=resolve(positionals[0])
  const output=v.output && resolve(v.output)
  const format=output && extname(output).slice(1).toLowerCase()
  if(!output && command!=='spectrum') usage('Specify --output.')
  if(normalize && !['wav','flac','aiff'].includes(format)) usage('Choose WAV, FLAC or AIFF output.')
  if(!normalize && output && format!=='svg') usage('Choose SVG output.')
  if(!normalize && v.lufs!==undefined) usage('Only normalize accepts --lufs.')
  const target=Number(v.lufs??-16)
  if(!Number.isFinite(target) || target<-36 || target>-9) usage('Use a LUFS target from -36 to -9.')
  if(output && existsSync(output)) throw Error('Output exists: '+output)
  if(!(await stat(input)).isFile()) throw Error('Expected a local audio file.')
  const {channels,sampleRate}=await probe(input)
  if(channels>2) throw Error('Convert multichannel input to mono or stereo first.')
  const packaged=new URL('./runtime/pro-dsp.mjs',import.meta.url)
  const dsp=await import(existsSync(packaged)?packaged.href:'../web/pro-dsp.mjs')
  const processor=normalize?dsp.loudness(sampleRate,channels):dsp.spectrum(sampleRate,channels)
  let tail=Buffer.alloc(0)
  const float=endianness()==='LE'?'f32le':'f32be'
  await run('ffmpeg',[...decode(input),'-f',float,'pipe:1'],chunk=>{
    const bytes=tail.length?Buffer.concat([tail,chunk]):chunk
    const end=bytes.length-bytes.length%(channels*4)
    tail=bytes.subarray(end)
    const data=new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+end))
    processor.add(data)
  })
  if(tail.length) throw Error('Truncated audio samples.')
  const data=processor.finish(target)
  if(normalize) {
    const result=await convert({input,output,format,filter:'volume='+data.gainDb+'dB'})
    if(v.json) console.log(JSON.stringify({...result,targetLufs:target,...data}))
    else console.log(output+' · '+data.achievedLufs.toFixed(1)+' LUFS'+(data.limited?' · Limited by -1 dBFS peak':''))
  } else {
    if(output) await writeFile(output,dsp.plot(data,command),{flag:'wx'})
    const {durationSeconds,peakHz,peakDbfs}=data
    if(v.json) console.log(JSON.stringify({input,output,sampleRate,channels,durationSeconds,peakHz,peakDbfs,windows:data.columns.length}))
    else console.log((output?output+' · ':'')+(peakHz===null?'No measurable peak':'Peak '+peakHz.toFixed(1)+' Hz · '+peakDbfs.toFixed(1)+' dBFS'))
  }
}
