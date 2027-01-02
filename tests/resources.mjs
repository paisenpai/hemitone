import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {chromium} from 'playwright-core'

// Desktop Chromium with touch and a phone viewport. These samples do not
// include worker heaps, native codec/GPU memory or total process RSS.
process.env.PORT='0'
const {server}=await import('../serve.mjs')
mkdirSync('tests/tmp',{recursive:true})
const dir=mkdtempSync(resolve('tests/tmp/resources-'))
let browser
try {
  const files=[440,880].map(hz=>{
    const file=join(dir,hz+'.wav')
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency='+hz+':sample_rate=44100:duration=24',
      '-ac','2','-c:a','pcm_s16le',file])
    return file
  })
  browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3})
  page.setDefaultTimeout(15000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const session=await page.context().newCDPSession(page)
  await page.addInitScript(()=>{
    // Count URLs without retaining their blobs. No downloads are requested.
    const urls=new Set(),create=URL.createObjectURL,revoke=URL.revokeObjectURL
    URL.createObjectURL=blob=>{
      const url=create.call(URL,blob)
      urls.add(url)
      return url
    }
    URL.revokeObjectURL=url=>{urls.delete(url);revoke.call(URL,url)}
    const decode=BaseAudioContext.prototype.decodeAudioData
    window.usage={urls,active:0,concurrent:0,maxFrames:0}
    BaseAudioContext.prototype.decodeAudioData=async function(...args) {
      const stats=window.usage
      stats.concurrent=Math.max(stats.concurrent,++stats.active)
      try {
        const audio=await decode.apply(this,args)
        stats.maxFrames=Math.max(stats.maxFrames,audio.length)
        return audio
      } finally {stats.active--}
    }
  })
  await page.goto('http://127.0.0.1:'+server.address().port)
  const report=[]
  const mib=n=>+(n/1024**2).toFixed(2)
  async function sample(phase,run) {
    const samples=[]
    const measure=async()=>samples.push(await session.send('Runtime.getHeapUsage'))
    await measure()
    let done=false
    const polling=(async()=>{
      while(!done) {
        await sleep(40)
        if(!done) await measure()
      }
    })()
    try {await run()} finally {done=true;await polling}
    await measure()
    // Collect only between phases so freed objects are comparable across runs.
    await session.send('HeapProfiler.collectGarbage')
    const settled=await session.send('Runtime.getHeapUsage')
    assert.ok(Number.isFinite(settled.backingStorageSize),'This Chromium version lacks backing store metrics')
    const canvas=await page.evaluate(()=>[...document.querySelectorAll('.clip canvas')]
      .reduce((sum,c)=>sum+4*c.width*c.height,0))
    assert.ok(canvas<=32*1024**2,'Waveform canvases exceeded the mobile pixel budget')
    report.push({phase,samples:samples.length,
      sampledHeapMaxMiB:mib(Math.max(...samples.map(s=>s.usedSize))),
      heapAfterGCMiB:mib(settled.usedSize),
      sampledBackingMaxMiB:mib(Math.max(...samples.map(s=>s.backingStorageSize))),
      backingAfterGCMiB:mib(settled.backingStorageSize),estimatedWaveformMiB:mib(canvas)})
  }
  await sample('Home',()=>page.waitForSelector('#quick'))
  await sample('Import',async()=>{
    await page.setInputFiles('#files',files)
    await page.locator('.clip').nth(1).waitFor()
    await page.waitForSelector('#projects:enabled')
    await page.waitForFunction(()=>document.querySelector('#autosave').textContent==='Autosaved')
  })
  await sample('Zoom',()=>page.locator('#zoom').evaluate(async el=>{
    for(let i=0;i<12;i++) {
      el.value=i%2?6:0
      el.dispatchEvent(new Event('input'))
      await new Promise(requestAnimationFrame)
    }
  }))
  assert.ok(report.at(-1).estimatedWaveformMiB>report[1].estimatedWaveformMiB)
  await page.locator('#menus').getByText('File',{exact:true}).tap()
  await page.locator('#fx').getByText('Quick Convert',{exact:true}).tap()
  await page.selectOption('#quickFormat','wav')
  await page.selectOption('#quickRate','44100')
  for(let pass=1;pass<=2;pass++) {
    await page.evaluate(()=>{window.usage.maxFrames=0})
    await sample('Convert '+pass,async()=>{
      await page.setInputFiles('#quickFiles',files)
      await page.tap('#quickRun')
      await page.getByRole('button',{name:'Download ZIP',exact:true}).waitFor()
      assert.equal(await page.locator('#queue .fileSave:enabled').count(),2)
    })
    await sample('Clear '+pass,async()=>{
      await page.tap('#quickClear')
      await page.waitForFunction(()=>!document.querySelector('#queue').childElementCount &&
        !window.usage.urls.size && !window.usage.active)
    })
    assert.equal(await page.inputValue('#quickFiles'),'')
    assert.equal(await page.locator('.clip').count(),2)
    const {concurrent,maxFrames}=await page.evaluate(()=>window.usage)
    assert.equal(concurrent,1,'Audio decodes must run sequentially')
    assert.ok(maxFrames>0 && maxFrames<=12*44100,'WAV decoding exceeded a 10s block plus edge overlap')
    assert.equal(page.workers().length,0,'Encoding worker still active after Clear')
    // Allow small browser allocations, but a retained stereo block (10 s at
    // 44.1 kHz Float32) alone would add over 3 MiB to the editor baseline.
    assert.ok(report.at(-1).backingAfterGCMiB<=report[2].backingAfterGCMiB+2,
      'Post-clear V8 backing storage grew more than 2 MiB from the zoomed editor')
  }
  assert.deepEqual(errors,[])
  console.log('Emulated mobile',browser.version(),'· main page V8 samples and estimated RGBA waveform storage')
  console.table(report)
} finally {
  await browser?.close()
  server.close()
  rmSync(dir,{recursive:true,force:true})
}
