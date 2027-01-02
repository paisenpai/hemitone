// Scan original samples in 10 ms windows. A transient in either channel ends a quiet run.
export function silence(clip,db,minimum) {
  const {buffer,offset,length}=clip
  const rate=buffer.sampleRate,step=Math.round(rate/100)
  const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
  const start=Math.round(offset*rate),size=Math.min(buffer.length-start,Math.round(length*rate))
  const threshold=10**(db/20),runs=[]
  let first=0
  function finish(i) {
    if(i-first>=minimum*rate) runs.push([first/rate,i===size?length:i/rate])
  }
  for(let i=0;i<size;i+=step) {
    const end=Math.min(size,i+step)
    scan:for(const data of channels) for(let j=i;j<end;j++) {
      if(Math.abs(data[start+j])>threshold) {
        finish(i)
        first=end
        break scan
      }
    }
  }
  finish(size)
  return runs
}

function button(text,onclick) {
  const b=document.createElement('button')
  b.type='button'
  b.textContent=text
  b.onclick=onclick
  return b
}
function panel(title,fields) {
  const d=document.createElement('dialog')
  d.className='studio'
  d.setAttribute('aria-labelledby','studioTitle')
  d.innerHTML='<h2 id="studioTitle"></h2><form>'+fields+'</form><p role="status"></p><div class="entries"></div><div class="buttons"></div>'
  d.querySelector('h2').textContent=title
  const buttons=d.lastChild
  buttons.append(button('Cancel',()=>d.close()))
  d.onclose=()=>d.remove()
  document.body.append(d)
  d.showModal()
  return {d,buttons,form:d.querySelector('form'),status:d.querySelector('p'),list:d.querySelector('.entries')}
}

export function findSilence(clip,select,trim) {
  const {d,buttons,form,status,list}=panel('Find Silence',`
    <label>Threshold (dBFS)<input name="db" type="number" required min="-96" max="-6" value="-45"></label>
    <label>Minimum (seconds)<input name="seconds" type="number" required min="0.05" max="60" step="0.01" value="0.3"></label>
    <button>Scan clip</button>`)
  let start,end
  const apply=button('Trim quiet edges',()=>{d.close();trim(start,end)})
  apply.className='primary'
  buttons.append(apply)
  form.oninput=()=>{apply.disabled=true;list.replaceChildren();status.textContent=''}
  form.onsubmit=e=>{
    e.preventDefault()
    const runs=silence(clip,+form.elements.db.value,+form.elements.seconds.value)
    start=runs[0]?.[0]===0?runs[0][1]:0
    end=runs.at(-1)?.[1]===clip.length?runs.at(-1)[0]:clip.length
    apply.disabled=start>=end || (!start && end===clip.length)
    status.textContent=start>=end?'Entire clip is quiet':runs.length+' quiet regions'+(runs.length>512?' · first 512 shown':'')
    list.replaceChildren(...runs.slice(0,512).map(([a,b])=>button(
      (clip.start+a).toFixed(3)+' – '+(clip.start+b).toFixed(3)+' s',
      ()=>{d.close();select(clip.start+a,clip.start+b)})))
  }
  form.requestSubmit()
}

export function editPoints(initial,cursor,markers,save,jump,duration) {
  const points=initial.slice()
  const {d,buttons,form,status,list}=panel(markers?'Markers and Labels':'Volume Automation',`
    <label>Time (seconds)<input name="position" type="number" min="0" max="86400" step="0.001" required></label>
    <label>${markers?'Label':'Gain (%)'}<input required name="amount" ${markers?'maxlength="80"':'type="number" min="0" max="200" step="any" value="100"'}></label>
    <button>Add or update</button>`)
  const {position,amount}=form.elements
  position.value=cursor.toFixed(3)
  const plot=document.createElement('canvas')
  if(!markers) {
    plot.width=820
    plot.height=156
    plot.setAttribute('aria-hidden','true')
    form.before(plot)
  }
  function graph() {
    const g=plot.getContext('2d'),end=Math.max(.001,duration,points.at(-1)?.[0]||0)
    const x=t=>10+800*t/end,y=v=>146-68*v
    g.clearRect(0,0,820,156)
    g.fillStyle='#ffffff38'
    g.fillRect(0,y(1),820,2)
    g.strokeStyle='#ff657c'
    g.lineWidth=4
    g.beginPath()
    g.moveTo(0,y(points[0]?.[1]??1))
    for(const [time,gain] of points) g.lineTo(x(time),y(gain))
    g.lineTo(820,y(points.at(-1)?.[1]??1))
    g.stroke()
    g.fillStyle='#fff'
    for(const [time,gain] of points) {
      g.beginPath()
      g.arc(x(time),y(gain),7,0,Math.PI*2)
      g.fill()
    }
  }
  function draw() {
    if(!markers) graph()
    status.textContent=markers?'Select a label to edit it.':'Gain changes linearly between points on the timeline.'
    list.replaceChildren(...points.map(([time,value],i)=>{
      const row=document.createElement('div')
      const label=markers?value:+(value*100).toFixed(2)+'%'
      row.append(button(time.toFixed(3)+' s · '+label,()=>{
        position.value=time
        amount.value=markers?value:value*100
        amount.focus()
        amount.select()
      }),button('Go',()=>{d.close();save(points);jump(time)}),
      button('Remove',()=>{points.splice(i,1);draw()}))
      return row
    }))
  }
  form.onsubmit=e=>{
    e.preventDefault()
    const time=+position.value,value=markers?amount.value.trim():+amount.value/100
    if(value==='') return amount.focus()
    const index=points.findIndex(([t])=>t===time)
    if(index<0 && points.length>=512) return void(status.textContent='Limit of 512 points reached.')
    points[index<0?points.length:index]=[time,value]
    points.sort((a,b)=>a[0]-b[0])
    draw()
  }
  const apply=button('Save',()=>{d.close();save(points)})
  apply.className='primary'
  buttons.append(apply)
  draw()
}
