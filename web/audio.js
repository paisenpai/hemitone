export const rate = 44100

export function processBuffer(buffer,format,bitrate,effect) {
  return new Promise((resolve,reject)=>{
    const worker = new Worker('./worker.js',{type:'module'})
    worker.onmessage = ({data})=>{
      worker.terminate()
      if (data.error) reject(Error(data.error))
      else resolve(data)
    }
    worker.onerror = () => {
      worker.terminate()
      reject(Error('Audio worker failed'))
    }
    const planes = Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
    // Keep the source buffers for live editing. Offline renders can be transferred.
    worker.postMessage({planes,format,rate:buffer.sampleRate,bitrate,effect},format==='peaks'?[]:planes.map(p=>p.buffer))
  })
}

export function schedule(ctx,tracks,from,to,master) {
  const sources = []
  const solo = tracks.some(t=>t.solo)
  const when = ctx.currentTime
  for (const t of tracks) {
    if (t.mute || (solo && !t.solo)) continue
    const start = Math.max(from,t.start)
    const end = Math.min(to,t.start+t.length)
    if (end<=start) continue
    const src = ctx.createBufferSource()
    src.buffer = t.buffer
    const gain = ctx.createGain()
    gain.gain.value = master*t.gain
    src.connect(gain).connect(ctx.destination)
    src.start(when+start-from,t.offset+start-t.start,end-start)
    sources.push({src,gain,t})
  }
  return {when,sources}
}

export async function render(tracks,from,to,volume,channels,sampleRate) {
  const frames = Math.round((to-from)*sampleRate)
  if (frames<1 || frames>sampleRate*600) throw Error('Choose a range between one sample and ten minutes.')
  const ctx = new OfflineAudioContext(channels,frames,sampleRate)
  schedule(ctx,tracks,from,to,volume)
  return ctx.startRendering()
}
