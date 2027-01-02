function inspect(buffer,from,to,mode,target) {
  return new Promise((resolve,reject)=>{
    const planes=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i).slice(from,to))
    const worker=new Worker('./pro-worker.js',{type:'module'})
    worker.onmessage=({data})=>{
      worker.terminate()
      if(data.error) reject(Error(data.error))
      else resolve(data)
    }
    worker.onerror=()=>{worker.terminate();reject(Error('Audio analysis failed.'))}
    worker.postMessage({planes,rate:buffer.sampleRate,mode,target},planes.map(p=>p.buffer))
  })
}

export async function normalizeLoudness(buffer,from,to,target) {
  const result=await inspect(buffer,from,to,'loudness',target)
  result.planes.forEach((p,i)=>buffer.copyToChannel(p,i,from))
  return 'Loudness '+result.achievedLufs.toFixed(1)+' LUFS'+(result.limited?' · Limited by −1 dBFS peak':'')
}

export async function showSpectrum(buffer,from,to,mode) {
  const {peakHz,peakDbfs,durationSeconds,traces,svg}=await inspect(buffer,from,to,mode)
  const dialog=document.createElement('dialog')
  dialog.id='frequencyView'
  dialog.setAttribute('aria-labelledby','frequencyTitle')
  dialog.innerHTML='<h2 id="frequencyTitle"></h2><p></p><div class="buttons"><button type="button">Save SVG</button><form method="dialog"><button class="primary">Close</button></form></div>'
  dialog.querySelector('h2').textContent=mode==='spectrogram'?'Spectrogram':'Plot Spectrum'
  const output=dialog.querySelector('p')
  const summary=durationSeconds.toFixed(3)+' s · '+(peakHz===null?'No measurable peak':'Peak '+peakHz.toFixed(1)+' Hz · '+peakDbfs.toFixed(1)+' dBFS')
  output.textContent=summary
  const chart=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement
  dialog.querySelector('.buttons').before(chart)
  const nyquist=buffer.sampleRate/2
  const history=mode==='spectrogram'
  chart.onpointermove=event=>{
    const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(chart.querySelector('g').getScreenCTM().inverse())
    const x=point.x/720,y=1-point.y/300
    if(x<0 || x>1 || y<0 || y>1) {
      output.textContent=summary
      return
    }
    const trace=traces[Math.min(traces.length-1,Math.floor(x*traces.length))]
    const f=20*(nyquist/20)**(history?y:x)
    const bin=Math.min(trace.length-1,Math.max(1,Math.round(f/nyquist*trace.length)))
    const db=10*Math.log10(trace[bin])
    output.textContent=(history?(x*durationSeconds).toFixed(3)+' s · ':'')+
      (bin*nyquist/trace.length).toFixed(1)+' Hz · '+(db<-120?'≤ −120':db.toFixed(1))+' dBFS'
  }
  chart.onpointerleave=()=>{output.textContent=summary}
  dialog.querySelector('button').onclick=()=>{
    const link=document.createElement('a')
    link.download=mode+'.svg'
    link.href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
  document.body.append(dialog)
  dialog.onclose=()=>dialog.remove()
  dialog.showModal()
}
