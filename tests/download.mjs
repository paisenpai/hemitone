import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'

mkdirSync('tests/tmp',{recursive:true})
const cwd=mkdtempSync(resolve('tests/tmp/download-'))
const file=name=>join(cwd,name)
const tmp=file('tmp')
mkdirSync(tmp)
const url='https://example.invalid/audio?token=SECRET'
function run(status,...args) {
  const child=spawnSync(process.execPath,[file('hemitone.mjs'),...args,'--json'],{
    cwd,encoding:'utf8',timeout:args.includes('--transcribe')?120000:15000,env:{...process.env,TMPDIR:tmp,TEMP:tmp,TMP:tmp}
  })
  assert.equal(child.status,status,args.join(' ')+' '+child.stderr)
  assert.deepEqual(readdirSync(tmp).filter(name=>name.startsWith('hemitone-')),[])
  assert.doesNotMatch(child.stdout+child.stderr,/SECRET/)
  return child.stdout?JSON.parse(child.stdout):child.stderr
}
// Replace only the network edge in an isolated CLI copy. Use generated files,
// real FFmpeg and real validation, never requests to a third-party service.
for(const name of readdirSync('cli').filter(name=>name.endsWith('.mjs') || name==='package.json'))
  copyFileSync('cli/'+name,file(name))
execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=d=0.5',file('tone.wav')])
execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=s=32x32','-frames:v','1',file('art.jpg')])
copyFileSync('cli/media.mjs',file('original-media.mjs'))
writeFileSync(file('media.mjs'),`
  import {copyFileSync} from 'node:fs'
  import {join} from 'node:path'
  export {validateMediaUrl} from './original-media.mjs'
  export async function inspectMedia(url,{playlist}) {
    const items=[1,2,3].slice(0,playlist?3:1).map(index=>({index,title:'Clip',duration:.5}))
    return {title:'Example',items}
  }
  export async function fetchMedia(url,{index,quality,directory,signal,onProgress,artwork}) {
    const path=join(directory,'audio.wav')
    copyFileSync(url.includes('/speech')?'sample.wav':'tone.wav',path)
    onProgress(70)
    if(url.includes('/cancel')) process.emit('SIGINT')
    signal.throwIfAborted()
    if(index===2 || url.includes('/fail')) throw Error('Unavailable item')
    const cover=artwork&&!url.includes('/missing')?join(directory,'thumb.jpg'):undefined
    if(cover) copyFileSync('art.jpg',cover)
    return {path,cover,title:url.includes('/unsafe')?'../../A:*?':'Clip',artist:quality,album:'Tape'}
  }`)
const help=run(0,'--help')
assert.ok(help.commands.includes('download') && help.commands.includes('serve'))
assert.equal(help.localProcessing,true)
assert.ok(help.download.flags.includes('transcribe'))
const helpText=command=>execFileSync(process.execPath,[file('hemitone.mjs'),command,'--help'],{encoding:'utf8'})
assert.match(helpText('download'),/--quality/)
assert.match(helpText('serve'),/--port/)
for(const args of [['convert',url,'--to','mp3'],['download','file:///sample.wav'],['download',url,url],
  ['download',url,'--quality','bad'],['download',url,'--playlist','-o','all.mp3'],
  ['download',url,'--to','wav','--embed-thumbnail'],['download',url,'--inspect','-d','unused'],
  ['download',url,'--name','../{name}'],['download',url,'--transcribe'],['download',url,'--model','m.bin'],
  ['download',url,'--estimate'],['download',url,'--embed-thumbnail','--cover','art.jpg']]) run(2,...args)
assert.equal(run(0,'download',url,'--inspect','--playlist').items.length,3)
assert.ok(!existsSync(file('Clip.mp3')))
const first=run(0,'download',url,'--embed-thumbnail','--quality','smallest','--title','Override').results[0]
assert.ok(first.ok)
assert.equal(first.output,file('Clip.mp3'))
assert.equal(first.codec,'mp3')
const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',first.output]))
assert.equal(info.format.tags.title,'Override')
assert.equal(info.format.tags.artist,'smallest')
assert.equal(info.format.tags.album,'Tape')
assert.ok(info.streams.some(s=>s.disposition.attached_pic))
const original=readFileSync(first.output)
assert.match(run(1,'download',url,'-o','Clip.mp3'),/exists/)
const mixed=run(3,'download',url,'--playlist')
assert.equal(mixed.failed,1)
assert.equal(mixed.succeeded,2)
assert.deepEqual(mixed.results.map(r=>r.index),[1,2,3])
assert.match(mixed.results[1].error,/Unavailable/)
assert.equal(mixed.results[0].output,file('Clip (2).mp3'))
assert.equal(mixed.results[2].output,file('Clip (3).mp3'))
assert.deepEqual(readFileSync(first.output),original)
writeFileSync(file('settings.json'),JSON.stringify({to:'flac',channels:1,'sample-rate':48000}))
const safe=run(0,'download','https://example.invalid/unsafe','--pipeline','settings.json','-d','output','--name','{index}-{name}').results[0]
assert.equal(dirname(safe.output),file('output'))
assert.equal(safe.codec,'flac')
assert.equal(safe.sampleRate,48000)
assert.ok(existsSync(safe.output))
assert.equal(run(1,'download','https://example.invalid/fail').failed,1)
assert.match(run(0,'download','https://example.invalid/missing','--embed-thumbnail').results[0].warning,/thumbnail/)
run(130,'download','https://example.invalid/cancel','-o','cancel.mp3')
assert.ok(!existsSync(file('cancel.mp3')))
writeFileSync(file('spoken.srt'),'keep')
assert.match(run(1,'download',url,'-o','spoken.mp3','--transcribe','--model','tone.wav'),/exists/)
assert.equal(readFileSync(file('spoken.srt'),'utf8'),'keep')
if(process.env.HEMITONE_DOWNLOAD_SPEECH) {
  copyFileSync(process.env.HEMITONE_SPEECH_SAMPLE,file('sample.wav'))
  const result=run(0,'download','https://example.invalid/speech','--to','flac','--name','spoken',
    '--transcribe','--model',resolve(process.env.HEMITONE_SPEECH_MODEL)).results[0]
  assert.equal(result.subtitle,file('spoken (2).srt'))
  assert.match(readFileSync(result.subtitle,'utf8'),/^1\n00:/)
  assert.equal(readFileSync(file('spoken.srt'),'utf8'),'keep')
}
console.log('Download discovery, inspect, quality, tags, art, naming, partial failures, cancellation and cleanup passed')
