import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const real=process.argv.includes('--real-mic')
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:'msedge',args:real?[]:['--use-fake-device-for-media-stream'],ignoreDefaultArgs:real?['--mute-audio']:[]})
try {
  const page=await browser.newPage({permissions:['microphone']})
  page.setDefaultTimeout(6000)
  await page.goto('http://127.0.0.1:'+server.address().port)
  const result=await page.evaluate(async()=>{
    const $=id=>document.getElementById(id)
    let start,stop,peak=-60,track,level
    const proto=MediaRecorder.prototype
    const begin=proto.start,end=proto.stop
    proto.start=function(...args) {
      track=this.stream.getAudioTracks()[0]
      start=performance.now()
      setTimeout(()=>$('record').click(),10000)
      return begin.apply(this,args)
    }
    proto.stop=function(){stop=performance.now();return end.call(this)}
    await $('record').onclick()
    if(!track) throw Error($('hint').textContent)
    $('listenGain').value=2
    $('listenGain').dispatchEvent(new Event('input'))
    const poll=setInterval(()=>{
      peak=Math.max(peak,Number($('inputMeter').getAttribute('aria-valuenow')))
      if(!stop) level=$('listenLevel').value
    },100)
    while(!document.querySelector('.clip') && performance.now()-start<14000)
      await new Promise(resolve=>setTimeout(resolve,40))
    clearInterval(poll)
    const elapsed=stop-start
    const duration=$('duration').textContent.split(':').at(-1)*1000
    return {elapsed,duration,differenceMs:duration-elapsed,peak,level,muted:$('listenGain').value==='0',ended:track.readyState==='ended'}
  })
  console.log(real?'Physical input':'Simulated input',result)
  assert.ok(result.muted && result.ended && result.level==='2%')
  assert.ok(Math.abs(result.differenceMs)<250)
} finally {await browser.close();server.close()}
