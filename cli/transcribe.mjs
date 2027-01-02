import {parseArgs} from 'node:util'
import {tmpdir} from 'node:os'
import {mkdtemp,stat,readFile,writeFile,unlink,rmdir,lstat} from 'node:fs/promises'
import {join,extname,resolve} from 'node:path'
import {decode,run,job} from './audio.mjs'

function usage(message) {
  throw Object.assign(Error(message+' Run hemitone --help.'),{usage:true})
}

function stamp(ms,separator='.') {
  return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60]
    .map(part=>String(part).padStart(2,'0')).join(':')+separator+String(ms%1000).padStart(3,'0')
}

export function parseSpeech(data) {
  if(!Array.isArray(data?.transcription)) throw Error('Invalid whisper-cli transcript.')
  return data.transcription.map(({offsets,text})=>{
    const {from:startMs,to:endMs}=offsets||{}
    if(!Number.isSafeInteger(startMs)||startMs<0||!Number.isSafeInteger(endMs)||endMs<startMs||typeof text!=='string')
      throw Error('Invalid whisper-cli caption.')
    return {startMs,endMs,text:text.replace(/\s+/gu,' ').trim()}
  }).filter(cue=>cue.text && cue.endMs>cue.startMs)
}

export function captions(cues,format) {
  const vtt=format==='.vtt',separator=vtt?'.':','
  return (vtt?'WEBVTT\n\n':'')+cues.map(({startMs,endMs,text},i)=>
    (vtt?'':(i+1)+'\n')+stamp(startMs,separator)+' --> '+stamp(endMs,separator)+'\n'+
    text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'\n\n').join('')
}

export async function recognize(input,model,language) {
  const dir=await mkdtemp(join(tmpdir(),'hemitone-speech-'))
  const wav=join(dir,'audio.wav'),base=join(dir,'speech'),json=base+'.json'
  try {
    // Bound decoded disk space even for malformed files with incorrect duration metadata.
    await run('ffmpeg',[...decode(input),'-map_metadata','-1','-t','7201','-ac','1','-ar','16000','-c:a','pcm_s16le',wav])
    if((await stat(wav)).size>7200*32000+4096) throw Error('Transcription supports up to two hours.')
    try {
      await run('whisper-cli',['-m',model,'-l',language,'-oj','-of',base,'-f',wav])
    } catch(error) {
      if(error.message.startsWith('whisper-cli missing.')) throw Error('Install whisper.cpp and put whisper-cli on PATH.')
      throw error
    }
    if((await stat(json)).size>16*1024**2) throw Error('Transcript exceeds 16 MiB.')
    return parseSpeech(JSON.parse(await readFile(json,'utf8')))
  } finally {
    for(const file of [wav,json]) await unlink(file).catch(e=>{if(e.code!=='ENOENT') throw e})
    await rmdir(dir)
  }
}

export async function transcribe(args) {
  const string={type:'string'}
  let parsed
  try {
    parsed=parseArgs({args,allowPositionals:true,options:{
      model:string,language:string,search:string,output:{...string,short:'o'},json:{type:'boolean'}
    }})
  } catch(e) {usage(e.message)}
  const {values:v,positionals:files}=parsed
  if(files.length!==1||!files[0]||!v.model) usage('Expected one local audio file and --model <ggml.bin>.')
  for(const file of [files[0],v.model,v.output]) {
    if(file!==undefined&&(!file||/^(?:[\\/]{2}|[a-z][a-z0-9+.-]+:)/i.test(file))) usage('Use local paths only.')
  }
  const language=v.language??'en'
  if(!/^(auto|[a-z]{2,3})$/.test(language)) usage('Expected a language code or auto.')
  const input=resolve(files[0]),model=resolve(v.model)
  const output=v.output===undefined?null:resolve(v.output)
  const format=output&&extname(output).toLowerCase()
  if(output&&!['.srt','.vtt'].includes(format)) usage('Choose an .srt or .vtt output.')
  for(const file of [input,model]) {
    if(!(await stat(file)).isFile()) throw Error('Expected a local file: '+file)
  }
  if(output) {
    try {await lstat(output);throw Error('Output exists: '+output)}
    catch(e) {if(e.code!=='ENOENT') throw e}
  }
  const all=await recognize(input,model,language)
  job.signal.throwIfAborted()
  if(output) await writeFile(output,captions(all,format),{flag:'wx'})
  const search=v.search?.toLowerCase()
  const segments=search?all.filter(c=>c.text.toLowerCase().includes(search)):all
  if(v.json) console.log(JSON.stringify({input,output,total:all.length,segments}))
  else {
    for(const cue of segments) console.log(stamp(cue.startMs)+'  '+cue.text)
    if(!segments.length) console.log(all.length?'No matches.':'No speech detected.')
    if(output) console.log(output)
  }
  return 0
}
