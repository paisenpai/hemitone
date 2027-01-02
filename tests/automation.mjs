import assert from 'node:assert/strict'
import {execFileSync,spawnSync,spawn} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync,symlinkSync,appendFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {resolve,join} from 'node:path'

mkdirSync('tests/tmp',{recursive:true})
const cwd=mkdtempSync(resolve('tests/tmp/automation-'))
const file=name=>join(cwd,name)
const cli=resolve('cli/hemitone.mjs')
const ff=(...args)=>execFileSync('ffmpeg',['-v','error',...args],{cwd})
function run(status,...args) {
  const child=spawnSync(process.execPath,[cli,...args,'--json'],{cwd,encoding:'utf8',timeout:15000})
  assert.equal(child.status,status,args.join(' ')+' '+child.stderr)
  return child.stdout?JSON.parse(child.stdout):child.stderr
}
const help=run(0,'--help')
for(const command of ['watch','process','extract','transcribe']) assert.ok(help.commands.includes(command))
mkdirSync(file('incoming'))
const input='incoming/source.wav'
ff('-f','lavfi','-i','sine=d=0.5','-af','adelay=250,apad=pad_dur=0.25,aloop=loop=1:size=44100',input)
const original=readFileSync(file(input))
writeFileSync(file('recipe.json'),JSON.stringify({to:'mp3','trim-silence':true,normalize:-16,limiter:-9,channels:1}))
const processed=run(0,'process',input,'--pipeline','recipe.json','--to','wav','-o','output.wav')
assert.ok(Math.abs(processed.durationSeconds-1.5)<.01,'Trimming must preserve the interior pause')
const measured=run(0,'analyze','output.wav')
assert.ok(measured.peakDbfs<=-8.9 && measured.peakDbfs>-12)
const direct=run(0,'process',input,'--denoise','12','--trim-silence','--normalize','-16','--to','mp3','-o','test.mp3')
assert.equal(direct.codec,'mp3')
ff('-f','lavfi','-i','color=c=red:s=32x32','-frames:v','1','cover.png')
ff('-f','lavfi','-i','color=c=red:s=32x32','-frames:v','1','cover.jpg')
for(const format of ['mp3','flac','m4a']) {
  const art=format==='flac'?'cover.jpg':'cover.png'
  const result=run(0,'convert',input,'--to',format,'--cover',art,'--artist','A & B','--title','Tape','-o','tagged.'+format)
  const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-show_format','-show_streams','-of','json',result.output],{cwd}))
  const tags=meta.format.tags
  assert.equal(tags.artist??tags.ARTIST,'A & B')
  assert.equal(tags.title??tags.TITLE,'Tape')
  assert.ok(meta.streams.some(stream=>stream.disposition.attached_pic))
}
ff('-f','lavfi','-i','color=d=2:s=32x32','-i',input,'-f','lavfi','-i','sine=d=0.5',
  '-map','0:v','-map','1:a','-map','2:a','-c:v','mpeg4','-c:a','aac','test.mp4')
const extracted=run(0,'extract','test.mp4','--to','flac')
assert.ok(Math.abs(extracted.durationSeconds-2)<.1)
writeFileSync(file('incoming/fail.wav'),'not audio')
writeFileSync(file('incoming/temp.part'),'skip')
for(const command of ['watch','batch']) {
  const result=run(3,command,'incoming','-d','exports','--pipeline','recipe.json',...(command==='watch'?['--once']:[]))
  assert.equal(result.succeeded,1)
  assert.equal(result.failed,1)
}
assert.deepEqual(readdirSync(file('exports')).sort(),['source (2).mp3','source.mp3'])
assert.deepEqual(readFileSync(file(input)),original)
run(2,'watch','incoming','-d','incoming','--to','mp3','--once')
try {
  symlinkSync(file('incoming'),file('alias'),'junction')
  run(2,'watch','incoming','-d','alias','--to','mp3','--once')
  run(2,'watch','alias','-d','exports','--to','mp3','--once')
} catch(e) {if(e.code!=='EPERM') throw e}

// Deliver a second file after the first conversion. An unchanged file
// should not reappear, even though each scan sees both input paths.
mkdirSync(file('drop'))
mkdirSync(file('ready'))
writeFileSync(file('drop/one.wav'),original)
writeFileSync(file('ready/one.flac'),'keep')
try {symlinkSync(file(input),file('drop/link.wav'),'file')} catch(e) {if(e.code!=='EPERM') throw e}
const child=spawn(process.execPath,[cli,'watch','drop','-d','ready','--to','flac','--json'],{cwd,timeout:15000})
let count=0
try {
  for await(const line of createInterface({input:child.stdout})) {
    const {results}=JSON.parse(line)
    assert.equal(results.length,1)
    assert.ok(results[0].ok)
    if(++count===2) break
    writeFileSync(file('drop/two.wav'),original)
  }
} finally {child.kill()}
assert.equal(count,2)
assert.equal(readFileSync(file('ready/one.flac'),'utf8'),'keep')
assert.deepEqual(readdirSync(file('ready')).sort(),['one (2).flac','one.flac','two.flac'])
mkdirSync(file('active'))
const partial=file('active/incomplete.wav')
writeFileSync(partial,original)
const writer=setInterval(()=>appendFileSync(partial,'x'),50)
try {
  const scan=spawn(process.execPath,[cli,'watch','active','-d','ready','--to','flac','--once','--json'],{cwd,timeout:10000})
  let raw=''
  for await(const chunk of scan.stdout) raw+=chunk
  assert.match(JSON.parse(raw).results[0].error,/still changing/)
  assert.equal(readdirSync(file('ready')).length,3)
} finally {clearInterval(writer)}
run(2,'process',input,'--to','wav','--limiter','1','-o','bad.wav')
run(2,'process',input,'--to','wav','--normalize','-37','-o','bad.wav')
run(2,'convert',input,'--to','flac','--cover','https://example.com/cover.jpg')
run(2,'batch','incoming','--pipeline','https://example.com/recipe.json')
for(const recipe of ['{','{"to":"flac","filter":"anull"}','{"output":"file"}','{"trim-silence":"yes"}','{"__proto__":1}']) {
  writeFileSync(file('bad.json'),recipe)
  run(2,'batch','incoming','--pipeline','bad.json')
}
console.log('Local pipelines, trim, limiter, extraction, tags, cover art, watch and failures passed')
