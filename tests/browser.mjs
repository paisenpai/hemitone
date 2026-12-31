import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {server} from '../serve.mjs'

const dir = 'tests/tmp/'
mkdirSync(dir,{recursive:true})
const browser = await chromium.launch({channel:process.env.BROWSER || 'msedge'})
try {
  console.log(browser.version())
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  const unexpected = []
  page.on('pageerror',e=>unexpected.push(e.message))
  page.on('request',r=>{
    if (r.method() !== 'GET' || !/^(blob:)?http:\/\/127\.0\.0\.1:4173\//.test(r.url())) unexpected.push(r.url())
  })
  await page.goto('http://127.0.0.1:4173')
  await page.screenshot({path:dir+'desktop.png'})
  const pick = file => page.setInputFiles('input[type=file]',file)
  console.table(await page.evaluate(async () => {
    const packets = {}
    for (const codec of ['mp3','pcm-s16','flac','vorbis','opus','mp4a.40.2']) {
      let encoder
      try {
        const config = {codec, sampleRate:48000, numberOfChannels:2, bitrate:128000}
        if (!(await AudioEncoder.isConfigSupported(config)).supported) {
          packets[codec] = 'unsupported'
          continue
        }
        packets[codec] = 0
        encoder = new AudioEncoder({output:chunk=>packets[codec]+=chunk.byteLength,error:()=>{}})
        encoder.configure(config)
        const frame = new AudioData({format:'f32',sampleRate:48000,numberOfChannels:2,
          numberOfFrames:4800,timestamp:0,data:new Float32Array(9600)})
        encoder.encode(frame)
        frame.close()
        await encoder.flush()
      } catch { packets[codec] = 'failed' }
      finally { if (encoder && encoder.state !== 'closed') encoder.close() }
    }
    return packets
  }))
  const results = {}
  for (const ext of ['mp3','wav','flac','ogg','opus','m4a','aac','aiff']) {
    const file = dir+'signal.'+ext
    execFileSync('ffmpeg',['-loglevel','error','-y','-f','lavfi','-i','sine=frequency=440:duration=3','-ac','2',file])
    await page.evaluate(()=>document.addEventListener('change',e=>window.fixture=e.target.files[0],{once:true,capture:true}))
    await pick(file)
    await page.waitForFunction(()=>!document.querySelector('#play').disabled || document.querySelector('audio').error)
    const decode = await page.evaluate(async ()=>{
      const file = window.fixture
      try {await new OfflineAudioContext(2,1,44100).decodeAudioData(await file.arrayBuffer());return true}
      catch {return false}
    })
    const playable = await page.isEnabled('#play')
    results[ext] = {playable,decode,exported:false}
    if (playable) {
      await page.click('#play')
      await page.waitForFunction(()=>document.querySelector('audio').currentTime>.1)
      await page.click('#play')
      await page.locator('#seek').press('End')
      assert.ok(await page.evaluate(()=>document.querySelector('audio').currentTime>2.8 && document.querySelector('audio').paused))
    }
    if (playable && decode && await page.isEnabled('#save')) {
      const download = page.waitForEvent('download')
      await page.click('#save')
      const wav = readFileSync(await (await download).path())
      assert.equal(wav.toString('ascii',8,12),'WAVE')
      assert.equal(wav.readUInt32LE(4),wav.length-8)
      assert.equal(wav.readUInt32LE(24),44100)
      assert.equal(wav.readUInt16LE(22),2)
      assert.equal(wav.readUInt16LE(34),16)
      assert.ok(Math.abs((wav.length-44)/176400-3)<.15)
      let crossings=0
      for(let i=44004;i<220404;i+=4)
        if(wav.readInt16LE(i)>0 && wav.readInt16LE(i-4)<=0) crossings++
      assert.ok(Math.abs(crossings-440)<3)
      results[ext].exported = true
    }
    console.log(ext,results[ext])
    if (ext==='mp3') {
      await page.setViewportSize({width:375,height:740})
      await page.screenshot({path:dir+'mobile.png',fullPage:true})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=375))
    }
  }
  assert.ok(results.mp3.exported && results.wav.exported)
  await pick([{name:'signal.wav',mimeType:'audio/wav',buffer:readFileSync(dir+'signal.wav')},{name:'second.mp3',mimeType:'audio/mpeg',buffer:readFileSync(dir+'signal.mp3')}])
  await page.click('#analyze')
  await page.locator('#wave').waitFor()
  assert.ok(await page.evaluate(()=>document.querySelector('#wave').getContext('2d').getImageData(0,76,1,1).data[3]>0))
  await page.click('a[href="#converter"]')
  const saved = page.waitForEvent('download')
  await page.evaluate(()=>{
    document.querySelector('#save').click()
    document.querySelector('#next').click()
  })
  assert.equal((await saved).suggestedFilename(),'signal-hemora.wav')
  assert.equal(await page.textContent('#name'),'second.mp3')
  await page.click('a[href="#player"]')
  await page.click('#prev')
  assert.equal(await page.textContent('#name'),'signal.wav')
  await page.click('a[href="#home"]')
  execFileSync('ffmpeg',['-loglevel','error','-y','-f','lavfi','-i','anullsrc=r=8000:cl=mono','-t','181',dir+'long.wav'])
  await pick(dir+'long.wav')
  await page.getByText(/Export supports/).waitFor()
  assert.ok(await page.isDisabled('#save') && await page.isEnabled('#play'))
  await pick({name:'broken.mp3',mimeType:'audio/mpeg',buffer:Buffer.from('broken')})
  await page.getByText(/damaged/).waitFor()
  assert.ok(await page.isDisabled('#save'))
  await pick(dir+'signal.wav')
  await page.waitForFunction(()=>!document.querySelector('#play').disabled)
  await page.click('a[href="#library"]')
  await page.click('#keep')
  await page.locator('#tracks button').first().waitFor()
  await page.click('a[href="#settings"]')
  await page.selectOption('#speed','1.5')
  await page.reload()
  assert.equal(await page.inputValue('#speed'),'1.5')
  await page.click('a[href="#library"]')
  await page.locator('#tracks button').first().click()
  await page.click('#play')
  await page.click('a[href="#tools"]')
  assert.ok(await page.evaluate(()=>!document.querySelector('audio').paused))
  assert.match(await page.textContent('#inspect'),/signal.wav/)
  await page.click('a[href="#library"]')
  await page.getByRole('button',{name:/Remove saved/}).click()
  await page.getByText('No saved tracks').waitFor()
  await page.setViewportSize({width:740,height:375})
  await page.addInitScript(()=>Object.defineProperty(window,'indexedDB',{value:null}))
  await page.reload()
  await page.getByText(/Storage unavailable/).waitFor()
  await page.click('a[href="#home"]')
  await pick(dir+'signal.wav')
  await page.click('#play')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=740))
  assert.deepEqual(unexpected,[])
} finally {
  await browser.close()
  server.close()
}
