import {lstatSync,readFileSync,realpathSync,statSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {extname,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {batch,directoryFiles} from './batch.mjs'
import {job} from './audio.mjs'

const tagKeys=['artist','title','album']
export const pipelineKeys=['to','preset','bitrate','channels','sample-rate','tempo','pitch',
  'denoise','trim-silence','normalize','limiter',...tagKeys]

// Recipes can adjust processing, never paths, executable names or raw filters.
export function applyPipeline(values,usage) {
  if(values.pipeline===undefined) return
  const file=statSync(values.pipeline)
  if(!file.isFile() || file.size>65536) usage('Choose a JSON pipeline of at most 64 KiB.')
  let recipe
  try {recipe=JSON.parse(readFileSync(values.pipeline,'utf8').replace(/^\uFEFF/,''))}
  catch {usage('Could not read JSON pipeline.')}
  if(!recipe || Array.isArray(recipe) || typeof recipe!=='object' || !Object.keys(recipe).length)
    usage('Expected a JSON object of processing options.')
  for(const [key,value] of Object.entries(recipe)) {
    if(!pipelineKeys.includes(key)) usage('Unknown pipeline option '+key+'.')
    if(key==='trim-silence') {
      if(typeof value!=='boolean') usage('trim-silence must be a boolean.')
      values[key]??=value
    } else {
      if(typeof value!=='number' && typeof value!=='string') usage('Invalid pipeline value for '+key+'.')
      values[key]??=String(value)
    }
  }
}

export function metadata(values,format,usage) {
  const tags={}
  for(const key of tagKeys) {
    const value=values[key]
    if(value===undefined) continue
    if(!value.trim() || value.length>512 || /[\x00-\x1f]/.test(value)) usage('Invalid --'+key+'.')
    tags[key]=value
  }
  if((Object.keys(tags).length || values.cover!==undefined) && !['mp3','m4a','flac'].includes(format))
    usage('Tags and cover art require MP3, M4A or FLAC.')
  if(values.cover===undefined) return {tags}
  const path=resolve(values.cover),file=statSync(path),ext=extname(path).toLowerCase()
  if(!file.isFile() || file.size>8*1024**2 || !['.jpg','.jpeg','.png'].includes(ext))
    usage('Choose a local PNG or JPEG up to 8 MiB.')
  const bytes=readFileSync(path)
  const png=ext==='.png'
  if(!(png?bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a':bytes.subarray(0,3).toString('hex')==='ffd8ff'))
    usage('Invalid cover image signature.')
  return {tags,cover:{path,type:png?'png':'jpeg'}}
}

function stamp(path) {
  const stat=lstatSync(path,{throwIfNoEntry:false})
  return stat?.isFile() && stat.size ? [stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':') : null
}

// Poll rather than depending on OS notifications. Do not publish a result
// if an in-progress download changed between discovery and encoding.
export async function watch(args) {
  const {input,outputDir,once}=args
  // Pin both directories for the life of this invocation. Do not allow a
  // junction or symlink replacement to turn the output into an input.
  function directory(path) {
    const info=lstatSync(path,{bigint:true})
    if(!info.isDirectory()) throw Object.assign(Error('Watch requires regular directories without links.'),{usage:true})
    return {real:realpathSync(path),id:info.dev+':'+info.ino}
  }
  const source=directory(input)
  if(lstatSync(outputDir,{throwIfNoEntry:false})) directory(outputDir)
  await mkdir(outputDir,{recursive:true})
  const destination=directory(outputDir)
  if(source.real===destination.real || source.id===destination.id)
    throw Object.assign(Error('Watch requires a separate output directory.'),{usage:true})
  const checkRoots=()=>{
    const a=directory(input),b=directory(outputDir)
    if(a.real!==source.real || b.real!==destination.real || a.id!==source.id || b.id!==destination.id)
      throw Error('Watch directory changed. Restart watch.')
  }
  const snapshot=()=>new Map(directoryFiles(input).map(path=>[path,stamp(path)]))
  const completed=new Map()
  let previous=snapshot()
  do {
    await delay(1000,undefined,{signal:job.signal})
    checkRoots()
    const current=snapshot(),entries=[]
    for(const path of completed.keys()) if(!current.has(path)) completed.delete(path)
    if(once) {
      for(const path of previous.keys()) {
        if(!current.has(path)) entries.push({input:path,error:'File disappeared during scan.'})
      }
    }
    for(const [path,version] of current) {
      if(!version || previous.get(path)!==version) {
        if(once) entries.push({input:path,error:'File empty or still changing. Retry when stable.'})
      } else if(completed.get(path)!==version) {
        entries.push({input:path})
        completed.set(path,version)
      }
    }
    if(entries.length || once) await batch({...args,entries,checkSource(path){
      checkRoots()
      if(stamp(path)!==current.get(path)) throw Error('Source changed during processing.')
    }})
    previous=current
  } while(!once)
}
