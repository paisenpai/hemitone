import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,unlinkSync,copyFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
const dir=mkdtempSync(join(tmpdir(),'hemitone-test-'))
const original=join(dir,'Original.wav'),backup=join(dir,'Renamed.wav')
try {
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=2',original])
  copyFileSync(original,backup)
  const page=await browser.newPage()
  page.setDefaultTimeout(7000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+server.address().port)
  const click=s=>page.click(s)
  const audio=async()=>{
    await click('#projects')
    await click('.categories button:last-child')
    await page.waitForSelector('#saved [aria-selected=true]')
    assert.equal(await page.locator('#saved [role=option]').count(),1)
  }
  const store=action=>page.evaluate(async action=>{
    const db=await new Promise(resolve=>{indexedDB.open('hemitone').onsuccess=e=>resolve(e.target.result)})
    const tx=db.transaction('files','readwrite')
    const cursor=tx.objectStore('files').openCursor()
    let size
    cursor.onsuccess=()=>{
      const c=cursor.result
      size=c.value.blob?.size
      if(action==='evict') c.update({...c.value,blob:null})
    }
    await new Promise(resolve=>tx.oncomplete=resolve)
    db.close()
    return size
  },action)
  await page.setInputFiles('#files',[original,original])
  await page.waitForSelector('#projects:enabled')
  await audio()
  assert.equal(await store(),readFileSync(original).length)
  unlinkSync(original)
  await page.reload()
  await audio()
  await click('#openItem')
  await page.waitForSelector('.clip')
  await store('evict')
  await audio()
  await click('#openItem')
  await page.locator('.track').nth(1).waitFor()
  await page.reload()
  await audio()
  assert.match(await page.textContent('#openItem'),/Locate/)
  async function locate(file) {
    const choose=page.waitForEvent('filechooser')
    await click('#openItem')
    await (await choose).setFiles(file)
  }
  const wrong=readFileSync(backup)
  wrong[100]^=1
  await locate({name:'Original.wav',mimeType:'audio/wav',buffer:wrong})
  await page.getByText(/Audio differs/).waitFor()
  await locate(backup)
  await page.waitForSelector('.clip')
  await audio()
  await click('#deleteItem')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#removeCopy',{state:'hidden'})
  await click('#deleteItem')
  await click('#confirmRemove')
  await page.waitForSelector('#noItems')
  await click('#leave')
  assert.equal(await page.locator('.clip').count(),1)
  await page.keyboard.press('Control+s')
  await page.fill('#title','Long project name with a very long recording title '.repeat(2).slice(0,80))
  await click('#store')
  await page.waitForSelector('#saveAs',{state:'hidden'})
  await page.setViewportSize({width:375,height:812})
  await click('#projects')
  await page.waitForSelector('#saved [role=option]')
  await click('#deleteItem')
  await page.screenshot({path:'tests/tmp/delete.png'})
  await click('#confirmRemove')
  await page.waitForSelector('#noItems')
  await click('#leave')
  assert.equal(await page.locator('.clip').count(),1)
  const retained=await page.evaluate(async()=>{
    const {rememberImports}=await import('./projects.js')
    for(const [i,mb] of [13,13,25].entries()){
      const file=new File([new Uint8Array(mb*1024**2)],'test'+i)
      await rememberImports([{file,track:{clips:[{sourceKey:String(i),peaks:new Float32Array(8192)}]}}])
    }
    const db=await new Promise(resolve=>{indexedDB.open('hemitone').onsuccess=e=>resolve(e.target.result)})
    const rows=await new Promise(resolve=>{db.transaction('files').objectStore('files').getAll().onsuccess=e=>resolve(e.target.result)})
    return rows.map(row=>row.blob?.size||0)
  })
  assert.deepEqual(retained,[0,13*1024**2,0])
  assert.ok(readFileSync(backup).length)
  assert.deepEqual(errors,[])
  console.log('Deduplication, deleted original, open buffer reuse, relinking and removal passed')
} finally {
  await browser.close()
  server.close()
  unlinkSync(backup)
}
