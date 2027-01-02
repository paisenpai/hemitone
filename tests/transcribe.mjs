import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {chromium} from 'playwright-core'
import {parseSpeech,captions} from '../cli/transcribe.mjs'
import {readFileSync} from 'node:fs'

const cues=parseSpeech({transcription:[
  {offsets:{from:123,to:1234},text:'   Hello\nworld <&> '},
  {offsets:{from:3600123,to:3600456},text:'Second'}
]})
assert.equal(cues[0].text,'Hello world <&>')
assert.match(captions(cues,'.srt'),/^1\n00:00:00,123 --> 00:00:01,234\nHello world &lt;&amp;&gt;\n\n2\n01:00:00,123/)
assert.match(captions(cues,'.vtt'),/^WEBVTT\n\n00:00:00.123 --> 00:00:01.234/)
assert.throws(()=>parseSpeech({transcription:[{offsets:{from:10,to:0},text:'bad'}]}))
for(const args of [['audio.wav'],['https://example.invalid','--model','test.bin'],['file','--model','//host/model'],['file','--model','test','-o','bad.txt']]) {
  const result=spawnSync(process.execPath,['cli/hemitone.mjs','transcribe',...args],{encoding:'utf8'})
  assert.equal(result.status,2,result.stderr)
  assert.match(result.stderr,/^hemitone: /)
}

process.env.PORT='0'
const {server}=await import('../serve.mjs')
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try {
  const page=await browser.newPage({serviceWorkers:'block'})
  const origin='http://127.0.0.1:'+server.address().port
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const r=route.request()
    if(r.method()==='GET'&&r.url().startsWith(origin+'/')) return route.continue()
    errors.push(r.url())
    return route.abort()
  })
  await page.goto(origin)
  page.setDefaultTimeout(8000)
  const input=process.env.HEMITONE_SPEECH_SAMPLE
  async function open() {
    await page.locator('#menus button').getByText('Analyze',{exact:true}).click()
    await page.locator('#fx button').getByText('Transcribe',{exact:true}).click()
    await page.waitForSelector('#transcript')
  }
  if(input) {
    await page.setInputFiles('#files',input)
    await page.waitForSelector('#empty',{state:'hidden'})
    await open()
  } else {
    await page.evaluate(async ()=>{
      const {openTranscript}=await import('./transcribe.js')
      openTranscript({tracks:[{clips:[]}],duration:1,name:'Test',seek(){}})
    })
  }
  const pick=page.locator('#transcript input[type=file]')
  const start=page.getByRole('button',{name:'Transcribe mix'})
  await pick.setInputFiles({name:'bad.bin',mimeType:'application/octet-stream',buffer:Buffer.from('bad')})
  await start.click()
  await page.getByText('Choose a Whisper GGML model.').waitFor()
  if(input) {
    await pick.setInputFiles(process.env.HEMITONE_SPEECH_MODEL)
    await start.click()
    await page.waitForFunction(()=>!document.querySelector('#transcript .primary').disabled,null,{timeout:120000})
    const cues=page.locator('#transcript .cues button')
    assert.ok(await cues.count(),await page.locator('#transcript [role=status]').textContent())
    const first=await cues.first().innerText()
    assert.ok(first.length>12)
    await page.getByRole('searchbox').fill('qzx-no-match')
    assert.equal(await cues.count(),0)
    await page.getByRole('searchbox').fill('')
    for(const kind of ['SRT','VTT']) {
      const downloaded=page.waitForEvent('download')
      await page.getByText('Save '+kind).click()
      const text=readFileSync(await (await downloaded).path(),'utf8')
      if(process.env.HEMITONE_SPEECH_DEBUG) console.log(text)
      assert.match(text,kind==='SRT'?/^1\n00:/ : /^WEBVTT\n\n00:/)
    }
    await cues.first().click()
    await page.waitForSelector('#transcript',{state:'detached'})
    await open()
    assert.equal(await cues.first().innerText(),first)
    await page.keyboard.press('Escape')
    await page.locator('.side .mix button').first().click()
    await open()
    assert.equal(await cues.count(),0)
  }
  assert.deepEqual(errors,[])
  console.log('Transcription tests passed'+(input?' including local Whisper inference':''))
} finally {
  await browser.close()
  server.close()
}
