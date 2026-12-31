import {workspace} from './workspace.js'
import {player} from './player.js'
const $ = selector => document.querySelector(selector)
const audio = $('audio'), play = $('#play'), seek = $('#seek'), save = $('#save')
const picker = $('input[type=file]'), drop = $('#drop')
const tell = text => $('[role=status]').textContent = text
const clock = s => Math.floor(s/60) + ':' + String(Math.floor(s%60)).padStart(2,'0')
let current, busy = false
const queue = await player(audio,openFile,()=>busy).catch(()=>{
  tell('Could not load the Blood engine. Check the Wasm build and reload.')
  $('#pick').disabled = true
  return () => {}
})
const update = workspace(audio, file=>queue([file]), () => current)

$('#pick').onclick = () => picker.click()
picker.onchange = () => {
  queue([...picker.files])
  picker.value = ''
}
drop.ondragover = event => {
  event.preventDefault()
  drop.classList.add('over')
}
drop.ondragleave = () => drop.classList.remove('over')
drop.ondrop = event => {
  event.preventDefault()
  drop.classList.remove('over')
  queue([...event.dataTransfer.files])
}

function openFile(file) {
  if (!file) return
  audio.pause()
  URL.revokeObjectURL(audio.src)
  current = file
  $('#wave').hidden = true
  $('#analyze').disabled = true
  update(null)
  play.disabled = seek.disabled = save.disabled = true
  seek.value = 0
  $('#now').textContent = $('#end').textContent = '0:00'
  $('#name').textContent = $('#name').title = file.name
  $('#details').textContent = (file.type || 'Unknown type') + ' · ' + file.size.toLocaleString() + ' bytes'
  tell('Reading audio…')
  audio.src = URL.createObjectURL(file)
}
audio.onloadedmetadata = () => {
  if (!Number.isFinite(audio.duration) || !audio.duration) return audio.onerror()
  $('#end').textContent = clock(audio.duration)
  seek.max = audio.duration
  update(current)
  play.disabled = seek.disabled = false
  save.disabled = busy || tooLarge()
  $('#analyze').disabled = save.disabled
  if (!busy) tell(save.disabled ? 'Export supports files up to 32 MiB and 3 minutes.' : '')
}
audio.onerror = () => {
  update(null)
  $('#analyze').disabled = play.disabled = seek.disabled = save.disabled = true
  tell('Unsupported or damaged audio. Choose another file.')
}
play.onclick = () => audio.paused ? audio.play().catch(() => tell('Playback failed.')) : audio.pause()
audio.onplay = audio.onpause = () => {
  play.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause')
  $('#symbol').setAttribute('d', audio.paused ? 'M6 3L21 12 6 21Z' : 'M6 4h3v16H6ZM15 4h3v16h-3Z')
}
audio.ontimeupdate = () => {
  seek.value = audio.currentTime
  $('#now').textContent = clock(audio.currentTime)
}
seek.oninput = () => audio.currentTime = +seek.value

function tooLarge() {
  return current.size > 32*1024**2 || audio.duration > 180
}
save.onclick = () => processAudio(false)
$('#analyze').onclick = () => processAudio(true)
async function processAudio(analyze) {
  const source = current
  busy = save.disabled = $('#analyze').disabled = $('#pick').disabled = true
  let worker
  try {
    tell('Decoding audio…')
    const rate = 44100
    const ctx = new OfflineAudioContext(2, 1, rate)
    const decoded = await ctx.decodeAudioData(await source.arrayBuffer())
    if (decoded.numberOfChannels > 2 || decoded.duration > 180.1)
      return tell('Choose mono or stereo audio under 3 minutes.')
    const planes = Array.from({length:decoded.numberOfChannels}, (_,i) => decoded.getChannelData(i))
    tell(analyze ? 'Measuring peaks…' : 'Encoding WAV…')
    worker = new Worker('./worker.js')
    const bytes = await new Promise((resolve,reject) => {
      worker.onmessage = ({data}) => data ? resolve(data) : reject()
      worker.onerror = reject
      worker.postMessage({planes,rate,analyze}, planes.map(p => p.buffer))
    })
    if (analyze) {
      if (source !== current) return tell('')
      const wave = $('#wave')
      wave.width = 1024
      wave.height = 160
      const ctx = wave.getContext('2d')
      ctx.fillStyle = '#ff5379'
      bytes.forEach((peak,i)=>ctx.fillRect(i*2,80-peak*78,2,1+peak*156))
      wave.hidden = false
      return tell('')
    }
    const link = document.createElement('a')
    link.download = source.name.replace(/\.[^.]+$/, '') + '-hemora.wav'
    link.href = URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    tell('WAV ready · Download requested')
  } catch {
    tell('Processing failed. Check browser codec support, memory and the Wasm build.')
  } finally {
    worker?.terminate()
    busy = $('#pick').disabled = false
    $('#analyze').disabled = save.disabled = play.disabled || tooLarge()
  }
}

// Decorative ribbons, independent of imported audio.
const art = $('canvas')
new ResizeObserver(() => {
  const w = art.width = art.clientWidth*2, h = art.height = art.clientHeight*2
  const ctx = art.getContext('2d')
  const color = ctx.createLinearGradient(0,0,w,0)
  for (const stop of [0,.18,.4,.6,.82,1])
    color.addColorStop(stop, Math.abs(stop-.5)<.2 ? '#ff244300' : '#ff34588c')
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  for (let i=0;i<68;i++) {
    ctx.beginPath()
    for (let x=0;x<=w;x+=2) {
      const t=x/w, k=i/68
      const y=.47+.24*Math.sin(t*15+k*3)+.12*Math.sin(t*24-k*4)+.12*(k-.5)
      ctx.lineTo(x,h*y)
    }
    ctx.stroke()
  }
}).observe(art)
