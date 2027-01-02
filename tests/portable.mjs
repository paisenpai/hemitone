import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port)
  const result=await page.evaluate(async()=>{
    const {packProject,unpackProject}=await import('./portable.js')
    const {processBuffer,rate}=await import('./audio.js')
    const stereo=new AudioBuffer({length:rate*12,numberOfChannels:2,sampleRate:rate})
    const mono=new AudioBuffer({length:rate,numberOfChannels:1,sampleRate:rate})
    for(const buffer of [stereo,mono]) for(let c=0;c<buffer.numberOfChannels;c++) {
      const samples=buffer.getChannelData(c)
      for(let i=0;i<samples.length;i++) samples[i]=Math.sin(i*.1)*(c?-.8:.5)
    }
    const timing={bpm:98,beats:3,beatUnit:'8',division:'beat',snap:true}
    const clip={start:1,offset:3,length:2,buffer:stereo,sourceKey:'private',peaks:[9],fadeIn:2,outLevel:.75}
    const track={automation:[[0,1],[4,0]],name:'Voice',color:'#62c7ba',selected:1,mute:false,solo:true,gain:.6,pan:-.25,height:200,
      clips:[clip,{...clip,start:3,offset:5,fadeIn:0,fadeOut:1,name:'Another take'}]}
    const state={studio:{limiter:true,markers:[[1,'Intro']]},name:'',master:'84',cursor:2,range:[1.5,4],active:1,timing,tracks:[
      track,{...track,selected:0,clips:[{start:0,offset:0,length:1,buffer:mono}]}]}
    const file=await packProject(state)
    const restored=await unpackProject(file)
    const legacy=await unpackProject(await packProject({
      name:'Earlier save',master:'100',active:0,tracks:[state.tracks[1]]
    }))
    const [first,second]=restored.tracks[0].clips
    const peakReference=await processBuffer(stereo,'peaks')
    const bytes=await file.arrayBuffer()
    const size=new DataView(bytes).getUint32(12,true)
    const original=JSON.parse(new TextDecoder().decode(bytes.slice(48,48+size)))
    const payload=file.slice(48+size)
    const bad=[]
    async function reject(blob) {
      try {await unpackProject(blob);bad.push('accepted')}
      catch(error) {if(!/Invalid|Unsupported/.test(error.message)) bad.push(error.message)}
    }
    await reject(file.slice(0,-1))
    await reject(new Blob([file,new Uint8Array([1])]))
    for(const offset of [0,8,12,16,48,bytes.byteLength-1]) {
      const copy=bytes.slice(0)
      new Uint8Array(copy)[offset]^=1
      await reject(new Blob([copy]))
    }
    // A valid manifest digest does not imply that the timeline is safe.
    async function rewrite(mutator) {
      const copy=structuredClone(original)
      mutator(copy)
      const manifest=new TextEncoder().encode(JSON.stringify(copy))
      const header=bytes.slice(0,48)
      new DataView(header).setUint32(12,manifest.length,true)
      new Uint8Array(header,16).set(new Uint8Array(await crypto.subtle.digest('SHA-256',manifest)))
      return new Blob([header,manifest,payload])
    }
    for(const edit of [
      x=>x.sources[0].frames=2**31,
      x=>x.sources[0].channels=3,
      x=>x.state.tracks[0].clips[0].source=9,
      x=>x.state.tracks[0].clips[0].offset=11,
      x=>x.state.tracks[0].clips[1].start=1,
      x=>x.state.tracks[0].clips[0].fadeOut=1,
      x=>x.state.tracks[0].color='url(bad)',
      x=>x.state.tracks[0].gain=3,
      x=>x.state.tracks[0].selected=-1,
      x=>x.state.timing.division='0',
      x=>delete x.state.timing,
      x=>x.state.range=[3,2],
      x=>x.state.active=7,
      x=>x.state.tracks=[]
    ]) await reject(await rewrite(edit))
    const injected=await unpackProject(await rewrite(x=>{
      x.state.tracks[0].clips[0].sourceKey='untrusted'
      x.state.tracks[0].clips[0].peaks=[12]
      x.state.tracks[0].length=999
    }))
    for(const fn of [signal=>unpackProject(file,signal),signal=>packProject(state,signal)]) {
      const controller=new AbortController()
      const task=fn(controller.signal)
      controller.abort()
      try {await task;bad.push('ignored cancellation')}
      catch(error) {if(error.name!=='AbortError') bad.push(error.message)}
    }
    return {
      bad,stereoReused:first.buffer===second.buffer,
      audioBytes:payload.size,expectedBytes:(2*stereo.length+mono.length)*4,
      peaksEqual:first.peaks.every((v,i)=>v===peakReference[i]),
      sameSamples:[stereo,mono].every((buffer,i)=>{
        const decoded=restored.tracks[i].clips[0].buffer
        return Array.from({length:buffer.numberOfChannels},(_,c)=>{
          const original=buffer.getChannelData(c)
          return decoded.getChannelData(c).every((v,j)=>v===original[j])
        }).every(Boolean)
      }),
      privateData:JSON.stringify(original).includes('sourceKey'),
      forged:injected.tracks[0].length!==4 || 'sourceKey' in injected.tracks[0].clips[0] || injected.tracks[0].clips[0].peaks[0]===12,
      studio:restored.studio,automation:restored.tracks[0].automation,
      title:restored.name,range:restored.range,timing:restored.timing,
      legacy:[legacy.timing,legacy.range,legacy.cursor],
      mix:[restored.master,restored.active,restored.cursor,restored.tracks[0].gain,restored.tracks[0].pan,restored.tracks[0].solo],
      clip:[first.offset,first.fadeIn,first.outLevel,second.fadeOut,second.name]
    }
  })
  assert.deepEqual(result.bad,[])
  assert.ok(result.stereoReused && result.sameSamples && result.peaksEqual)
  assert.equal(result.audioBytes,result.expectedBytes)
  assert.equal(result.privateData,false)
  assert.equal(result.forged,false)
  assert.deepEqual(result.studio,{limiter:true,markers:[[1,'Intro']]})
  assert.deepEqual(result.automation,[[0,1],[4,0]])
  assert.equal(result.title,'')
  assert.deepEqual(result.range,[1.5,4])
  assert.deepEqual(result.timing,{bpm:98,beats:3,beatUnit:8,division:'beat',snap:true})
  assert.deepEqual(result.legacy,[{bpm:120,beats:4,beatUnit:4,division:'8',snap:false},null,0])
  assert.deepEqual(result.mix,['84',1,2,.6,-.25,true])
  assert.deepEqual(result.clip,[3,2,.75,1,'Another take'])
  console.log('Portable project audio, deduplication, timing, fades, integrity, bounds and cancellation passed')
} finally {await browser.close();server.close()}
