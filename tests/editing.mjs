import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'

function frequency(data,rate) {
  let cycles=0
  const start=Math.floor(rate*.06),end=data.length-start
  for(let i=start;i<end;i++) if(data[i-1]<0 && data[i]>=0) cycles++
  return cycles*rate/(end-start)
}

process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port)
  const report=await page.evaluate(async()=>{
    const {editBuffer}=await import('./editing.js')
    const rate=44100,edge=4410
    const measurements=[]
    for(const [mode,value] of [['tempo',150],['tempo',75],['pitch',12],['pitch',-12],['denoise',16]]) {
      const audio=new AudioBuffer({sampleRate:rate,length:rate+2*edge,numberOfChannels:2})
      const left=audio.getChannelData(0),right=audio.getChannelData(1)
      let seed=5
      for(let i=0;i<left.length;i++) {
        seed=(Math.imul(seed,1664525)+1013904223)>>>0
        const noise=mode==='denoise'?(seed/2**32-.5)*.15:0
        left[i]=Math.sin((i-edge)*440*2*Math.PI/rate)*.5+noise
        right[i]=-left[i]
      }
      const prior=left.slice()
      const result=await editBuffer(audio,edge,edge+rate,mode,value)
      const a=result.getChannelData(0),b=result.getChannelData(1)
      if(!a.every((v,i)=>v===-b[i])) throw Error('Stereo phase changed')
      for(let i=0;i<edge;i++) {
        if(a[i]!==prior[i] || a.at(-i-1)!==prior.at(-i-1)) throw Error('Samples outside selection changed')
      }
      const data=a.subarray(edge,a.length-edge)
      const residual=x=>x.reduce((sum,y,i)=>sum+(y-Math.sin(i*440*2*Math.PI/rate)*.5)**2,0)
      const ratio=mode==='denoise'?residual(data)/residual(prior.subarray(edge,edge+rate)):0
      measurements.push({mode,value,ratio,data:[...data]})
    }
    return measurements
  })
  for(const {mode,value,ratio,data} of report) {
    const hz=frequency(data,44100)
    assert.equal(data.length,mode==='tempo'?Math.round(44100*100/value):44100)
    if(mode==='denoise') assert.ok(ratio<.45,'Residual noise power ratio '+ratio)
    else assert.ok(Math.abs(hz-(mode==='pitch'?440*2**(value/12):440))<5,mode+' '+value+' produced '+hz+' Hz')
  }
  console.log('Web pitch, tempo, noise suppression, selection boundaries and stereo phase passed')
} finally {await browser.close();server.close()}

mkdirSync('tests/tmp',{recursive:true})
const dir=mkdtempSync(resolve('tests/tmp/edits-'))
const command=resolve('cli/hemitone.mjs')
const ff=(...args)=>execFileSync('ffmpeg',['-v','error',...args],{cwd:dir})
ff('-f','lavfi','-i','sine=frequency=440:duration=2','tone.wav')
for(const [name,settings,seconds,hz] of [
  ['tempo',['--tempo','150'],2/1.5,440],
  ['pitch',['--pitch=-12'],2,220],
  ['mix',['--tempo','75','--pitch','12','--denoise','12'],2/.75,880]
]) {
  const output=name+'.wav'
  const result=JSON.parse(execFileSync(process.execPath,[command,'convert','tone.wav','--to','wav','-o',output,...settings,'--json'],{cwd:dir}))
  const pcm=ff('-i',result.output,'-f','s16le','-')
  const samples=new Int16Array(pcm.buffer,pcm.byteOffset,pcm.length/2)
  assert.ok(Math.abs(seconds-samples.length/44100)<.1,'Unexpected duration for '+name)
  assert.ok(Math.abs(hz-frequency(samples,44100))<10,'Unexpected pitch for '+name)
}
for(const flag of ['--pitch=13','--tempo=0','--denoise=NaN']) {
  const result=spawnSync(process.execPath,[command,'convert','tone.wav','--to','flac',flag],{cwd:dir})
  assert.equal(result.status,2)
}
console.log('CLI independent and combined pitch/tempo, denoise and option checks passed')
