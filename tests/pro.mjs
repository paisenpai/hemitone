import assert from 'node:assert/strict'
import {spawnSync,execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {chromium} from 'playwright-core'
import {fft,loudness,spectrum} from '../web/pro-dsp.mjs'

const real=Float64Array.from([.3,.2,-.6,.7,1,.5,0,-.1])
const imag=new Float64Array(real.length)
const copy=real.slice()
fft(real,imag)
fft(real,imag,true)
assert.ok(real.every((x,i)=>Math.abs(copy[i]-x)<1e-9))
const level=loudness(48000,1)
level.add(new Float32Array(48000))
assert.throws(()=>level.finish(-16),/silent/)
const impulse=new Float32Array(48000)
impulse[10]=1
const capped=loudness(48000,1)
capped.add(impulse)
assert.equal(capped.finish(-9).gainDb,-1)
const long=spectrum(44100,1)
const tone=Float32Array.from({length:44100},(_,i)=>Math.sin(i*2*Math.PI*1000/44100)*.5)
for(let i=0;i<40;i++) long.add(tone)
const result=long.finish()
assert.ok(result.columns.length<=320)
assert.ok(Math.abs(result.peakHz-1000)<1)

mkdirSync('tests/tmp',{recursive:true})
const dir=mkdtempSync(resolve('tests/tmp/pro-'))
const input=join(dir,'voice.wav')
execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','aevalsrc=0.1*sin(2*PI*440*t)|-0.1*sin(2*PI*440*t):s=48000:d=2',input])
function cli(code,...args) {
  const {status,stderr,stdout}=spawnSync(process.execPath,['cli/hemitone.mjs',...args,'--json'],{encoding:'utf8'})
  assert.equal(status,code,stderr)
  if(code) return assert.equal(stdout,'')
  assert.equal(stderr,'')
  return JSON.parse(stdout)
}
for(const kind of ['spectrum','spectrogram']) {
  const output=join(dir,kind+'.svg')
  const result=cli(0,kind,input,'-o',output)
  assert.ok(Math.abs(result.peakHz-440)<1)
  assert.ok(Math.abs(result.peakDbfs+20)<1.5)
  assert.match(readFileSync(output,'utf8'),/^<svg .*<path .*<\/svg>$/)
  cli(1,kind,input,'-o',output)
}
const normalized=join(dir,'leveled.wav')
const report=cli(0,'normalize',input,'--lufs','-16','-o',normalized)
assert.equal(report.achievedLufs,-16)
assert.equal(report.limited,false)
const measurement=spawnSync('ffmpeg',['-hide_banner','-nostats','-i',normalized,'-af','ebur128','-f','null','-'],{encoding:'utf8'})
const lufs=measurement.stderr.match(/Integrated loudness:\s+I:\s*([-\d.]+)/)
assert.ok(lufs && Math.abs(Number(lufs[1])+16)<.25,'Independent loudness check failed')
cli(1,'normalize',input,'-o',normalized)
cli(2,'normalize',input,'--lufs=-80','-o',normalized)
cli(2,'spectrum','https://example.com/test.wav')
cli(2,'spectrogram',input)
console.log('FFT, gating, peak limit, stereo spectrum, SVG and independent LUFS checks passed')

process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  const page=await browser.newPage({viewport:{width:1120,height:750}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(6000)
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.setInputFiles('#files',input)
  await page.waitForSelector('.clip')
  const menu=name=>page.locator('#menus').getByText(name,{exact:true}).click()
  const item=name=>page.locator('#fx').getByText(name,{exact:true}).click()
  for(const kind of ['Plot Spectrum','Spectrogram']) {
    await menu('Analyze')
    await item(kind)
    await page.waitForSelector('#frequencyView svg')
    assert.match(await page.textContent('#frequencyView p'),/Peak (439|440)\.\d Hz/)
    await page.screenshot({path:join(dir,kind+'.png')})
    await page.locator('#frequencyView svg').hover()
    assert.doesNotMatch(await page.textContent('#frequencyView p'),/Peak/)
    await page.mouse.move(0,0)
    await page.keyboard.press('Escape')
    await page.waitForSelector('#frequencyView',{state:'detached'})
  }
  await menu('Effect')
  await item('Volume and Compression')
  await page.locator('#flyout').getByText('Loudness Normalization',{exact:true}).click()
  await page.fill('#amount','-16')
  await page.click('#apply')
  await page.waitForFunction(()=>document.querySelector('#hint').textContent.includes('LUFS'))
  assert.match(await page.textContent('#hint'),/16.0 LUFS/)
  await page.click('#undo')
  assert.deepEqual(errors,[])
  console.log('Browser spectrum, spectrogram and normalization passed')
} finally {await browser.close();server.close()}
