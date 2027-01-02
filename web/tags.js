const utf8=s=>new TextEncoder().encode(s)
const syncsafe=n=>Uint8Array.of(n>>>21,(n>>>14)&127,(n>>>7)&127,n&127)
const fields={Title:'TIT2',Artist:'TPE1',Album:'TALB'}

// Our encoder emits raw MP3 frames. Prepend an ID3v2.4 tag without copying
// the encoded audio into another ArrayBuffer.
export function tagMp3(audio,tags) {
  if(!tags) return audio
  const frames=[]
  function add(id,...parts) {
    const data=new Blob(parts)
    frames.push(utf8(id),syncsafe(data.size),new Uint8Array(2),data)
  }
  for(const [name,id] of Object.entries(fields)) if(tags[name]) add(id,Uint8Array.of(3),utf8(tags[name]))
  if(tags.cover) add('APIC',Uint8Array.of(3),utf8(tags.cover.type),Uint8Array.of(0,3,0),tags.cover)
  if(!frames.length) return audio
  const body=new Blob(frames)
  return new Blob(['ID3',Uint8Array.of(4,0,0),syncsafe(body.size),body,audio],{type:'audio/mpeg'})
}

async function checkCover(file) {
  if(file.size>5*1024**2) throw Error('Choose a cover up to 5 MiB.')
  const bytes=new Uint8Array(await file.slice(0,8).arrayBuffer())
  const signature=file.type==='image/jpeg'?[255,216,255]:file.type==='image/png'?[137,80,78,71,13,10,26,10]:null
  if(!signature?.every((v,i)=>v===bytes[i])) throw Error('Choose a JPEG or PNG image.')
}

export function tagEditor(apply) {
  const $=id=>document.getElementById(id)
  const dialog=$('tagEditor'),form=dialog.querySelector('form'),picker=$('tagCover')
  let target,cover
  function display(file) {
    cover=file
    $('removeCover').hidden=!file
    $('pickCover').textContent=file?'Change cover':'Add cover'
    $('coverName').textContent=file?.name||''
    $('tagError').textContent=''
  }
  $('pickCover').onclick=()=>picker.click()
  picker.onchange=()=>{
    if(picker.files.length) display(picker.files[0])
    picker.value=''
  }
  $('removeCover').onclick=()=>{display(null);$('pickCover').focus()}
  $('cancelTags').onclick=()=>dialog.close()
  dialog.onclose=()=>{
    target=null
    form.reset()
    display(null)
    $('tagSource').textContent=''
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    const item=target,file=cover
    if(file) {
      try {await checkCover(file)}
      catch(error) {
        if(target===item && cover===file) $('tagError').textContent=error.message
        return
      }
      if(!dialog.open || target!==item || cover!==file) return
    }
    const tags={cover}
    for(const name of Object.keys(fields)) tags[name]=$('tag'+name).value.trim()
    apply(item,tags)
    dialog.close()
  }
  return item=>{
    target=item
    $('tagSource').textContent=item.file.name
    for(const name of Object.keys(fields)) $('tag'+name).value=item.tags?.[name]||''
    display(item.tags?.cover)
    dialog.showModal()
  }
}
