// The station supplies every label, choice, value and action. These groups only
// affect presentation. A new field follows its predecessor until the next break.
const formSections={
  0:[[0,'Initial','Workup'],[6,'Vitals','Vitals'],[13,'Findings','Speech']],
  1:[[0,'Rhythm','ECG'],[3,'Vitals','Vitals'],[10,'Findings','File']],
  2:[[0,'CPR','Arrest'],[5,'Monitoring','Vitals']],
  5:[[0,'Return','PulseHeart'],[2,'Vitals','Vitals'],[9,'Findings','Head']],
  7:[[0,'Vitals','Vitals'],[9,'Exam','Head'],[12,'Team','Staff'],[16,'Plan','Plans']],
  8:[[0,'Support','Lungs'],[7,'Device','AirwayTube'],[11,'Placement','Check']],
  9:[[0,'Therapy','Energy'],[6,'Settings','ECG'],[10,'Response','PulseHeart']],
  10:[[0,'Procedure','Procedure'],[4,'Outcome','Plans']],
  11:[[0,'Test','Lab'],[4,'Timing','Clock'],[8,'Review','File']],
  12:[[0,'Transfer','Handoff'],[4,'Care','Workup'],[7,'Team','Staff']],
  14:[[0,'Assessment','Survey'],[3,'Plan','Plans']],
  15:[[0,'Complaint','Speech'],[5,'History','File'],[9,'Context','Patient']],
  16:[[0,'Findings','Workup'],[4,'Plan','Plans']]
}
function supportsWorkspace(){
  // Keep the station's graph renderer for trend plots and future custom nodes.
  return frame.section!=='Vitals' && frame.nodes.every(n=>n.y<64||
    ['field','button','event','text','body','row','box','poly'].includes(n.k))
}
function workspaceSections(nodes){
  const byAct=(act)=>nodes.findIndex(n=>n.act===act)
  let splits=[], end=nodes.length
  if(byAct('case:value:0')>=0){
    const o=lastState.encounter, id=o.forms[o.current]?.form
    splits=(formSections[id]||[]).map(([i,label,icon])=>[byAct('case:value:'+i),label,icon])
    const final=nodes.findIndex(n=>n.act.startsWith('confirm:case:'))
    if(final!==-1)end=final
  }else if(frame.section==='Patient'){
    splits=[[byAct('title'),'Details','Patient'],[byAct('history'),'History','Archive'],[byAct('case:team'),'Team','Staff']]
    if(byAct('go:Overview')>=0)end=byAct('go:Overview')
  }else if(frame.section==='Scores'){
    const study=nodes.findIndex(n=>n.k==='text'&&n.text==='Study conditions')
    splits=[[byAct('tool')+1,'Score','Scores'],[study,'Study','Library'],[byAct('assess:v:17'),'Record','Clock']]
    if(byAct('confirm:resetScore')>=0 && byAct('assess:pending')===byAct('confirm:resetScore')+1)end=byAct('confirm:resetScore')
  }
  return {tabs:splits.filter(([pos])=>pos>=0&&pos<end),end}
}
const workupTabs=[['Workup','blue'],['Survey','gold'],['Patient','teal'],['Plans','pine']]
function workspaceRoute(act){
  if(act.startsWith('sheet:open:'))return (frame.section==='Operations'?'ops/':'sheet/')+act.slice(11)
  return act.replace(/^go:/,'').replace(/^case:form:/,'form/').replace(/^care:new:/,'care/').replace(/^exam:region:/,'region/')
}
function workspaceIcon(n){
  const a=n.act
  const special={'case:forms':'Forms','case:back':'Handoff','sheet:back':'Worksheets','hand:home':'Handoff',
    'sheet:review':'Check','sheet:quick':'Energy','sheet:full':'File','sheet:med:show':'Medication',
    'resus:CPR started':'Arrest','resus:ROSC':'PulseHeart','resus:Rearrest':'NoPulse','confirm:undo':'Last',
    'drug:clearCalc':'Close','logPending':'Clock','log':'Check','rapid:shock':'Energy','drug:quick':'Energy','drug:other':'Medication','crew:add':'Staff','case:team':'Staff',
    'exam:gate:1':'Lungs','exam:gate:2':'Heart','exam:gate:3':'PulseHeart','exam:gate:7':'Head',
    'exam:gate:10':'Abdomen','exam:gate:15':'Bandage','case:profile':'Patient','import':'Import','device':'Settings'}
  if(special[a])return special[a]
  if(/^(agency:|guide:|doc:)/.test(a))return 'Library'
  if(/^(rapid:hot:|drug:)/.test(a))return 'Medication'
  if(/^(sheet:now|case:now|assess:now)/.test(a))return 'Clock'
  if(/^(sheet:edit|hand:edit|open:)/.test(a))return 'Pencil'
  if(/clear|discard|reset/i.test(a))return 'Close'
  if(/(record|save|complete|^log$)/i.test(a))return 'Check'
  if(/(backup|export)/.test(a))return 'Archive'
  return toolIcon(workspaceRoute(a),n.text,'File')
}
function workspaceTone(icon){
  return iconTones[icon]||toneFor[icon]||({Survey:'teal',Check:'pine',Close:'red',Forms:'violet',Last:'ink',Scores:'violet',Pencil:'blue'})[icon]||'ink'
}
let workspaceKey='', workspacePane='', workspaceMarkup=''
function selectWorkspacePane(pane){
  if(screenMode!=='workspace')return
  const tabs=desk.querySelectorAll('[data-pane]')
  if(!Array.from(tabs).some(b=>b.dataset.pane===pane))return
  if(workspacePane!==pane)workspaceMarkup=''
  workspacePane=pane
  for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.pane===pane))
  for(const part of desk.querySelectorAll('[data-ws-part]'))part.hidden=part.dataset.wsPart!==pane
}
function revealNode(n){
  if(!n)return
  const tile=desk.querySelector('[data-node="'+frame.nodes.indexOf(n)+'"]')
  const part=tile?.closest('[data-ws-part]')
  if(part?.hidden)selectWorkspacePane(part.dataset.wsPart)
  tile?.scrollIntoView({block:'center'})
}
function medicationHistory(){
  const current=new Map()
  for(const event of lastState.c.events){
    const id=event.target||event.id
    if(event.voided)current.delete(id)
    else if(event.kind==='Medication')current.set(id,event)
  }
  const rows=[...current].sort((a,b)=>b[1].t-a[1].t||b[0]-a[0])
  if(!rows.length)return ''
  return '<div class="chartMeds">'+groupTitle('Encounter medications · '+rows.length)+
    '<div class="eventTable">'+eventsList(rows.map(([id,e])=>({
      text:new Date(e.t).toISOString().slice(11,19)+' '+(e.pending?'Pending · ':'')+e.label,
      sub:e.detail,act:'open:'+id
    })))+'</div></div>'
}
function workspaceContent(){
  // ID references are transient indices into this frame, never copied draft values.
  const ids=new Map(frame.nodes.map((n,i)=>[n,i]))
  const attr=n=>' data-node="'+ids.get(n)+'"'+(!n.act?' disabled':'')
  const selected=n=>['#07685D','#72DCC0'].includes(n.fill)
  const guide=hasNode('guide:open')
  const nodes=frame.nodes.filter(n=>n.y>=64 && n!==guide && n.act!=='palette')
  const heading=nodes.find(n=>n.y===76&&n.k==='text')
  if(heading)nodes.splice(nodes.indexOf(heading),1)
  let route=currentRoute(), title=heading?.text||frame.section
  if(route==='Resuscitation')title='Arrest'
  if(route==='Forms')title='Encounter forms'
  if(route==='Sheets')title='Worksheets'
  if(route==='Note')title='Add note'
  if(hasNode('case:value:0')||hasNode('care:value:0')||hasNode('sheet:back')){
    const i=nodes.findIndex(n=>n.k==='text'&&n.size>=17)
    if(i>=0)title=nodes.splice(i,1)[0].text
    if(hasNode('sheet:back'))route=(frame.section==='Operations'?'ops/':'sheet/')+(lastState.worksheet-1)
    else if(hasNode('case:value:0'))route='form/'+lastState.encounter.forms[lastState.encounter.current]?.form
    else route='care/'+lastState.care.current.id
  }
  const icon=toolIcon(route,title,'File'), tone=workspaceTone(icon)
  const titleHtml=titleRow('<i data-tone="'+tone+'" class="fastIcon">'+glyph(icon,24)+'</i>'+htmlText(title),
    guide?'<button type="button" class="wsGuide" aria-label="Field guide" title="Field guide"'+attr(guide)+'>'+glyph('Library',22)+'</button>':'')
  const {tabs,end}=workspaceSections(nodes)
  function choice(n,base){
    const instrument=n.act==='tool', section=n.act==='sheet:section'
    const label=htmlText(n.sub)
    const options=n.opts.map((v,i)=>{
      const symbol=instrument?scoreIcons[v]:section?toolIcon('',v,['Plans','Procedure','Check','Vitals','File','Certified'][i]||'File'):null
      return '<button type="button"'+attr(n)+' data-pick="'+i+'" aria-pressed="'+(!!v&&v===n.text)+'"'+
        (symbol?' data-tone="'+workspaceTone(symbol)+'"':'')+'>'+(symbol?glyph(symbol,19):'')+htmlText(v||'Clear')+'</button>'
    })
    return '<div class="fastChoices wsChoice" role="group" aria-label="'+label+'" data-tone="'+base+'"><h2>'+label+
      '</h2><div class="fastOptions'+(instrument||section?' wsSections':'')+(section?' wsSheetSections':'')+'">'+options.join('')+'</div></div>'
  }
  function tile(n,base){
    if(n.k==='field'){
      const find=/query$/.test(n.act)
      const symbol=find?'Search':n.opts.length?'Fold':n.input_kind==='datetime-local'?'Clock':'Pencil'
      return '<button type="button" class="wsField" data-tone="'+base+'"'+attr(n)+'><span>'+htmlText(n.sub)+
       '</span>'+glyph(symbol,18)+(n.text?'<strong>'+htmlText(n.text)+'</strong>':'')+'</button>'
    }
    const visual=workspaceIcon(n), color=workspaceTone(visual)
    const hot=/^(confirm:case:save|sheet:(complete|record)|care:save|log|resus:CPR started|rapid:shock|drug:record)$/.test(n.act)
    const row=n.k==='row'||n.k==='event'
    const tag=row&&!n.act?'div':'button'
    return '<'+tag+' class="wsTile'+(hot?' wsPrimary':'')+(row?' wsRow':'')+'" data-tone="'+color+'"'+
      (tag==='button'?' type="button"'+attr(n):'')+'>'+glyph(visual,22)+'<span>'+htmlText(n.text)+
      (row&&n.sub?'<small>'+htmlText(n.sub)+'</small>':'')+'</span></'+tag+'>'
  }
  function mapSvg(box,items){
    const shapes=items.map(n=>n.k==='text'
      ?'<text x="'+(n.x+n.w/2)+'" y="'+(n.y+n.h*.82)+'" text-anchor="middle" fill="currentColor" font-size="20">'+htmlText(n.text)+'</text>'
      :'<polygon points="'+n.points.join(' ')+'" fill="'+htmlText(n.fill)+'" stroke="'+htmlText(n.color)+'" stroke-width="1.7"'+attr(n)+'><title>'+htmlText(n.text)+'</title></polygon>')
    return '<svg class="wsBody" aria-hidden="true" viewBox="'+[box.x,box.y,box.w,box.h].join(' ')+'">'+shapes.join('')+'</svg>'
  }
  function group(items,base=tone){
    const out=[]
    let i=0
    const take=fn=>{const first=i;while(i<items.length&&fn(items[i]))i++;return items.slice(first,i)}
    const inline=n=>n.k==='field' && (n.act==='sheet:section'||n.act==='tool'||
      (n.opts.length>0 && n.opts.length<=7 && /^(case:value:|care:value:|score:|sex$|group$|f:(10|14|15)$|sheet:category$)/.test(n.act)))
    function grid(list,style=''){
      const layout=list.length===1?' wsOne':list.length===2?' wsTwo':''
      return '<div class="wsGrid '+style+layout+'">'+list.map(n=>tile(n,base)).join('')+'</div>'
    }
    function options(list,style='',color=base){
      return '<div data-tone="'+color+'" class="fastOptions '+style+'">'+list.map(m=>
        '<button type="button"'+attr(m)+' aria-pressed="'+selected(m)+'">'+htmlText(m.text)+'</button>').join('')+'</div>'
    }
    function special(n){
      const match=n.act.match(/^(sheet:pick:\d+:|ecg:lead:|ecg:toggle:|exam:side:|exam:view:|exam:body:|assess:tap:|exam:tab:[0-3]$)/)
      return match?.[0]||''
    }
    while(i<items.length){
      const n=items[i]
      if(n.k==='box' && items[i+3]?.k==='poly'){
        i++
        const drawing=take(m=>m.k==='poly'||m.k==='text')
        const regions=take(m=>m.k==='row'&&m.act.startsWith('exam:region:'))
        out.push('<div class="wsAtlas">'+mapSvg(n,drawing)+grid(regions,'wsRegions')+'</div>')
      }else if(n.k==='box'&&n.text&&items[i+1]?.k==='body'&&items[i+2]?.act.startsWith('drug:pick:')){
        const cards=[]
        while(items[i]?.k==='box'&&items[i+1]?.k==='body'&&items[i+2]?.act.startsWith('drug:pick:')){
          const card=items[i+1]
          i+=2
          const actions=items.slice(i,i+3).filter(m=>m.k==='button')
          i+=actions.length
          cards.push('<section class="wsDrug"><strong>'+htmlText(card.text)+'</strong>'+options(actions,'wsDrugActions','gold')+'</section>')
        }
        out.push('<div class="wsGrid wsDrugs">'+cards.join('')+'</div>')
      }else if(n.k==='box'&&!n.act){
        i++
        if(n.text && items[i]?.text!==n.text)out.push('<p class="wsText">'+htmlText(n.text)+'</p>')
      }else if(n.k==='text' && frame.section==='Resuscitation'&&n.text.startsWith('Shocks')){
        const stats=take(m=>m.k==='text')
        out.push('<div class="wsStatus">'+stats.map(m=>'<span data-stat="'+ids.get(m)+'">'+htmlText(m.text)+'</span>').join('')+'</div>')
      }else if(n.k==='text'||n.k==='body'){
        out.push(n.k==='text'&&n.size>=17?groupTitle(htmlText(n.text)):'<p class="wsText">'+htmlText(n.text)+'</p>')
        i++
      }else if(n.act==='exam:tab:0'){
        const parts=take(m=>/^exam:tab:[0-3]$/.test(m.act))
        out.push('<div class="fastTabs" role="group" aria-label="Assessment sections">'+parts.map(m=>{
          const [symbol,color]=workupTabs[Number(m.act.at(-1))]
          return '<button type="button" data-tone="'+color+'" aria-pressed="'+selected(m)+'"'+attr(m)+'>'+glyph(symbol,23)+'<span>'+htmlText(m.text)+'</span></button>'
        }).join('')+'</div>')
      }else if(inline(n)){
        out.push(choice(n,base));i++
      }else if(special(n)){
        const k=special(n),list=take(m=>special(m)===k)
        out.push(options(list,k==='ecg:lead:'?'wsLeads':list.every(m=>m.text.length<=4)?'numbers':'',k.startsWith('ecg:')?'teal':base))
      }else if(n.k==='field'&&items[i+1]?.act.startsWith('case:now:')){
        out.push('<div class="wsNow">'+tile(n,base)+tile(items[i+1],base)+'</div>');i+=2
      }else if(n.k==='field' && items[i+1]?.act.startsWith('sheet:pick:')){
        out.push('<div class="wsPick">'+tile(n,base));i++
        const picks=take(m=>m.act.startsWith('sheet:pick:'))
        out.push(options(picks,picks.every(m=>m.text.length<=4)?'numbers':'')+'</div>')
      }else{
        const list=[n];i++
        while(i<items.length&&items[i].k===n.k&&!special(items[i])&&!inline(items[i])&&
          !(n.k==='field'&&/^(sheet:pick:|case:now:)/.test(items[i+1]?.act||'')))list.push(items[i++])
        out.push(grid(list,n.k==='event'?'wsEvents':''))
      }
    }
    return out.join('')
  }
  // Keep the whole calculation, clock or worksheet visible while scrolling.
  // These shortcuts move to source fields without opening or recording them.
  if(tabs.length<2){
    let actions=[],links=[]
    if(hasNode('sheet:back')&&!hasNode('sheet:edit')){
      actions=['sheet:back','sheet:review']
      links=[['top',hasNode('sheet:section')?'Sections':'Overview','Worksheets'],
        [nodes.find(n=>n.act.startsWith('sheet:field:'))?.act,'Entry','Pencil'],['bottom','Last row','Last']]
    }else if(frame.section==='Calculator'){
      actions=['drug:clearCalc','go:Medication']
      links=[['top','Order','Medication'],['f:18','Strength','Lab'],['bottom','Result','Calculator']]
    }else if(frame.section==='Medication'){
      actions=[hasNode('drug:back')?'drug:back':'drug:other','go:Calculator']
      links=hasNode('drug:back')?[['top','Patient','Patient'],['drug:status','Entry','Medication'],['bottom','Source','Library']]:
        [['top','Patient','Patient'],['query','Search','Search'],[nodes.find(n=>n.act.startsWith('drug:pick:'))?.act,'Cards','Medication']]
    }else if(frame.section==='Resuscitation'){
      actions=['case:forms','go:Vitals']
      links=[['top','Arrest','Arrest'],['rapid:rhythm','Events','ECG'],['f:0','Details','Notes'],['bottom','Timeline','Clock']]
    }else if(frame.section==='Timeline'&&hasNode('f:2')&&!lastState.edit){
      actions=['logPending','log']
      links=[['top','Overview','Timeline'],['f:2','Note','Notes'],['bottom','End','Clock']]
    }else if(frame.section==='ECG'&&hasNode('ecg:done')){
      actions=['ecg:clear','ecg:done']
      links=[['top','Leads','ECG'],['ecg:toggle:0','Findings','Workup'],['ecg:note','Notes','Notes']]
    }else if(frame.section==='Workup'&&hasNode('exam:side:0')){
      actions=['exam:side:0','exam:side:1']
    }
    const commands=actions.map(a=>nodes.find(n=>n.act===a&&n.k==='button'))
    if(commands.length===2&&commands.every(Boolean)){
      const entries=nodes.filter(n=>!commands.includes(n))
      const jumps=links.filter(([target])=>target==='top'||target==='bottom'||(target&&hasNode(target))).map(([target,name,symbol])=>{
        const pos=ids.get(hasNode(target))??target
        return '<button type="button" data-anchor="'+pos+'" data-tone="'+workspaceTone(symbol)+'">'+glyph(symbol,22)+'<span>'+name+'</span></button>'
      }).join('')
      const nav=jumps?'<div class="fastTabs wsJumps" role="group" aria-label="Jump to section">'+jumps+'</div>':''
      const buttons=actions[0]==='exam:side:0'?
        '<div class="wsGrid wsTwo fastOptions" data-tone="teal">'+commands.map(m=>'<button type="button"'+attr(m)+' aria-pressed="'+selected(m)+'">'+htmlText(m.text)+'</button>').join('')+'</div>':group(commands)
      const medications=frame.section==='Medication'&&!hasNode('drug:back')?medicationHistory():''
      return titleHtml+'<div class="wsSave">'+buttons+'</div>'+nav+medications+group(entries)
    }
    return titleHtml+group(nodes)
  }
  const scoreActions=frame.section==='Scores'&&end<nodes.length?nodes.splice(end,2):null
  const parts=tabs.map(([start,label,visual],i)=>({
    id:String(i),label,visual,color:workspaceTone(visual),items:nodes.slice(start,tabs[i+1]?.[0]??(scoreActions?nodes.length:end))
  }))
  if(!parts.some(p=>p.id===workspacePane))workspacePane=parts[0].id
  const bar=parts.map(p=>{
    const filled=p.items.some(n=>n.k==='field'&&n.text)
    return '<button type="button" data-pane="'+p.id+'" data-tone="'+p.color+'" class="'+(filled?'hasValues':'')+
      '" aria-pressed="'+(p.id===workspacePane)+'">'+glyph(p.visual,23)+'<span>'+htmlText(p.label)+'</span></button>'
  }).join('')
  const panels=parts.map(p=>'<section data-ws-part="'+p.id+'" aria-label="'+p.label+'"'+
    (p.id===workspacePane?'':' hidden')+'>'+group(p.items,p.color)+'</section>').join('')
  const actions=group(scoreActions||nodes.slice(end))
  return titleHtml+group(nodes.slice(0,tabs[0][0]))+
    '<div class="fastTabs" role="group" aria-label="Form sections">'+bar+'</div>'+panels+(actions?'<div class="wsSave">'+actions+'</div>':'')
}
function paintWorkspace(controlsOnly,changed){
  if(controlsOnly&&!changed)return
  const key=[frame.section,lastState.c.opened,lastState.worksheet,lastState.encounter.current,
    lastState.encounter.panel,lastState.care.current.id,hasNode('tool')?.text].join('|')
  if(changed||workspaceKey!==key)workspacePane=''
  workspaceKey=key
  const html=workspaceContent()
  if(changed||html!==workspaceMarkup){
    // A running clock mustn't replace a button underneath the user's thumb.
    const withoutTime=s=>s.replace(/(<span data-stat="\d+">)[^<]*/g,'$1')
    if(!changed&&frame.section==='Resuscitation'&&withoutTime(html)===withoutTime(workspaceMarkup)){
      for(const span of desk.querySelectorAll('[data-stat]'))span.textContent=frame.nodes[span.dataset.stat].text
    }else{
      const focusNode=desk.contains(document.activeElement)?document.activeElement.dataset.node:null
      const pick=document.activeElement?.dataset?.pick
      desk.innerHTML=html
      if(focusNode&&!frame.reset){
        desk.querySelector('[data-node="'+focusNode+'"]'+(pick==null?'':'[data-pick="'+pick+'"]'))?.focus({preventScroll:true})
      }
    }
    workspaceMarkup=html
  }
}
desk.addEventListener('click',e=>{
  if(screenMode!=='workspace')return
  const tile=e.target.closest('[data-node],[data-pane],[data-anchor]')
  if(!tile||tile.disabled)return
  const {pane,node,pick,anchor}=tile.dataset
  if(anchor!=null){
    const before=place()
    if(anchor==='top'||anchor==='bottom')scrollTo(0,anchor==='top'?0:document.documentElement.scrollHeight)
    else revealNode(frame.nodes[anchor])
    if(Math.abs(before.y-scrollY)>30)remember(before)
    syncBack()
    return
  }
  if(pane!=null){
    if(pane!==workspacePane)remember(place())
    selectWorkspacePane(pane)
    scrollTo(0,0);syncBack()
    return
  }
  const n=frame.nodes[node]
  if(!n?.act)return
  if(pick!=null&&n.opts[Number(pick)]!=null)send(n.act,n.opts[Number(pick)],Number(pick))
  else activate(n)
})
