import {render} from './audio.js'

// This module also runs in a dedicated worker. Ending the worker releases the
// WASM heap, model, and decoded samples immediately, even during inference.
if(typeof document==='undefined') {
  let context,language
  self.onmessage=async ({data})=>{
    try {
      if(data.file) {
        const {configureWasm,initWhisper,loadWasmModule}=await import('./whisper-index.js')
        const wasm=new URL('./whisper-node.wasm',import.meta.url).href
        const model='/local-model.bin'
        configureWasm({jsPath:new URL('./whisper-node.js',import.meta.url).href,wasmPath:wasm,threads:false,worker:false})
        language=data.language
        // Preloading the worker's in-memory filesystem bypasses URL fetching and caching.
        const {FS}=await loadWasmModule()
        FS.writeFile(model,new Uint8Array(await data.file.arrayBuffer()),{canOwn:true})
        context=await initWhisper({filePath:model,useGpu:false,cacheModel:false})
        FS.unlink(model)
        self.postMessage({ready:true})
      } else {
        const {segments}=await context.transcribeData(data.samples,{language,maxThreads:1}).promise
        self.postMessage({segments})
      }
    } catch(e) {self.postMessage({error:e.message||'Transcription failed.'})}
  }
}

function stamp(ms,separator='.') {
  return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60]
    .map(n=>String(n).padStart(2,'0')).join(':')+separator+String(ms%1000).padStart(3,'0')
}

function download(cues,name,format) {
  const vtt=format==='vtt',separator=vtt?'.':','
  const text=(vtt?'WEBVTT\n\n':'')+cues.map(({start,end,text},i)=>
    (vtt?'':(i+1)+'\n')+stamp(start,separator)+' --> '+stamp(end,separator)+'\n'+
    text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'\n\n').join('')
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([text],{type:vtt?'text/vtt':'application/x-subrip'}))
  link.download=(name||'Transcript')+'.'+format
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

// Edits replace AudioBuffers. Keep only weak identities, never old audio.
const bufferIds=new WeakMap()
let serial=0,transcripts=new WeakMap()
function mixKey(tracks,duration,limiter) {
  return JSON.stringify([duration,limiter,tracks.map(t=>[
    t.mute,t.solo,t.gain,t.pan,t.automation,t.clips.map(c=>{
      if(!bufferIds.has(c.buffer)) bufferIds.set(c.buffer,++serial)
      return [bufferIds.get(c.buffer),c.start,c.offset,c.length,c.fadeIn,c.fadeOut]
    })
  ])])
}
export function openTranscript({tracks,duration,name,seek,limiter=false}) {
  const dialog=document.createElement('dialog')
  dialog.id='transcript'
  dialog.setAttribute('aria-labelledby','transcript-title')
  dialog.innerHTML='<h2 id="transcript-title">Transcribe</h2>'+
    '<label>Whisper model<input type="file" accept=".bin" aria-describedby="model-note"></label>'+
    '<p id="model-note">Choose a local GGML file up to 160 MiB, such as ggml-tiny.en.bin.</p>'+
    '<label>Language<input type="text" maxlength="4" value="en" placeholder="en or auto"></label>'+
    '<div class="buttons"><button class="primary">Transcribe mix</button><button class="close">Close</button></div>'+
    '<p role="status"></p><section hidden><input type="search" aria-label="Search transcript" placeholder="Search transcript">'+
    '<div class="cues"></div><div class="buttons"><button>Save SRT</button><button>Save VTT</button></div></section>'
  const [picker,lang,search]=dialog.querySelectorAll('input')
  const [start,close,srt,vtt]=dialog.querySelectorAll('button')
  const status=dialog.querySelector('[role=status]'),list=dialog.querySelector('.cues')
  const previous=transcripts.get(tracks[0])
  const key=mixKey(tracks,duration,limiter)
  let cues=previous?.key===key?previous.cues:[],worker
  function show() {
    dialog.querySelector('section').hidden=!cues.length
    const find=search.value.trim().toLowerCase()
    list.replaceChildren()
    for(const cue of cues) {
      if(!cue.text.toLowerCase().includes(find)) continue
      const button=document.createElement('button'),time=document.createElement('time')
      time.textContent=stamp(cue.start)
      button.append(time,cue.text)
      button.onclick=()=>{dialog.close();seek(cue.start/1000)}
      list.append(button)
    }
    status.textContent=find?list.childElementCount+' of '+cues.length+' captions':cues.length+' captions'
  }
  function stop() {
    worker?.terminate()
    worker=null
    start.disabled=picker.disabled=lang.disabled=false
    close.textContent='Close'
  }
  function failure(message) {
    stop()
    status.textContent=message
  }
  if(cues.length) show()
  search.oninput=show
  close.onclick=()=>dialog.close()
  dialog.onclose=()=>{stop();dialog.remove()}
  srt.onclick=()=>download(cues,name,'srt')
  vtt.onclick=()=>download(cues,name,'vtt')
  start.onclick=async ()=>{
    const file=picker.files[0],language=lang.value.trim().toLowerCase()
    if(!file||file.size>160*1024**2) return failure('Choose a Whisper model up to 160 MiB.')
    if(!/^(auto|[a-z]{2,3})$/.test(language)) return failure('Enter a language code or auto.')
    if(!tracks.length||!(duration>0)) return failure('Add audio first.')
    start.disabled=picker.disabled=lang.disabled=true
    dialog.querySelector('section').hidden=true
    close.textContent='Cancel'
    status.textContent='Loading model'
    try {
      if(await file.slice(0,4).text()!=='lmgg') return failure('Choose a Whisper GGML model.')
      if(!dialog.open) return
      worker=new Worker(import.meta.url,{type:'module'})
      const results=[]
      let from=0,to=0
      worker.onerror=()=>failure('Could not run Whisper. Try a smaller model.')
      worker.onmessage=async ({data})=>{
        try {
          if(data.error) return failure(data.error)
          for(const {t0,t1,text} of data.segments||[]) {
            const start=Math.round(from*1000+t0),end=Math.round(Math.min(to*1000,from*1000+t1))
            if(end>start&&text.trim()) results.push({start,end,text:text.replace(/\s+/gu,' ').trim()})
          }
          from=to
          if(duration-from<1/32000) {
            stop()
            cues=results
            transcripts=new WeakMap([[tracks[0],{key,cues}]])
            search.value=''
            show()
            if(!cues.length) status.textContent='No speech detected.'
            return
          }
          to=Math.min(duration,from+120)
          status.textContent='Transcribing '+stamp(Math.round(from*1000)).slice(0,8)+' – '+stamp(Math.round(to*1000)).slice(0,8)
          const buffer=await render(tracks,from,to,1,1,16000,limiter)
          const samples=buffer.getChannelData(0).slice()
          worker?.postMessage({samples},[samples.buffer])
        } catch(e) {failure(e.message)}
      }
      worker.postMessage({file,language})
    } catch(e) {failure(e.message)}
  }
  document.body.append(dialog)
  dialog.showModal()
}
