import {loudness,spectrum,plot} from './pro-dsp.mjs'

self.onmessage=({data:{planes,rate,mode,target}})=>{
  try {
    const channels=planes.length
    const processor=mode==='loudness'?loudness(rate,channels):spectrum(rate,channels)
    const frames=planes[0].length
    const samples=new Float32Array(4096*channels)
    for(let start=0;start<frames;start+=4096) {
      const n=Math.min(4096,frames-start)
      for(let i=0;i<n;i++) for(let c=0;c<channels;c++) samples[i*channels+c]=planes[c][start+i]
      processor.add(samples.subarray(0,n*channels))
    }
    const data=processor.finish(target)
    if(mode==='loudness') {
      const gain=10**(data.gainDb/20)
      for(const plane of planes) for(let i=0;i<frames;i++) plane[i]*=gain
      self.postMessage({...data,planes},planes.map(p=>p.buffer))
    } else {
      const {peakHz,peakDbfs,durationSeconds,average,columns}=data
      const traces=mode==='spectrogram'?columns:[average]
      self.postMessage({peakHz,peakDbfs,durationSeconds,traces,svg:plot(data,mode)},traces.map(trace=>trace.buffer))
    }
  } catch(e) {self.postMessage({error:e.message})}
}
