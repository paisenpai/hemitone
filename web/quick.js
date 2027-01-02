import {archive,encode} from './export.js'
import {encodeOpus,opusSupported} from './opus.js'

const $=id=>document.getElementById(id)
const presets={
  voice:['mp3',44100,128,1],
  music:['mp3',44100,320,0],
  archive:['flac',48000,192,0],
  video:['wav',48000,192,0]
}
const size=bytes=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MiB':Math.ceil(bytes/1024)+' KiB'

// Probe local container metadata without decoding the queue into memory.
export function mediaDuration(file,signal) {
  signal?.throwIfAborted()
  return new Promise(resolve=>{
    const audio=new Audio(),url=URL.createObjectURL(file)
    function finish() {
      clearTimeout(timeout)
      signal?.removeEventListener('abort',finish)
      audio.onloadedmetadata=audio.onerror=null
      const seconds=audio.duration
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
      resolve(Number.isFinite(seconds) && seconds>0?seconds:0)
    }
    const timeout=setTimeout(finish,3000)
    signal?.addEventListener('abort',finish,{once:true})
    audio.onloadedmetadata=audio.onerror=finish
    audio.preload='metadata'
    audio.src=url
  })
}
// FileReader can cancel disk I/O. Native audio decoding cannot be interrupted,
// so check before starting it and discard the decoded buffer after cancellation.
async function decode(blob,decoder,signal) {
  signal.throwIfAborted()
  const bytes=await new Promise((resolve,reject)=>{
    const reader=new FileReader()
    const abort=()=>reader.abort()
    reader.onload=()=>resolve(reader.result)
    reader.onerror=()=>reject(reader.error)
    reader.onabort=()=>reject(signal.reason)
    reader.onloadend=()=>signal.removeEventListener('abort',abort)
    signal.addEventListener('abort',abort,{once:true})
    reader.readAsArrayBuffer(blob)
  })
  signal.throwIfAborted()
  const buffer=await decoder.decodeAudioData(bytes)
  signal.throwIfAborted()
  return buffer
}
// Decode ordinary PCM WAVs in bounded blocks. One second of overlap on
// either side keeps resampling continuous across integer-second boundaries.
async function wavSource(file,decoder,rate,signal) {
  const header=await file.slice(0,65536).arrayBuffer()
  const view=new DataView(header)
  const tag=i=>String.fromCharCode(...new Uint8Array(header,i,4))
  if(header.byteLength<44 || tag(0)!=='RIFF'||tag(8)!=='WAVE') return
  let fmt
  for(let i=12;i+8<=header.byteLength;) {
    let n=view.getUint32(i+4,true)
    if(tag(i)==='fmt ' && n>=16 && i+8+n<=header.byteLength) fmt=i+8
    if(tag(i)==='data' && fmt) {
      // FFmpeg writing to a pipe cannot seek back to fill these two lengths.
      // A local file has a known end. Keep validating frame alignment below.
      if(n===0xffffffff && view.getUint32(4,true)===0xffffffff) n=file.size-i-8
      if(![1,3].includes(view.getUint16(fmt,true))) return
      const hz=view.getUint32(fmt+4,true),stride=view.getUint16(fmt+12,true)
      const numberOfChannels=view.getUint16(fmt+2,true)
      const bits=view.getUint16(fmt+14,true)
      if(!hz || !stride || !n || n%stride || i+8+n>file.size ||
        stride!==numberOfChannels*Math.ceil(bits/8) || hz*stride>4*1024**2) throw Error('Invalid or unsupported WAV')
      const length=Math.round(n/stride*rate/hz)
      const read=async(start,end)=>{
        const first=Math.max(0,start/rate-1)*hz
        const last=Math.min(n/stride,Math.ceil(end/rate+1)*hz)
        const prefix=header.slice(0,i+8),patch=new DataView(prefix)
        patch.setUint32(4,i+(last-first)*stride,true)
        patch.setUint32(i+4,(last-first)*stride,true)
        const chunk=new Blob([prefix,file.slice(i+8+first*stride,i+8+last*stride)])
        return {buffer:await decode(chunk,decoder,signal),offset:start-Math.round(first*rate/hz)}
      }
      return {length,numberOfChannels,read}
    }
    i+=8+n+n%2
  }
}

async function convertFile(file,settings,signal,progress,seconds) {
  if(!file.size) throw Error('Empty file')
  const {rate,format,bitrate}=settings
  const decoder=new OfflineAudioContext(2,1,rate)
  const wav=await wavSource(file,decoder,rate,signal)
  signal.throwIfAborted()
  if(!wav && file.size>=2**31) throw Error('Use the CLI for files of 2 GiB or more')
  if(!wav && (seconds??await mediaDuration(file,signal))>7201) throw Error('Over 120 minutes')
  signal.throwIfAborted()
  const source=wav || await decode(file,decoder,signal)
  signal.throwIfAborted()
  if(source.length>7200*rate) throw Error('Over 120 minutes')
  if(source.numberOfChannels>2) throw Error('Mono or stereo only')
  const channels=settings.channels||source.numberOfChannels
  const read=async(start,end)=>{
    const {buffer,offset}=wav?await wav.read(start,end):{buffer:source,offset:start}
    const mix=new AudioBuffer({length:end-start,sampleRate:rate,numberOfChannels:channels})
    for(let c=0;c<channels;c++) buffer.copyFromChannel(mix.getChannelData(c),Math.min(c,buffer.numberOfChannels-1),offset)
    if(channels===1 && buffer.numberOfChannels===2) {
      const left=mix.getChannelData(0),right=buffer.getChannelData(1)
      for(let i=0;i<left.length;i++) left[i]=(left[i]+(right[offset+i]??0))*.5
    }
    return mix
  }
  if(format==='opus') return encodeOpus({length:source.length,read},bitrate,channels,signal,progress)
  return encode({from:0,to:source.length/rate,read},{...settings,channels},signal,progress)
}

function filename(file,format,used) {
  let stem=file.name.replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,70) || 'Audio'
  if(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)) stem='_'+stem
  let name=stem+'.'+format
  for(let n=2;used.has(name.toLowerCase());n++) name=stem+' ('+n+').'+format
  used.add(name.toLowerCase())
  return name
}

function download({name,blob}) {
  const link=document.createElement('a')
  link.download=name
  link.href=URL.createObjectURL(blob)
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

export function quickConvert(canOpen) {
  const dialog=$('converter'),list=$('queue'),run=$('quickRun'),status=$('quickSummary')
  const announcement=$('quickStatus'),failure=$('quickFailure')
  const picker=$('quickFiles'),clear=$('quickClear'),preset=$('quickPreset')
  const estimate=$('quickEstimate'),durations=new WeakMap()
  const defaults={format:$('quickFormat'),rate:$('quickRate'),channels:$('quickChannels'),bitrate:$('quickBitrate')}
  const items=[]
  let controller,result,probe,nextId=0
  opusSupported().then(ok=>{
    if(ok) for(const controls of [defaults,...items.map(item=>item.controls)])
      controls.format.add(new Option('Opus','opus'))
  })

  function settings(controls) {
    const {format,rate,channels,bitrate}=controls
    return {format:format.value,rate:+rate.value,channels:+channels.value,bitrate:+bitrate.value}
  }
  function sync({format,rate,bitrate}) {
    const opus=format.value==='opus'
    if(opus) {
      rate.value='48000'
      if(+bitrate.value>256) bitrate.value='256'
    }
    rate.disabled=opus
    bitrate.querySelector('[value="320"]').disabled=opus
    bitrate.disabled=!['mp3','opus'].includes(format.value)
    if(bitrate===defaults.bitrate) $('quickQuality').hidden=bitrate.disabled
    else bitrate.hidden=bitrate.disabled
  }
  async function sizes() {
    probe?.abort()
    estimate.hidden=!items.length
    if(!items.length) {estimate.textContent='';return}
    const {signal}=probe=new AbortController()
    estimate.textContent='Reading durations…'
    let low=0,high=0,count=0
    for(const {file,controls} of items) {
      if(!durations.has(file)) {
        const value=await mediaDuration(file,signal)
        if(signal.aborted) return
        durations.set(file,value)
      }
      const seconds=durations.get(file)
      if(!seconds) continue
      const {format,rate,bitrate,channels}=settings(controls)
      const lossy=['mp3','opus'].includes(format)
      const bytes=seconds*(lossy?bitrate*125:rate*2*(format==='flac'?.6:1))
      low+=bytes*(lossy?1:channels||1)
      high+=bytes*(lossy?1:channels||2)
      count++
    }
    const suffix=count===items.length?'':' · '+count+' of '+items.length+' files'
    estimate.textContent=count?'Estimated output · '+size(low)+(low===high?'':' – '+size(high))+suffix:'Size unknown'
  }
  function fill(item,percent,label) {
    const {save}=item
    save.disabled=percent!==100
    save.style.setProperty('--fill',percent+'%')
    save.title=label
    save.setAttribute('aria-label',label)
  }
  function refresh() {
    result=null
    failure.textContent=''
    run.disabled=clear.hidden=!items.length
    run.textContent=items.length>1?'Convert '+items.length+' files':'Convert'
    status.textContent=items.length?items.length+' file'+(items.length===1?'':'s'):'No files selected'
    sizes()
  }
  function resetRow(item) {
    item.output=null
    fill(item,0,'Waiting to convert '+item.file.name)
    item.row.dataset.state='ready'
    item.detail.textContent=item.detail.title=size(item.file.size)
    sync(item.controls)
  }
  function addFile(file) {
    const row=document.createElement('li'),label=document.createElement('span')
    const info=document.createElement('div'),detail=document.createElement('small')
    const remove=document.createElement('button'),save=document.createElement('button')
    const controls={},item={file,row,detail,save,remove,controls}
    items.push(item)
    label.textContent=label.title=file.name
    detail.id='quickDetail'+nextId++
    info.append(label,detail)
    row.append(info)
    const fields=document.createElement('div')
    fields.className='fileOptions'
    for(const [key,original] of Object.entries(defaults)) {
      const el=original.cloneNode(true)
      el.removeAttribute('id')
      el.dataset.option=key
      el.value=original.value
      el.setAttribute('aria-label',original.parentElement.firstChild.textContent+' for '+file.name)
      controls[key]=el
      el.onchange=()=>{resetRow(item);refresh()}
      fields.append(el)
    }
    remove.textContent='×'
    remove.setAttribute('aria-label','Remove '+file.name)
    remove.setAttribute('aria-describedby',detail.id)
    controls.format.setAttribute('aria-describedby',detail.id)
    remove.onclick=()=>{
      const index=items.indexOf(item)
      items.splice(index,1)
      row.remove()
      refresh()
      const neighbor=items[index]||items[index-1]
      if(neighbor) neighbor.remove.focus()
      else $('quickPick').focus()
    }
    save.className='fileSave'
    const liquid=document.createElement('i')
    liquid.setAttribute('aria-hidden','true')
    save.append(liquid,$('quickPick').querySelector('svg').cloneNode(true))
    save.onclick=()=>download(item.output)
    row.append(fields,save,remove)
    list.append(row)
    resetRow(item)
  }
  function add(incoming) {
    if(controller) return
    if(incoming.length+items.length>100) {
      failure.textContent=''
      status.textContent='Choose up to 100 files per batch.'
      return
    }
    incoming.forEach(addFile)
    refresh()
  }
  function reset() {items.length=0;list.replaceChildren();refresh()}
  clear.onclick=()=>{reset();$('quickPick').focus()}
  dialog.onclose=reset
  let closing=false
  function close() {
    if(!controller) return dialog.close()
    closing=true
    status.textContent='Canceling…'
    controller.abort()
  }
  dialog.oncancel=e=>{e.preventDefault();close()}
  $('quickClose').onclick=close
  $('quickPick').onclick=()=>picker.click()
  picker.onchange=()=>{add([...picker.files]);picker.value=''}
  for(const el of $('quickDefaults').querySelectorAll('select')) el.onchange=()=>{
    if(el!==preset) preset.value=''
    else if(preset.value) {
      const [type,hz,kbps,count]=presets[preset.value]
      defaults.format.value=type
      defaults.rate.value=hz
      defaults.bitrate.value=kbps
      defaults.channels.value=count
    }
    sync(defaults)
    for(const item of items) {
      for(const [key,original] of Object.entries(defaults))
        if(el===preset || el===original) item.controls[key].value=original.value
      resetRow(item)
    }
    refresh()
  }
  run.onclick=async()=>{
    if(controller) return controller.abort()
    if(result) return download(result)
    controller=new AbortController()
    // Coalesce per-file counters into one announcement when the queue settles.
    announcement.setAttribute('aria-busy','true')
    failure.textContent=''
    probe?.abort()
    estimate.hidden=true
    estimate.textContent=''
    const {signal}=controller
    const entries=[],used=new Set(items.map(item=>item.file.name.toLowerCase()))
    for(const item of items) if(item.output) used.add(item.output.name.toLowerCase())
    const controls=[...dialog.querySelectorAll('button,select')].filter(el=>el!==run && !el.disabled && !el.matches('.fileSave,#quickClose'))
    controls.forEach(el=>el.disabled=true)
    run.textContent='Cancel'
    let total=0
    try {
      for(const [i,item] of items.entries()) {
        signal.throwIfAborted()
        const {file,row,detail,save}=item
        const options=settings(item.controls)
        row.dataset.state='working'
        status.textContent='Converting '+(i+1)+' of '+items.length
        detail.textContent='Opening…'
        try {
          if(!item.output) {
            fill(item,0,'Opening '+file.name)
            const blob=await convertFile(file,options,signal,(stage,f)=>{
              const percent=Math.min(99,Math.floor(f*100))
              detail.textContent=stage+' '+percent+'%'
              fill(item,percent,file.name+' · '+detail.textContent)
            },durations.get(file))
            signal.throwIfAborted()
            item.output={name:filename(file,options.format,used),blob}
          }
          const {name,blob}=item.output
          total+=blob.size
          entries.push(item.output)
          row.dataset.state='done'
          fill(item,100,'Download '+name)
          detail.textContent='✓ '+name+' · '+size(blob.size)
        } catch(error) {
          signal.throwIfAborted()
          row.dataset.state='failed'
          fill(item,0,'Conversion failed for '+file.name)
          detail.textContent=error.name==='EncodingError'?'Unsupported or damaged audio':error.message
        }
        detail.title=detail.textContent
      }
      const summary=entries.length+' converted · '+(items.length-entries.length)+' failed'
      if(entries.length) {
        if(items.length===1) result=entries[0]
        else if(total<=0xfffe0000) {
          status.textContent='Packing ZIP…'
          const blob=await archive(entries,signal)
          signal.throwIfAborted()
          result={name:'Hemitone.zip',blob}
        }
        estimate.hidden=false
        estimate.textContent=result?'Download size · '+size(result.blob.size):'Over 4 GiB · Download files individually'
      }
      status.textContent=summary
      const first=items.find(item=>item.row.dataset.state==='failed')
      if(first) failure.textContent='. '+first.file.name+'. '+first.detail.textContent
    } catch(error) {
      for(const item of items) if(item.row.dataset.state==='working') resetRow(item)
      status.textContent=signal.aborted?'Conversion canceled':error.message
    } finally {
      controller=null
      announcement.removeAttribute('aria-busy')
      controls.forEach(el=>el.disabled=false)
      run.textContent=result?(items.length===1?'Download '+items[0].controls.format.value.toUpperCase():'Download ZIP'):'Retry'
      run.disabled=!result && items.every(item=>item.output) && total>0xfffe0000
      if(closing) {closing=false;dialog.close()}
    }
  }
  return (incoming=[])=>{
    if(!dialog.open) {
      if(!canOpen()) return
      dialog.showModal()
    }
    if(incoming.length) add(incoming)
  }
}
