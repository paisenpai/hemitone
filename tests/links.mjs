import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {startCompanion} from '../cli/companion.mjs'

mkdirSync('tests/tmp',{recursive:true})
const dirs=[],calls=[],errors=[]
let canceled=false
const local=await startCompanion(0,{
  async inspectMedia(url,{playlist}) {
    calls.push(url)
    const items=[{index:1,title:'First <span> & audio',artist:'Test',duration:1}]
    if(playlist) items.push({index:2,title:'Second '.repeat(32),duration:9})
    return {title:'Studio',items}
  },
  async fetchMedia(url,{directory,signal,index,quality,artwork,onProgress}) {
    calls.push({index,quality})
    dirs.push(directory)
    onProgress(50)
    if(url.endsWith('wait')) {
      try {await sleep(20000,null,{signal})} finally {canceled=signal.aborted}
    }
    if(index===2) throw Error('Unavailable item')
    const path=join(directory,'test.wav')
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=1',path])
    const cover=join(directory,'cover.jpg')
    if(artwork && !url.endsWith('noart')) writeFileSync(cover,Buffer.from([255,216,255,217]))
    return {path,...(artwork && !url.endsWith('noart')?{cover}:{})}
  }
})
const {origin,hash}=new URL(local.url)
const headers={Origin:origin,'Content-Type':'application/json',Authorization:'Bearer '+hash.slice(9)}
const post=(extra,body={})=>fetch(origin+'/api/download',{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)})
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  assert.equal((await post({Origin:'https://example.invalid'})).status,403)
  assert.equal((await post({Authorization:'Bearer invalid'})).status,403)
  assert.equal((await post({},{index:999})).status,400)
  assert.equal((await fetch(origin+'/cli/companion.mjs')).status,404)
  assert.equal((await fetch(origin+'/sw.js')).status,404)
  const page=await browser.newPage({viewport:{width:390,height:844}})
  page.setDefaultTimeout(7000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('dialog',d=>{errors.push(d.message());d.dismiss()})
  page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(origin+'/')) errors.push('external request')})
  const click=id=>page.click('#'+id)
  const preview=async path=>{
    await page.fill('#linkUrl','https://example.org/'+path)
    await click('linkInspect')
    await page.locator('#linkRun').waitFor()
  }
  await page.goto(origin)
  await click('linkHome')
  await page.waitForSelector('#linkSetup')
  await page.keyboard.press('Escape')
  assert.equal(calls.length,0)
  await page.goto(local.url)
  await page.reload()
  await click('linkHome')
  // A navigation changing only the fragment needs a reload to initialize the session.
  await page.waitForSelector('#linkForm')
  assert.equal(page.url(),origin+'/')
  await page.fill('#linkUrl','file:///invalid')
  await click('linkInspect')
  await page.waitForSelector('#linkUrl[aria-invalid=true]')
  assert.equal(calls.length,0)
  await page.check('#linkPlaylist')
  await preview('mixed')
  assert.equal(await page.locator('#linkItems li').count(),2)
  assert.equal(await page.locator('#linkItems b span').count(),0)
  assert.ok(await page.locator('#linkDialog').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await page.selectOption('#linkTarget','quick')
  await page.selectOption('#linkQuality','smallest')
  await page.check('#linkArt')
  await click('linkRun')
  await page.waitForSelector('#linkContinue')
  assert.match(await page.innerText('#linkItems'),/Unavailable item/)
  assert.deepEqual(calls.at(-1),{index:2,quality:'smallest'})
  await page.keyboard.press('Escape')
  await page.waitForSelector('#removeCopy[open]')
  await page.keyboard.press('Escape')
  await click('linkContinue')
  await page.waitForSelector('#queue li')
  assert.ok(await page.locator('#queue .editTags.marked').count())
  await click('quickRun')
  await page.waitForSelector('#queue .fileSave:enabled')
  await click('quickClear')
  await click('quickLink')
  await preview('noart')
  await page.check('#linkArt')
  await click('linkRun')
  await page.waitForFunction(()=>document.querySelector('#linkStatus').textContent.includes('No cover art'))
  await click('linkContinue')
  await page.waitForSelector('#queue li')
  await click('quickClear')
  await click('quickLink')
  await preview('wait')
  await click('linkRun')
  await page.waitForFunction(()=>document.querySelector('#linkItems').textContent.includes('45%'))
  await click('linkCancel')
  await page.waitForFunction(()=>document.querySelector('#linkStatus').textContent.includes('Canceled'))
  await click('linkClose')
  await click('quickClose')
  assert.ok(canceled)
  await page.setViewportSize({width:1366,height:820})
  await page.locator('#menus').getByText('File',{exact:true}).click()
  await page.locator('#fx').getByText('Import from Link',{exact:true}).click()
  await preview('editor')
  await click('linkRun')
  await page.waitForSelector('.clip')
  assert.equal(await page.locator('.clip').count(),1)
  assert.deepEqual(errors,[])
  for(const dir of dirs) assert.ok(!existsSync(dir))
  console.log('Loopback authorization, link preview, selection, partial success, cancellation, conversion, editor and cleanup passed')
} finally {
  await browser.close()
  local.close()
}
