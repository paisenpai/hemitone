// A fragment stays out of HTTP requests. Only the local app can use this
// session. A normal website never probes ports or contacts a helper.
const local=location.hostname==='127.0.0.1' && document.documentElement.hasAttribute('data-companion')
let token=''
if(local) {
  const key='hemitone.companion'
  if(/^#session=[a-f0-9]{64}$/.test(location.hash)) {
    token=location.hash.slice(9)
    history.replaceState(null,'',location.pathname)
    try {sessionStorage.setItem(key,token)} catch {}
  } else {
    try {token=sessionStorage.getItem(key)} catch {}
  }
}

const reconnect='Open the current link printed by hemitone serve.'
async function request(action,data,signal) {
  if(!local || !token) throw Error(reconnect)
  let response
  try {
    response=await fetch('/api/'+action,{method:'POST',mode:'same-origin',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify(data),signal,cache:'no-store'})
  } catch {
    signal?.throwIfAborted()
    throw Error(reconnect)
  }
  if(!response.ok) {
    const info=await response.json().catch(()=>null)
    throw Error(info?.error || reconnect)
  }
  return response
}

export async function connect() {
  try {await request('status',{});return true} catch {return false}
}

export async function inspect(url,{playlist,signal}) {
  return (await request('inspect',{url,playlist},signal)).json()
}

// Read newline-delimited progress and the final size header before switching
// to binary data. Stream the payload to a Blob without concatenating PCM.
export async function download(url,{index=null,quality='best',signal,onProgress,title,artwork=false,maxSeconds=7200,maxBytes=256*1024**2}) {
  maxBytes=Math.min(maxBytes,256*1024**2)
  const response=await request('download',{url,index,quality,artwork,maxSeconds,maxBytes},signal)
  const decoder=new TextDecoder()
  let head='',size,coverSize=0,received=0,failure
  const stream=response.body.pipeThrough(new TransformStream({
    transform(value,controller) {
      let rest=value
      while(!size && rest.length) {
        const newline=rest.indexOf(10)
        if(head.length+rest.length>32768 && newline<0) throw Error('Invalid import response.')
        if(newline<0) {
          head+=decoder.decode(rest,{stream:true})
          return
        }
        const message=JSON.parse(head+decoder.decode(rest.subarray(0,newline)))
        head=''
        rest=rest.subarray(newline+1)
        if(message.error) throw failure=Error(message.error)
        if(message.size) {
          coverSize=message.coverSize||0
          if(!Number.isSafeInteger(coverSize)||coverSize<0||coverSize>5*1024**2) throw Error('Invalid cover size.')
          size=message.size
          if(!Number.isSafeInteger(size)||size<=0||size>maxBytes) throw Error('Audio exceeds the queue limit.')
        } else onProgress?.(message.progress)
      }
      if(rest.length) {
        received+=rest.length
        if(received>size+coverSize) throw Error('Invalid audio size.')
        controller.enqueue(rest)
      }
    },
    flush() {
      if(!size || size+coverSize!==received) throw Error('Incomplete audio. Retry the import.')
    }
  }))
  const blob=await new Response(stream).blob().catch(()=>{
    signal?.throwIfAborted()
    throw failure||Error('Import interrupted. Check the local connection and retry.')
  })
  onProgress?.(100)
  const name=(title||'Audio').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,120)
  const file=new File([blob.slice(0,size)],(name||'Audio')+'.flac',{type:'audio/flac'})
  if(coverSize) file.cover=new File([blob.slice(size)],'cover.jpg',{type:'image/jpeg'})
  else if(artwork) file.coverUnavailable=true
  return file
}
