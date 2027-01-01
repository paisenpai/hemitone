import {_electron as electron} from 'playwright-core'
import {resolve} from 'node:path'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
const app=await electron.launch({executablePath:resolve(process.argv[2]),
  args:['--user-data-dir='+mkdtempSync(resolve(tmpdir(),'hemitone-'))],timeout:30000})
try {
  const page=await app.firstWindow()
  page.setDefaultTimeout(10000)
  page.on('pageerror',e=>console.error(e.message))
  await page.locator('#menus').getByText('Generate').click()
  await page.getByText('Tone · 440 Hz',{exact:true}).click()
  await page.click('#apply')
  await page.waitForSelector('.clip').catch(async err=>{console.log(await page.textContent('#hint'));throw err})
  await page.keyboard.press(process.platform==='darwin'?'Meta+s':'Control+s')
  await page.fill('#title','Offline test')
  await page.click('#store')
  await page.waitForSelector('#saveAs',{state:'hidden'})
  await page.reload()
  await page.click('#projects')
  await page.getByRole('option',{name:/Offline test/}).waitFor()
  await page.click('#openItem')
  await page.waitForSelector('.clip')
  const size=await page.evaluate(async()=>{
    const {exportAudio}=await import('./export.js')
    return (await exportAudio([],0,[0,1],{mode:'range',format:'mp3',rate:44100,channels:1,volume:1,bitrate:128},new AbortController().signal,()=>{})).size
  })
  assert.ok(size>15000)
  console.log('Extracted application passed generation, storage and encoding')
} finally {await app.close()}
