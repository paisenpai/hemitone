import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {chromium,firefox} from 'playwright-core'

process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
const errors=[]
let target

async function freshEditor(engine=browser) {
  const page=await engine.newPage({viewport:{width:1366,height:840}})
  page.setDefaultTimeout(10000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('dialog',dialog=>{
    errors.push(dialog.message())
    return dialog.dismiss()
  })
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.locator('#menus button').first().waitFor()
  return page
}
async function command(page,menu,action) {
  await page.locator('#menus').getByText(menu,{exact:true}).click()
  await page.locator('#fx').getByRole('menuitem',{name:action}).click()
}
async function mix(page) {
  await page.click('#export')
  await page.selectOption('#source','mix')
  await page.selectOption('#format','wav')
  const download=page.waitForEvent('download')
  await page.click('#save')
  return readFileSync(await (await download).path())
}
async function openProject(page,file) {
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),command(page,'File','Open Project')])
  assert.equal(await chooser.element().getAttribute('id'),'projectFile')
  await chooser.setFiles(file)
}

try {
  const original=await freshEditor()
  await command(original,'Generate','Tone · 440 Hz')
  await original.click('#apply')
  await original.locator('.clip').waitFor()
  const audio=await mix(original)
  await original.setInputFiles('#files',{name:'Take 01.wav',mimeType:'audio/wav',buffer:audio})
  await original.locator('.track').nth(1).waitFor()
  await original.waitForSelector('#projects:enabled')
  await original.locator('.clip canvas').last().click()
  await original.click('#split')
  await original.locator('.clip').nth(2).waitFor()
  await command(original,'View','Mixer')
  await original.locator('.strip').last().getByLabel('Pan').press('Home')
  await original.click('#closeMixer')
  await original.press('#master','ArrowLeft')
  await original.fill('#bpm','85')
  await original.check('#snap')
  const title='Portable café'
  await original.fill('#name',title)
  const expected=await mix(original)
  assert.ok(!audio.equals(expected),'Second track changes the mix')
  const [project]=await Promise.all([original.waitForEvent('download'),command(original,'File','Export Project')])
  const name=project.suggestedFilename()
  assert.match(name,/\.hemitone$/i)
  const file={name,mimeType:'application/octet-stream',buffer:readFileSync(await project.path())}
  // Destroy the source profile, including its import library and recovery database.
  await original.context().close()

  if(process.argv.includes('--firefox')) target=await firefox.launch()
  const next=await freshEditor(target)
  console.log('Project transfer',browser.version(),'to',(target||browser).version())
  await openProject(next,file)
  await next.locator('.clip').nth(2).waitFor()
  assert.equal(await next.inputValue('#name'),title)
  assert.equal(await next.inputValue('#master'),'99')
  assert.equal(await next.inputValue('#bpm'),'85')
  assert.ok(await next.isChecked('#snap'))
  assert.equal(await next.locator('.track').count(),2)
  await command(next,'View','Mixer')
  assert.equal(await next.locator('.strip').last().getByLabel('Pan').inputValue(),'-100')
  await next.click('#closeMixer')
  assert.ok(expected.equals(await mix(next)),'Portable project retains the rendered samples')

  await next.keyboard.press('Control+s')
  await next.click('#store')
  await next.locator('#saveAs').waitFor({state:'hidden'})
  await next.fill('#name','Unsaved changes')
  await next.press('#master','Home')
  const changed=await mix(next)
  assert.ok(!changed.equals(expected))

  // The selected saved snapshot and the active mix can have different titles and audio.
  await next.click('#projects')
  await next.click('#editProject')
  const savedTitle='Renamed take'
  await next.fill('#projectTitle',savedTitle)
  await next.click('#organize button.primary')
  const [saved]=await Promise.all([next.waitForEvent('download'),next.click('#exportProject')])
  assert.equal(saved.suggestedFilename(),savedTitle+'.hemitone')
  const savedFile={...file,name:saved.suggestedFilename(),buffer:readFileSync(await saved.path())}
  await next.click('#leave')
  assert.equal(await next.inputValue('#name'),'Unsaved changes')
  assert.ok(changed.equals(await mix(next)),'Exporting a saved copy does not replace the active mix')

  // Stall only the first read of this project to cancel before validation finishes.
  await next.evaluate(()=>{
    const slice=File.prototype.slice
    File.prototype.slice=function(...args) {
      const blob=slice.apply(this,args)
      if(this.name.endsWith('.hemitone')) {
        delete File.prototype.slice
        blob.arrayBuffer=async()=>{
          await new Promise(resolve=>{window.releaseRead=resolve})
          return Blob.prototype.arrayBuffer.call(blob)
        }
      }
      return blob
    }
  })
  await openProject(next,file)
  await next.waitForFunction(()=>!!window.releaseRead)
  await next.click('#projectTask button')
  await next.evaluate(()=>window.releaseRead())
  await next.locator('#projectTask').waitFor({state:'hidden'})
  assert.ok(await next.isHidden('#removeCopy'))
  assert.equal(await next.inputValue('#name'),'Unsaved changes')
  await openProject(next,{...file,buffer:file.buffer.subarray(0,-1)})
  await next.getByRole('dialog',{name:'Cannot open project'}).waitFor()
  await next.keyboard.press('Escape')
  assert.equal(await next.inputValue('#name'),'Unsaved changes')
  assert.ok(changed.equals(await mix(next)),'Invalid projects leave the current mix intact')
  await openProject(next,file)
  await next.getByRole('dialog',{name:'Leave without saving?'}).waitFor()
  await next.click('#removeCopy [value=cancel]')
  assert.equal(await next.inputValue('#name'),'Unsaved changes')
  assert.ok(changed.equals(await mix(next)),'Cancel leaves the current mix intact')

  // Drop the renamed saved copy and explicitly approve replacement.
  await next.evaluate(()=>document.body.appendChild(Object.assign(document.createElement('input'),{type:'file',id:'dropSource',hidden:true})))
  await next.setInputFiles('#dropSource',savedFile)
  await next.locator('#dropSource').evaluate(input=>{
    const transfer=new DataTransfer()
    transfer.items.add(input.files[0])
    document.querySelector('main').dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}))
    input.remove()
  })
  await next.click('#confirmRemove')
  await next.waitForFunction(value=>document.querySelector('#name').value===value,savedTitle)
  assert.ok(expected.equals(await mix(next)))
  assert.deepEqual(errors,[])
  console.log('Portable projects retained audio and edits across profiles. Damage, cancel and drop checks passed.')
} finally {
  await target?.close()
  await browser.close()
  server.close()
}
