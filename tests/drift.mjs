import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port)
  // Clock markers travel through the editor's normal MediaRecorder and
  // decoder. No physical microphone or speaker is connected.
  await page.evaluate(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const audio=new AudioContext({sampleRate:48000})
      await audio.resume()
      const output=audio.createMediaStreamDestination()
      const osc=audio.createOscillator(),gain=audio.createGain()
      osc.connect(gain).connect(output)
      gain.gain.value=0
      const start=audio.currentTime+1
      for(let i=0;i<=55;i+=5){
        gain.gain.setValueAtTime(.4,start+i)
        gain.gain.setValueAtTime(0,start+i+.1)
      }
      osc.start()
      osc.stop(start+56)
      return output.stream
    }
    const decode=OfflineAudioContext.prototype.decodeAudioData
    OfflineAudioContext.prototype.decodeAudioData=async function(bytes) {
      const buffer=await decode.call(this,bytes)
      const data=buffer.getChannelData(0),rate=buffer.sampleRate
      window.markers=[]
      for(let i=0;i<data.length;i++) {
        if(Math.abs(data[i])<.1) continue
        window.markers.push(i/rate)
        i+=rate
      }
      return buffer
    }
  })
  await page.click('#record')
  await page.waitForSelector('#listen')
  await page.waitForTimeout(58000)
  await page.click('#record')
  await page.waitForSelector('.clip')
  const markers=await page.evaluate(()=>window.markers)
  assert.equal(markers.length,12)
  const errors=markers.map((s,i)=>1000*(s-markers[0]-5*i))
  const max=Math.max(...errors.map(Math.abs))
  console.log('55 s synthetic interval, maximum marker error (ms)',max,'end error (ms)',errors.at(-1))
  assert.ok(max<20)
} finally {await browser.close();server.close()}
