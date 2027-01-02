import {lstatSync,statSync} from 'node:fs'
import {mkdir,mkdtemp,rm,writeFile,link} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,parse,resolve} from 'node:path'
import {convert,job} from './audio.mjs'
import {available} from './batch.mjs'
import {metadata} from './automation.mjs'
import {captions,recognize} from './transcribe.mjs'

const flag={type:'boolean'},string={type:'string'}
export const downloadFlags={playlist:flag,inspect:flag,quality:string,'embed-thumbnail':flag,
  transcribe:flag,model:string,language:string}

export function downloadOptions(url,extra,v,usage) {
  if(extra.length) usage('Provide one URL. Use --playlist for a collection.')
  if(v.inspect && Object.keys(v).some(key=>!['inspect','playlist','json'].includes(key)))
    usage('Only --playlist and --json apply to --inspect.')
  if(v.output && (v.playlist || v['output-dir'] || v.name!==undefined))
    usage('Use -o for one file or -d and --name for automatic naming.')
  if(v.estimate) usage('Use --inspect to preview a download.')
  const quality=v.quality??'best'
  if(!['best','smallest'].includes(quality)) usage('Choose --quality best or smallest.')
  if(v.cover && v['embed-thumbnail']) usage('Choose --cover or --embed-thumbnail.')
  if(v.transcribe) {
    if(!v.model) usage('Supply --model <ggml.bin> for --transcribe.')
    if(!statSync(v.model).isFile()) usage('Choose a local model file.')
    if(v.language!==undefined && !/^(auto|[a-z]{2,3})$/.test(v.language)) usage('Expected a language code or auto.')
  } else if(v.model!==undefined || v.language!==undefined) usage('--model and --language require --transcribe.')
  return {url,quality,playlist:!!v.playlist,inspect:!!v.inspect,artwork:!!v['embed-thumbnail'],
    model:v.model && resolve(v.model),language:v.language??'en'}
}

// Titles are untrusted metadata. Never interpret a remote component as a path
// or terminal control sequence, including on Windows and multibyte filesystems.
const clean=value=>String(value??'').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ').trim().slice(0,512)
function stemFor(template,title,index) {
  const expanded=template.replace(/\{(name|index)\}/g,(_,k)=>k==='name'?title:String(index).padStart(2,'0'))
  const safe=expanded.replace(/[<>:"/\\|?*]/g,'_').replace(/^[. ]+/,'')
  let stem=''
  for(const c of safe) {
    if(Buffer.byteLength(stem+c)>180) break
    stem+=c
  }
  stem=stem.replace(/[. ]+$/,'')||'Audio '+index
  return /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(stem)?'_'+stem:stem
}

function subtitle(output) {
  const {dir,name}=parse(output)
  return join(dir,name+'.srt')
}

async function saveTranscript(output,model,language) {
  const cues=await recognize(output,model,language)
  if(!cues.length) throw Error('No speech detected in the converted audio.')
  const file=subtitle(output)
  const temp=await mkdtemp(join(parse(file).dir,'.hemitone-srt-'))
  try {
    const source=join(temp,'captions.srt')
    await writeFile(source,captions(cues,'.srt'),{flag:'wx'})
    job.signal.throwIfAborted()
    await link(source,file)
    return file
  } finally {await rm(temp,{recursive:true,force:true,maxRetries:3})}
}

export async function download(args) {
  const {inspectMedia,fetchMedia,validateMediaUrl}=await import('./media.mjs')
  const {playlist,quality,format,outputDir,model,language,artwork,json}=args
  const url=validateMediaUrl(args.url),signal=job.signal
  if(args.output) {
    for(const file of model?[args.output,subtitle(args.output)]:[args.output]) {
      if(lstatSync(file,{throwIfNoEntry:false})) throw Error('Output exists: '+file)
    }
    if(!statSync(parse(args.output).dir).isDirectory()) throw Error('Choose an existing output folder.')
  }
  const preview=playlist||args.inspect?await inspectMedia(url,{signal,playlist}):null
  const items=preview?.items??[{index:1}]
  if(!items.length) throw Error('No media found.')
  if(args.inspect) {
    if(json) console.log(JSON.stringify(preview))
    else for(const item of items)
      console.log(item.index+'  '+clean(item.title)+(item.duration==null?'':' · '+item.duration+' s'))
    return
  }
  if(outputDir) await mkdir(outputDir,{recursive:true})
  const results=[],reserved=new Set()
  for(const item of items) {
    signal.throwIfAborted()
    const result={index:item.index,title:clean(item.title),ok:false}
    results.push(result)
    const status=text=>{if(!json) console.error('['+results.length+'/'+items.length+'] '+text)}
    const directory=await mkdtemp(join(tmpdir(),'hemitone-media-'))
    try {
      status('Downloading'+(result.title?' '+result.title:''))
      let last=-10
      const media=await fetchMedia(url,{signal,index:playlist?item.index:null,quality,directory,artwork,
        onProgress(percent) {
          if(percent>=last+10 || (percent===100 && last!==100)) {
            last=percent
            status(Math.floor(percent)+'%')
          }
        }})
      signal.throwIfAborted()
      const title=clean(media.title)||result.title||'Audio '+item.index
      result.title=title
      const stem=stemFor(args.template,title,item.index)
      const output=args.output??available(outputDir??process.cwd(),stem,format,reserved,model?'srt':null)
      const tags={...args.tags}
      if(['mp3','flac','m4a'].includes(format)) {
        tags.title??=title
        for(const k of ['artist','album']) {
          const value=clean(media[k]||item[k])
          if(value) tags[k]??=value
        }
      }
      let cover=args.cover
      if(artwork) {
        if(media.cover) {
          try {cover=metadata({cover:media.cover},format,message=>{throw Error(message)}).cover}
          catch(error) {result.warning=error.message}
        } else result.warning='No usable thumbnail was available.'
        if(result.warning) status(result.warning)
      }
      status('Converting to '+format.toUpperCase())
      const {input,...audio}=await convert({...args,input:media.path,output,tags,cover})
      Object.assign(result,audio)
      if(!json) console.log(output)
      if(model) {
        status('Transcribing')
        result.subtitle=await saveTranscript(output,model,language)
        if(!json) console.log(result.subtitle)
      }
      result.ok=true
    } catch(error) {
      if(signal.aborted) throw error
      result.error=clean(error.message)
      status(result.error)
    } finally {await rm(directory,{recursive:true,force:true,maxRetries:3})}
  }
  const succeeded=results.filter(result=>result.ok).length,failed=results.length-succeeded
  if(json) console.log(JSON.stringify({succeeded,failed,results}))
  else console.error(succeeded+' completed, '+failed+' failed')
  process.exitCode=!failed?0:succeeded?3:1
}
