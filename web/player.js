const $ = selector => document.querySelector(selector)
export async function player(audio,open,busy) {
  const {instance:{exports:e}} = await WebAssembly.instantiateStreaming(fetch('./engine.wasm'))
  e.__wasm_call_ctors?.()
  const shuffle = $('#shuffle'), repeat = $('#repeat'), list = $('#queue ol')
  let tracks = [], index = -1, random = false
  function render() {
    list.replaceChildren()
    for (const [i,file] of tracks.entries()) {
      const row = document.createElement('li')
      const play = document.createElement('button')
      play.textContent = file.name
      play.setAttribute('aria-current',String(i===index))
      play.onclick = () => select(i,true)
      row.append(play)
      if (i!==index) {
        const remove = document.createElement('button')
        remove.textContent = 'Remove'
        remove.onclick = () => {
          tracks.splice(i,1)
          if (i<index) index--
          render()
        }
        row.append(remove)
      }
      list.append(row)
    }
    $('#prev').disabled = $('#next').disabled = tracks.length<2
  }
  function select(i,autoplay) {
    index = i
    open(tracks[i])
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({title:tracks[i].name})
    render()
    if (autoplay) audio.play().catch(()=>{})
  }
  function advance(direction) {
    const seed = random ? Math.floor(Math.random()*2147483647) : -1
    const i = e.hemora_next(tracks.length,index,direction,repeat.selectedIndex,seed)
    if (i>=0) select(i,true)
  }
  audio.onended = () => advance(0)
  $('#next').onclick = () => advance(1)
  $('#prev').onclick = () => advance(-1)
  shuffle.onclick = () => {
    random = !random
    shuffle.setAttribute('aria-pressed',String(random))
  }
  document.addEventListener('keydown',event=>{
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('input,select,button,a')) return
    if (event.code==='Space') {
      event.preventDefault()
      $('#play').click()
    }
    if (event.key==='ArrowRight' || event.key==='ArrowLeft')
      audio.currentTime = Math.max(0,audio.currentTime+(event.key==='ArrowRight'?5:-5))
  })
  if ('mediaSession' in navigator) {
    for (const [key,direction] of [['nexttrack',1],['previoustrack',-1]]) {
      try { navigator.mediaSession.setActionHandler(key,()=>advance(direction)) } catch {}
    }
  }
  render()
  return files => {
    if (!files.length || busy()) return
    tracks = files
    select(0,false)
    if (files.length>1) location.hash = 'player'
  }
}
