import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync} from 'node:fs'
import {resolve,join} from 'node:path'

mkdirSync('tests/tmp',{recursive:true})
const dir=mkdtempSync(resolve('tests/tmp/cli-'))
const cli=resolve('cli/hemitone.mjs')
function run(status,args,env=process.env) {
  const {status:code,stdout,stderr}=spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',env})
  assert.equal(code,status,args.join(' ')+' '+stderr)
  if(status) {
    assert.equal(stdout,'')
    assert.match(stderr,/^hemitone: /)
    return stderr
  }
  assert.equal(stderr,'')
  return stdout.trim()
}
const json=(...args)=>JSON.parse(run(0,[...args,'--json']))
const input='take & mix.wav'
const file=join(dir,input)
const ffmpeg=(...args)=>execFileSync('ffmpeg',['-v','error','-xerror',...args],{cwd:dir})
ffmpeg('-f','lavfi','-i','aevalsrc=0.5*sin(2*PI*440*t)|-0.5*sin(2*PI*440*t):s=48000:d=1','-c:a','pcm_s16le',input)
const original=readFileSync(file)
assert.match(run(0,['--help']),/convert/)
const discovery=json('--help')
assert.ok(discovery.commands.includes('normalize'))
assert.equal(discovery.presets.voice.to,'mp3')
assert.equal(discovery.exitCodes.partial,3)
assert.match(run(0,['analyze',input]),/Peak: -6.02 dBFS/)
const report=json('analyze',file)
assert.equal(report.durationSeconds,1)
assert.equal(report.sampleRate,48000)
assert.equal(report.channels,2)
assert.equal(report.clippedSamples,0)
assert.ok(Math.abs(report.peakDbfs+6.0206)<.001)
assert.ok(Math.abs(report.rmsDbfs+9.0309)<.001)
ffmpeg('-f','lavfi','-i','anullsrc=r=44100:cl=mono','-t','0.2','silent.wav')
const silent=json('analyze','silent.wav')
assert.equal(silent.peakDbfs,null)
assert.equal(silent.rmsDbfs,null)
ffmpeg('-f','lavfi','-i','aevalsrc=-1:s=44100:d=1','full.wav')
assert.equal(json('analyze','full.wav').clippedSamples,44100)

const mp3=json('convert',input,'--to','mp3','--bitrate','192k','--sample-rate','44100')
assert.equal(mp3.output,join(dir,'take & mix.mp3'))
const probe=path=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path])).streams[0]
const stream=probe(mp3.output)
assert.equal(stream.codec_name,'mp3')
assert.equal(stream.bit_rate,'192000')
assert.equal(stream.sample_rate,'44100')
assert.equal(stream.channels,2)
assert.ok(json('analyze',mp3.output).peakDbfs>-8)
const before=readFileSync(mp3.output)
assert.match(run(1,['convert',input,'--to','mp3']),/exists/)
assert.deepEqual(readFileSync(mp3.output),before)
mkdirSync(join(dir,'exports'))
for(const [format,codec] of Object.entries({wav:'pcm_s16le',aiff:'pcm_s16be',flac:'flac',m4a:'aac',aac:'aac',ogg:'vorbis',opus:'opus'})) {
  const output=join(dir,'exports','out.'+format)
  assert.equal(run(0,['convert',file,'--to',format,'-o',output,'--channels','1']),output)
  const actual=probe(output)
  assert.equal(actual.codec_name,codec)
  assert.equal(actual.channels,1)
  assert.equal(actual.sample_rate,'48000')
  assert.ok(json('analyze',output).durationSeconds>=.99)
}
const flac=json('convert',file,'--to','flac')
const pcm=path=>ffmpeg('-i',path,'-f','s16le','-')
assert.deepEqual(pcm(flac.output),pcm(file))
writeFileSync(join(dir,'bad.wav'),'broken audio')
// The header is valid enough to probe. Decoding the truncated payload must
// fail after the destination staging directory has been created.
writeFileSync(join(dir,'short.wav'),original.subarray(0,original.length-2000))
run(1,['convert','short.wav','--to','mp3'])
for(const args of [['analyze','bad.wav'],['convert','bad.wav','--to','mp3'],['analyze','missing.wav'],
  ['convert',file,'--to','mp3','-o','missing/out.mp3']]) run(1,args)
for(const args of [['convert',input],['analyze','https://example.com/test.wav'],['analyze',input,'--channels','1'],
  ...[['--to','zip'],['--to','wav'],['--to','flac','--bitrate','128k'],['--to','mp3','--bitrate','abc'],
    ['--to','mp3','--channels','3'],['--to','mp3','--sample-rate','1'],['--to','mp3','-o','test.wav']]
    .map(flags=>['convert',input,...flags])]) run(2,args)
assert.match(run(1,['analyze',input],{...process.env,PATH:dir}),/ffprobe missing/)
// Deliver the same Node event on Windows, where child.kill('SIGINT') would
// force termination without giving the app a chance to handle the signal.
for(const [signal,code] of [['SIGINT',130],['SIGTERM',143]]) {
  const script=`
    import {readdirSync} from 'node:fs'
    const timer=setInterval(()=>{
      if(readdirSync('.').some(name=>name.startsWith('.hemitone-'))) {
        clearInterval(timer)
        process.emit('${signal}')
      }
    },1)
    timer.unref()
  `
  const result=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(script),cli,'batch',input,'silent.wav',
    '--to','mp3','--name','canceled-{index}'],{cwd:dir,encoding:'utf8',timeout:15000})
  assert.equal(result.status,code,result.stderr)
  assert.equal(result.stdout,'')
  assert.ok(!readdirSync(dir).some(name=>name.startsWith('.hemitone-') || name.startsWith('canceled-')))
}
assert.deepEqual(readFileSync(file),original)
assert.ok(!readdirSync(dir).some(name=>name.startsWith('.hemitone-') || name==='bad.mp3' || name==='short.mp3'))
console.log('CLI analysis, eight output formats, lossless round-trip, paths and failures passed')
