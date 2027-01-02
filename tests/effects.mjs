import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdirSync,readFileSync} from 'node:fs'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
mkdirSync('tests/tmp',{recursive:true})
try {
  const page=await browser.newPage({viewport:{width:1366,height:800}})
  page.setDefaultTimeout(4000)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
  await page.goto('http://127.0.0.1:'+server.address().port)
  const menu=name=>page.locator('#menus').getByText(name,{exact:true}).click()
  const command=name=>page.locator('#fx').getByText(name,{exact:true}).click()
  async function submenu(top,group,action) {
    await menu(top)
    await command(group)
    await page.locator('#flyout').getByText(action,{exact:true}).click()
  }
  const close=()=>page.keyboard.press('Escape')
  async function samples() {
    await page.click('#export')
    const result=page.waitForEvent('download')
    await page.click('#save')
    const bytes=readFileSync(await (await result).path())
    return new Int16Array(bytes.buffer,bytes.byteOffset+44,(bytes.length-44)/2)
  }
  await menu('Generate')
  await command('Tone · 440 Hz')
  await page.fill('#amount','0.5')
  await page.click('#apply')
  await page.locator('.clip').waitFor()
  const original=await samples()
  const labels=await page.evaluate(()=>{
    const labels=[]
    const scan=id=>Array.from(document.querySelectorAll(id+' button'),el=>{
      labels.push(el.firstChild.textContent.trim())
      return el
    })
    for(const top of scan('#menus')) {
      top.click()
      for(const group of scan('#fx')) if(group.hasAttribute('aria-haspopup')&&!group.disabled) {
        group.click()
        scan('#flyout')
      }
      top.click()
    }
    return labels
  })
  assert.ok(labels.includes('White Noise') && labels.includes('Change Tempo'))
  for(const label of labels) assert.doesNotMatch(label,/(?:…|\.\.\.)$/)
  assert.equal(original.length,44100)
  await submenu('Tracks','Pan','Left')
  const panned=await samples()
  assert.ok(panned.every((v,i)=>i%2===0 || v===0))
  assert.ok(panned.some(v=>v!==0))
  await page.click('#undo')
  await submenu('Tracks','Mix','Mix to New Stereo Track')
  await page.locator('.track').nth(1).waitFor()
  assert.deepEqual(await samples(),original)
  await page.click('#undo')
  await submenu('View','Track Size','Large')
  assert.equal((await page.locator('.track').boundingBox()).height,220)
  await submenu('View','Track Size','Normal')
  await submenu('Transport','Cursor to','Track End')
  await menu('Select')
  await command('Store Cursor Position')
  await page.click('#start')
  await menu('Select')
  await command('Recall Cursor Position')
  assert.equal(await page.textContent('#time'),'00:00:00.500')
  await page.keyboard.press('Control+a')
  assert.equal(await page.inputValue('#fromTime'),'00:00:00.000')
  assert.equal(await page.inputValue('#toTime'),'00:00:00.500')
  await menu('Select')
  await command('None')
  for(const name of ['Chirp · 100 Hz to 8 kHz','White Noise','Silence']) {
    await menu('Generate')
    await command(name)
    await page.fill('#amount','0.5')
    await page.click('#apply')
    await page.locator('.track').nth(1).waitFor()
    await submenu('Tracks','Align Tracks','Align End to End')
    const sequence=await samples()
    assert.equal(sequence.length,original.length*2)
    assert.deepEqual(sequence.slice(0,original.length),original)
    assert.equal(sequence.slice(original.length).some(v=>v!==0),name!=='Silence')
    await page.click('#undo')
    await page.click('#undo')
  }
  await menu('Effect')
  const groups=await page.locator('#fx [aria-haspopup]').allTextContents()
  await close()
  let count=0
  for(const group of groups) {
    await menu('Effect')
    await command(group)
    const names=await page.locator('#flyout button').allTextContents()
    if(group==='EQ and Filters') await page.screenshot({path:'tests/tmp/menus.png'})
    await close()
    await close()
    for(const label of names) {
      await menu('Effect')
      await command(group)
      await page.locator('#flyout').getByText(label,{exact:true}).click()
      const name=label
      assert.doesNotMatch(label,/(?:…|\.\.\.)$/)
      if(await page.isVisible('#parameter')) {
        if(name==='Hard Limiter') await page.fill('#amount','-20')
        if(name==='Amplify') await page.fill('#amount','-6')
        if(name==='Noise Gate') await page.fill('#amount','-6')
        await page.click('#apply')
      }
      await page.getByText(name+' applied',{exact:false}).waitFor()
      const result=await samples()
      if(name==='Change Speed and Pitch' || name==='Change Tempo') assert.equal(result.length,Math.round(22050/1.1)*2)
      else assert.equal(result.length,original.length)
      if(name!=='Remove DC Offset') assert.ok(result.some((v,i)=>v!==original[i]),name)
      if(name==='Invert') assert.ok(result.every((v,i)=>Math.abs(v+original[i])<=1))
      if(name==='Silence') assert.ok(result.every(v=>v===0))
      await page.click('#undo')
      assert.ok((await samples()).every((v,i)=>v===original[i]),name+' undo')
      if(name==='Amplify') {
        await page.keyboard.press('Control+r')
        const repeated=await samples()
        assert.ok(repeated.every((v,i)=>v===result[i]))
        await page.click('#undo')
      }
      count++
      console.log(name)
    }
  }
  assert.equal(count,25)
  await menu('Analyze')
  await command('Audio Statistics')
  await page.getByText(/Peak  -13.98/).waitFor()
  await close()
  await page.setViewportSize({width:375,height:740})
  await menu('Effect')
  await command('Noise Removal and Repair')
  await page.screenshot({path:'tests/tmp/menu-mobile.png'})
  await page.getByRole('menuitem',{name:'Back to Effect'}).click()
  await command('Noise Removal and Repair')
  await page.locator('#flyout').getByText('Noise Gate').click()
  await page.click('#dismiss')
  assert.deepEqual(errors,[])
} finally {
  await browser.close()
  server.close()
}
