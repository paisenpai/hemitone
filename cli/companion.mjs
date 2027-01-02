import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {existsSync,createReadStream} from 'node:fs'
import {readFile,mkdtemp,rm,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pipeline} from 'node:stream/promises'
import {once} from 'node:events'
import {decode,probe,run,job} from './audio.mjs'
import * as media from './media.mjs'

async function resources() {
  if(existsSync(new URL('./prepare.mjs',import.meta.url))) {
    const {types,asset}=await import('../assets.mjs')
    const {siteHeaders}=await import('../site-headers.mjs')
    return {types,asset,siteHeaders}
  }
  const manifest=JSON.parse(await readFile(new URL('./runtime/site.json',import.meta.url),'utf8'))
  return {...manifest,asset:file=>readFile(new URL('./runtime/site/'+file,import.meta.url))}
}

// The browser receives only a bounded audio track, never the source container,
// a remote URL, or a filesystem path. Preserve mono and avoid a lossy intermediate.
async function prepareAudio(path,dir,{maxSeconds,maxBytes},signal) {
  const input=await probe(path,signal)
  const tooLong=()=>Error('Audio exceeds '+maxSeconds/60+' minutes. Choose a shorter item.')
  if(input.durationSeconds>maxSeconds+0.1) throw tooLong()
  const out=join(dir,'import.flac')
  const rate=Math.min(input.sampleRate,48000)
  await run('ffmpeg',[...decode(path),'-map_metadata','-1','-map_chapters','-1',
    '-ac',String(Math.min(2,input.channels)),'-ar',String(rate),'-sample_fmt','s16',
    '-t',String(maxSeconds+1),'-fs',String(maxBytes+1),'-c:a','flac','-n',out],null,signal)
  const {size}=await stat(out)
  if(size>maxBytes) throw Error('Too large for this queue. Use hemitone download for larger files.')
  const output=await probe(out,signal)
  if(!output.durationSeconds) throw Error('No usable audio.')
  if(output.durationSeconds>maxSeconds) throw tooLong()
  return {out,size}
}

async function body(req) {
  const chunks=[]
  let length=0
  for await(const chunk of req) {
    length+=chunk.length
    if(length>16384) throw Error('Link is too long.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks))
}

export async function startCompanion(port,tools=media) {
  const {asset,types,siteHeaders}=await resources()
  const token=randomBytes(32).toString('hex')
  let host,origin,current
  const server=createServer(async(req,res)=>{
    const end=(status,message='')=>res.writeHead(status).end(message)
    for(const [key,value] of Object.entries(siteHeaders)) res.setHeader(key,value)
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    if(req.headers.host!==host) return end(403)
    if(req.method==='GET') {
      const file=req.url==='/'?'index.html':req.url.slice(1)
      if(!Object.hasOwn(types,file) || file==='sw.js') return end(404)
      try {
        let bytes=await asset(file)
        if(file==='index.html') bytes=bytes.toString().replace('<html lang="en">','<html lang="en" data-companion>')
        res.setHeader('Content-Type',types[file])
        return end(200,bytes)
      } catch {return end(500)}
    }
    if(req.method!=='POST' || req.headers.origin!==origin ||
      req.headers.authorization!=='Bearer '+token || req.headers['content-type']!=='application/json') return end(403)
    res.setHeader('Content-Type','application/json')
    if(req.url==='/api/status') return end(200,'{}')
    if(!['/api/inspect','/api/download'].includes(req.url)) return end(404)
    if(current) return end(409,JSON.stringify({error:'Another import is running. Try again shortly.'}))
    const controller=new AbortController()
    const {signal}=controller
    current=controller
    res.on('close',()=>controller.abort())
    let dir,binary=false
    const send=value=>res.write(JSON.stringify(value)+'\n')
    try {
      const {url,playlist=false,index,quality,maxSeconds,maxBytes,artwork=false}=await body(req)
      if(typeof url!=='string'||typeof playlist!=='boolean') return end(400)
      if(req.url==='/api/inspect') {
        const info=await tools.inspectMedia(url,{playlist,signal})
        return end(200,JSON.stringify(info))
      }
      if(![1200,7200].includes(maxSeconds)||!Number.isSafeInteger(maxBytes)||maxBytes<=0||maxBytes>256*1024**2||
        typeof artwork!=='boolean'||!['best','smallest'].includes(quality)||!(index===null||Number.isInteger(index)&&index>0&&index<=50)) return end(400)
      res.setHeader('Content-Type','application/octet-stream')
      send({progress:0})
      dir=await mkdtemp(join(tmpdir(),'hemitone-link-'))
      let last=0
      const source=await tools.fetchMedia(url,{directory:dir,quality,index,signal,artwork,onProgress:percent=>{
        const next=Math.floor(percent*.9)
        if(next>last && next<=90 && !signal.aborted) send({progress:last=next})
      }})
      send({progress:92})
      const {out,size}=await prepareAudio(source.path,dir,{maxSeconds,maxBytes},signal)
      signal.throwIfAborted()
      let cover
      if(artwork && source.cover) {
        const info=await stat(source.cover)
        if(info.size>0 && info.size<=5*1024**2) cover={path:source.cover,size:info.size}
      }
      send({size,coverSize:cover?.size||0})
      binary=true
      async function* payload() {
        for await(const chunk of createReadStream(out)) yield chunk
        if(cover) for await(const chunk of createReadStream(cover.path)) yield chunk
      }
      await pipeline(payload(),res,{signal})
    } catch(e) {
      if(!res.destroyed && !binary) {
        const error=e.message.includes(dir||'\0')?'Cannot decode this audio. Check FFmpeg and the source file.':e.message
        if(res.headersSent) {send({error});res.end()}
        else end(400,JSON.stringify({error}))
      }
    } finally {
      current=null
      if(dir) await rm(dir,{recursive:true,force:true,maxRetries:3}).catch(()=>console.error('Could not clear temporary audio.'))
    }
  })
  server.headersTimeout=10000
  server.requestTimeout=15000
  server.listen(port,'127.0.0.1')
  await once(server,'listening')
  host='127.0.0.1:'+server.address().port
  origin='http://'+host
  return {url:origin+'/#session='+token,server,close(){
    current?.abort()
    server.close()
    server.closeAllConnections()
  }}
}

export async function serve(args) {
  if(args.length && (args.length!==2||args[0]!=='--port'||!/^\d+$/.test(args[1])||+args[1]<1024||+args[1]>65535))
    throw Object.assign(Error('Use hemitone serve [--port 1024–65535].'),{usage:true})
  const port=Number(args[1]||47837)
  const app=await startCompanion(port).catch(e=>{
    if(e.code==='EADDRINUSE') throw Error('Port '+port+' is in use. Close the other instance or choose --port.')
    throw e
  })
  console.log('Open this private link on this computer. Press Ctrl+C to stop.\n'+app.url)
  job.signal.addEventListener('abort',app.close,{once:true})
  await once(app.server,'close')
}
