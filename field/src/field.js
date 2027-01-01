
// Right-hand navigation and fast sheets for the existing Blood station engine.
const desk=one('#desk'), mast=one('#mast'), rail=one('#rail'), mount=one('#railMount')
const railScroll=one('#railScroll'), railList=one('#railList'), tapZero=one('#tapZero')
const shade=one('#scrim'), root=document.documentElement
let screenMode='', modeKey='', keepTraditional=false, editingInline=false
let lastState, routing=false, restoreRail=true, railBottom=0, railOpen=false, beforeDrawerY=0
const pagePositions=new Map(), pausedInputs=new Map()
const fieldGlyphs={
 ...paths,
 Overview:'M3 10 12 3 21 10V21H15V14H9V21H3Z',
 Actions:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
 Freestyle:'M3 6.5 12 2l9 4.5-9 4.6zM3 12l9 4.6 9-4.6M3 17.5l9 4.5 9-4.5',
 RepeatBlock:'M14 6V3H3v12h3M9 9h12v12H9zM12 15h6m-3-3v6',
 RemoveBlock:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 Temp:'M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0ZM12 17V9m0 8h.1M18 5h2m-2 4h2',
 Procedure:'M4 15 14 5l5 5L9 20H4zM7 12l2 2m1-5 2 2m0-8 9 9m-5-5 4-4m-2-2 5 5M4 20l-2 2',
 BGL:'M12 2C10 6 4.5 11 4.5 15A7.5 7.5 0 0 0 19.5 15C19.5 11 14 6 12 2ZM9 15c0 1.5 1.5 3 3 3',
 Clock:'M12 3A9 9 0 1 1 11.99 3M12 7V12L15 15',
 Timeline:'M6 4a2 2 0 1 0 .01 0M6 16a2 2 0 1 0 .01 0M6 8v8M12 6h9M12 12h6M12 18h9',
 Trend:'M3 4v16h18M6 15l4-5 4 2 6-7',
 Settings:'M3 6h7m4 0h7M3 12h2m4 0h12M3 18h11m4 0h3M10 4h4v4h-4zM5 10h4v4H5zM14 16h4v4h-4z',
 Worksheets:'M5 4h3m8 0h3v17H5V4M9 3h6v4H9zM9 11h6m-6 4h4',
 Moon:'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
 Sun:'M12 7A5 5 0 1 1 11.99 7M12 1V3M12 21V23M1 12H3M21 12H23M4 4L6 6M18 18L20 20M4 20L6 18M18 6L20 4',
 Menu:'M3 5h18M3 12h18M3 19h18',
 Close:'M5 5l14 14M19 5 5 19',
 Pencil:'m4 16 13-13 4 4-13 13-5 1zM14 6l4 4',
 Add:'M12 4v16M4 12h16',
 Check:'M4 12l5 5L20 6',
 Search:'M10 3a7 7 0 1 1-.01 0M15 15l6 6',
 Jump:'M4 6h16M4 12h16M4 18h16M2 6h.1M2 12h.1M2 18h.1',
 Fold:'m6 9 6 6 6-6',
 File:'M5 3h10l4 4v14H5zM14 3v6h5M9 13h6M9 17h4',
 Import:'M12 2v13m-5-5 5 5 5-5M4 14v6h16v-6',
 Last:'M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l3 2',
 Handoff:'M3 7h17l-4-4m4 14H3l4 4',
 ECG:'M3 4H21V19H3ZM3 12H7L9 8 13 16 15 12H21',
 Patient:'M12 3A4 4 0 1 1 11.99 3M4 21V19Q4 14 12 14T20 19V21',
 Workup:'M4 3H2v5a6 6 0 0 0 12 0V3h-2M8 14v1a6 6 0 0 0 12 0v-3M20 8a2 2 0 1 0 .01 0',
 Archive:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
 Pin:'M8 3h8l-1 6 4 4v2H5v-2l4-4zM12 15v7'
}
function glyph(name,size=22){
  return '<svg class="fg" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(name==='Arrest'?1.55:1.8)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+fieldGlyphs[name]+'"/></svg>'
}
function htmlText(raw){return String(raw??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function el(id){return document.getElementById(id)}
function viewWidth(){return width-(width>=910?208:0)}
function viewBounds(rows){return (width>=910?208:0)+' 0 '+viewWidth()+' '+rows}
function setCanvasHeight(){
  document.body.style.height=screenMode?'auto':Math.ceil(frame.height*scale)+'px'
}
const rails=[
  ['Cases','Saved cases','Cases'],['Library','Field guide','Library'],['Operations','Operations','Operations'],
  ['Handoff','Handoff','Handoff'],['Forms','All forms','File'],['Sheets','Worksheets','Worksheets'],
  ['Calculator','Calculator','Calculator'],['Scores','Scores','Scores'],['Workup','Workup','Workup'],
  ['Patient','Patient history','Patient'],['ECG','ECG','ECG'],['Note','Add note','Notes'],['Freestyle','Freestyle','Freestyle'],
  ['Resuscitation','Arrest','Arrest'],['Timeline','Timeline','Timeline'],['Body','Assessment','Survey'],
  ['Procedure','Procedure','Procedure'],['Medication','Medications','Medication'],['Vitals','Vitals','Vitals']
]
fieldGlyphs.Survey='M12 2.5a3.5 3.5 0 1 1-.01 0M3 9l6 3v3l-2 7m14-13-6 3v3l2 7M9 15h6'
fieldGlyphs.Back='M15.5 4.5 8 12l7.5 7.5'
fieldGlyphs.Compass='M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM15.5 8.5l-2.3 4.7-4.7 2.3 2.3-4.7Z'
fieldGlyphs.Notes='M5 20h15M4 16l1-4 10.5-10.5 4 4L9 16l-5 1zM13 4l4 4'
fieldGlyphs.Lungs='M12 2v7M8 6C5 6 2 14 2 18c0 4 5 2 7 0 1-2 1-7 0-10ZM16 6c3 0 6 8 6 12 0 4-5 2-7 0-1-2-1-7 0-10ZM9 11l3-3 3 3'
fieldGlyphs.Energy='M13 2 4 14h7l-1 8 10-13h-8z'
fieldGlyphs.Staff='M3 20v-2c0-5 12-5 12 0v2M9 11a4 4 0 1 1 0-8 4 4 0 1 1 0 8ZM19 7v8m-4-4h8'
fieldGlyphs.Bandage='m3 14 11-11q2-2 4 0l3 3q2 2 0 4L10 21q-2 2-4 0l-3-3q-2-2 0-4ZM7 10l7 7m-4-10 7 7m-6-2h.1m1-1h.1m0 2h.1m1-1h.1'
fieldGlyphs.Lab='M8 3h8m-6 0v7L4 19q-1 2 1 2h14q2 0 1-2l-6-9V3M8 14h8'
fieldGlyphs.Head='M10 22v-3H6v-5H3l3-5a7 7 0 1 1 12 6v7M11 10h5m-2.5-2.5v5'
fieldGlyphs.Forms='M6 3h14v15H6zM3 7v14h13M9 7h8m-8 4h8m-8 4h4'
fieldGlyphs.Operations='M2 6h12v12H8m-4 0H2V6zm12 4h4l4 5v3h-2m-4 0h-2M6 20a2 2 0 1 1 0-4 2 2 0 1 1 0 4zm12 0a2 2 0 1 1 0-4 2 2 0 1 1 0 4zM6 11h4m-2-2v4'
fieldGlyphs.Folder='M3 20V5h7l2 3h9v12ZM9 14h6m-3-3v6'
fieldGlyphs.Watch='M12 5a8 8 0 1 1-.01 0M10 2h4m-2 0v3m6 2 2-2m-8 8 3-4'
fieldGlyphs.Eye='M2 12Q12 -2 22 12Q12 26 2 12ZM12 9a3 3 0 1 1-.01 0'
fieldGlyphs.Infant='M4 10a8 8 0 0 1 16 0q4 3 0 5a8.5 8.5 0 0 1-16 0q-4-2 0-5ZM12 3q-3 4 1 4M9 11h.2m5.6 0h.2m-5 4q2 2 4 0'
fieldGlyphs.Speech='M3 4h18v13H10l-6 4v-4H3ZM7 9h10m-10 4h6'
fieldGlyphs.Levels='M4 3v18m8-18v18m8-18v18M1 8h6m2 8h6m2-5h6'
// Anatomical heart, shared by the red quick action, drawer and heading.
fieldGlyphs.Arrest='M8.6 7.4C7 3.3 12.4 1.4 15.3 4.5L16.8 7M10.5 3.5 10 1.7M13.1 3.2 13.5 1.4M15.3 4.5 17 3M5.3 9 4.6 5.6 7 5.1 7.9 8M11.4 10.6C12.5 7.4 16.3 6.8 20.2 7.2L20.3 10C18.7 9.9 17.1 10 16 10.5M11.2 10.8C10.4 7.9 6.9 6.6 4.6 9.7C1 14.7 7.6 21.3 17.6 22.1C22 22.4 20.8 14.6 17.6 11.6C16 10 13.7 9.7 11.2 10.8ZM7.1 13.4Q10 13.3 11.2 10.8C11.6 14.9 14.3 15 15.3 19M12.4 14.1 10.4 16.9'
Object.assign(fieldGlyphs,{
  PauseRing:'M12 2.5a9.5 9.5 0 1 1-.01 0M9.5 8v8m5-8v8',
  StopRing:'M12 2.5a9.5 9.5 0 1 1-.01 0M8.5 8.5h7v7h-7Z',
  PulseHeart:'M12 21 4 13C-3 6 7 0 12 7 17 0 27 6 20 13ZM3 12h5l2-3 3 6 2-3h6',
  NoPulse:'M12 21 4 13C-3 6 7 0 12 7 17 0 27 6 20 13ZM3 12h18',
  Warning:'M10.3 4Q12 1 13.7 4L22 18Q23 21 20 21H4Q1 21 2 18ZM12 9v4m0 4h.05',
  MapPin:'M20 10q0 5-8 12Q4 15 4 10a8 8 0 1 1 16 0ZM12 7a3 3 0 1 1-.01 0',
  LockBox:'M4 10h16v11H4zM7 10V7a5 5 0 0 1 10 0v3m-5 4v3',
  Certified:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6',
  Tag:'M3 3h10l9 9-10 10-9-9ZM8 7a1.2 1.2 0 1 1-.01 0',
  AirwayTube:'M4 3h8v4H4zM6 7v6a8 8 0 0 0 8 8h4v-4h-4a4 4 0 0 1-4-4V7m8 8v8m3-7v6',
  Neck:'M7 3q4 4 10 0M8 5v7Q8 15 2 16v5m14-16v7q0 3 6 4v5M6 17l6 2 6-2',
  Abdomen:'M5 3q3 6 0 12l1 6m13-18q-3 6 0 12l-1 6M6 7q6 3 12 0M6 17l6 3 6-3m-6-4.5h.1',
  Pelvis:'M11 9C8 8 6 3 3 6q-3 5 3 8l2 5q4 3 4-1 0 4 4 1l2-5q6-3 3-8c-3-3-5 2-8 3zM9 9l3 6 3-6m-3 6v3',
  Elbow:'M5 2v12q0 6 5 6h11v-4l-10-1V2M8 12v5l5 1',
  Leg:'M7 2l2 9-1 5 1 6h4l1-9 2-11M9 11q2-2 5 0',
  Plans:'M5 4h14v17H5zM8 2h8v4H8zM8 14l3 3 5-6'
})
fieldGlyphs.Heart='M12 21 4 13C-3 6 7 0 12 7 17 0 27 6 20 13Z'
fieldGlyphs.IV='M12 2v2m-5 0h10v13H7Zm0 8h10m-5 5v3q0 3 4 1m-6-13h4m-2-2v4'
fieldGlyphs.Hand='M7 13V5q1.5-3 3 0v6-8q1.5-2.5 3 0v8-7q1.5-2 3 0v8-5q1.5-2 3 0v8a7 7 0 0 1-13 4l-4-6q0-3 3-1l2 2'
fieldGlyphs.Foot='M6 3v9l-3 6q-1 4 4 3l13-2q3-3-1-4l-5-2-1-10M9 14h.2'
fieldGlyphs.FormsBook='M5 5v16h15V5H5ZM8 2h9M9 10h7m-7 4h7m-7 4h4'
const toneFor={Vitals:'teal',BGL:'teal',Trends:'teal',ECG:'teal',Medication:'gold',QuickMed:'gold',Calculator:'gold',Procedure:'plum',Sheets:'plum',Resuscitation:'red',Body:'blue',Workup:'blue',Patient:'blue',Scores:'violet',Note:'ink',Operations:'rust',Forms:'ink',Library:'pine',Handoff:'pine',Cases:'pine',Timeline:'ink'}
toneFor.Freestyle='violet'
const backStep=el('backStep'),railHome=el('railHome')
backStep.innerHTML=glyph('Back',27)
railHome.innerHTML=glyph('Overview',22)+'<span>Home</span>'
railHome.onclick=e=>{e.stopPropagation();navigateTo('Overview')}
railList.innerHTML=rails.map(([dest,name,ic])=>'<button type="button" data-route="'+dest+'" data-tone="'+toneFor[dest]+'" aria-label="'+name+'" title="'+name+'"><i>'+glyph(ic,22)+'</i><span>'+name+'</span></button>').join('')
let activeRail=''
function updateRail(next){
  if(activeRail===next)return
  activeRail=next
  for(const btn of [...railList.children,railHome]){
    if(btn.dataset.route===next)btn.setAttribute('aria-current','page')
    else btn.removeAttribute('aria-current')
  }
}
function positionRail(){
  if(rail.hidden || !railScroll.clientHeight)return
  const room=railScroll.clientHeight, cols=railList.clientWidth>=346?2:1
  const total=Math.ceil(rails.length/cols)
  const rows=Math.max(1,Math.min(total,Math.floor(room/44)))
  const step=Math.max(44,Math.min(cols===2?94:70,room/rows))
  railList.style.setProperty('--navRow',step+'px')
  railScroll.scrollTop=railScroll.scrollHeight-room-railBottom
}
function viewportSizing(){
  const view=window.visualViewport
  const top=view?.offsetTop||0, room=view?.height||innerHeight
  root.style.setProperty('--visible-top',Math.round(top)+'px')
  root.style.setProperty('--visible-height',Math.floor(room)+'px')
  root.style.setProperty('--keyboard',Math.max(0,Math.round(innerHeight-top-room))+'px')
  root.classList.toggle('typing',innerHeight-room>135)
  requestAnimationFrame(positionRail)
}
railScroll.addEventListener('scroll',()=>{
  if(railOpen && railScroll.clientHeight && !restoreRail)
    railBottom=Math.max(0,railScroll.scrollHeight-railScroll.clientHeight-railScroll.scrollTop)
},{passive:true})
function refreshRail(){
  const modal=promptBox.open?promptBox:device.open?device:null
  if(mount.parentElement!==(modal||document.body))(modal||document.body).append(mount)
  mount.classList.toggle('revealed',railOpen)
  root.classList.toggle('drawerOpen',railOpen)
  rail.hidden=!railOpen
  shade.hidden=!railOpen
  const label=railOpen?'Close navigation':'Show navigation'
  tapZero.setAttribute('aria-label',label)
  tapZero.title=label
  tapZero.setAttribute('aria-expanded',String(railOpen))
  if(tapZero.dataset.label!==label){
    tapZero.innerHTML=glyph(railOpen?'Close':'Menu',25)
    tapZero.dataset.label=label
  }
  for(const node of [desk,mast,canvas])node.inert=railOpen
  for(const box of [device,promptBox]){
    for(const node of box.children)if(node!==mount)node.inert=box.open&&railOpen
  }
  if(railOpen){
    restoreRail=true
    positionRail()
    requestAnimationFrame(()=>{positionRail();restoreRail=false})
  }
  syncBack()
}
function showRail(open){
  const wasOpen=railOpen
  if(open&&!wasOpen)beforeDrawerY=scrollY
  railOpen=open
  if(open){
    const field=document.activeElement
    if(field && field.matches('input, textarea, select'))field.blur()
  }
  refreshRail()
  if(wasOpen&&!open)scrollTo(0,beforeDrawerY)
}
shade.addEventListener('wheel',e=>e.preventDefault(),{passive:false})
tapZero.onclick=e=>{e.stopPropagation();showRail(!railOpen)}
shade.onclick=e=>{e.stopPropagation();showRail(false)}
backStep.onclick=e=>{e.stopPropagation();returnToPrevious()}
railList.onclick=e=>{const b=e.target.closest('button[data-route]');if(b){e.stopPropagation();navigateTo(b.dataset.route)}}
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&railOpen){e.preventDefault();e.stopPropagation();showRail(false);tapZero.focus({preventScroll:true})}
},true)
for(const modal of [device,promptBox]){
  const mo=new MutationObserver(()=>{if(!modal.open)railOpen=false;refreshRail()})
  mo.observe(modal,{attributes:true,attributeFilter:['open']})
}
window.visualViewport?.addEventListener('resize',viewportSizing)
window.visualViewport?.addEventListener('scroll',viewportSizing)
window.addEventListener('resize',viewportSizing)
viewportSizing()
// Returning to an untouched field resumes typing without submitting the value.
function editKey(n){
  const o=lastState
  return [o.c.opened,o.screen,o.edit,o.worksheet,o.vital_edit,o.encounter.current,o.tool,o.item,o.exam.part,n.sub,n.act].join('|')
}
function resumeEntry(n){
  const k=editKey(n)
  if(!pausedInputs.has(k))return
  const held=pausedInputs.get(k); pausedInputs.delete(k)
  if(n.text===held.before){
    if(!clock.hidden)stamp.value=held.value.replace(' ','T')
    else input.value=held.value
  }
}
function discardModal(){
  if(promptBox.open){
    if(editing && !editing.opts.length && enteredValue()!==editing.text)
      pausedInputs.set(editKey(editing),{before:editing.text,value:enteredValue()})
    endSpeech();promptBox.close()
  }
  if(device.open)device.close()
}
function beforeStep(act){
  if(!frame)return
  if(act==='import'||act==='confirm:new'||act.startsWith('confirm:restore:')){
    pagePositions.clear();pausedInputs.clear();keepTraditional=false
  }
  checkLocationBefore(act)
  if(!routing&&/^(go:|guide:open|guide:agency|case:forms|care:new:|note$)/.test(act))freeOpen=false
  if(act.startsWith('go:')||act==='sheet:back'||act==='sheet:open:3')keepTraditional=false
}
function afterStep(act){
  lastState=JSON.parse(frame.state)
  checkLocationAfter(act)
  if((act==='sheet:complete'||act==='sheet:record')&&frame.notice.startsWith('Worksheet saved')){
    pagePositions.delete('Procedure');keepTraditional=false
  }
  if(act==='saveVitals'&&frame.section!=='Vitals')pagePositions.delete('Vitals')
}
function hasNode(action){return frame.nodes.find(n=>n.act===action)}
function routeShortcut(n){
  if(n.act==='go:Treatment'){navigateTo('Sheets');return true}
  if(n.act==='go:Overview'){navigateTo('Overview');return true}
  return false
}
function currentRoute(){
  if(typeof freeOpen!=='undefined'&&freeOpen)return 'Freestyle'
  if(frame.section==='Treatment')return lastState.worksheet===4?'Procedure':'Sheets'
  if(frame.section==='Timeline'&&lastState.encounter.note_first&&!lastState.edit)return 'Note'
  if(frame.section==='Handoff'&&lastState.encounter.panel==='forms')return 'Forms'
  if(frame.section==='Workup' && lastState.exam.tab===2)return 'Body'
  return frame.section
}
function stepIfAvailable(action,value,index){
  if(hasNode(action))send(action,value,index)
  else inform('That action is unavailable in the current record.')
}
function goField(route){
  if(!frame)return
  const from=currentRoute()
  pagePositions.set(from,scrollY)
  discardModal();showRail(false)
  keepTraditional=false
  routing=true
  let toFocus=null, jump=0
  try {
    if(typeof freeOpen!=='undefined')freeOpen=route==='Freestyle'
    if(route==='Freestyle'){
      homeGroup='';freePicking=false;modeKey=''
      send('go:Overview')
    }
    else if(route==='Sheets'||route==='Operations'){
      send(route==='Sheets'?'go:Treatment':'go:Operations')
      if(hasNode('sheet:back'))send('sheet:back')
    }
    else if(route==='Procedure'){send('go:Treatment');send('sheet:open:3')}
    else if(route==='BGL'){send('go:Vitals');toFocus='glucose'}
    else if(route==='Trends'){send('go:Vitals');if(hasNode('v:0'))send('trend')}
    else if(route==='Body'||route==='Primary'||route==='Review'||route.startsWith('region/')){
      send('go:Workup');send('exam:tab:'+(route==='Primary'?1:route==='Review'?3:2))
      if(route.startsWith('region/'))send('exam:region:'+route.split('/')[1])
      if(route==='Body'&&lastState.exam.part!==13)send('exam:region:13')
    }
    else if(route==='Timeline'){
      send('go:Timeline')
      if(lastState.edit&&hasNode('closeEdit'))send('closeEdit')
      if(lastState.encounter.note_first&&hasNode('case:note'))send('case:note')
    }
    else if(route==='Note'){send('note');jump=hasNode('f:2')?.y||0}
    else if(route==='Forms'){send('case:forms')}
    else if(route==='Agency'){send('guide:agency')}
    else if(route==='Guide'){send('guide:open')}
    else if(route==='QuickMed'){send('go:Medication');send('drug:other')}
    else if(route.startsWith('score/')){
      send('go:Scores')
      const name=route.split('/')[1], i=hasNode('tool')?.opts.indexOf(name)
      if(i>=0&&hasNode('tool').text!==name)send('tool',name,i)
    }
    else if(route.startsWith('sheet/')||route.startsWith('ops/')){
      send(route.startsWith('ops/')?'go:Operations':'go:Treatment')
      send('sheet:open:'+Number(route.split('/')[1]))
    }
    else if(route.startsWith('form/'))send('case:form:'+Number(route.split('/')[1]))
    else if(route.startsWith('event/')){send('go:Timeline');send('open:'+Number(route.split('/')[1]))}
    else if(route.startsWith('patient/')){
      send('go:Patient')
      const n=hasNode(route.split('/')[1])
      if(n){jump=n.y;activate(n)}
    }
    else if(route.startsWith('care/')){send('go:Handoff');send('care:new:'+Number(route.split('/')[1]))}
    else if(route==='Handoff'){
      send('go:Handoff')
      if(hasNode('hand:home'))send('hand:home')
      else if(hasNode('case:back'))send('case:back')
    }
    else send('go:'+route)
  } finally {routing=false}
  const restore=route===currentRoute() && !['Overview','Timeline','Sheets','Body'].includes(route)
  const y=jump?Math.max(0,jump*scale-120):restore?pagePositions.get(route)||0:0
  if(jump&&screenMode==='workspace')revealNode(hasNode(route==='Note'?'f:2':route.split('/')[1]))
  else scrollTo(0,y)
  if(toFocus){
    if(typeof selectFastTab==='function')selectFastTab('core')
    const t=el(toFocus)
    if(t){t.focus({preventScroll:true});t.scrollIntoView({block:'center'})}
  }
}
el('homeMark').onclick=()=>navigateTo('Overview')
function navButton(destination,caption,ic,cls='plain'){
  return '<button type="button" data-to="'+destination+'" class="'+cls+'">'+(ic?glyph(ic):'')+'<span>'+htmlText(caption)+'</span></button>'
}
function opButton(op,caption,ic,cls='plain'){
  return '<button type="button" data-op="'+op+'" class="'+cls+'">'+(ic?glyph(ic,19):'')+htmlText(caption)+'</button>'
}
function groupTitle(title,action=''){
  return '<div class="groupHead"><h2>'+title+'</h2><b></b>'+action+'</div>'
}
function titleRow(caption,action=''){
  return '<div class="titleRow"><h1>'+caption+'</h1>'+action+'</div>'
}
function eventsList(rows){
  return rows.map(n=>{
    let title=n.text.slice(8).trim(), detail=n.sub
    const p=detail.match(/(?:^|[\s])Procedure: ([^\n]+)/)
    if(p&&title.startsWith('Procedure')){detail=title;title=p[1]}
    return '<button class="recent" data-to="event/'+Number(n.act.slice(5))+'"><time>'+htmlText(n.text.slice(0,8))+'</time><i></i><div><strong>'+htmlText(title)+'</strong><span>'+htmlText(detail)+'</span></div></button>'
  }).join('')
}
function storageLabel(){
  return !writable?'Temporary':writing?'Saving…':offlineReady?'Offline ready':'On device'
}
// Read the engine's ordered, amended and non-voided list without navigating
// the active station. A glucose-only set should never inherit an older pulse.
function latestReading(source){
  const row=source.nodes.find(n=>n.k==='row'&&n.act.startsWith('open:'))
  if(!row)return ''
  const id=Number(row.act.slice(5))
  const evt=lastState.c.events.findLast(e=>e.kind==='Vitals'&&(e.id===id||e.target===id)&&e.detail===row.sub)
  const v=evt?.vitals
  const cells=[]
  if(v){
    const bp=(v.sbp||v.dbp)?(v.sbp||'—')+'/'+(v.dbp||'—'):''
    for(const [label,value,unit] of [
      ['Heart rate',v.hr,'bpm'],['SpO₂',v.spo2,'%'],['Blood pressure',bp,'mmHg'],
      ['Respirations',v.rr,'/min'],['Blood glucose',v.glucose,v.glucose_unit],
      ['EtCO₂',v.etco2,'mmHg'],['Temperature',v.temp,'°C'],['Pain',v.pain,'/10'],
      ['MAP',v.map,'mmHg'],['Refill',v.refill,'sec'],['Flow',v.flow,'L/min']
    ]){
      if(value)cells.push('<span class="sample"><span>'+label+'</span><b>'+htmlText(value)+'</b><small>'+htmlText(unit)+'</small></span>')
    }
  }
  return groupTitle('Latest set',navButton('Trends','Trends','Trend','inlineBtn'))+
    '<button class="snapshot" data-to="event/'+id+'">'+(cells.join('')||htmlText(row.sub))+'</button>'+
    '<div class="readingDate">'+htmlText(row.text)+' UTC</div>'
}
function overview(){
  const c=lastState.c
  const rows=frame.nodes.filter(n=>n.k==='event'&&n.act.startsWith('open:'))
  const v=Object.values(lastState.vit).some(Boolean)
  const proc=lastState.sheets.drafts.some(d=>d.title==='Procedure'&&d.values.some(Boolean))
  const quick=[
    ['Vitals','Vitals','Vitals',v],['Medication','Medication','Medication'],['Procedure','Procedure','Procedure',proc],
    ['Body','Assessment','Survey'],['ECG','ECG','ECG'],['Resuscitation','Arrest','Arrest'],
    ['Note','Add note','Notes'],['Freestyle','Freestyle','Freestyle',freeBlocks.length],['Calculator','Calculator','Calculator']
  ]
  const quickButtons=quick.map(([go,label,ic,edited])=>'<button class="quickCard" data-to="'+go+'" data-tone="'+toneFor[go]+'">'+glyph(ic,30)+'<span>'+label+'</span>'+(edited?'<small>Draft</small>':'')+'</button>').join('')
  let snapshot=''
  if(c.events.some(e=>e.kind==='Vitals')){
    snapshot=latestReading(call({state,act:'go:Vitals',value:'',index:0,now:Date.now(),width,resource:'',payload:''}))
  }
  const status='<div class="storage"><i></i><span id="saveLabel">'+storageLabel()+'</span></div>'
  const groups=homeCategories.map(([head,icon,tone],i)=>
    '<button class="taskJump" data-jump="group'+i+'" data-tone="'+tone+'">'+glyph(icon,23)+'<span>'+head+'</span></button>').join('')
  return titleRow('<span id="homeHeading" tabindex="-1">Home</span>',status)+
    '<div class="toolSearch">'+glyph('Search',22)+'<input type="search" id="searchTools" aria-label="Find a tool" autocomplete="off" autocorrect="off" placeholder="Find a tool, form or score">'+
    '<button data-op="clearSearch" type="button" aria-label="Clear search" hidden>'+glyph('Close',19)+'</button></div>'+
    '<div class="homeGrid" id="homeGrid"><section class="quickZone">'+
    groupTitle('Quick entry')+'<div class="quickGrid">'+quickButtons+'</div>'+
    groupTitle('Browse by task')+'<div class="jumpGrid">'+groups+'</div></section>'+
    '<section class="caseZone">'+
    snapshot+groupTitle('Timeline',navButton('Timeline','View all',null,'inlineBtn'))+
    (rows.length?'<div class="eventTable">'+eventsList(rows.slice(0,2))+'</div>':'<div class="emptyLog">'+glyph('Timeline',29)+'<div><strong>No events yet</strong><div>Recorded entries appear here.</div></div></div>')+
    '<div class="recordLinks">'+navButton('Cases','Cases','Cases')+navButton('Handoff','Handoff','Handoff')+
    navButton('Library','Field guide','Library')+opButton('import','Import','Import')+'</div>'+
    '<p class="localNotice">Fictional encounters only. Data is stored locally without encryption.</p>'+
    '</section></div>'+toolsView()
}
const glucodes=['mg/dL','mmol/L']
const vKeys=['hr','sbp','dbp','spo2','rr','etco2','temp','pain','glucose','glucose_unit','oxygen','flow','map','refill','eye','verbal','motor','notes','rass','nihss','race']
function editInput(label,act,val,unit='',type='text',attrs=''){
  const inputType=type==='num'?'text':type
  const mod=type==='num'?'inputmode="decimal" enterkeyhint="next"':''
  const control=type==='memo'?'<textarea rows="3" data-set="'+act+'" '+attrs+'>'+htmlText(val)+'</textarea>':
    '<input autocomplete="off" type="'+inputType+'" '+mod+' value="'+htmlText(val)+'" data-set="'+act+'" '+attrs+'>'
  return '<label class="boxField '+(type==='num'?'numberField':'')+'"><span>'+label+(unit?'<em>'+unit+'</em>':'')+'</span>'+control+'</label>'
}
function selectField(label,act,value,options){
  const opts=options.includes(value)?options:[...options,value]
  return '<label class="boxField"><span>'+label+'</span><select data-set="'+act+'">'+opts.map(x=>'<option value="'+htmlText(x)+'"'+(value===x?' selected':'')+'>'+htmlText(x||'—')+'</option>').join('')+'</select></label>'
}
function timeField(label,act,val){
  return '<div class="timeLine">'+editInput(label,act,val.replace(' ','T'),'UTC','datetime-local','step="1"')+opButton('now','Now','Clock')+'</div>'
}
function glucoseField(v){
  const type=glucodes.map(unit=>'<button class="plain" data-unit="'+unit+'" aria-pressed="'+(v.glucose_unit===unit)+'">'+unit+'</button>').join('')
  return '<div id="bglBlock"><div class="glucoseLine">'+editInput('Blood glucose','v:8',v.glucose,'BGL','num','id="glucose" placeholder="—"')+
    '<div class="bglSwitches"><div class="switches">'+['LO','HI'].map(code=>'<button class="plain" data-reading="'+code+'" aria-pressed="'+(v.glucose===code)+'">'+code+'</button>').join('')+
    '</div><div class="switches">'+type+'</div></div></div></div>'
}
const moreVitals=[
 ['Temperature',6,'°C'],['Pain',7,'0–10'],['Oxygen device',10,'','text'],['Flow',11,'L/min'],['MAP',12,'mmHg'],['Refill',13,'sec'],
 ['GCS eyes',14,['','1','2','3','4','NT']],['GCS verbal',15,['','1','2','3','4','5','NT']],['GCS motor',16,['','1','2','3','4','5','6','NT']],
 ['RASS',18,['','-5','-4','-3','-2','-1','0','+1','+2','+3','+4','NT']],['NIHSS',19,''],['RACE',20,['','0','1','2','3','4','5','6','7','8','9']]
]
function updateGlucose(){
  const v=lastState.vit
  for(const b of desk.querySelectorAll('[data-reading]'))b.setAttribute('aria-pressed',String(b.dataset.reading===v.glucose))
  for(const b of desk.querySelectorAll('[data-unit]'))b.setAttribute('aria-pressed',String(b.dataset.unit===v.glucose_unit))
}


// Generic free entry is independent of the optional worksheet library.
const procSuggestions=['12-lead ECG','Airway suction','Bag-valve-mask ventilation','BiPAP','Blood product transfusion','Cardioversion','CPAP','Defibrillation','Endotracheal intubation','Glucose check','Hemorrhage control','Intraosseous access','IV access','Nebulizer treatment','Needle decompression','Oxygen administration','Physical restraint','Splinting','Supraglottic airway','Tourniquet','Transcutaneous pacing','Ventilator management','Wound care']
function procedureDraft(){
  return lastState.sheets.drafts.find(d=>d.area==='Treatment'&&d.title==='Procedure'&&d.target===lastState.sheets.editing)
}
function suggestions(all=false){
  const name=el('procName'),list=el('procList');if(!name)return
  const q=name.value.trim().toLowerCase()
  const matches=procSuggestions.filter(s=>all||(q.length>0&&s.toLowerCase().includes(q)&&s.toLowerCase()!==q))
  list.innerHTML=matches.map(s=>'<button type="button" role="option" data-suggest="'+htmlText(s)+'">'+htmlText(s)+'</button>').join('')
  list.hidden=!matches.length
  name.setAttribute('aria-expanded',String(!list.hidden))
  list.scrollTop=0
}
function hideSuggestions(){
  if(el('procList')){
    el('procList').hidden=true
    el('procName').setAttribute('aria-expanded','false')
  }
}
const toolGroups=[
 ['Frequently used', [['Vitals','Vitals'],['Freestyle','Freestyle'],['BGL','Blood glucose · BGL'],['Procedure','Free-entry procedure'],['Medication','Medications'],['QuickMed','Other drug or fluid'],['Body','Body map'],['Trends','Vital trends'],['Timeline','Timeline'],['Note','Add note'],['Resuscitation','Arrest'],['ECG','ECG'],['Calculator','Calculator']]],
 ['History & assessment',[['Patient','Case details'],['patient/complaint','Presenting concern'],['patient/history','History'],['patient/allergies','Allergies'],['patient/medications','Home medications'],['Primary','Primary survey'],['Workup','Workup'],['Review','Findings & differential']]],
 ['Clinical scores',['RACE','BNP','NIHSS','Apgar','GCS','RASS','MSE'].map(t=>['score/'+t,t])],
 ['Body regions',['Head','Neck','Chest','Abdomen','Pelvis','Right arm','Left arm','Right hand','Left hand','Right leg','Left leg','Right foot','Left foot'].map((t,i)=>['region/'+i,t])],
 ['Procedure worksheets', ['Intubation','Oxygen / ventilation','Vascular access','Procedure','Management plan','Note worksheet','Needle decompression','Defibrillation','Synchronized cardioversion','Transcutaneous pacing','12-lead ECG','Supraglottic airway','Hemorrhage control','Splinting / stabilization','Cervical stabilization','First response / release','Needle cricothyrotomy','Noninvasive ventilation','Patient restraint','Tracheostomy replacement','Traction splint','Vagal maneuvers'].map((t,i)=>['sheet/'+i,t])],
 ['Encounter forms',['Initial assessment','Rhythm & pulse','CPR details','CPR pause','CPR stopped','ROSC','Rearrest','Post-ROSC assessment','Airway & breathing','Electrical therapy','Vascular access / procedure','Lab / investigation','Handoff / closure','Debrief','Clinical reassessment','Patient history','Clinical problem','Management plan'].map((t,i)=>['form/'+i,t])],
 ['Operations',['Communications','DNR / POLST','Documentation','Hostile mass casualty','Interfacility transfer','Pediatric destination','Prehospital death determination','Intoxication / mental health','Quality improvement','Termination of resuscitation','Transport destinations','Trauma field triage','Waiting room criteria','Variance / medical control','Controlled substance reconciliation'].map((t,i)=>['ops/'+i,t])],
 ['Record & reference',[['Handoff','Handoff & export'],['care/3','Narrative'],['care/4','Disposition'],['care/1','Reassessment'],['care/2','Investigations'],['Guide','Field guide'],['Agency','Agency policies'],['Cases','Saved cases']]]
]
const homeCategories=[
 ['Charting','Timeline','ink'],['History & exam','Workup','blue'],['Scores','Scores','violet'],['Body regions','Survey','blue'],
 ['Procedures','Procedure','plum'],['Forms','Forms','ink'],['Operations','Operations','rust'],['Records & guides','Library','pine']
]
const toolHints={
 'Freestyle':'stack blocks custom modular form single vital readings',
 'Resuscitation':'resus resuscitation cardiac arrest cpr code', 'Body':'assessment physical exam', 'BGL':'sugar bg fingerstick', 'Medication':'meds medication drug medications',
 'Calculator':'dose medication calc', 'ECG':'ekg', 'Procedure':'custom name', 'Trends':'vitals history',
 'sheet/17':'bipap cpap niv', 'sheet/1':'o2 vent ventilator airway', 'sheet/2':'iv io access',
 'sheet/10':'ekg ecg', 'sheet/7':'shock', 'sheet/13':'fracture', 'score/NIHSS':'stroke', 'score/RACE':'stroke',
 'score/GCS':'glasgow coma scale', 'score/Apgar':'neonatal newborn', 'form/11':'labs imaging', 'care/3':'notes',
 'Patient':'case demographics patient', 'Note':'jot note', 'Agency':'policies protocols'
}
const scoreIcons={RACE:'Watch',BNP:'Heart',NIHSS:'Head',Apgar:'Infant',GCS:'Eye',RASS:'Levels',MSE:'Speech'}
// Keep neighboring actions visually distinct within each family.
const taskIcons={
  'form/2':'Arrest','form/3':'PauseRing','form/4':'StopRing','form/5':'PulseHeart',
  'form/6':'NoPulse','form/7':'Plans','form/14':'Survey','form/16':'File','form/17':'Plans',
  'ops/1':'File','ops/3':'Warning','ops/6':'NoPulse','ops/7':'Head','ops/8':'Certified',
  'ops/10':'MapPin','ops/11':'Tag','ops/12':'Clock','ops/13':'Staff','ops/14':'LockBox',
  'sheet/0':'AirwayTube','sheet/4':'Plans','sheet/8':'PulseHeart','sheet/9':'ECG',
  'sheet/12':'BGL','sheet/14':'Neck','sheet/15':'Operations','sheet/18':'LockBox',
  'sheet/19':'AirwayTube','sheet/20':'Leg','sheet/21':'Heart',
  'region/1':'Neck','region/3':'Abdomen','region/4':'Pelvis','region/5':'Elbow','region/6':'Elbow',
  'region/9':'Leg','region/10':'Leg','patient/complaint':'Speech','patient/history':'File',
  'patient/allergies':'Warning','Review':'Plans','Primary':'Survey','QuickMed':'IV','Guide':'Library'
}
function toolIcon(route,caption,base){
  if(taskIcons[route])return taskIcons[route]
  if(route.startsWith('score/'))return scoreIcons[caption]||base
  if(route==='region/2')return 'Lungs'
  if(/hand\b/i.test(caption))return 'Hand'
  if(/foot\b/i.test(caption))return 'Foot'
  if(/vascular access/i.test(caption))return 'IV'
  if(/communications|debrief/i.test(caption))return 'Speech'
  if(/pediatric/i.test(caption))return 'Infant'
  const icon=rails.find(r=>r[0]===route)?.[2]
  if(icon)return icon
  if(/^region\/[01]$/.test(route))return 'Head'
  if(/oxygen|breathing|airway|ventilation|intubation|tracheostomy|cricothyrotomy/i.test(caption))return 'Lungs'
  if(/resuscitation|CPR|ROSC|arrest/i.test(caption))return 'Arrest'
  if(/ECG|rhythm|pulse/i.test(caption))return 'ECG'
  if(/electrical|pacing|cardioversion|defibrillation/i.test(caption))return 'Energy'
  if(/investigation|lab\b/i.test(caption))return 'Lab'
  if(/splint|stabilization|hemorrhage/i.test(caption))return 'Bandage'
  if(/medication|allerg|drug/i.test(caption))return 'Medication'
  if(/history|complaint|concern/i.test(caption))return 'Patient'
  if(/narrative|note|documentation/i.test(caption))return 'Notes'
  if(/assessment|exam|survey/i.test(caption))return 'Workup'
  if(/handoff|transfer|disposition/i.test(caption))return 'Handoff'
  if(route==='Agency')return 'Worksheets'
  if(route==='Trends')return 'Trend'
  if(route==='BGL')return 'BGL'
  return base
}
// Colors describe the task even when the same tool appears in different sections.
const iconTones={
  IV:'plum', Lungs:'teal', ECG:'teal', Energy:'gold', Arrest:'red', Lab:'violet',
  Medication:'gold', Notes:'ink', Bandage:'rust', Workup:'blue', Patient:'blue',
  Speech:'violet', Handoff:'pine', Infant:'plum', Watch:'rust', Heart:'red', Head:'blue',
  Eye:'teal', Levels:'gold', Worksheets:'ink', Library:'pine', AirwayTube:'teal',
  StopRing:'red', PauseRing:'gold', PulseHeart:'teal', NoPulse:'red', Plans:'pine',
  Warning:'gold', MapPin:'pine', Certified:'pine', Tag:'rust', LockBox:'violet', File:'ink',
  Clock:'gold', Staff:'blue', Neck:'blue', Abdomen:'plum', Pelvis:'plum', Operations:'rust'
}
function toolsView(){
  return '<div id="catalog" hidden><div id="searchCount" class="kicker" role="status" hidden></div>'+
  toolGroups.map(([head,items],i)=>{
    const [short,icon,tone]=homeCategories[i]
    const buttons=items.map(([dest,text])=>{
      const visual=toolIcon(dest,text,icon)
      const side=dest.startsWith('region/')&&(/^(Right|Left) /.exec(text)||[])[1]
      const color=side?(side==='Right'?'blue':'teal'):toneFor[dest]||iconTones[visual]||tone
      const keywords=[short,head,text,toolHints[dest]||''].join(' ').toLowerCase()
      return '<button type="button" data-to="'+dest+'" data-tone="'+color+'" data-search="'+htmlText(keywords)+'">'+glyph(visual,25)+'<span>'+htmlText(text)+'</span></button>'
    }).join('')
    return '<section id="group'+i+'" class="toolGroup" data-tone="'+tone+'" hidden>'+
      '<div class="groupHead"><i>'+glyph(icon,23)+'</i><h2>'+(i===0?'Charting':head)+'</h2><b></b></div><div>'+buttons+'</div></section>'
  }).join('')+'</div>'
}
function filterHome(value,reset=true){
  const input=el('searchTools')
  if(!input)return
  input.value=value
  const parts=value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const searching=parts.length>0, atRoot=!homeGroup&&!searching
  el('homeGrid').hidden=!atRoot
  const catalog=el('catalog')
  catalog.hidden=atRoot
  const title=el('homeHeading')
  if(title){
    const group=homeGroup&&homeCategories[Number(homeGroup.slice(5))]
    title.textContent=searching?'Search':group?group[0]:'Home'
    catalog.classList.toggle('singleGroup',!searching)
  }
  desk.querySelector('[data-op="clearSearch"]').hidden=!value
  let total=0
  for(const group of desk.querySelectorAll('.toolGroup')){
    if(!searching&&group.id!==homeGroup){group.hidden=true;continue}
    let visible=0
    for(const b of group.querySelectorAll('button')){
      b.hidden=searching&&!parts.every(part=>b.dataset.search.includes(part))
      if(!b.hidden)visible++
    }
    group.hidden=!visible
    total+=visible
  }
  el('searchCount').hidden=!searching
  el('searchCount').textContent=total?total+(total===1?' result':' results'):'No matches. Try a shorter term.'
  if(reset)scrollTo(0,0)
  syncBack()
}
function jumpHome(id){
  if(homeGroup===id||!el(id))return
  remember(place())
  homeGroup=id
  filterHome('')
  el('homeHeading')?.focus({preventScroll:true})
}
function renderMode(){
  if(freeOpen)return 'freestyle'
  if(frame.section==='Overview')return 'home'
  if(frame.section==='Vitals'&&hasNode('v:0'))return 'vitals'
  if(frame.section==='Treatment'&&lastState.worksheet===4&&!keepTraditional&&procedureDraft()){
    if(hasNode('sheet:edit')&&hasNode('sheet:complete'))return 'review'
    if(hasNode('sheet:field:4')&&hasNode('sheet:full')&&!procedureDraft().med_open)return 'procedure'
  }
  return typeof supportsWorkspace==='function'&&supportsWorkspace()?'workspace':''
}
function drawField(controlsOnly){
  if(!lastState)return false
  const mode=renderMode(),changed=mode!==screenMode
  screenMode=mode
  updateHeader()
  const dark=lastState.dark
  root.classList.toggle('night',dark)
  document.body.style.background=ink.paper
  if(mount.hidden){mount.hidden=false;refreshRail()}
  syncBack()
  updateRail(currentRoute())
  mast.hidden=false
  if(changed||!modeKey){
    desk.hidden=!mode
    root.classList.toggle('nativeMode',!!mode)
    desk.className=mode
    canvas.tabIndex=mode?-1:0
    setCanvasHeight()
  }
  if(!mode){modeKey='svg';return false}
  if(mode==='freestyle'){
    if(changed||modeKey!==mode){modeKey=mode;renderFreestyle()}
    return true
  }
  if(mode==='workspace'){modeKey=mode;paintWorkspace(controlsOnly,changed);return true}
  const k=[mode,lastState.c.opened,lastState.vital_edit,lastState.sheets.editing,lastState.linked].join('|')
  const newView=modeKey!==k
  if(newView || (!controlsOnly && (mode==='home'&&desk.dataset.state!==String(lastState.c.events.length)||mode==='review') && !editingInline)){
    modeKey=k
    desk.innerHTML=({home:overview,vitals:vitalsView,procedure:procedureView,review:reviewView})[mode]()
    desk.dataset.state=String(lastState.c.events.length)
    if(mode==='home'){
      if(homeGroup)filterHome('',false)
    }
  }
  if(mode==='home')el('saveLabel').textContent=storageLabel()
  return true
}


// Inline controls write drafts through station_step. Only explicit save actions create events.
function setDraft(act,value,index=0){
  editingInline=true
  try{send(act,value,index)}finally{editingInline=false}
}
function applyInline(target){
  const act=target.dataset.set
  if(!act)return
  let val=target.value
  if(target.type==='datetime-local')val=val.replace('T',' ')
  if(target.id==='glucose')val=val.toUpperCase()
  setDraft(act,val,Math.max(0,target.selectedIndex||0))
  if(target.id==='procName')suggestions()
  if(target.id==='glucose')updateGlucose()
}
desk.addEventListener('input',e=>{
  const target=e.target
  if(target.id==='searchTools'){filterHome(target.value);return}
  if(target.tagName!=='SELECT'&&target.type!=='datetime-local'&&!e.isComposing)applyInline(target)
})
desk.addEventListener('change',e=>{
  if(e.target.tagName==='SELECT'||e.target.type==='datetime-local')applyInline(e.target)
})
desk.addEventListener('keydown',e=>{
  if(e.key==='Escape')hideSuggestions()
  if(e.key==='ArrowDown'&&e.target.id==='procName'){
    e.preventDefault()
    if(el('procList').hidden)suggestions(true)
    el('procList').firstElementChild?.focus()
  }
  if(e.key==='Enter'&&!e.isComposing&&e.target.inputMode==='decimal'){
    e.preventDefault()
    const fields=[...desk.querySelectorAll('input[inputmode="decimal"]')].filter(t=>t.offsetHeight)
    const next=fields[fields.indexOf(e.target)+1]
    if(next)next.focus()
    else e.target.blur()
  }
})
document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('.suggestWrap'))hideSuggestions()
})
desk.addEventListener('focusin',e=>{
  if(!e.target.closest('.suggestWrap'))hideSuggestions()
})
function updateTime(){
  const node=desk.querySelector('input[type="datetime-local"]')
  node.value=new Date().toISOString().slice(0,19)
  applyInline(node)
}
desk.onclick=e=>{
  const b=e.target.closest('button')
  if(!b)return
  const d=b.dataset
  if(d.to){navigateTo(d.to);return}
  if(d.jump){jumpHome(d.jump);return}
  if(d.unit){
    const v=lastState.vit.glucose_unit===d.unit?'':d.unit
    setDraft('v:9',v,v?glucodes.indexOf(v)+1:0);updateGlucose();return
  }
  if(d.reading){
    const v=lastState.vit.glucose===d.reading?'':d.reading
    el('glucose').value=v;setDraft('v:8',v);updateGlucose();return
  }
  if(d.suggest){el('procName').value=d.suggest;setDraft('sheet:field:4',d.suggest);hideSuggestions();return}
  switch(d.op){
    case 'clearSearch': filterHome('');el('searchTools').focus({preventScroll:true});return
    case 'browse': if(el('procList').hidden)suggestions(true);else hideSuggestions();break
    case 'now':updateTime();break
    case 'settings':settings();break
    case 'import':activate(hasNode('import')||{act:'import',text:'Import case',opts:[]});break
    case 'saveVital':{
      const v=lastState.vit
      if(v.glucose&&!glucodes.includes(v.glucose_unit)){
        selectFastTab('core');el('bglBlock').scrollIntoView({block:'center'});inform('Choose mg/dL or mmol/L for this reading.');return
      }
      if(!v.glucose&&v.glucose_unit){selectFastTab('core');el('glucose').focus();inform('Enter a glucose reading or deselect its unit.');return}
      send('saveVitals');break
    }
    case 'clearVital':
      if(confirm('Discard this vitals draft?')){modeKey='';send('confirm:clearVitals');scrollTo(0,0)}
      break
    case 'clearProc':
      if(confirm('Discard this procedure draft?')){
        send('sheet:clear')
        if(hasNode('sheet:clear')?.text==='Confirm discard')send('sheet:clear')
        if(!lastState.worksheet)goField('Procedure')
        else {modeKey='';paint()}
      }
      break
    case 'reviewProc':
      if(!el('procName').value.trim()){selectFastTab('setup');el('procName').focus();inform('Enter a procedure name. Any wording is fine.');return}
      send('sheet:review');break
    case 'sheet:edit':
      if(screenMode==='review'&&trail.at(-1)?.dest==='sheet/3'&&trail.at(-1)?.fast)returnToPrevious()
      else stepIfAvailable(d.op)
      break
    case 'fullProc':keepTraditional=true;send('sheet:full');break
    case 'sheet:record':
    case 'sheet:complete':
      stepIfAvailable(d.op)
      if(frame.notice.startsWith('Worksheet saved')){const msg=frame.notice;goField('Overview');inform(msg)}
      break
    default:if(d.op)stepIfAvailable(d.op)
  }
}

