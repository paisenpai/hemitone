import {archive,exportAudio} from './export.js'

const $=id=>document.getElementById(id)
async function convertFile(file,settings,signal,progress) {
  if(!file.size) throw Error('Empty file')
  if(file.size>256*1024**2) throw Error('Over 256 MiB')
  const decoder=new OfflineAudioContext(2,1,settings.rate)
  const bytes=await file.arrayBuffer()
  signal.throwIfAborted()
  const buffer=await decoder.decodeAudioData(bytes)
  if(buffer.duration>1200) throw Error('Over 20 minutes')
  if(buffer.numberOfChannels>2) throw Error('Mono or stereo only')
  const clip={start:0,offset:0,length:buffer.duration,buffer}
  const track={name:file.name,start:0,length:buffer.duration,clips:[clip],gain:1}
  return exportAudio([track],0,null,{...settings,mode:'mix',channels:buffer.numberOfChannels,volume:1},signal,progress)
}

function filename(file,format,used) {
  let stem=file.name.replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,70) || 'Audio'
  if(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)) stem='_'+stem
  let name=stem+'.'+format
  for(let n=2;used.has(name.toLowerCase());n++) name=stem+' ('+n+').'+format
  used.add(name.toLowerCase())
  return name
}

export function quickConvert(canOpen) {
  const dialog=$('converter'),list=$('queue'),run=$('quickRun'),status=$('quickStatus')
  const format=$('quickFormat'),picker=$('quickFiles'),clear=$('quickClear')
  const files=[]
  let controller,result

  function render() {
    result=null
    $('quickQuality').hidden=format.value!=='mp3'
    list.replaceChildren()
    for(const [i,file] of files.entries()) {
      const row=document.createElement('li'),label=document.createElement('span')
      const detail=document.createElement('small'),remove=document.createElement('button')
      label.textContent=label.title=file.name
      detail.textContent=(file.size/1048576).toFixed(2)+' MiB'
      remove.textContent='×'
      remove.setAttribute('aria-label','Remove '+file.name)
      remove.onclick=()=>{files.splice(i,1);render()}
      row.append(label,detail,remove)
      list.append(row)
    }
    run.disabled=clear.hidden=!files.length
    run.textContent=files.length>1?'Convert '+files.length+' files':'Convert'
    status.textContent=files.length?files.length+' file'+(files.length===1?'':'s'):'No files selected'
  }
  function add(incoming) {
    if(controller) return
    if(incoming.length+files.length>100) {
      status.textContent='Choose up to 100 files per batch.'
      return
    }
    files.push(...incoming)
    render()
  }
  function reset() {files.length=0;render()}
  clear.onclick=reset
  dialog.onclose=reset
  dialog.oncancel=e=>{if(controller){e.preventDefault();controller.abort()}}
  $('quickClose').onclick=()=>controller?controller.abort():dialog.close()
  $('quickPick').onclick=()=>picker.click()
  picker.onchange=()=>{add([...picker.files]);picker.value=''}
  for(const el of dialog.querySelectorAll('select')) el.onchange=render

  run.onclick=async()=>{
    if(controller) return controller.abort()
    if(result) {
      const link=document.createElement('a')
      link.download=result.name
      link.href=URL.createObjectURL(result.blob)
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
      return
    }
    controller=new AbortController()
    const {signal}=controller
    const settings={format:format.value,rate:+$('quickRate').value,bitrate:+$('quickBitrate').value}
    const entries=[],used=new Set(files.map(f=>f.name.toLowerCase()))
    const controls=[...dialog.querySelectorAll('button,select')].filter(el=>el!==run)
    controls.forEach(el=>el.disabled=true)
    run.textContent='Cancel'
    let total=0
    try {
      for(const [i,file] of files.entries()) {
        signal.throwIfAborted()
        const row=list.children[i],detail=row.querySelector('small')
        row.dataset.state='working'
        status.textContent='Converting '+(i+1)+' of '+files.length
        detail.textContent='Opening…'
        try {
          const blob=await convertFile(file,settings,signal,text=>{detail.textContent=text})
          signal.throwIfAborted()
          if(total+blob.size>1024**3) throw Error('ZIP limit of 1 GiB')
          total+=blob.size
          const name=filename(file,format.value,used)
          entries.push({name,blob})
          row.dataset.state='done'
          detail.textContent='✓ '+name
        } catch(error) {
          signal.throwIfAborted()
          row.dataset.state='failed'
          detail.textContent=error.name==='EncodingError'?'Unsupported or damaged audio':error.message
        }
        detail.title=detail.textContent
      }
      if(entries.length) {
        status.textContent='Packing ZIP…'
        const output=files.length===1?entries[0]:{name:'Hemitone.zip',blob:await archive(entries,signal)}
        signal.throwIfAborted()
        result=output
      }
      status.textContent=entries.length+' converted · '+(files.length-entries.length)+' failed'
    } catch(error) {
      render()
      status.textContent=signal.aborted?'Conversion canceled':error.message
    } finally {
      controller=null
      controls.forEach(el=>el.disabled=false)
      run.textContent=result?(files.length===1?'Download '+format.value.toUpperCase():'Download ZIP'):'Retry'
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
