export const rate = 44100

// Each job owns one worker. Submit buffers serially to preserve encoder state.
export async function withAudioWorker(job,signal) {
  signal?.throwIfAborted()
  const worker=new Worker('./worker.js',{type:'module'})
  function process(buffer,{format,bitrate,effect,final=true}) {
    return new Promise((resolve,reject)=>{
      signal?.throwIfAborted()
      const abort=()=>reject(signal.reason)
      signal?.addEventListener('abort',abort,{once:true})
      worker.onmessage=({data})=>{
        signal?.removeEventListener('abort',abort)
        if(data.error) reject(Error(data.error))
        else resolve(data)
      }
      worker.onerror=()=>{
        signal?.removeEventListener('abort',abort)
        reject(Error('Audio worker failed'))
      }
      const planes=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
      // Keep the source buffers for live editing. Offline renders can be transferred.
      worker.postMessage({planes,format,rate:buffer.sampleRate,bitrate,effect,final},format==='peaks'?[]:planes.map(p=>p.buffer))
    })
  }
  try {return await job(process)}
  finally {worker.terminate()}
}

export function processBuffer(buffer,format,bitrate,effect,signal) {
  return withAudioWorker(process=>process(buffer,{format,bitrate,effect}),signal)
}

// Read independent channels so anti-phase signals never disappear on the meter.
export function tap(ctx,node) {
  const split=ctx.createChannelSplitter(2)
  node.connect(split)
  const channels=[0,1].map(i=>{
    const analyser=ctx.createAnalyser()
    analyser.fftSize=2048
    split.connect(analyser,i)
    return analyser
  })
  return {channels,samples:new Float32Array(2048),peaks:[0,0]}
}

export function fadeLevel(c,x) {
  const left=c.fadeIn||0,right=c.fadeOut||0
  if(left && x<left) {
    const start=c.inLevel??0,end=left===c.length?(c.outLevel??1):1
    return start+(end-start)*Math.max(0,x/left)
  }
  if(right && x>c.length-right) {
    const start=right===c.length?(c.inLevel??1):1,end=c.outLevel??0
    return end+(start-end)*Math.max(0,(c.length-x)/right)
  }
  if(left===c.length) return c.outLevel??1
  if(right===c.length) return c.inLevel??1
  return 1
}
function envelope(ctx,clip,start,end,when,speed) {
  const node=ctx.createGain()
  const a=clip.start,b=a+clip.length
  const left=clip.fadeIn||0,right=clip.fadeOut||0
  const value=x=>fadeLevel(clip,x-a)
  node.gain.setValueAtTime(value(start),when)
  for(const point of [a+left,b-right,end]) {
    if(point>start && point<=end)
      node.gain.linearRampToValueAtTime(value(point),when+(point-start)/speed)
  }
  return node
}

export function levelAt(points,time) {
  let [start,gain]=points[0]
  if(time<=start) return gain
  for(const [end,value] of points) {
    if(end>=time) return gain+(value-gain)*(time-start)/(end-start)
    start=end
    gain=value
  }
  return gain
}

export function schedule(ctx,tracks,from,to,master,speed=1,live=false,limit=false) {
  const sources=[],buses=new Map()
  const solo=tracks.some(t=>t.solo)
  const output=ctx.createGain()
  output.gain.value=master
  output.channelCountMode='explicit'
  // A memoryless ceiling stays consistent across independently rendered export blocks.
  let final=output
  if(limit) {
    final=ctx.createWaveShaper()
    const peak=10**(-1/20)
    final.curve=Float32Array.from({length:4097},(_,i)=>Math.max(-peak,Math.min(peak,i/2048-1)))
    output.connect(final)
  }
  final.connect(ctx.destination)
  const meter=live?tap(ctx,final):null
  const when=ctx.currentTime+(live ? .025 : 0)
  for(const [index,t] of tracks.entries()) {
    if(t.mute || (solo && !t.solo)) continue
    const gain=ctx.createGain()
    gain.channelCountMode='explicit'
    gain.gain.value=t.gain
    gain.connect(output)
    const pan=ctx.createStereoPanner()
    pan.channelCountMode='explicit'
    pan.pan.value=t.pan||0
    if(t.automation?.length) {
      const stage=ctx.createGain()
      pan.connect(stage).connect(gain)
      const points=t.automation
      stage.gain.setValueAtTime(levelAt(points,from),when)
      for(const [time,value] of points) {
        if(time>to) break
        if(time>from) stage.gain.linearRampToValueAtTime(value,when+(time-from)/speed)
      }
      if(points.at(-1)[0]>to) stage.gain.linearRampToValueAtTime(levelAt(points,to),when+(to-from)/speed)
    } else pan.connect(gain)
    buses.set(t,{index,gain,pan,meter:live?tap(ctx,gain):null})
    for(const clip of t.clips) {
      const start=Math.max(from,clip.start)
      const end=Math.min(to,clip.start+clip.length)
      if(end<=start) continue
      const src=ctx.createBufferSource()
      src.buffer=clip.buffer
      src.playbackRate.value=speed
      const at=when+(start-from)/speed
      if(clip.fadeIn || clip.fadeOut)
        src.connect(envelope(ctx,clip,start,end,at,speed)).connect(pan)
      else src.connect(pan)
      src.start(at,clip.offset+start-clip.start,end-start)
      sources.push(src)
    }
  }
  return {when,sources,buses,output,final,meter}
}

export async function render(tracks,from,to,volume,channels,sampleRate,limit=false) {
  const frames = Math.round((to-from)*sampleRate)
  if (frames<1 || frames>sampleRate*600) throw Error('Choose a range between one sample and ten minutes.')
  const ctx = new OfflineAudioContext(channels,frames,sampleRate)
  schedule(ctx,tracks,from,to,volume,1,false,limit)
  return ctx.startRendering()
}
