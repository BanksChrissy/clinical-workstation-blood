// The specimen stamp and the encounter label have separate tap targets.
el('mastEdit').insertAdjacentHTML('afterbegin',glyph('Pencil',18))
el('mastSettings').innerHTML=glyph('Settings',24)
el('mastSettings').onclick=()=>settings()
el('mastEncounter').onclick=()=>navigateTo('Patient')
el('jumpTo').innerHTML=glyph('Jump')
el('jumpTo').onclick=()=>jumpMenu()

function renderBag(){
  const bag=el('bag'), palette=String(lastState.dark)
  if(bag.dataset.dark===palette)return
  const savedLayer=layer, savedInk=ink
  try{
    bag.replaceChildren()
    layer=bag
    // Reverse the two inks so the bag prints directly on the solid banner.
    ink={...ink,red:'currentColor',sheet:'var(--head)'}
    specimenArt(29,7,1.03)
    bag.dataset.dark=palette
  }finally{
    layer=savedLayer
    ink=savedInk
  }
}

function updateHeader(){
  renderBag()
  const c=lastState.c
  const opened=new Date(c.opened).toISOString().slice(11,16)+' UTC'
  const summary=[c.age&&c.age+' yr',c.sex,c.weight&&c.weight+' kg',c.complaint].filter(Boolean).join(' · ')
  const timer=hasNode('timer')?.text
  const elapsed=timer&&timer!=='Start'&&frame.nodes.find(n=>n.k==='text'&&n.y<64&&n.color==='#DDF9F2')?.text
  const caption=c.title||'New encounter'
  const details=(summary||c.title)?'Edit details':'Case details'
  const meta=[opened,elapsed&&(timer==='Pause'?'Timer ':'Paused ')+elapsed,summary].filter(Boolean).join(' · ')
  for(const [id,value] of [['mastTitle',caption],['mastMeta',meta],['mastEditLabel',details]]){
    const node=el(id)
    if(node.textContent!==value)node.textContent=value
  }
  const encounter=el('mastEncounter')
  if(encounter.title!==details)encounter.title=details
  el('jumpTo').hidden=!!screenMode||!jumpReady()
}

// These controls live only in the settings dialog. The station owns both
// actions and records timer changes against the active encounter.
function addMastSettings(){
  const grid=document.createElement('div')
  grid.id='mastPreferences'
  const theme=option('',()=>{send('palette');drawTheme()})
  theme.id='themeSwitch'
  function drawTheme(){
    const dark=lastState.dark
    theme.innerHTML=glyph(dark?'Sun':'Moon',24)+'<span>'+(dark?'Light mode':'Dark mode')+'</span>'
    theme.dataset.tone=dark?'gold':'violet'
  }
  drawTheme()
  grid.append(theme)
  const timer=hasNode('timer')
  if(timer){
    const button=option('',()=>{device.close();send('timer')})
    button.id='timerSwitch'
    button.dataset.tone='teal'
    button.innerHTML=glyph('Clock',24)+'<span>'+htmlText(timer.text)+' timer</span>'
    button.setAttribute('aria-label',timer.text+' encounter timer')
    grid.append(button)
  }
  panel.append(grid)
  if(timer){
    const hint=line('Starting, pausing or resuming the encounter timer adds a timeline entry.')
    hint.className='timerHint'
  }
  device.scrollTop=0
}
