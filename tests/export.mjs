import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
const dir='tests/tmp/'
mkdirSync(dir,{recursive:true})
try {
  const page=await browser.newPage()
  page.setDefaultTimeout(12000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const url='http://127.0.0.1:'+server.address().port
  await page.goto(url)
  const click=sel=>page.click(sel)
  async function tone() {
    await page.locator('#menus').getByText('Generate').click()
    await page.getByText('Tone · 440 Hz',{exact:true}).click()
    await page.fill('#amount','11')
    await click('#apply')
    await page.locator('.clip').waitFor()
  }
  await tone()
  await page.keyboard.press('Control+s')
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add=function(){
      IDBObjectStore.prototype.add=original
      throw new DOMException('Out of space','QuotaExceededError')
    }
  })
  await click('#store')
  await page.getByText(/Browser storage full/).waitFor()
  await click('#cancelSave')
  assert.equal(await page.locator('.clip').count(),1)
  await click('#copy')
  let downloads=0
  page.on('download',()=>downloads++)
  await click('#export')
  await page.selectOption('#format','mp3')
  await page.evaluate(()=>{
    document.querySelector('#save').click()
    document.querySelector('#cancel').click()
  })
  await page.getByText('Export canceled').waitFor()
  assert.equal(downloads,0)
  async function save(format,mode) {
    await click('#export')
    await page.selectOption('#source',mode)
    await page.selectOption('#format',format)
    const file=page.waitForEvent('download')
    await click('#save')
    const path=dir+'tracks.'+(mode==='batch'?'zip':format)
    await (await file).saveAs(path)
    return path
  }
  const decode=file=>execFileSync('ffmpeg',['-v','error','-i',file,'-ac','1','-f','s16le','-'],{maxBuffer:4e6})
  const zip=await save('wav','batch')
  const names=execFileSync('tar',['-tf',zip],{encoding:'utf8'}).trim().split(/\r?\n/)
  assert.deepEqual(names,['01 Tone.wav','02 Tone copy.wav'])
  execFileSync('tar',['-xf',zip,'-C',dir])
  const a=decode(dir+names[0])
  assert.equal(a.length,11*44100*2)
  assert.ok(a.equals(decode(dir+names[1])))
  assert.ok(a.equals(decode(await save('aiff','track'))))
  assert.ok(Math.abs(a.readInt16LE(44100*20+20))>3000)
  assert.deepEqual(errors,[])
  console.log('Chunked PCM, batch, cancel and quota checks passed')
} finally {
  await browser.close()
  server.close()
}
