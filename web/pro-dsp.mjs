// In-place radix-2 FFT. The forward transform is unscaled.
export function fft(real,imag,inverse=false) {
  const n=real.length
  if(!n || (n&(n-1)) || imag.length!==n) throw Error('Invalid FFT length')
  for(let i=1,j=0;i<n;i++) {
    let bit=n>>1
    while(j&bit) {j^=bit;bit>>=1}
    j|=bit
    if(i<j) {
      const r=real[i],b=imag[i]
      real[i]=real[j];imag[i]=imag[j]
      real[j]=r;imag[j]=b
    }
  }
  for(let size=2;size<=n;size*=2) {
    const half=size/2,angle=(inverse?2:-2)*Math.PI/size
    const c=Math.cos(angle),s=Math.sin(angle)
    for(let base=0;base<n;base+=size) {
      let wr=1,wi=0
      for(let k=0;k<half;k++) {
        const p=base+k,q=p+half
        const re=wr*real[q]-wi*imag[q],im=wr*imag[q]+wi*real[q]
        real[q]=real[p]-re;imag[q]=imag[p]-im
        real[p]+=re;imag[p]+=im
        const next=wr*c-wi*s
        wi=wr*s+wi*c;wr=next
      }
    }
  }
  if(inverse) for(let i=0;i<n;i++) {real[i]/=n;imag[i]/=n}
}

// BS.1770 K weighting for mono/stereo. Measure 400 ms blocks with 75%
// overlap and apply both the absolute and relative loudness gates.
function weighting(rate) {
  const high=10**(3.999843853973347/20)
  function stage(hz,q,shelf) {
    const k=Math.tan(Math.PI*hz/rate),d=k/q,s=k*k,den=1+d+s
    const a=2*(s-1)/den,b=(1-d+s)/den
    const mid=d*high**.4996667741545416
    const [p,r,t]=shelf?[(high+mid+s)/den,2*(s-high)/den,(high-mid+s)/den]:[1,-2,1]
    let z1=0,z2=0
    return x=>{
      const y=p*x+z1
      z1=r*x-a*y+z2
      z2=t*x-b*y
      return y
    }
  }
  const shelf=stage(1681.974450955533,.7071752369554196,true)
  const cut=stage(38.13547087602444,.5003270373238773,false)
  return x=>cut(shelf(x))
}

export function loudness(rate,channels) {
  const filters=Array.from({length:channels},()=>weighting(rate))
  const step=Math.round(rate/10),energies=[],recent=[]
  let count=0,sum=0,peak=0
  function add(samples) {
    for(let i=0;i<samples.length;i+=channels) {
      for(let c=0;c<channels;c++) {
        const x=samples[i+c]
        peak=Math.max(peak,Math.abs(x))
        const y=filters[c](x)
        sum+=y*y
      }
      if(++count===step) {
        recent.push(sum/step)
        if(recent.length===4) {
          energies.push((recent[0]+recent[1]+recent[2]+recent[3])/4)
          recent.shift()
        }
        count=sum=0
      }
    }
  }
  function finish(target) {
    if(!energies.length) throw Error('Select at least 400 ms for loudness normalization.')
    function mean(gate) {
      let n=0,total=0
      for(const e of energies) if(e>gate) {n++;total+=e}
      if(!n) throw Error('Audio is silent or below the loudness gate.')
      return total/n
    }
    const threshold=10**((-70+.691)/10)
    const inputLufs=-.691+10*Math.log10(mean(Math.max(threshold,mean(threshold)/10)))
    const gainDb=Math.min(target-inputLufs,-1-20*Math.log10(peak))
    return {inputLufs,gainDb,achievedLufs:inputLufs+gainDb,limited:gainDb<target-inputLufs}
  }
  return {add,finish}
}

// Hold at most 320 evenly spaced FFT windows rather than buffering a full
// recording. Use mean channel power so out-of-phase stereo remains visible.
const size=4096,bins=size/2
const db=p=>10*Math.log10(Math.max(1e-12,p))
export function spectrum(rate,channels) {
  const frames=[],window=new Float32Array(size*channels)
  let used=0,total=0,hop=512,next=0
  function add(samples) {
    for(let i=0;i<samples.length;i+=channels) {
      if(total>=next) {
        for(let c=0;c<channels;c++) window[used++]=samples[i+c]
      }
      total++
      if(used===window.length) {
        frames.push(window.slice())
        if(frames.length===320) {
          for(let k=0;k<160;k++) frames[k]=frames[2*k]
          frames.length=160
          hop*=2
        }
        next=frames.length*hop
        const retained=Math.max(0,total-next)
        if(retained) window.copyWithin(0,(size-retained)*channels)
        used=retained*channels
      }
    }
  }
  function finish() {
    if(total<16) throw Error('Select at least 16 samples for frequency analysis.')
    if(!frames.length) frames.push(window)
    const n=Math.min(size,total),real=new Float64Array(size),imag=new Float64Array(size)
    const taper=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/n))
    const average=new Float64Array(bins)
    const columns=frames.map(samples=>{
      const power=new Float32Array(bins)
      for(let c=0;c<channels;c++) {
        for(let i=0;i<n;i++) real[i]=samples[i*channels+c]*taper[i]
        real.fill(0,n)
        imag.fill(0)
        fft(real,imag)
        for(let i=1;i<bins;i++) power[i]+=(real[i]**2+imag[i]**2)*16/(n*n*channels)
      }
      for(let i=0;i<bins;i++) average[i]+=power[i]/frames.length
      return power
    })
    let k=1
    for(let i=2;i<bins-1;i++) if(average[i]>average[k]) k=i
    const [a,b,c]=[average[k-1],average[k],average[k+1]].map(db)
    const offset=a+c===2*b?0:(a-c)/(2*(a-2*b+c))
    const peakHz=b<=-120?null:(k+offset)*rate/size
    return {durationSeconds:total/rate,rate,columns,average,peakHz,peakDbfs:peakHz===null?null:b}
  }
  return {add,finish}
}

const colors=['#14121f','#251732','#401e48','#662457','#942954','#ca354e','#ed5146','#ff874d','#ffc570','#fff6bb']
const hz=f=>f>=1000?Number((f/1000).toFixed(1))+'k':String(f)
export function plot(data,mode) {
  const {average,columns,rate,durationSeconds,peakHz}=data
  const history=mode==='spectrogram'
  const max=rate/2
  const axis=f=>Math.log(f/20)/Math.log(max/20)
  const w=720,h=300
  const text=(x,y,str,align='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+align+'">'+str+'</text>'
  const parts=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 815 392" role="img" font-family="sans-serif" font-size="15" fill="#e6d9df">',
    '<title>'+(history?'Spectrogram':'Spectrum')+(peakHz?' · peak '+peakHz.toFixed(1)+' Hz':'')+'</title>',
    '<rect width="100%" height="100%" rx="14" fill="#14121f"/><g transform="translate(65 25)">']
  const ticks=[20,50,100,200,500,1000,2000,5000,10000,20000].filter(f=>f<max)
  if(history) {
    const paths=colors.map(()=>'')
    const rows=150
    for(let y=0;y<rows;y++) {
      const bin=i=>Math.max(1,Math.floor(bins*(20/max)**(1-i/rows)))
      const lo=bin(y),hi=Math.max(lo+1,bin(y+1))
      for(let x=0;x<columns.length;x++) {
        let power=0
        for(let k=lo;k<hi;k++) power=Math.max(power,columns[x][k])
        const shade=Math.min(9,Math.max(0,Math.ceil((db(power)+90)/10)))
        if(shade) paths[shade]+='M'+x+' '+(rows-1-y)+'h1v1h-1Z'
      }
    }
    parts.push('<g shape-rendering="crispEdges" transform="scale('+w/columns.length+' '+h/rows+')">')
    paths.forEach((path,i)=>{if(path) parts.push('<path fill="'+colors[i]+'" d="'+path+'"/>')})
    parts.push('</g>')
    colors.forEach((color,i)=>parts.push('<rect x="'+(280+i*16)+'" y="348" width="16" height="9" fill="'+color+'"/>'))
    parts.push(text(271,359,'−90','end'),text(450,359,'0 dBFS','start'))
    for(let i=0;i<=5;i++) parts.push(text(w*i/5,h+25,Number((durationSeconds*i/5).toFixed(2))+'s'))
  } else {
    for(let i=0;i<=6;i++) {
      parts.push('<path d="M0 '+i*h/6+'h720" stroke="#322736"/>',text(-10,i*h/6+5,String(-15*i),'end'))
    }
    let path=''
    for(let i=Math.max(1,Math.ceil(20*bins/max));i<bins;i++) {
      const x=(w*axis(i*max/bins)).toFixed(2),y=h*Math.min(1,Math.max(0,-db(average[i])/90))
      path+=(path?'L':'M')+x+' '+y.toFixed(2)
    }
    parts.push('<path d="'+path+'V300H0Z" fill="#fb335b" opacity=".15"/>',
      '<path d="'+path+'" fill="none" stroke="#ff536d" stroke-width="2"/>',text(w/2,357,'Frequency (Hz) · Level (dBFS)'))
  }
  for(const f of ticks) {
    const x=w*axis(f),y=h*(1-axis(f))
    parts.push(history?text(-10,y+5,hz(f)+'Hz','end'):text(x,h+25,hz(f)))
  }
  parts.push('</g></svg>')
  return parts.join('')
}
