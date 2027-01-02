import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

const interval=5,span=60
function verify(label,markers,reference) {
  assert.equal(markers.length,span/interval+1,label+' marker count')
  // Remove fixed codec/startup latency, then test for drift and missing blocks.
  const errors=markers.map((s,i)=>1000*(s-markers[0]-interval*i))
  const max=Math.max(...errors.map(Math.abs))
  const shift=reference?Math.max(...markers.map((s,i)=>1000*Math.abs(s-reference[i]))):0
  console.log(label,{markers:markers.length,spanSeconds:span,maxErrorMs:max,endErrorMs:errors.at(-1),exportShiftMs:shift})
  assert.ok(max<20,label+' drift exceeds 20 ms')
  assert.ok(shift<1,label+' moved a recorded marker by 1 ms or more')
}

process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge',args:['--use-fake-device-for-media-stream']})
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+server.address().port)
  // Only the input is synthetic. No physical microphone or speaker is used.
  await page.evaluate(({span,interval})=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const audio=new AudioContext({sampleRate:48000})
      await audio.resume()
      const output=audio.createMediaStreamDestination()
      const osc=audio.createOscillator(),gain=audio.createGain()
      osc.connect(gain).connect(output)
      gain.gain.value=0
      const start=audio.currentTime+1
      for(let i=0;i<=span;i+=interval) {
        gain.gain.setValueAtTime(.4,start+i)
        gain.gain.setValueAtTime(0,start+i+.1)
      }
      window.sourceTrack=output.stream.getAudioTracks()[0]
      window.sourceClock=audio
      osc.onended=()=>{window.finished=true}
      osc.start()
      osc.stop(start+span+1)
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
  },{span,interval})
  await page.click('#record')
  await page.waitForSelector('#listen')
  await page.waitForFunction(()=>window.finished,null,{timeout:(span+30)*1000})
  await page.click('#record')
  await page.waitForSelector('.clip')
  const recorded=await page.evaluate(async()=>{
    const ended=window.sourceTrack.readyState==='ended'
    await window.sourceClock.close()
    return {ended,markers:window.markers}
  })
  assert.ok(recorded.ended,'Hemitone must release the capture stream after Stop')
  verify('Decoded take',recorded.markers)

  // Exercise the UI and independent decoding through six 10-second render boundaries.
  for(const [format,rate] of [['wav',44100],['flac',48000]]) {
    await page.click('#export')
    await page.selectOption('#format',format)
    await page.selectOption('#rate',String(rate))
    await page.selectOption('#channels','1')
    const ready=page.waitForEvent('download')
    await page.click('#save')
    const file=await (await ready).path()
    const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',file])).streams[0]
    assert.equal(meta.codec_name,format==='wav'?'pcm_s16le':'flac')
    assert.equal(Number(meta.sample_rate),rate)
    assert.equal(meta.channels,1)
    const pcm=execFileSync('ffmpeg',['-v','error','-xerror','-i',file,'-f','s16le','-'],{maxBuffer:12*1024**2})
    const markers=[]
    for(let i=0;i<pcm.length;i+=2) {
      if(Math.abs(pcm.readInt16LE(i))<3277) continue
      markers.push(i/(2*rate))
      i+=2*rate
    }
    verify(format+' '+rate+' Hz',markers,recorded.markers)
  }
  assert.deepEqual(errors,[])
} finally {await browser.close();server.close()}
