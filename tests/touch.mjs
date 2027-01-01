import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
try {
  const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:3})
  page.setDefaultTimeout(7000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+server.address().port)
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
  const fits=()=>page.evaluate(()=>document.querySelector('header').scrollWidth<=innerWidth)
  assert.ok(await fits(),'Recording controls overflow')
  await page.tap('#listen')
  await page.tap('#monitoring .primary')
  await page.waitForFunction(()=>document.querySelector('#record span').textContent==='00:02')
  await page.tap('#record')
  await page.locator('.clip').waitFor()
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
  assert.deepEqual(errors,[])
  console.log('Touch recording, ruler scrolling and selection passed')
} finally {await browser.close();server.close()}
