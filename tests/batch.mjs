import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs'
import {resolve,join,basename} from 'node:path'
import {chromium} from 'playwright-core'

mkdirSync('tests/tmp',{recursive:true})
const dir=mkdtempSync(resolve('tests/tmp/batch-'))
const file=name=>join(dir,name)
for(const folder of ['a','b','out']) mkdirSync(file(folder))
const wav=file('a/voice.wav'),flac=file('b/voice.flac'),bad=file('a/bad.mp3'),download=file('a/live [id].webm')
const ff=(...args)=>execFileSync('ffmpeg',['-v','error','-xerror',...args])
ff('-f','lavfi','-i','sine=frequency=440:duration=1',wav)
ff('-i',wav,flac)
ff('-i',wav,'-c:a','libopus',download)
writeFileSync(bad,'broken')
writeFileSync(file('a/notes.txt'),'skip')
writeFileSync(file('out/voice.mp3'),'untouched')
const paths=[wav,flac,download,bad]
const originals=paths.map(path=>readFileSync(path))
const cli=resolve('cli/hemitone.mjs')
function run(code,...args) {
  const {status,stdout,stderr}=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:dir,encoding:'utf8'})
  assert.equal(status,code,args.join(' ')+' '+stderr+' '+stdout)
  if(code===2) return assert.match(stderr,/hemitone:/)
  const result=JSON.parse(stdout)
  assert.equal(result.results.length,result.failed+result.succeeded)
  return result
}
const mixed=run(3,'batch','a','b/*.flac',wav,'not-found.wav','--to','mp3','-d','out')
assert.equal(mixed.succeeded,3)
assert.equal(mixed.failed,2)
assert.ok(mixed.results.filter(r=>!r.ok).every(r=>r.error && r.input))
const names=mixed.results.filter(r=>r.ok).map(r=>basename(r.output))
assert.deepEqual(names,['live [id].mp3','voice (2).mp3','voice (3).mp3'])
for(const name of names) ff('-i',file('out/'+name),'-f','null','-')
assert.equal(readFileSync(file('out/voice.mp3'),'utf8'),'untouched')
const named=run(0,'convert',download,flac,'--to','wav','--name','{index}-{name}','--output-dir','new folder')
assert.equal(named.results[0].output,file('new folder/01-live [id].wav'))
assert.equal(named.results[1].output,file('new folder/02-voice.wav'))
assert.equal(run(0,'batch','**/*.flac','--to','flac').results[0].output,file('b/voice (2).flac'))
assert.equal(run(1,'batch','missing/*.wav',bad,'--to','wav').failed,2)
run(2,'batch',wav,'--to','wav','--name','../escape')
run(2,'convert',wav,flac,'--to','wav','-o','unsafe.wav')
run(2,'batch','https://example.com/file.mp3','--to','flac')
console.log('CLI folders, globs, duplicate stems, templates, local inputs and partial failures passed')

process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  const page=await browser.newPage({viewport:{width:1050,height:720}})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+server.address().port)
  // A click alone can scroll an offscreen control into view.
  for(const [width,height] of [[320,568],[568,320],[1050,720]]) {
    await page.setViewportSize({width,height})
    const visible=await page.getByRole('button',{name:'Quick convert',exact:true}).evaluate(button=>{
      const r=button.getBoundingClientRect()
      return r.top>=0 && r.left>=0 && r.bottom<=innerHeight && r.right<=innerWidth &&
        button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
    })
    assert.ok(visible,'Quick convert must be immediately accessible at '+width+'×'+height)
  }
  await page.click('#quick')
  await page.setInputFiles('#quickFiles',[wav,bad])
  await page.evaluate(bytes=>{
    const transfer=new DataTransfer()
    transfer.items.add(new File([Uint8Array.from(bytes)],'voice.flac',{type:'audio/flac'}))
    document.querySelector('#quickPick').dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}))
  },[...readFileSync(flac)])
  assert.equal(await page.locator('#queue li').count(),3)
  await page.selectOption('#quickBitrate','128')
  await page.selectOption('#quickRate','48000')
  await page.click('#quickRun')
  await page.getByText('2 converted · 1 failed').waitFor()
  assert.equal(await page.locator('#queue [data-state=failed]').count(),1)
  await page.setViewportSize({width:375,height:740})
  assert.ok(await page.locator('#converter').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await page.screenshot({path:'tests/tmp/quick.png'})
  const zip=page.waitForEvent('download')
  await page.click('#quickRun')
  const archive=file('result.zip')
  await (await zip).saveAs(archive)
  assert.deepEqual(execFileSync('tar',['-tf',archive],{encoding:'utf8'}).trim().split(/\r?\n/),['voice.mp3','voice (2).mp3'])
  execFileSync('tar',['-xf',archive,'-C',dir])
  for(const name of ['voice.mp3','voice (2).mp3']) {
    const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',file(name)])).streams[0]
    assert.equal(info.sample_rate,'48000')
    assert.equal(info.bit_rate,'128000')
  }
  await page.click('#quickClear')
  await page.setInputFiles('#quickFiles',[bad])
  await page.click('#quickRun')
  await page.getByText('0 converted · 1 failed').waitFor()
  await page.click('#quickClear')
  await page.setInputFiles('#quickFiles',[wav])
  await page.selectOption('#quickFormat','flac')
  await page.click('#quickRun')
  await page.getByText('Download FLAC',{exact:true}).waitFor()
  const single=page.waitForEvent('download')
  await page.click('#quickRun')
  ff('-i',await (await single).path(),'-f','null','-')
  await page.click('#quickClose')
  assert.equal(await page.locator('.clip').count(),0)
  await page.click('#projects')
  await page.click('.categories button:last-child')
  await page.waitForSelector('#noItems')
  await page.click('#leave')
  await page.setInputFiles('#files',wav)
  await page.waitForSelector('.clip')
  await page.waitForSelector('#projects:enabled')
  await page.locator('#menus').getByText('File',{exact:true}).click()
  await page.getByText('Quick Convert…',{exact:true}).click()
  await page.setInputFiles('#quickFiles',[flac,wav])
  await page.evaluate(()=>{
    const run=document.querySelector('#quickRun')
    run.click()
    run.click()
  })
  await page.getByText('Conversion canceled').waitFor()
  await page.click('#quickClose')
  assert.equal(await page.locator('.clip').count(),1)
  paths.forEach((path,i)=>assert.deepEqual(readFileSync(path),originals[i]))
  assert.deepEqual(errors,[])
  console.log('Quick conversion, ZIP, errors, mobile and library isolation passed')
} finally {await browser.close();server.close()}
