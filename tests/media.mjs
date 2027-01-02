import assert from 'node:assert/strict'
import child from 'node:child_process'
import dns from 'node:dns/promises'
import {syncBuiltinESMExports} from 'node:module'
import {EventEmitter,once} from 'node:events'
import {PassThrough} from 'node:stream'
import {createServer} from 'node:http'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync,truncateSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {inspectMedia,fetchMedia,validateMediaUrl} from '../cli/media.mjs'

mkdirSync('tests/tmp',{recursive:true})
const root=mkdtempSync(resolve('tests/tmp/media-'))
const fresh=()=>mkdtempSync(join(root,'item-'))
const url='https://example.org/watch?v=1&list=2'
const spawn=child.spawn,lookup=dns.lookup
let scenario
function stub(tool,args,opts) {
  assert.equal(tool,'yt-dlp')
  assert.deepEqual(args.slice(-2),['--',url])
  assert.ok(!opts.shell)
  for(const flag of ['--ignore-config','--no-plugin-dirs','--no-cache-dir','--no-remote-components','--max-filesize'])
    assert.ok(args.includes(flag))
  const proc=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stderr:new PassThrough()})
  queueMicrotask(()=>scenario(proc,args,opts.cwd))
  return proc
}
try {
  dns.lookup=async host=>[{address:host==='private.example.org'?'192.168.0.5':'93.184.216.34'}]
  child.spawn=stub
  syncBuiltinESMExports()
  assert.equal(validateMediaUrl(url),url)
  for(const bad of ['data:audio','file:///a.wav','--exec','http://localhost','http://127.1',
    'https://user@host.com','https://[::1]/','http://169.254.169.254/','http://0x7f000001/',
    'http://[::ffff:c0a8:1]/','http://172.31.1.1','https://test.local','https://example.com/\n--config'])
    assert.throws(()=>validateMediaUrl(bad),{usage:true})
  await assert.rejects(inspectMedia('https://private.example.org'),{usage:true})
  for(const index of [0,51,1.5,'1']) await assert.rejects(fetchMedia(url,{index}),{code:'PLAYLIST'})
  await assert.rejects(fetchMedia(url,{quality:'--exec'}),{code:'QUALITY'})
  const directory=fresh()
  writeFileSync(join(directory,'source'),'protected')
  await assert.rejects(fetchMedia(url,{directory}),{code:'TEMP'})
  assert.equal(readFileSync(join(directory,'source'),'utf8'),'protected')
  scenario=(proc,args)=>{
    assert.ok(args.includes('--simulate')&&args.includes('--flat-playlist')&&args.includes('1:50'))
    proc.stdout.write(JSON.stringify({playlist_title:'Set',title:'Intro',duration:4,playlist_index:1})+'\n')
    proc.stdout.write(JSON.stringify({title:'Outro',playlist_index:2})+'\n')
    proc.emit('close',0)
  }
  const preview=await inspectMedia(url,{playlist:true})
  assert.equal(preview.title,'Set')
  assert.deepEqual(preview.items.map(x=>[x.index,x.title,x.duration]),[[1,'Intro',4],[2,'Outro',null]])
  scenario=(proc,args,cwd)=>{
    assert.ok(args.includes('--convert-thumbnails') && args.includes('wa/w'))
    assert.equal(args[args.indexOf('--playlist-items')+1],'2')
    const row=Buffer.from(JSON.stringify({title:'Voix 🎧',artist:'A',album:'B',playlist_index:2})+'\r\n')
    const split=row.indexOf(Buffer.from('🎧'))+1
    proc.stdout.write(row.subarray(0,split))
    proc.stdout.write(row.subarray(split))
    proc.stdout.write('PROGRESS  25.5%\n')
    writeFileSync(join(cwd,'media.webm'),'audio')
    writeFileSync(join(cwd,'cover.jpg'),'image')
    proc.emit('close',0)
  }
  const progress=[]
  const folder=fresh()
  const result=await fetchMedia(url,{directory:folder,artwork:true,index:2,quality:'smallest',onProgress:p=>progress.push(p)})
  assert.equal(readFileSync(result.path,'utf8'),'audio')
  assert.equal(readFileSync(result.cover,'utf8'),'image')
  assert.deepEqual([result.title,result.artist,result.album],['Voix 🎧','A','B'])
  assert.deepEqual(progress,[25.5,100])
  scenario=proc=>{
    proc.emit('error',Object.assign(Error(),{code:'ENOENT'}))
    proc.emit('close',-2)
  }
  await assert.rejects(inspectMedia(url),{code:'YTDLP_MISSING'})
  scenario=proc=>{
    proc.stderr.write('ERROR: Unsupported URL: '+url)
    proc.emit('close',1)
  }
  await assert.rejects(inspectMedia(url),e=>e.code==='UNSUPPORTED'&&!e.message.includes(url))
  scenario=(proc,args,cwd)=>{
    const path=join(cwd,'media.mp3')
    writeFileSync(path,'a')
    truncateSync(path,512*1024**2+1)
    proc.stdout.write('{}\n')
    proc.emit('close',0)
  }
  await assert.rejects(fetchMedia(url,{directory:fresh()}),{code:'SIZE'})
  const cancel=new AbortController()
  scenario=proc=>{cancel.abort();proc.emit('close',null)}
  await assert.rejects(inspectMedia(url,{signal:cancel.signal}),{name:'AbortError'})
  console.log('Media links, playlist bounds, progress, size, cancellation and error redaction passed')

  if(process.env.HEMITONE_TEST_YTDLP==='1') {
    // Only the test replaces the URL after validation. Use generated samples,
    // with no public network access, source downloads or provider accounts.
    const data=child.execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=d=0.5','-f','mp3','pipe:1'])
    const image=child.execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=red:s=32x32','-frames:v','1','-f','mjpeg','pipe:1'])
    const server=createServer((req,res)=>{
      if(req.url==='/list.html') return res.end('<html><title>Set</title><audio src="a.mp3"></audio><video poster="/cover.jpg" src="b.mp3"></video></html>')
      if(req.url==='/cover.jpg') {
        res.writeHead(200,{'content-type':'image/jpeg','content-length':image.length})
        return res.end(image)
      }
      assert.equal(req.url,'/b.mp3')
      res.writeHead(200,{'content-type':'audio/mpeg','content-length':data.length})
      res.end(data)
    }).listen(0,'127.0.0.1')
    await once(server,'listening')
    try {
      const local='http://127.0.0.1:'+server.address().port+'/list.html'
      child.spawn=(tool,args,opts)=>spawn(tool,tool==='yt-dlp'?[...args.slice(0,-1),local]:args,opts)
      syncBuiltinESMExports()
      assert.equal((await inspectMedia(url,{playlist:true})).items.length,2)
      const media=await fetchMedia(url,{directory:fresh(),index:2,artwork:true})
      assert.deepEqual(readFileSync(media.path),data)
      assert.deepEqual(readFileSync(media.cover),image)
      console.log('Installed yt-dlp previewed two synthetic items and downloaded only the second with artwork')
    } finally {server.close()}
  }
} finally {
  child.spawn=spawn
  dns.lookup=lookup
  syncBuiltinESMExports()
  rmSync(root,{recursive:true,force:true,maxRetries:3})
}
