import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
process.env.PORT='0'
const {server}=await import('../serve.mjs')

const dir='tests/tmp/'
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({channel:process.env.BROWSER || 'msedge',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
try {
  const page=await browser.newPage({viewport:{width:1366,height:800}})
  page.setDefaultTimeout(7000)
  const errors=[]
  page.on('pageerror',e=>{console.log(e);errors.push(e.message)})
  page.on('request',r=>{
    if(r.method()!=='GET' || !r.url().startsWith('http://127.0.0.1:')) errors.push(r.url())
  })
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.screenshot({path:dir+'empty.png'})
  const file=dir+'signal.wav'
  execFileSync('ffmpeg',['-loglevel','error','-y','-f','lavfi','-i','sine=frequency=440:duration=3','-ac','2',file])
  const bytes=readFileSync(file)
  await page.evaluate(data=>{
    const dt=new DataTransfer()
    dt.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'tone.wav',{type:'audio/wav'}))
    document.querySelector('main').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))
  },bytes.toString('base64'))
  await page.locator('.clip').waitFor()
  await page.click('#play')
  await page.waitForFunction(()=>document.querySelector('#time').value>'00:00.100')
  await page.click('#play')
  await page.click('#stop')
  const download=async(format,mode='mix',rate='48000',channels='1')=>{
    await page.click('#export')
    await page.selectOption('#format',format)
    await page.selectOption('#source',mode)
    await page.selectOption('#rate',rate)
    await page.selectOption('#channels',channels)
    const result=page.waitForEvent('download',{timeout:15000})
    await page.click('#save')
    const target=dir+'out.'+format
    const item=await result.catch(async e=>{console.log(await page.textContent('#note'));throw e})
    await item.saveAs(target)
    const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',target])).streams[0]
    console.log(format,meta.codec_name,meta.duration,meta.sample_rate,meta.channels)
    assert.equal(meta.sample_rate,rate)
    assert.equal(meta.channels,+channels)
    const pcm=execFileSync('ffmpeg',['-v','error','-i',target,'-ac','1','-f','s16le','-'],{maxBuffer:4e6})
    return pcm
  }
  for(const format of ['wav','flac','aiff','mp3']) {
    const pcm=await download(format)
    assert.ok(Math.abs(pcm.length/96000-3)<.1)
    let crossings=0
    for(let i=48000;i<144000;i+=2) if(pcm.readInt16LE(i)>0 && pcm.readInt16LE(i-2)<=0) crossings++
    assert.ok(Math.abs(crossings-440)<3)
  }
  const drag=async(selector,a,b)=>{
    const box=await page.locator(selector).first().boundingBox()
    await page.mouse.move(box.x+box.width*a,box.y+box.height/2)
    await page.mouse.down()
    await page.mouse.move(box.x+box.width*b,box.y+box.height/2,{steps:8})
    await page.mouse.up()
  }
  await drag('.clip canvas',.25,.75)
  assert.ok(await page.isEnabled('#trim'))
  const segment=await download('wav','range','44100','2')
  assert.ok(Math.abs(segment.length/88200-1.5)<.01)
  await page.click('#effects')
  await page.getByText('Silence',{exact:true}).click()
  await page.getByText(/Silence applied/).waitFor()
  const silence=await download('wav','range','44100','2')
  assert.ok(silence.subarray(16,-16).every(x=>x===0))
  await page.click('#undo')
  await page.click('#trim')
  await page.click('#undo')
  await page.click('#redo')
  await page.click('#undo')
  await page.click('#split')
  assert.equal(await page.locator('.track').count(),2)
  await page.click('#undo')
  await page.setInputFiles('#files',file)
  await page.locator('.track').nth(1).waitFor()
  await drag('.handle',.15,.45)
  await page.locator('.track').nth(1).getByText('Mute').click()
  await page.screenshot({path:dir+'desktop.png'})
  const mixed=await download('flac','mix','44100','2')
  assert.ok(Math.abs(mixed.length/88200-3.9)<.03)
  assert.ok(mixed.subarray(0,60000).every(v=>!v))
  await page.setViewportSize({width:375,height:740})
  await page.screenshot({path:dir+'mobile.png'})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=375))
  await page.click('#export')
  await page.click('#cancel')
  await page.click('#projects')
  await page.fill('#title','Mix test')
  await page.click('#store')
  await page.getByText('Saved locally.').waitFor()
  await page.reload()
  await page.click('#projects')
  await page.getByText(/Mix test/).click()
  await page.locator('.track').nth(1).waitFor()
  assert.equal(await page.inputValue('#name'),'Mix test')
  await page.setInputFiles('#files',{name:'bad.wav',mimeType:'audio/wav',buffer:Buffer.from('broken')})
  await page.getByText(/Could not open/).waitFor()
  assert.equal(await page.locator('.track').count(),2)
  await page.click('#record')
  await page.locator('#record[aria-pressed=true]').waitFor()
  await page.waitForTimeout(1200)
  await page.click('#record')
  await page.locator('.track').nth(2).waitFor()
  const inputFiles=[]
  for(const ext of ['mp3','flac','ogg','opus','m4a','aac']) {
    const input=dir+'signal.'+ext
    execFileSync('ffmpeg',['-loglevel','error','-y','-i',file,input])
    inputFiles.push(input)
  }
  await page.setInputFiles('#files',inputFiles)
  await page.locator('.track').nth(8).waitFor()
  await page.setViewportSize({width:740,height:375})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=740))
  await page.click('#export')
  await page.click('#cancel')
  assert.deepEqual(errors,[])
  console.log('Editor checks passed',browser.version())
} finally {
  await browser.close()
  server.close()
}
