import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  const context=await browser.newContext()
  const errors=[]
  async function open() {
    const page=await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
    await page.goto('http://127.0.0.1:'+server.address().port)
    return page
  }
  async function tone(page) {
    const count=await page.locator('.track').count()
    await page.locator('#menus').getByText('Generate').click()
    await page.getByText('Tone · 440 Hz',{exact:true}).click()
    await page.click('#apply')
    await page.locator('.track').nth(count).waitFor()
  }
  async function saved(page) {
    await page.waitForFunction(()=>document.querySelector('#autosave').textContent==='Autosaved')
  }
  async function audio(page) {
    await page.click('#export')
    const download=page.waitForEvent('download')
    await page.click('#save')
    return readFileSync(await (await download).path())
  }
  const a=await open()
  await tone(a)
  await a.fill('#name','Session A')
  await a.click('.clip canvas')
  await a.click('#split')
  await a.press('#master','ArrowLeft')
  await saved(a)
  const original=await audio(a)
  const b=await open()
  await tone(b)
  await b.fill('#name','Session B')
  await saved(b)
  assert.equal(await b.locator('#drafts option').count(),0)
  const crash=a.waitForEvent('crash')
  const session=await context.newCDPSession(a)
  session.send('Page.crash').catch(()=>{})
  await crash
  await a.close()
  const c=await open()
  await c.locator('#recover').waitFor()
  assert.equal(await c.locator('#drafts option').count(),1)
  await c.click('#recover')
  await c.locator('.clip').first().waitFor()
  assert.equal(await c.inputValue('#name'),'Session A')
  assert.equal(await c.inputValue('#master'),'99')
  assert.equal(await c.locator('.clip').count(),2)
  assert.ok(original.equals(await audio(c)))
  await c.evaluate(()=>{
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(...args) {
      if(this.name==='drafts') throw new DOMException('No space','QuotaExceededError')
      return put.apply(this,args)
    }
  })
  await tone(c)
  await c.fill('#name','Failed edit')
  await c.getByText('Autosave full').waitFor()
  await c.reload()
  await c.click('#recover')
  await c.locator('.clip').first().waitFor()
  assert.equal(await c.inputValue('#name'),'Session A')
  assert.ok(original.equals(await audio(c)))
  await c.keyboard.press('Control+s')
  await c.click('#store')
  await c.locator('#saveAs').waitFor({state:'hidden'})
  await c.waitForFunction(()=>document.querySelector('#autosave').textContent==='Local processing')
  await c.reload()
  await c.click('#projects')
  await c.locator('#saved strong',{hasText:'Session A'}).waitFor()
  await c.click('#leave')
  assert.ok(await c.isHidden('#recovery'))
  await b.close()
  await c.reload()
  await c.locator('#recover').waitFor()
  assert.match(await c.locator('#drafts option').textContent(),/Session B/)
  await c.click('#discard')
  await c.getByRole('dialog',{name:'Discard recovery copy?'}).waitFor()
  assert.match(await c.textContent('#removeName'),/Session B/)
  await c.keyboard.press('Escape')
  await c.waitForSelector('#removeCopy',{state:'hidden'})
  assert.ok(await c.isVisible('#recovery'))
  await c.click('#discard')
  await c.click('#confirmRemove')
  await c.locator('#recovery').waitFor({state:'hidden'})
  await c.reload()
  await tone(c)
  await saved(c)
  assert.equal(await c.locator('#drafts option').count(),0)
  assert.deepEqual(errors,[])
  console.log('Crash, audio recovery, isolation, quota rollback, manual save and discard passed')
} finally {
  await browser.close()
  server.close()
}
