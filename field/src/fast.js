// Focused sections keep the existing inputs in place. Only the station owns
// a draft. Changing a section never sends a clinical action to the station.
function fastHeading(title,icon,tone,action=''){
  return titleRow('<i class="fastIcon" data-tone="'+tone+'">'+glyph(icon,23)+'</i>'+title,action)
}
function fastPanels(sections){
  const tabs=sections.map(([id,label,icon,tone,filled],i)=>
    '<button type="button" data-fast-tab="'+id+'" data-tone="'+tone+'" aria-controls="fast-'+id+
    '" aria-pressed="'+(i===0)+'" class="'+(filled?'hasValues':'')+'">'+glyph(icon,23)+'<span>'+label+'</span></button>'
  ).join('')
  return '<div class="fastTabs" role="group" aria-label="Form sections">'+tabs+'</div>'+
    sections.map(([id,label,icon,tone,filled,body],i)=>
      '<section id="fast-'+id+'" class="fastPanel" data-tone="'+tone+'" aria-label="'+label+'"'+(i?' hidden':'')+'>'+body+'</section>'
    ).join('')
}
function selectFastTab(id){
  const next=el('fast-'+id)
  if(!next||!next.classList.contains('fastPanel'))return
  for(const tab of desk.querySelectorAll('[data-fast-tab]')){
    const active=tab.dataset.fastTab===id
    tab.setAttribute('aria-pressed',String(active))
    el(tab.getAttribute('aria-controls')).hidden=!active
  }
  const actions=desk.querySelector('.fastActions')
  if(actions)actions.hidden=id==='history'
}
function fastChoices(label,act,value,items,tone,numbers=false){
  const options=value&&!items.includes(value)?[...items,value]:items
  const buttons=options.map((item,i)=>!item?'':'<button type="button" data-fast-option="'+htmlText(item)+
    '" data-choice-index="'+i+'" aria-pressed="'+(value===item)+'">'+htmlText(item)+'</button>').join('')
  return '<div class="fastChoices" role="group" aria-label="'+label+'" data-tone="'+tone+'" data-fast-field="'+act+
    '"><h2>'+label+'</h2><div class="fastOptions'+(numbers?' numbers':'')+'">'+buttons+'</div></div>'
}
function fastHasData(panel){
  return [...panel.querySelectorAll('input,textarea')].some(field=>field.value.trim())||
    !!panel.querySelector('button[aria-pressed="true"]')
}
function fastMark(section){
  const tab=desk.querySelector('[data-fast-tab][aria-pressed="true"]')
  if(tab&&tab.getAttribute('aria-controls')===section.id)tab.classList.toggle('hasValues',fastHasData(section))
}
desk.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b)return
  const panel=b.closest('.fastPanel')
  if(b.dataset.fastTab){
    if(b.getAttribute('aria-pressed')!=='true'){
      remember(place())
      selectFastTab(b.dataset.fastTab)
      syncBack()
    }
    scrollTo(0,0)
    return
  }
  if(!panel)return
  if(b.dataset.fastOption){
    const choices=b.closest('[data-fast-field]')
    const act=choices.dataset.fastField
    const clear=b.getAttribute('aria-pressed')==='true'
    setDraft(act,clear?'':b.dataset.fastOption,clear?0:Number(b.dataset.choiceIndex))
    // Use the engine's actual value if a draft change is rejected.
    const i=Number(act.split(':').at(-1))
    const value=act.startsWith('v:')?lastState.vit[vKeys[i]]:procedureDraft()?.values[i]
    for(const item of choices.querySelectorAll('[data-fast-option]'))
      item.setAttribute('aria-pressed',String(item.dataset.fastOption===value))
  }
  fastMark(panel)
})
desk.addEventListener('input',e=>{
  const panel=e.target.closest('.fastPanel')
  if(panel)fastMark(panel)
})

function vitalsView(){
  const o=lastState,v=o.vit
  const base=[['Heart rate',0,'bpm'],['SpO₂',3,'%'],['Systolic',1,'mmHg'],['Diastolic',2,'mmHg'],['Respirations',4,'/min'],['EtCO₂',5,'mmHg']]
  const measure=([name,i,unit,kind])=>{
    if(Array.isArray(unit))return fastChoices(name,'v:'+i,v[vKeys[i]],unit,'violet',true)
    return editInput(name,'v:'+i,v[vKeys[i]],unit,kind||'num','placeholder="—"')
  }
  const filled=rows=>rows.some(([,i])=>v[vKeys[i]])
  const extra=moreVitals.filter(([,i])=>i<14), neuro=moreVitals.filter(([,i])=>i>=14)
  const edit=frame.nodes.find(n=>n.k==='text'&&n.text.startsWith('Amend vital set'))
  const serial=frame.nodes.filter(n=>n.k==='row'&&n.act.startsWith('open:'))
  const history=serial.length?groupTitle('Recorded sets · UTC')+serial.map(n=>
    '<button class="historyEntry" data-to="event/'+Number(n.act.slice(5))+'"><b>'+htmlText(n.text)+'</b><span>'+htmlText(n.sub)+'</span></button>'
  ).join(''):'<div class="emptyLog">'+glyph('Timeline',26)+'No recorded sets yet.</div>'
  const panels=fastPanels([
    ['core','Core','Vitals','teal',filled(base)||v.glucose||v.glucose_unit||o.encounter.measurement,
      (edit?'':timeField('Measurement time','case:time',o.encounter.measurement))+
      '<div class="measureGrid">'+base.map(measure).join('')+'</div>'+glucoseField(v)],
    ['extra','More','Lungs','blue',filled(extra)||v.notes,
      '<div class="measureGrid">'+extra.map(measure).join('')+'</div>'+editInput('Notes','v:17',v.notes,'','memo')],
    ['neuro','Neuro','Head','violet',filled(neuro),neuro.map(measure).join('')],
    ['history','History','Timeline','ink',false,history]
  ])
  return fastHeading('Vitals','Vitals','teal',navButton('Trends','Trends','Trend','plain small'))+
    (edit?'<p class="banner">'+htmlText(edit.text)+'</p>':'')+panels+
    '<div class="fastActions">'+(hasNode('unlink')?opButton('unlink',hasNode('unlink').text):'')+
    '<div class="saveLine">'+opButton('clearVital','Clear draft',null,'inlineBtn')+
    opButton('saveVital',edit?'Save changes':'Record vitals','Check','redBtn')+'</div>'+
    (edit?'':'<p class="hint">Leave time blank to use the time of recording.</p>')+
    '<div class="asideLinks">'+navButton('Scores','Scores','Scores')+navButton('Review','Findings','Workup')+'</div></div>'
}

function procedureView(){
  const d=procedureDraft(),v=d.values
  const field=(name,i,kind='text',attr='')=>editInput(name,'sheet:field:'+i,v[i],'',kind,attr)
  const choice=(name,i,opts,tone)=>fastChoices(name,'sheet:field:'+i,v[i],['',...opts],tone)
  const filled=indices=>indices.some(i=>v[i])
  const name='<div class="suggestWrap">'+field('Procedure name',4,'text','id="procName" placeholder="Type any procedure" role="combobox" aria-expanded="false" aria-controls="procList" aria-autocomplete="list"')+
    '<button class="choose" aria-label="Browse procedure suggestions" data-op="browse" type="button">'+glyph('Fold')+'</button>'+
    '<div id="procList" role="listbox" hidden></div></div>'
  const setup=name+timeField('Procedure time','sheet:field:1',v[1])+
    '<div class="pairGrid">'+field('Attempts',8,'text','inputmode="numeric"')+field('Site / side',5)+'</div>'+
    field('Device / equipment',6)+
    choice('Care status',0,['Not recorded','Planned','In progress','Attempted','Performed','Not performed','Stopped'],'plum')
  const outcome=choice('Procedure result',10,['Intended result obtained','Partial result','No result obtained','Uncertain','Not assessed'],'teal')+
    choice('Response',15,['Improved','Unchanged','Worsened','Mixed / uncertain','Not assessed'],'teal')+
    choice('Complications',16,['None observed','Complication observed','Uncertain','Not assessed'],'rust')+
    field('Complications / action',17,'memo')
  const details='<div class="pairGrid">'+field('Performed by',2)+field('Indication',3)+'</div>'+
    field('Preparation / approach',7)+field('Procedure details',9,'memo')+field('Findings',11,'memo')+field('Ongoing concerns / next step',18,'memo')
  return fastHeading('Procedure','Procedure','plum',navButton('Sheets','Worksheets','Worksheets','plain small'))+
    (d.target?'<p class="banner">Editing procedure #'+Number(d.target)+'</p>':'')+
    fastPanels([
      ['setup','Setup','Procedure','plum',filled([0,1,4,5,6,8]),setup],
      ['outcome','Outcome','Vitals','teal',filled([10,15,16,17]),outcome],
      ['details','Details','Notes','ink',filled([2,3,7,9,11,18]),details]
    ])+
    '<div class="fastActions"><div class="saveLine">'+opButton('clearProc','Clear draft',null,'inlineBtn')+
    opButton('reviewProc','Review entry','File','redBtn')+'</div>'+
    opButton('fullProc','Open full worksheet','Worksheets','inlineBtn')+
    '<p class="hint">Use the full worksheet for individual attempts, medication links and repeat checks.</p></div>'
}

function reviewView(){
  const entry=frame.nodes.filter(n=>n.k==='body')
  return fastHeading('Review procedure','File','plum')+
    '<div class="reviewSheet" data-tone="plum">'+entry.map(n=>'<p>'+htmlText(n.text)+'</p>').join('')+'</div>'+
    '<p class="hint">The timeline records the save time. Procedure time is included in the entry.</p>'+
    '<div class="saveLine">'+opButton('sheet:edit','Edit','Pencil')+
    (hasNode('sheet:complete')?opButton('sheet:complete','Save procedure','Check','redBtn'):'')+'</div>'+
    (hasNode('sheet:record')?opButton('sheet:record','Save in progress',null,'inlineBtn'):'')
}
