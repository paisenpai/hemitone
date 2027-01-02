import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
mkdirSync('tests/tmp',{recursive:true})
const dir=mkdtempSync(resolve('tests/tmp/quick-long-'))
try {
  const page=await browser.newPage()
  page.setDefaultTimeout(300000)
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.click('#quick')
  await page.selectOption('#quickFormat','wav')
  await page.selectOption('#quickRate','32000')
  for(const length of [7201,7200]) {
    const path=dir+'/'+length+'.wav'
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:sample_rate=32000:duration='+length,path])
    await page.setInputFiles('#quickFiles',path)
    await page.click('#quickRun')
    if(length>7200) {
      await page.getByText('Over 120 minutes').waitFor()
      await page.click('#quickClear')
      continue
    }
    await page.waitForFunction(()=>parseFloat(document.querySelector('.fileSave').style.getPropertyValue('--fill'))>0)
    await page.getByText('Download WAV',{exact:true}).waitFor()
    const download=page.waitForEvent('download')
    await page.click('#quickRun')
    const output=await (await download).path()
    const duration=execFileSync('ffprobe',['-v','error','-show_entries','stream=duration','-of','csv=p=0',output])
    assert.equal(Number(duration),7200)
    for(const time of [0,10,7199]) {
      const pcm=execFileSync('ffmpeg',['-v','error','-ss',String(time),'-i',output,'-t','0.1','-f','s16le','-'])
      const original=execFileSync('ffmpeg',['-v','error','-ss',String(time),'-i',path,'-t','0.1','-f','s16le','-'])
      const delta=Math.max(...Array.from({length:3200},(_,i)=>Math.abs(pcm.readInt16LE(2*i)-original.readInt16LE(2*i))))
      console.log(time,pcm.readInt16LE(36),original.readInt16LE(36),delta)
      assert.ok(delta<=1)
    }
    await page.selectOption('#quickFormat','flac')
    await page.selectOption('#quickRate','48000')
    await page.click('#quickRun')
    await page.getByText('Download FLAC',{exact:true}).waitFor()
    const compressed=page.waitForEvent('download')
    await page.click('#quickRun')
    const flac=await (await compressed).path()
    execFileSync('ffmpeg',['-v','error','-xerror','-i',flac,'-f','null','-'])
    assert.equal(Number(execFileSync('ffprobe',['-v','error','-show_entries','stream=duration','-of','csv=p=0',flac])),7200)
    console.log('Two hours converted, start, chunk boundary and final second verified. Longer input rejected.')
  }
} finally {
  await browser.close()
  server.close()
  rmSync(dir,{recursive:true,force:true})
}
