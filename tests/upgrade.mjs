import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {types} from '../assets.mjs'
import {execFileSync} from 'node:child_process'

let release=1
const server=createServer(async(req,res)=>{
  const file=req.url==='/'?'index.html':req.url.slice(1)
  if(!Object.hasOwn(types,file)) return res.writeHead(404).end()
  let data=await readFile(new URL('../dist/'+file,import.meta.url))
  if(file==='sw.js') data=data.toString().replace(/hemitone-shell-[a-f0-9]{16}/,'hemitone-shell-'+release)
  if(file==='worker.js') data+='\n// release '+release
  res.writeHead(200,{'Content-Type':types[file],'Cache-Control':'no-store'}).end(data)
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const install=process.argv.includes('--install')
const context=await chromium.launchPersistentContext('',{viewport:null,channel:process.env.BROWSER||(install?'chrome':'msedge')})
const url='http://127.0.0.1:'+server.address().port
const manifestId=url+'/'
let cdp,installed=false
async function launch() {
  const ready=context.waitForEvent('page',{timeout:10000})
  await cdp.send('PWA.launch',{manifestId})
  const page=await ready
  await page.waitForSelector('#menus button',{timeout:10000})
  assert.ok(await page.evaluate(()=>matchMedia('(display-mode: standalone)').matches))
  return page
}
try {
  let page=await context.newPage()
  await page.goto(url)
  await page.waitForFunction(()=>navigator.serviceWorker.controller)
  if(install) {
    cdp=await context.browser().newBrowserCDPSession()
    await cdp.send('PWA.install',{manifestId,installUrlOrBundleUrl:manifestId})
    installed=true
    await page.close()
    await cdp.send('PWA.changeAppUserSettings',{manifestId,displayMode:'standalone'})
    page=await launch()
  }
  await page.locator('#menus').getByText('Generate').click()
  await page.getByText('Tone · 440 Hz',{exact:true}).click()
  await page.click('#apply')
  await page.locator('.clip').waitFor()
  await page.fill('#name','Unsaved take')
  release=2
  await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()})
  await page.waitForSelector('#upgrade',{timeout:8000})
  const version=tab=>tab.evaluate(async()=>(await (await fetch('./worker.js')).text()).slice(-1))
  const versions=tab=>tab.evaluate(async()=>Promise.all((await caches.keys()).map(async key=>{
    const response=await (await caches.open(key)).match('/worker.js')
    return [key,(await response?.text())?.slice(-1)]
  })))
  console.log('Staged',await versions(page))
  assert.equal(await version(page),'1')
  assert.equal(await page.inputValue('#name'),'Unsaved take')
  await page.click('#upgrade button')
  await page.close()
  // A page under the app scope can keep the old controller alive. Inspect
  // cache storage directly from the worker while there are no open clients.
  let active=false
  for(let i=0;i<100 && !active;i++){
    await new Promise(resolve=>setTimeout(resolve,100))
    for(const worker of context.serviceWorkers()){
      const keys=await worker.evaluate(()=>caches.keys()).catch(()=>[])
      if(keys.includes('hemitone-shell-2') && !keys.includes('hemitone-shell-1')) active=true
    }
  }
  assert.ok(active,'The staged worker never activated after closing all editors')
  await context.setOffline(true)
  const reopened=install?await launch():await context.newPage()
  if(!install) await reopened.goto(url)
  console.log('Reopened',await versions(reopened))
  assert.equal(await version(reopened),'2')
  assert.equal(await reopened.isVisible('#upgrade'),false)
  {
    // Pipe output has unknown RIFF and data lengths. Exercise it on every upgrade.
    const buffer=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=duration=1','-f','wav','-'])
    await reopened.click('#quick')
    const inputs=['first.wav','second.wav'].map(name=>({name,mimeType:'audio/wav',buffer}))
    // An incomplete final PCM frame is still corrupt with an unknown length.
    inputs.push({name:'partial.wav',mimeType:'audio/wav',buffer:buffer.subarray(0,-1)})
    await reopened.setInputFiles('#quickFiles',inputs)
    await reopened.click('#quickRun')
    await reopened.getByText('Download ZIP',{exact:true}).waitFor({timeout:10000})
    assert.equal(await reopened.locator('#queue [data-state=done]').count(),2)
    assert.equal(await reopened.locator('#queue [data-state=failed]').count(),1)
    const ready=reopened.waitForEvent('download')
    await reopened.click('#quickRun')
    const zip=await ready
    assert.equal(zip.suggestedFilename(),'Hemitone.zip')
    assert.deepEqual(execFileSync('tar',['-tf',await zip.path()],{encoding:'utf8'}).trim().split(/\r?\n/),['first.mp3','second.mp3'])
    for(const name of ['first.mp3','second.mp3']) {
      const input=execFileSync('tar',['-xOf',await zip.path(),name])
      const pcm=execFileSync('ffmpeg',['-v','error','-xerror','-i','pipe:0','-ac','1','-ar','44100','-f','s16le','-'],{input})
      assert.ok(Math.abs(pcm.length/2-44100)<3456,'Unexpected MP3 duration for '+name)
    }
    console.log(install?'Installed offline Quick Convert passed':'Offline Quick Convert passed')
  }
  console.log('Open editor retained old worker. Offline reopen used new worker.')
} finally {
  try {if(installed) await cdp.send('PWA.uninstall',{manifestId})}
  finally {await context.close();server.close()}
}
