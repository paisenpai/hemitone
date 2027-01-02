import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const driver=spawn('safaridriver',['-p','4444'],{stdio:'inherit'})
let session=''
async function request(path,body,method='POST') {
  const response=await fetch('http://127.0.0.1:4444'+session+path,{
    method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)
  })
  const {value}=await response.json()
  if(!response.ok) throw Error(value.message)
  return value
}
const script=code=>request('/execute/sync',{script:code,args:[]})
async function until(condition) {
  for(let i=0;i<80;i++){
    if(await script('return !!('+condition+')')) return
    await sleep(150)
  }
  throw Error(condition+' timed out. '+await script("return document.querySelector('#hint')?.textContent"))
}
async function click(selector) {
  const el=await request('/element',{using:'css selector',value:selector})
  await request('/element/'+Object.values(el)[0]+'/click',{})
}
try {
  for(let i=0;i<50;i++){
    try {await request('/status',undefined,'GET');break} catch {await sleep(200)}
  }
  const info=await request('/session',{capabilities:{alwaysMatch:{browserName:'Safari'}}})
  session='/session/'+info.sessionId
  console.log(info.capabilities.browserName,info.capabilities.browserVersion)
  await request('/url',{url:'http://127.0.0.1:'+server.address().port})
  await until("document.querySelector('#menus button')")
  await script("Array.from(document.querySelectorAll('#menus button')).find(b=>b.textContent==='Generate').click()")
  await script("Array.from(document.querySelectorAll('#fx button')).find(b=>b.textContent.includes('440 Hz')).click()")
  await click('#apply')
  await until("document.querySelector('.clip')")
  await click('#play')
  await until("Number(document.querySelector('#masterMeter').getAttribute('aria-valuenow'))>-60")
  const route=await script("return navigator.audioSession?.type ?? null")
  if(route!==null) assert.equal(route,'playback')
  console.log('Safari playback session',route)
  await click('#stop')
  const result=await request('/execute/async',{args:[],script:`
    const done=arguments[0]
    ;(async()=>{
      const {exportAudio}=await import('/export.js')
      const ctx=new OfflineAudioContext(1,44100,44100)
      const source=ctx.createBuffer(1,44100,44100)
      source.getChannelData(0).fill(.25)
      const track={gain:1,start:0,length:1,clips:[{start:0,length:1,offset:0,buffer:source}]}
      const lengths=[]
      for(const format of ['wav','mp3']){
        const blob=await exportAudio([track],0,null,{volume:1,mode:'mix',format,rate:44100,channels:1,bitrate:128},new AbortController().signal,()=>{})
        if(format==='wav') window.testWave=blob
        const decoded=await ctx.decodeAudioData(await blob.arrayBuffer())
        lengths.push(decoded.duration)
      }
      return lengths
    })().then(done,e=>done(String(e)))
  `})
  console.log(result)
  assert.ok(Array.isArray(result) && result.every(n=>Math.abs(n-1)<.1))
  // Use the editor's own output as a local input. Avoid native file pickers.
  await script("Array.from(document.querySelectorAll('#menus button')).find(b=>b.textContent==='File').click()")
  await script("Array.from(document.querySelectorAll('#fx button')).find(b=>b.textContent==='Quick Convert').click()")
  await until("document.querySelector('#converter').open")
  await script(`
    const queue=new DataTransfer()
    for(const name of ['first.wav','second.wav']) queue.items.add(new File([window.testWave],name,{type:'audio/wav'}))
    queue.items.add(new File(['invalid'],'broken.wav',{type:'audio/wav'}))
    delete window.testWave
    const picker=document.querySelector('#quickFiles')
    picker.files=queue.files
    picker.dispatchEvent(new Event('change',{bubbles:true}))
  `)
  await click('#quickRun')
  await until("document.querySelector('#quickRun').textContent==='Download ZIP'")
  assert.equal(await script("return document.querySelectorAll('#queue .fileSave:enabled').length"),2)
  assert.equal(await script("return document.querySelectorAll('#queue [data-state=failed]').length"),1)
  await click('#quickClear')
  await click('#quickClose')
  assert.equal(await script("return document.querySelectorAll('#queue li').length"),0)
  await click('#play')
  await until("Number(document.querySelector('#masterMeter').getAttribute('aria-valuenow'))>-60")
  await click('#stop')
  console.log('Safari partial batch, clear and resumed editor playback passed')
} finally {
  try {if(session) await request('',undefined,'DELETE')}
  finally {driver.kill();server.close()}
}
