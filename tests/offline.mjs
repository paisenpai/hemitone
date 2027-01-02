import {chromium,firefox,webkit} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {types} from '../assets.mjs'
import {siteHeaders} from '../site-headers.mjs'
process.env.PORT='0'
process.env.SERVE_DIST='1'
const {server}=await import('../serve.mjs')
try {
  for(const engine of process.env.CROSS_BROWSER?[chromium,firefox,webkit]:[chromium]) {
    const browser=engine===chromium?await engine.launchPersistentContext('',{channel:process.env.BROWSER||'msedge'}):await engine.launch()
    try {
      const page=await browser.newPage()
      page.setDefaultTimeout(10000)
      const errors=[]
      page.on('console',m=>{if(m.type()==='error') console.log(m.text())})
      page.on('requestfailed',r=>console.log('Failed',r.url(),r.failure()?.errorText))
      page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
      const url='http://127.0.0.1:'+server.address().port
      await page.goto(url+'/style.css')
      await page.evaluate(async()=>{
        await caches.open('hemitone-shell-old')
        await caches.open('other-cache')
      })
      const response=await page.goto(url)
      const rules=readFileSync(new URL('../dist/_headers',import.meta.url),'utf8').split('\n')
      assert.equal(rules[0],'/*')
      for(const [header,value] of Object.entries(siteHeaders)) {
        assert.ok(rules.includes('  '+header+': '+value))
        assert.equal(await response.headerValue(header),value)
      }
      await page.waitForFunction(()=>navigator.serviceWorker.controller!==null)
      if(engine===chromium) {
        const session=await page.context().newCDPSession(page)
        const result=await session.send('Page.getInstallabilityErrors')
        assert.deepEqual(result.installabilityErrors,[])
      }
      const keys=await page.evaluate(()=>caches.keys())
      assert.ok(keys.includes('other-cache') && !keys.includes('hemitone-shell-old'))
      await page.context().setOffline(true)
      await page.reload()
      if(!await page.evaluate(()=>Boolean(window.OfflineAudioContext && window.AudioContext))) {
        assert.equal(engine,webkit)
        await page.locator('#add').waitFor()
        console.log(engine.name(),page.context().browser().version(),'offline shell passed. Web Audio unavailable on this build, audio checks skipped.')
        continue
      }
      await page.locator('#menus').getByText('Generate').click()
      await page.getByText('Tone · 440 Hz',{exact:true}).click()
      await page.click('#apply')
      await page.locator('.clip').waitFor().catch(async e=>{console.error(await page.textContent('#hint'));throw e})
      const project=page.waitForEvent('download')
      await page.locator('#menus').getByText('File',{exact:true}).click()
      await page.locator('#fx').getByText('Export Project',{exact:true}).click()
      const projectFile=await project
      assert.match(projectFile.suggestedFilename(),/\.hemitone$/)
      await page.setInputFiles('#projectFile',await projectFile.path())
      await page.click('#confirmRemove')
      await page.waitForSelector('#projects:enabled')
      assert.equal(await page.textContent('#hint'),'Project opened')
      await page.locator('#menus').getByText('Analyze').click()
      await page.locator('#fx').getByText('Plot Spectrum').click()
      await page.waitForSelector('#frequencyView svg')
      await page.keyboard.press('Escape')
      await page.click('#play')
      await page.waitForFunction(()=>+document.querySelector('#masterMeter').getAttribute('aria-valuenow')>-60)
      await page.click('#stop')
      await page.click('#export')
      await page.selectOption('#format','mp3')
      const ready=page.waitForEvent('download')
      await page.click('#save')
      const file=await ready
      assert.ok(readFileSync(await file.path()).length>10000)
      // Editor imports and downloads must never join the offline shell.
      const shell=await page.evaluate(async()=>{
        const key=(await caches.keys()).find(k=>k.startsWith('hemitone-shell-'))
        return (await (await caches.open(key)).keys()).map(r=>r.url)
      })
      const expected=['',...Object.keys(types).filter(name=>name!=='sw.js')]
      assert.deepEqual(shell.sort(),expected.map(path=>url+'/'+path).sort())
      assert.deepEqual(errors,[])
      console.log(engine.name(),page.context().browser().version(),'offline reload, project round trip, generation, metering and MP3 passed')
    } catch(e) {
      console.error(engine.name(),e)
      process.exitCode=1
    } finally {await browser.close()}
  }
} finally {server.close()}
