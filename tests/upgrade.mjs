import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {types} from '../assets.mjs'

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
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  const url='http://127.0.0.1:'+server.address().port
  const context=await browser.newContext()
  const page=await context.newPage()
  await page.goto(url)
  await page.waitForFunction(()=>navigator.serviceWorker.controller)
  await page.locator('#menus').getByText('Generate').click()
  await page.getByText('Tone · 440 Hz',{exact:true}).click()
  await page.click('#apply')
  await page.locator('.clip').waitFor()
  await page.fill('#name','Unsaved take')
  release=2
  await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()})
  await page.waitForSelector('#upgrade',{timeout:8000})
  const version=tab=>tab.evaluate(async()=>(await (await fetch('./worker.js')).text()).slice(-1))
  assert.equal(await version(page),'1')
  assert.equal(await page.inputValue('#name'),'Unsaved take')
  await page.click('#upgrade button')
  await page.close()
  const next=await context.newPage()
  await next.goto(url+'/style.css')
  await next.waitForFunction(async()=>!(await caches.keys()).includes('hemitone-shell-1'))
  await context.setOffline(true)
  await next.goto(url)
  assert.equal(await version(next),'2')
  assert.equal(await next.isVisible('#upgrade'),false)
  console.log('Open editor retained old worker. Offline reopen used new worker.')
} finally {await browser.close();server.close()}
