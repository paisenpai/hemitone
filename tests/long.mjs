import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  mkdirSync('tests/tmp',{recursive:true})
  const src='tests/tmp/long.wav',out='tests/tmp/long-export.wav'
  execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','sine=frequency=440:sample_rate=44100:duration=601',src])
  const page=await browser.newPage()
  page.setDefaultTimeout(90000)
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.setInputFiles('#files',src)
  await page.locator('.clip').waitFor()
  await page.click('#copy')
  await page.locator('.clip canvas').last().click()
  await page.click('#split')
  assert.equal(await page.locator('.clip').count(),3)
  await page.click('#export')
  await page.selectOption('#channels','1')
  const download=page.waitForEvent('download')
  await page.click('#save')
  await (await download).saveAs(out)
  const pcm=execFileSync('ffmpeg',['-v','error','-i',out,'-f','s16le','-'],{maxBuffer:60000000})
  assert.equal(pcm.length,601*44100*2)
  for(let second=0;second<=600;second+=10) {
    const value=pcm.readInt16LE((second*44100+25)*2)
    assert.ok(Math.abs(value-8190)<10,'Unexpected level at '+second+'s: '+value)
  }
  await page.click('#export')
  await page.selectOption('#format','mp3')
  assert.match(await page.textContent('#note'),/60 min max/)
  const mp3=page.waitForEvent('download')
  await page.click('#save')
  const path='tests/tmp/long-export.mp3'
  await (await mp3).saveAs(path)
  const decoded=execFileSync('ffmpeg',['-v','error','-i',path,'-f','s16le','-'],{maxBuffer:60000000})
  // Allow one encoder delay and final padding for the entire file.
  assert.ok(decoded.length>=pcm.length && decoded.length-pcm.length<3*1152*2)
  for(let second=10;second<=600;second+=10) {
    for(let i=second*44100-200;i<second*44100+3000;i+=100) {
      let peak=0
      for(let j=i;j<i+100;j++) peak=Math.max(peak,Math.abs(decoded.readInt16LE(j*2)))
      assert.ok(peak>6000,'MP3 dropout near '+second+'s')
    }
  }
  await page.click('#export')
  await page.selectOption('#format','flac')
  const lossless=page.waitForEvent('download')
  await page.click('#save')
  const flac='tests/tmp/long-export.flac'
  await (await lossless).saveAs(flac)
  const raw=execFileSync('ffmpeg',['-v','error','-xerror','-i',flac,'-f','s16le','-'],{maxBuffer:60000000})
  assert.ok(raw.equals(pcm),'FLAC samples differ from WAV')
  console.log('601 s WAV, FLAC and MP3 with split and 60 export boundaries passed')
} finally {
  await browser.close()
  server.close()
}
