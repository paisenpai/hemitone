import {chromium,devices} from 'playwright-core'
import assert from 'node:assert/strict'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
try {
  const mobile={userAgent:devices['iPhone 13'].userAgent,viewport:{width:375,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:3}
  const url='http://127.0.0.1:'+server.address().port
  const errors=[]
  // Emulate iPhone identification and session support in Chromium. The audio graph and analyser are real.
  async function open(sessionAPI=true) {
    const page=await browser.newPage(mobile)
    page.setDefaultTimeout(7000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(supported=>{
      Object.defineProperty(navigator,'audioSession',{value:supported?{type:'auto'}:undefined})
    },sessionAPI)
    await page.goto(url)
    return page
  }
  for(const sessionAPI of [false,true]) {
    const playback=await open(sessionAPI)
    await playback.evaluate(()=>{
      // Measure only nodes actually routed to the speaker destination.
      const connect=AudioNode.prototype.connect
      AudioNode.prototype.connect=function(destination,...args) {
        const result=connect.call(this,destination,...args)
        if(this.context instanceof AudioContext && destination===this.context.destination) {
          const probe=this.context.createAnalyser()
          connect.call(this,probe)
          window.outputProbe=probe
        }
        return result
      }
    })
    await playback.locator('#menus').getByText('Generate').tap()
    await playback.getByText('Tone · 440 Hz',{exact:true}).tap()
    await playback.tap('#apply')
    await playback.locator('.clip').waitFor()
    if(!sessionAPI) {
      // A failed activation must leave the transport available for another tap.
      await playback.evaluate(()=>{
        const resume=AudioContext.prototype.resume
        AudioContext.prototype.resume=function() {
          AudioContext.prototype.resume=resume
          return Promise.reject(new DOMException('Blocked','NotAllowedError'))
        }
      })
      await playback.tap('#play')
      await playback.locator('#hint').filter({hasText:/retry/i}).waitFor({state:'attached'})
      assert.equal(await playback.evaluate(()=>Boolean(window.outputProbe)),false)
    }
    async function playTone() {
      await playback.tap('#play')
      await playback.waitForFunction(()=>{
        const probe=window.outputProbe
        if(probe?.context.state!=='running') return false
        const samples=new Float32Array(probe.fftSize)
        probe.getFloatTimeDomainData(samples)
        return samples.some(value=>Math.abs(value)>.05)
      })
      if(sessionAPI) assert.equal(await playback.evaluate(()=>navigator.audioSession.type),'playback')
    }
    await playTone()
    await playback.evaluate(async()=>{
      await window.outputProbe.context.suspend()
      window.outputProbe=null
    })
    await playback.waitForSelector('#play[aria-label="Play (Space)"]')
    await playTone()
    await playback.tap('#stop')
    await playback.close()
  }
  console.log('Emulated mobile playback reached the output before and after suspension')
  const page=await open()
  const session=await page.context().newCDPSession(page)
  const canvasBytes=()=>page.evaluate(()=>Array.from(document.querySelectorAll('#silk,#tide,#undertow,.clip canvas'))
    .reduce((bytes,canvas)=>bytes+canvas.width*canvas.height*4,0))
  const home=await canvasBytes()
  assert.ok(home<=1650000*4,'Home canvases exceed mobile pixel budget')
  const touch=(type,touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints})
  async function swipe(selector) {
    const rect=await page.locator(selector).boundingBox()
    const y=rect.y+rect.height/2
    await touch('touchStart',[{x:310,y}])
    for(let i=1;i<=8;i++) await touch('touchMove',[{x:310-i*15,y}])
    await touch('touchEnd',[])
  }
  await page.tap('#record')
  await page.waitForSelector('#listen')
  assert.equal(await page.evaluate(()=>navigator.audioSession.type),'play-and-record')
  const fits=()=>page.evaluate(()=>document.querySelector('header').scrollWidth<=innerWidth)
  assert.ok(await fits(),'Recording controls overflow')
  await page.tap('#listen')
  await page.tap('#monitoring .primary')
  await page.waitForFunction(()=>document.querySelector('#record span').textContent==='00:02')
  await page.tap('#record')
  await page.locator('.clip').waitFor()
  assert.equal(await page.evaluate(()=>navigator.audioSession.type),'playback')
  await page.locator('#zoom').evaluate(el=>{el.value=6;el.dispatchEvent(new Event('input'))})
  assert.ok(await page.locator('.clip canvas').evaluate(el=>el.width<=4096))
  await swipe('#ticks')
  await page.waitForFunction(()=>document.querySelector('#scroll').scrollLeft>20)
  assert.equal(await page.isVisible('#selection'),false)
  await page.tap('#fit')
  await swipe('.clip canvas')
  await page.waitForSelector('#selection')
  await page.waitForTimeout(400)
  await page.tap('#copy')
  await page.locator('.track').nth(1).waitFor()
  const timings=await page.evaluate(async()=>{
    const zoom=document.querySelector('#zoom'),times=[]
    for(let i=0;i<12;i++) {
      await new Promise(resolve=>requestAnimationFrame(resolve))
      const start=performance.now()
      zoom.value=i%2?6:0
      zoom.dispatchEvent(new Event('input'))
      times.push(performance.now()-start)
    }
    return times.sort((a,b)=>a-b)
  })
  const editor=await canvasBytes()
  assert.ok(editor<=2*4096*220*4,'Zoomed waveforms exceed mobile pixel budget')
  console.log('Emulated mobile · estimated RGBA bytes and median synchronous zoom time',
    {home,editor,ms:timings[6]})
  for(let i=0;i<9;i++) await page.tap('#copy')
  assert.equal(await page.locator('.clip canvas').count(),11)
  assert.ok(await canvasBytes()<=32*1024**2,'Shared sources exceeded aggregate mobile canvas budget')
  assert.deepEqual(errors,[])
  console.log('Touch recording, ruler scrolling and selection passed')
} finally {await browser.close();server.close()}
