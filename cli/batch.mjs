import {globSync,lstatSync,readdirSync,statSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {dirname,extname,join,parse,resolve} from 'node:path'
import {convert,job} from './audio.mjs'
import {estimate} from './presets.mjs'

const media=new Set('wav wave aif aiff flac mp3 m4a m4b mp4 aac ogg oga opus webm mkv mka mov asf wma'.split(' '))
const identity=path=>process.platform==='win32'?path.toLowerCase():path
export const directoryFiles=path=>readdirSync(path,{withFileTypes:true})
  .filter(entry=>entry.isFile() && media.has(extname(entry.name).slice(1).toLowerCase()))
  .map(entry=>join(path,entry.name)).sort()

// Resolve the complete queue before writing anything, even with overlapping
// folder and glob arguments. A literal filename can contain yt-dlp's [id].
export function discover(paths) {
  const entries=[],seen=new Set()
  let expanded=false
  function add(path) {
    const input=resolve(path)
    if(seen.has(identity(input))) return
    seen.add(identity(input))
    try {
      const info=statSync(input)
      if(!info.isFile() || !info.size) throw Error('Expected a nonempty audio file: '+input)
      entries.push({input})
    } catch(e) {entries.push({input,error:e.message})}
  }
  for(const path of paths) {
    try {
      const info=lstatSync(path,{throwIfNoEntry:false})
      if(info?.isDirectory() || (info?.isSymbolicLink() && statSync(path).isDirectory())) {
        expanded=true
        const files=directoryFiles(path)
        if(!files.length) throw Error('No supported media files in folder: '+path)
        files.forEach(add)
      } else if(!info && /[*?\[{]/.test(path)) {
        expanded=true
        const files=globSync(path.replaceAll('\\','/')).filter(p=>statSync(p).isFile()).sort()
        if(!files.length) throw Error('No files matched: '+path)
        files.forEach(add)
      } else add(path)
    } catch(e) {entries.push({input:path,error:e.message})}
  }
  return {entries,expanded}
}

export function available(dir,stem,ext,reserved,sidecar) {
  for(let n=1;;n++) {
    const base=stem+(n===1?'':' ('+n+')')
    const path=join(dir,base+'.'+ext)
    if(sidecar && lstatSync(join(dir,base+'.'+sidecar),{throwIfNoEntry:false})) continue
    if(!reserved.has(identity(path)) && !lstatSync(path,{throwIfNoEntry:false})) {
      reserved.add(identity(path))
      return path
    }
  }
}

export async function batch(args) {
  const {entries,outputDir,format,template,json}=args
  const results=[]
  const reserved=new Set(entries.map(entry=>identity(resolve(entry.input))))
  let succeeded=0
  for(const [i,{input,error}] of entries.entries()) {
    job.signal.throwIfAborted()
    try {
      if(error) throw Error(error)
      args.checkSource?.(input)
      const dir=outputDir||dirname(input)
      if(outputDir && !args.estimate) await mkdir(dir,{recursive:true})
      const stem=template.replace(/\{(name|index)\}/g,(_,key)=>key==='name'?parse(input).name:String(i+1).padStart(2,'0'))
      const output=available(dir,stem,format,reserved)
      const result=await (args.estimate?estimate:convert)({...args,input,output})
      results.push({ok:true,...result})
      succeeded++
      if(!json) console.log(input+' -> '+output+(args.estimate?' · '+(result.estimatedBytes===null?result.basis:'~'+result.estimatedBytes+' bytes'):''))
    } catch(e) {
      if(job.signal.aborted) throw e
      results.push({ok:false,input,error:e.message})
      if(!json) console.error(input+': '+e.message)
    }
  }
  const failed=results.length-succeeded
  if(json) console.log(JSON.stringify({succeeded,failed,results}))
  else console.error(succeeded+(args.estimate?' probed, ':' converted, ')+failed+' failed')
  process.exitCode=!failed?0:succeeded?3:1
}
