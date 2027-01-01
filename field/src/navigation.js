// Keep a short in-memory path of views. Back never replays a submit or
// reloads an old case.
const trail=[]
let restoring=false, departing=null, homeGroup=''
function place(){
  if(!frame||!lastState)return null
  const o=lastState, section=frame.section
  let dest=currentRoute(), sub='', detail=null
  if(section==='Overview')sub=freeOpen?'':homeGroup
  if(section==='Vitals')dest=o.trend?'Trends':'Vitals'
  if(section==='Timeline'&&o.edit)dest='event/'+o.edit
  if(section==='Treatment'||section==='Operations'){
    if(o.worksheet){
      dest=(section==='Operations'?'ops/':'sheet/')+(o.worksheet-1)
      detail={review:!!hasNode('sheet:edit'),quick:o.sheets.quick,tab:o.sheets.section,editing:o.sheets.editing}
      sub=[detail.review,detail.quick,detail.tab,detail.editing].join('/')
    }
  }
  if(section==='Workup'){
    detail={tab:o.exam.tab,side:o.exam.back?1:0,region:o.exam.part}
    dest='Workup'
    sub=detail.tab===2?[2,detail.side,detail.region].join('/'):detail.tab
  }
  if(section==='Scores'){
    detail=hasNode('tool')?.text
    if(detail)dest='score/'+detail
  }
  if(section==='Handoff'){
    const form=o.encounter.forms[o.encounter.current]?.form
    if(o.encounter.panel==='entry'&&Number.isInteger(form))dest='form/'+form
    else if(o.encounter.panel!=='forms'&&o.care.tab===3)dest='care/'+o.care.current.id
    else if(o.encounter.panel!=='forms'&&o.care.tab===2)sub='wording'
  }
  if(section==='Library'){
    detail={name:o.section,id:o.item,query:o.query}
    sub=o.section+'/'+o.item
  }
  if(section==='Medication'){
    sub=hasNode('drug:back')?'entry':'list'
    if(hasNode('drug:review')&&hasNode('drug:edit'))sub='review'
  }
  const modalField=promptBox.open&&editing?editing.act:null
  const search=section==='Overview'?el('searchTools')?.value||'':''
  const expanded=!!screenMode&&!!desk.querySelector('details[open]')
  const fast=screenMode&&desk.querySelector('[data-fast-tab][aria-pressed="true"]')?.dataset?.fastTab||''
  const pane=screenMode==='workspace'&&desk.querySelector('[data-pane][aria-pressed="true"]')?.dataset?.pane||''
  return {dest,sub,detail,search,expanded,modalField,fast,pane,y:scrollY,caseId:o.c.opened,key:[dest,sub,fast,pane].join('|')}
}
function remember(previous){
  if(!previous||restoring||previous.caseId!==lastState.c.opened)return
  const last=trail.at(-1)
  if(last?.key===previous.key&&last.search===previous.search&&Math.abs(last.y-previous.y)<3)trail.pop()
  trail.push(previous)
  if(trail.length>64)trail.shift()
}
function syncBack(){
  const available=railOpen||device.open||promptBox.open||freeOpen||trail.length>0||
    (screenMode==='home'&&!!(homeGroup||el('searchTools')?.value))||!!(frame&&frame.section!=='Overview')
  backStep.hidden=!available
}
function checkLocationBefore(act){
  departing=null
  if(!frame||routing||restoring||editingInline||!act)return
  if(/^(import$|confirm:(new$|restore:))/.test(act)){
    trail.length=0
    homeGroup=''
    return
  }
  if(/^(go:|sheet:(open:|back$|edit$|review$|full$|quick$|section$)|case:(form:|forms$|back$|note$)|care:new:|hand:(home$|edit$)|note$|open:|closeEdit$|trend$|trend:card:|exam:(tab:|region:|side:)|tool$|guide:(open$|agency$)|agency:|section$|doc:|drug:(other$|pick:|back$|edit$|review$)|editVitals$)/.test(act)){
    departing=place()
  }
}
function checkLocationAfter(act){
  const previous=departing
  departing=null
  if(frame.section!=='Overview')homeGroup=''
  if(trail.length&&trail.at(-1).caseId!==lastState.c.opened){trail.length=0;homeGroup=''}
  if(routing||restoring)return
  if((act==='saveVitals'&&frame.section!=='Vitals')||
     ((act==='sheet:complete'||act==='sheet:record')&&frame.notice.startsWith('Worksheet saved'))){
    // A saved entry cannot return to its former confirmation step.
    while(trail.length&&/^(Vitals|Trends|sheet\/3|Overview)$/.test(trail.at(-1).dest))trail.pop()
    return
  }
  if(previous&&place().key!==previous.key){
    const returning=/^(closeEdit|sheet:edit|sheet:back|case:back|hand:home|drug:back|doc:0)$/.test(act)
    if(returning&&trail.at(-1)?.key===place().key)trail.pop()
    else remember(previous)
  }
}
function navigateTo(route){
  // Capture the full-width view after the docked drawer has released its space.
  if(railOpen)showRail(false)
  const prior=place()
  if(!prior)return
  const resetHome=route==='Overview'&&prior.dest==='Overview'
  if(resetHome){
    discardModal()
    showRail(false)
    if(prior.sub||prior.search||prior.y>80)remember(prior)
    homeGroup=''
    filterHome('')
  }else{
    goField(route)
    if(place().key!==prior.key||prior.modalField)remember(prior)
  }
  syncBack()
}
function restorePlace(p){
  const d=p.detail
  // A review and its editor share one draft. Re-open only view actions.
  if(p.dest.startsWith('sheet/')||p.dest.startsWith('ops/')){
    const here=place()
    if(here.dest!==p.dest)goField(p.dest)
    else if(hasNode('sheet:edit')&&!d.review)send('sheet:edit')
    if(!d.quick&&hasNode('sheet:full')){keepTraditional=true;send('sheet:full')}
    if(d.quick&&hasNode('sheet:quick')){keepTraditional=false;send('sheet:quick')}
    const tab=hasNode('sheet:section')
    if(!d.review&&tab?.opts[d.tab]&&lastState.sheets.section!==d.tab)send('sheet:section',tab.opts[d.tab],d.tab)
    if(d.review&&hasNode('sheet:review')&&!hasNode('sheet:edit'))send('sheet:review')
  }else if(p.dest==='Workup'){
    goField(d.tab===2?'Body':'Workup')
    if(lastState.exam.tab!==d.tab)send('exam:tab:'+d.tab)
    if(d.tab===2){
      if(Number(lastState.exam.back)!==d.side)send('exam:side:'+d.side)
      if(d.region!==13)send('exam:region:'+d.region)
    }
  }else if(p.dest==='Library'){
    goField('Library')
    if(hasNode('doc:0'))send('doc:0')
    const category=hasNode('section')
    if(category?.opts.includes(d.name)&&category.text!==d.name)send('section',d.name,category.opts.indexOf(d.name))
    if(hasNode('query')&&lastState.query!==d.query)send('query',d.query)
    if(d.id&&hasNode('doc:'+d.id))send('doc:'+d.id)
  }else if(p.dest==='Medication'){
    goField('Medication')
    if(p.sub==='list'&&hasNode('drug:back'))send('drug:back')
  }else if(p.dest.startsWith('event/')&&lastState.vital_edit){
    // Keep a pending amendment intact if the engine still has the edit open.
    if(currentRoute()!=='Timeline')goField('Timeline')
    if(!lastState.edit)send('open:'+Number(p.dest.slice(6)))
  }else{
    goField(p.dest)
    if(p.sub==='wording'&&hasNode('hand:edit'))send('hand:edit')
  }
  if(p.dest==='Overview'){
    homeGroup=p.sub||''
    filterHome(p.search,false)
  }
  if(screenMode&&screenMode!=='freestyle'&&desk.querySelector('details'))desk.querySelector('details').open=p.expanded
  if(p.fast)selectFastTab(p.fast)
  if(p.pane)selectWorkspacePane(p.pane)
  scrollTo(0,p.y)
  if(p.modalField&&hasNode(p.modalField)?.k==='field')activate(hasNode(p.modalField))
}
function returnToPrevious(){
  if(railOpen){showRail(false);return}
  if(promptBox.open||device.open){discardModal();refreshRail();return}
  if(freeOpen&&el('freeSearch')){
    if(el('freeSearch').value){showBlockGroup(freeCategory);return}
    if(freeCategory){showBlockGroup();return}
    if(freePicking){closeBlockPicker();return}
  }
  if(screenMode==='home'&&el('searchTools')?.value){filterHome('');syncBack();return}
  const p=trail.pop()
  if(!p&&!freeOpen&&frame.section==='Overview'){homeGroup='';filterHome('');syncBack();return}
  restoring=true
  try{
    if(p&&p.caseId===lastState.c.opened)restorePlace(p)
    else goField('Overview')
  }finally{restoring=false;syncBack()}
}
