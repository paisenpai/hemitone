const $ = selector => document.querySelector(selector)
const sections = {
  home:['Audio workspace','Sound flows. Formats follow.'],
  library:['Library','Save a copy here to play it again in this browser.'],
  player:['Player','Open a track or choose one from your library.'],
  converter:['Converter','Export up to three minutes of mono or stereo audio.'],
  tools:['Tools','Inspect your local file.'],
  settings:['Settings','Playback and appearance preferences for this browser.']
}

function navigate() {
  const key = location.hash.slice(1)
  const view = Object.hasOwn(sections,key) ? key : 'home'
  $('h1').textContent = sections[view][0]
  $('#intro').textContent = sections[view][1]
  for (const link of document.querySelectorAll('nav a'))
    link.setAttribute('aria-current',link.hash === '#'+view ? 'page' : 'false')
  for (const section of document.querySelectorAll('.sub'))
    section.hidden = section.id !== view+'View'
  $('#drop').hidden = ['library','settings','tools'].includes(view)
  $('#queue').hidden = view !== 'player'
  $('.export').hidden = !['home','converter'].includes(view)
}
function library() {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open('hemora',1)
    request.onupgradeneeded = () => request.result.createObjectStore('files',{autoIncrement:true})
    request.onsuccess = () => resolve(request.result)
    request.onerror = reject
  })
}
function transact(db,mode,action) {
  return new Promise((resolve,reject)=>{
    const tx = db.transaction('files',mode)
    const request = action(tx.objectStore('files'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = reject
  })
}

export function workspace(audio,openFile,current) {
  navigate()
  addEventListener('hashchange',navigate)
  $('#collapse').onclick = () => {
    const closed = document.body.classList.toggle('closed')
    $('#collapse').setAttribute('aria-expanded',String(!closed))
  }
  const speed = $('#speed'), volume = $('#volume'), simple = $('#simple')
  const apply = () => {
    audio.defaultPlaybackRate = audio.playbackRate = Number(speed.value)
    audio.volume = Number(volume.value)
    $('canvas').hidden = simple.checked
  }
  try {
    const prefs = JSON.parse(localStorage.getItem('preferences'))
    if (prefs) {
      speed.value = prefs.speed
      volume.value = prefs.volume
      simple.checked = prefs.simple
    }
    apply()
  } catch { $('#intro').textContent = 'Preferences unavailable. Using session settings.' }
  $('#settingsView').oninput = () => {
    apply()
    try {
      localStorage.setItem('preferences',JSON.stringify({speed:speed.value,volume:volume.value,simple:simple.checked}))
    } catch { $('#intro').textContent = 'Preferences apply for this session only.' }
  }
  let db, valid = false
  const keep = $('#keep'), storage = $('#storage')
  function update(file) {
    valid = Boolean(file)
    keep.disabled = !valid || !db
    $('#inspect').textContent = file ? [file.name,file.type || 'Unknown type',file.size+' bytes',
      audio.duration.toFixed(3)+' seconds',new Date(file.lastModified).toLocaleString()].join(' · ') : 'Open a file to inspect it.'
  }
  async function refresh() {
    const list = $('#tracks')
    list.replaceChildren()
    const ids = await transact(db,'readonly',store=>store.getAllKeys())
    storage.textContent = ids.length ? ids.length+' saved' : 'No saved tracks'
    for (const id of ids) {
      const file = await transact(db,'readonly',store=>store.get(id))
      if (!file) continue
      const row = document.createElement('div')
      const load = document.createElement('button'), remove = document.createElement('button')
      load.textContent = file.name
      load.onclick = () => openFile(file)
      remove.textContent = 'Remove'
      remove.setAttribute('aria-label','Remove saved copy of '+file.name)
      remove.onclick = async () => {
        try {
          await transact(db,'readwrite',store=>store.delete(id))
          await refresh()
        } catch { storage.textContent = 'Unable to remove this copy.' }
      }
      row.append(load,remove)
      list.append(row)
    }
  }
  keep.onclick = async () => {
    keep.disabled = true
    try {
      await transact(db,'readwrite',store=>store.add(current()))
      await refresh()
    } catch { storage.textContent = 'Could not save. Check browser storage space.' }
    finally { keep.disabled = !valid }
  }
  library().then(async connection=>{
    db = connection
    keep.disabled = !valid
    await refresh()
  }).catch(()=>{ storage.textContent = 'Storage unavailable. Open files from Home for this session.' })
  return update
}
