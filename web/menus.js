const $=id=>document.getElementById(id)

// [label, action, shortcut, disabled]. An array action opens a second menu.
export function menuBar(build) {
  const bar=$('menus'),root=$('fx'),child=$('flyout')
  const labels=Object.keys(build())
  let anchor,parent,timer
  const visible=menu=>menu.matches(':popover-open')
  const items=menu=>[...menu.querySelectorAll('button:enabled')]
  function collapse() {
    clearTimeout(timer)
    root.style.visibility=''
    if(visible(child)) child.hidePopover()
    parent?.setAttribute('aria-expanded','false')
    parent=null
  }
  function close() {
    collapse()
    if(visible(root)) root.hidePopover()
    anchor?.setAttribute('aria-expanded','false')
    anchor=null
  }
  function fill(menu,title,rows) {
    menu.setAttribute('aria-label',title)
    menu.replaceChildren()
    for(const row of rows) {
      if(!row) {
        menu.append(document.createElement('hr'))
        continue
      }
      const [name,action,key,disabled]=row
      const button=document.createElement('button')
      button.setAttribute('role','menuitem')
      button.tabIndex=-1
      button.textContent=name
      button.disabled=!!disabled
      if(key) {
        const hint=document.createElement('kbd')
        hint.textContent=key
        button.append(hint)
      }
      if(Array.isArray(action)) {
        button.setAttribute('aria-haspopup','menu')
        button.setAttribute('aria-expanded','false')
        button.setAttribute('aria-controls','flyout')
        button.onclick=()=>expand(button,name,action,true)
      } else {
        button.onclick=()=>{
          const trigger=anchor
          close()
          trigger?.focus({preventScroll:true})
          action()
        }
      }
      if(menu===root) button.onpointerenter=e=>{
        if(e.pointerType!=='mouse' || innerWidth<550 || button.disabled) return
        clearTimeout(timer)
        timer=setTimeout(()=>{
          if(Array.isArray(action)) expand(button,name,action,false)
          else collapse()
        },140)
      }
      menu.append(button)
    }
  }
  function expand(button,title,rows,focus) {
    collapse()
    parent=button
    parent.setAttribute('aria-expanded','true')
    fill(child,title,rows)
    const r=button.getBoundingClientRect()
    child.showPopover()
    const w=child.offsetWidth
    const first=items(child)[0]
    if(innerWidth<550) {
      const back=document.createElement('button')
      back.textContent='‹  '+title
      back.setAttribute('aria-label','Back to '+root.getAttribute('aria-label'))
      back.setAttribute('role','menuitem')
      back.tabIndex=-1
      back.onclick=()=>{collapse();button.focus()}
      child.prepend(back,document.createElement('hr'))
      child.style.left=root.style.left
      child.style.top=root.style.top
      child.style.maxHeight=root.style.maxHeight
      root.style.visibility='hidden'
    } else {
      child.style.maxHeight=''
      const x=r.right+w+6<innerWidth?r.right:r.left-w>6?r.left-w:innerWidth-w-8
      child.style.left=Math.max(6,x)+'px'
      child.style.top=Math.max(6,Math.min(innerHeight-child.offsetHeight-6,r.top-6))+'px'
    }
    if(focus) first?.focus()
  }
  function open(button,label,last=false) {
    close()
    anchor=button
    button.setAttribute('aria-expanded','true')
    fill(root,label,build()[label])
    const r=button.getBoundingClientRect()
    root.style.maxHeight=(innerHeight-r.bottom-12)+'px'
    root.showPopover()
    root.style.left=Math.max(8,Math.min(r.left,innerWidth-root.offsetWidth-8))+'px'
    root.style.top=(r.bottom+4)+'px'
    root.scrollTop=0
    root.tabIndex=-1
    ;(items(root).at(last?-1:0) || root).focus({preventScroll:true})
  }
  function bind(button,label) {
    button.setAttribute('aria-haspopup','menu')
    button.setAttribute('aria-expanded','false')
    button.onclick=()=>anchor===button?close():open(button,label)
    button.onkeydown=e=>{
      if(['ArrowUp','ArrowDown'].includes(e.key)) {
        e.preventDefault()
        open(button,label,e.key==='ArrowUp')
      } else if(['ArrowLeft','ArrowRight'].includes(e.key)) {
        e.preventDefault()
        cycle(label,e.key==='ArrowLeft'?-1:1,false)
      }
    }
  }
  function cycle(label,direction,show) {
    const i=(labels.indexOf(label)+direction+labels.length)%labels.length
    const next=bar.children[i]
    next.focus()
    next.scrollIntoView({block:'nearest',inline:'nearest'})
    if(show) open(next,labels[i])
  }
  for(const label of labels) {
    const el=document.createElement('button')
    el.textContent=label
    el.setAttribute('role','menuitem')
    bind(el,label)
    el.onpointerenter=e=>{
      if(anchor && anchor!==el && e.pointerType==='mouse') open(el,label)
    }
    bar.append(el)
  }
  bind($('effects'),'Effect')
  child.onpointerenter=()=>clearTimeout(timer)
  root.onscroll=collapse
  for(const menu of [root,child]) menu.onkeydown=e=>{
    const buttons=items(menu)
    const i=buttons.indexOf(document.activeElement)
    const index={ArrowDown:i+1,ArrowUp:i-1,Home:0,End:buttons.length-1}[e.key]
    if(typeof index==='number') buttons[(index+buttons.length)%buttons.length]?.focus()
    else if(menu===child && ['ArrowLeft','Escape'].includes(e.key)) {
      const button=parent
      collapse()
      button?.focus()
    } else if(e.key==='Escape' || e.key==='Tab') {
      anchor?.focus()
      close()
      if(e.key==='Tab') return
    } else if(e.key==='ArrowRight' && e.target.hasAttribute('aria-haspopup')) e.target.click()
    else if(['ArrowLeft','ArrowRight'].includes(e.key)) cycle(root.getAttribute('aria-label'),e.key==='ArrowLeft'?-1:1,true)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  document.addEventListener('pointerdown',e=>{
    if(anchor && !e.target.closest('#fx,#flyout,#menus,#effects')) close()
  },true)
  bar.onscroll=()=>{if(anchor && !bar.contains(anchor)) close()}
  window.addEventListener('resize',close)
  window.addEventListener('blur',close)
}
