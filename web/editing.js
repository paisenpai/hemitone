import {fft} from './pro-dsp.mjs'

// Waveform-similarity overlap-add. Pick one offset for the entire stereo
// frame, using the louder channel for correlation. This preserves the image.
function stretch(planes,length,rate) {
  const size=planes[0].length
  if(size===length) return planes
  const hop=Math.min(Math.round(rate*.025),Math.floor(Math.min(size,length)/4))
  const search=Math.min(hop,Math.round(rate*.014))
  const output=planes.map(()=>new Float32Array(length))
  const fade=Float32Array.from({length:hop},(_,i)=>.5-.5*Math.cos(Math.PI*i/(hop-1)))
  for(let pos=0;pos<length;pos+=hop) {
    const count=Math.min(2*hop,length-pos)
    const last=size-count
    const target=Math.min(Math.round(pos*size/length),last)
    let start=target
    if(pos) {
      const overlap=Math.min(count,hop)
      let channel=0,energy=0
      for(let ch=0;ch<planes.length;ch++) {
        let power=0
        for(let j=0;j<overlap;j+=8) power+=output[ch][pos+j]**2
        if(power>energy) {channel=ch;energy=power}
      }
      const prev=output[channel],src=planes[channel]
      const lo=Math.max(0,target-search),hi=Math.min(last,target+search)
      function align(from,to,stride,step) {
        let best=-Infinity
        for(let at=from;at<=to;at+=stride) {
          let sum=0,norm=0
          for(let j=0;j<overlap;j+=step) {
            const x=src[at+j]
            sum+=prev[pos+j]*x
            norm+=x*x
          }
          const score=sum/Math.sqrt(norm+1e-12)
          if(score>best) {best=score;start=at}
        }
      }
      if(energy>1e-10) {
        align(lo,hi,4,12)
        align(Math.max(lo,start-4),Math.min(hi,start+4),1,3)
      }
    }
    for(let ch=0;ch<planes.length;ch++) {
      const dest=output[ch],src=planes[ch]
      for(let j=0;j<count;j++) {
        const a=pos && j<hop?fade[j]:1
        dest[pos+j]=dest[pos+j]*(1-a)+src[start+j]*a
      }
    }
    if(pos+count===length) break
  }
  // The lag search can position the last grain before the source end.
  // Preserve short transients at the cut and meet the untouched suffix.
  const tail=Math.round(rate*.005)
  for(let ch=0;ch<planes.length;ch++) {
    for(let i=0;i<tail;i++) {
      const mix=.5+.5*Math.cos(Math.PI*i/tail)
      const end=length-1-i
      output[ch][end]+=mix*(planes[ch][size-1-i]-output[ch][end])
    }
  }
  return output
}

// Suppress broadband hiss with a soft spectral mask. The median power
// across bins estimates the noise floor without a separate profile capture.
function denoise(samples,db) {
  const n=1024,half=n/2
  const window=Float64Array.from({length:n},(_,i)=>Math.sin(Math.PI*i/n))
  const output=new Float32Array(samples.length)
  const re=new Float64Array(n),im=new Float64Array(n)
  const power=new Float64Array(half+1),hist=new Uint16Array(256)
  const gain=new Float64Array(half+1)
  const minimum=10**(-db/20)
  for(let start=-half;start<samples.length;start+=half) {
    for(let i=0;i<n;i++) re[i]=(samples[start+i]??0)*window[i]
    im.fill(0)
    fft(re,im)
    hist.fill(0)
    for(let k=0;k<=half;k++) {
      power[k]=re[k]**2+im[k]**2
      hist[Math.max(0,Math.min(255,180+Math.floor(10*Math.log10(power[k]+1e-18))))]++
    }
    let bin=0,count=0
    while(count+hist[bin]<=half/2) count+=hist[bin++]
    const floor=10**((bin-180)/10)
    for(let k=0;k<=half;k++) {
      const ratio=power[k]/floor
      const mask=minimum+(1-minimum)*Math.min(1,Math.max(0,(ratio-4)/16))
      gain[k]=Math.max(mask,gain[k]*.78)
      re[k]*=gain[k]
      im[k]*=gain[k]
      if(k>0 && k<half) {re[n-k]=re[k];im[n-k]=-im[k]}
    }
    fft(re,im,true)
    for(let i=Math.max(0,-start);i<n && start+i<samples.length;i++)
      output[start+i]+=re[i]*window[i]
  }
  return output
}

if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage=({data:{planes,length,rate,mode,value}})=>{
    try {
      const result=mode==='denoise'?planes.map(p=>denoise(p,value)):stretch(planes,length,rate)
      self.postMessage(result,result.map(p=>p.buffer))
    } catch(e) {self.postMessage({error:e.message})}
  }
}

export async function editBuffer(buffer,from,to,mode,value) {
  const rate=buffer.sampleRate,channels=buffer.numberOfChannels
  const span=to-from
  const length=mode==='tempo'?Math.round(span*100/value):span
  const total=buffer.length+length-span
  if(span<rate*.05) throw Error('Select at least 50 ms of audio.')
  if(total>600*rate) throw Error('Result must be at most 10 minutes.')
  if((mode==='tempo' && value===100) || (mode==='pitch' && !value)) return buffer
  let planes
  if(mode==='pitch') {
    // Use browser resampling for pitch, then restore the original duration.
    const speed=2**(value/12)
    const ctx=new OfflineAudioContext(channels,Math.round(span/speed),rate)
    const source=ctx.createBufferSource()
    source.buffer=buffer
    source.playbackRate.value=speed
    source.connect(ctx.destination)
    source.start(0,from/rate,span/rate)
    const shifted=await ctx.startRendering()
    planes=Array.from({length:channels},(_,i)=>shifted.getChannelData(i))
  } else planes=Array.from({length:channels},(_,i)=>buffer.getChannelData(i).slice(from,to))
  const worker=new Worker(new URL('./editing.js',import.meta.url),{type:'module'})
  try {
    const edited=await new Promise((resolve,reject)=>{
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data)
      worker.onerror=()=>reject(Error('Audio editing worker failed'))
      worker.postMessage({planes,length,rate,mode,value},planes.map(p=>p.buffer))
    })
    const out=total===buffer.length?buffer:new AudioBuffer({numberOfChannels:channels,length:total,sampleRate:rate})
    edited.forEach((data,i)=>{
      if(out!==buffer) {
        const original=buffer.getChannelData(i)
        out.copyToChannel(original.subarray(0,from),i)
        if(to<buffer.length) out.copyToChannel(original.subarray(to),i,from+length)
      }
      out.copyToChannel(data,i,from)
    })
    return out
  } finally {worker.terminate()}
}
