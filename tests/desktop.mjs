import {chromium} from 'playwright-core'
import {execFileSync,spawn} from 'node:child_process'
import {mkdtempSync,readFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'

mkdirSync('tests/tmp',{recursive:true})
const dir=mkdtempSync(resolve('tests/tmp/desktop-'))
execFileSync('tar.exe',['-xf',resolve('desktop/Hemitone-win-x64.zip'),'-C',dir])
const profile=resolve(dir,'profile')
const app=spawn(resolve(dir,'Hemitone.exe'),[],{cwd:dir,windowsHide:true,env:{...process.env,
  WEBVIEW2_USER_DATA_FOLDER:profile,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=0'}})
let browser
try {
  let port
  for(let n=0;n<100 && !port;n++){
    await wait(200)
    try {port=parseInt(readFileSync(resolve(profile,'EBWebView/DevToolsActivePort'),'utf8'))} catch {}
  }
  assert.ok(port,'WebView2 did not start')
  browser=await chromium.connectOverCDP('http://127.0.0.1:'+port)
  const context=browser.contexts()[0]
  const page=context.pages()[0] || await context.waitForEvent('page',{timeout:5000})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>console.log(e.message))
  page.on('console',m=>{if(m.type()==='error') console.log(m.text())})
  await page.waitForURL('https://hemitone.invalid/index.html')
  await context.setOffline(true)
  await page.reload()
  await page.locator('#menus').getByText('Generate').click()
  await page.getByText('Tone · 440 Hz',{exact:true}).click()
  await page.click('#apply')
  await page.locator('.clip').waitFor().catch(async e=>{console.log(await page.textContent('#hint'));throw e})
  await page.keyboard.press('Control+s')
  await page.fill('#title','Desktop test')
  await page.click('#store')
  await page.waitForSelector('#saveAs',{state:'hidden'})
  await page.reload()
  await page.click('#projects')
  await page.getByRole('option',{name:/Desktop test/}).waitFor()
  await page.click('#openItem')
  await page.waitForSelector('.clip')
  await page.click('#play')
  await page.waitForFunction(()=>+document.querySelector('#masterMeter').getAttribute('aria-valuenow')>-60)
  await page.click('#stop')
  const size=await page.evaluate(async()=>{
    const {exportAudio}=await import('./export.js')
    const blob=await exportAudio([],0,[0,1],{mode:'range',format:'mp3',rate:44100,channels:1,volume:1,bitrate:128},new AbortController().signal,()=>{})
    return blob.size
  })
  assert.ok(size>15000)
  console.log('Offline desktop generation, save, reopen, playback and MP3 encoding passed')
} finally {
  await browser?.close()
  app.kill()
}
