// Blocks live in the active case draft. Only an explicit Record writes events.
let freePicking=false, freePickerY=0, freeCategory='', freeCatalog
function freeDefinitions(){
  if(freeCatalog)return freeCatalog
  const byKey=new Map()
  const vital=(index,label,unit='',kind='number',opts)=>{
    const key=vKeys[index]
    byKey.set(index,{key,label,unit,kind,opts})
  }
  vital(0,'Heart rate','bpm')
  vital(1,'Systolic','mmHg')
  vital(2,'Diastolic','mmHg')
  vital(3,'SpO₂','%')
  vital(4,'Respirations','/min')
  vital(5,'EtCO₂','mmHg')
  vital(8,'Blood glucose','', 'number')
  vital(9,'Glucose unit','','select',glucodes)
  for(const [label,i,unit,kind] of moreVitals){
    if(Array.isArray(unit))vital(i,label,'','select',unit.filter(Boolean))
    else vital(i,label,unit,kind)
  }
  vital(17,'Notes','','textarea')
  const blocks=new Map()
  const add=(id,label,keys,icon,tone,keywords='')=>blocks.set(id,{
    id,label,fields:keys.map(i=>byKey.get(i)),icon,tone,keywords,vital:true,
    group:id==='vitals'?'Quick entry':'Single vitals'
  })
  add('vitals','Vitals',[0,3,1,2,4,5,8,9,6,7,10,11,12,13,14,15,16,18,19,20,17],'Vitals','teal','set core full')
  add('hr','Heart rate',[0],'PulseHeart','red','hr pulse')
  add('bp','Blood pressure',[1,2],'Vitals','blue','bp sbp dbp')
  add('spo2','SpO₂',[3],'BGL','teal','spo2 sat saturation')
  add('rr','Respirations',[4],'Lungs','teal','rr respiratory rate')
  add('glucose','Glucose',[8,9],'BGL','plum','sugar bgl fingerstick')
  add('etco2','EtCO₂',[5],'Trend','gold','etco2 capnography')
  add('temp','Temperature',[6],'Temp','rust','temp')
  add('pain','Pain',[7],'Levels','gold')
  add('gcs','GCS',[14,15,16],'Eye','violet','glasgow')
  add('oxygen','Oxygen device',[10],'Lungs','blue','o2')
  add('flow','Flow',[11],'Lungs','teal','o2 oxygen')
  add('map','MAP',[12],'Vitals','red','mean pressure')
  add('refill','Refill',[13],'Watch','rust','capillary')
  add('rass','RASS',[18],'Head','violet')
  add('nihss','NIHSS',[19],'Head','blue')
  add('race','RACE',[20],'Watch','teal')
  add('vitalNotes','Vital notes',[17],'Notes','ink','vital signs comments')
  for(const block of documentationBlocks())blocks.set(block.id,block)
  freeCatalog=blocks
  return blocks
}
function freeButton(data,label,ic='',cls='',attrs=''){
  return '<button type="button" '+data+' class="'+cls+'" '+attrs+'>'+(ic?glyph(ic,22):'')+
    (label?'<span>'+htmlText(label)+'</span>':'')+'</button>'
}
function blockChips(values,current,mode='single'){
  return '<div class="fastOptions freeChips">'+values.map((v,i)=>{
    const on=mode==='multi'?current.split('\n').includes(v):current===v
    return freeButton('data-chip="'+i+'"',v,'','','aria-pressed="'+on+'"')
  }).join('')+'</div>'
}
function freeControl(f,value,j){
  const title=htmlText(f.label),val=htmlText(value)
  const tag='<span>'+title+(f.unit?'<em>'+htmlText(f.unit)+'</em>':'')+'</span>'
  const list=f.act==='f:33'?'freeDrugNames':f.label==='Procedure name'?'freeProcedureNames':''
  const input=' autocomplete="off" data-input="'+j+'"'+(list?' list="'+list+'"':'')
  const field='data-free-field="'+j+'"'
  if(f.kind==='multi'){
    return '<div '+field+' role="group" aria-label="'+title+'" class="freeSelect"><strong>'+title+'</strong>'+blockChips(f.opts,value,'multi')+'</div>'
  }
  if(f.kind==='select'){
    if((f.opts.length<=6&&!f.unitsByDelivery)||f.key||f.buttons){
      return '<div '+field+' role="group" aria-label="'+title+'" class="freeSelect">'+
        '<strong>'+title+'</strong>'+blockChips(f.opts,value)+'</div>'
    }
    const mismatch=value&&!f.opts.includes(value)
    const choices=mismatch?[value,...f.opts]:f.opts
    return '<label '+field+' class="boxField"><span>'+title+'</span><select'+input+'><option value="">—</option>'+
      choices.map(o=>'<option'+(value===o?' selected':'')+'>'+htmlText(o)+'</option>').join('')+'</select>'+
      (mismatch?'<span class="blockError">Check this unit against the delivery.</span>':'')+'</label>'
  }
  const number=f.kind==='number',time=f.kind==='datetime-local'
  const type=number?'inputmode="decimal" enterkeyhint="next"':time?'type="datetime-local" step="1"':'type="text"'
  const control=f.kind==='textarea'?'<textarea rows="2"'+input+'>'+val+'</textarea>':
    '<input '+type+input+' value="'+val+'"'+(number?' placeholder="—"':'')+'>'
  const suggestions=f.key==='glucose'?['LO','HI']:f.choices
  return '<div '+field+' class="freeControl'+(number?' numeric':'')+(f.key==='glucose'?' freeGlucose':'')+'">'+
    '<label class="boxField'+(number?' numberField':'')+'">'+tag+control+'</label>'+
    (suggestions?.length?blockChips(suggestions,value,f.multi?'multi':'single'):'')+'</div>'
}
function blockValues(block,def){
  return def.fields.map((f,i)=>[f,(block.values[i]||'').trim()]).filter(([,v])=>v)
}
function entryControl(def,row,j){
  let field=def.fields[j]
  if(field.unitsByDelivery){
    const delivery=row.values[def.fields.findIndex(f=>f.act==='drug:delivery')]
    field={...field,opts:field.unitsByDelivery[delivery]||[]}
  }
  return freeControl(field,row.values[j]||'',j)
}
function earlierDraftText(row){
  // v1 summaries did not carry native field IDs. Keep the original order and
  // labels for review without assigning values to a different form schema.
  const labels={
    med:['Medication or fluid','Dose and unit','Route','Status','Response / notes'],
    proc:['Procedure name','Site / side','Attempt count','Procedure result','Findings / notes'],
    assessment:['Area / concern','Findings','Changes / response'],
    arrest:['Event','Rhythm','Pulse','Interventions / response'],
    ecg:['Rhythm','Lead(s)','Observed findings'],
    score:['Reported score','Context / limitations'],
    region:['Finding','Location / details']
  }[row.id.split('/')[0]]
  return row.values.map((v,i)=>v?(labels?.[i]||'Field '+(i+1))+' · '+v:'').filter(Boolean).join('\n')
}
function freeBlockView(block,i){
  const def=freeDefinitions().get(block.id)
  const name=def?.label||'Unavailable block'
  const legacy=block.legacy||!def||block.values.length!==def.fields.length
  const values=legacy?[]:blockValues(block,def)
  const plain=values.map(([f,v])=>(f.key==='glucose_unit'?'':f.label+' ')+v+(f.unit?' '+f.unit:'')).join(' · ')
  const iconButton=(action,label,icon)=>freeButton('data-free="'+action+'"','',icon,'freeIcon',
    'aria-label="'+htmlText(label)+'" title="'+htmlText(label)+'"')
  const fold=block.folded
  const time=block.time?'<time>'+htmlText(block.time.slice(11,19))+' UTC</time>':''
  const header='<div class="blockHead"><button type="button" class="blockLabel" data-free="fold" aria-expanded="'+!fold+'">'+
    glyph(def?.icon||'Warning',24)+'<span>'+htmlText(name)+(fold?time+'<small>'+htmlText(plain||'Empty')+'</small>':'')+'</span>'+glyph('Fold',16)+'</button>'+
    (!legacy?iconButton('repeat','Add another '+name,'RepeatBlock'):'')+iconButton('remove','Remove '+name,'RemoveBlock')+'</div>'
  let body=''
  if(!fold&&!legacy){
    const slots=block.selected||def.fields.map((_,i)=>i)
    const fields=slots.map(j=>entryControl(def,block,j))
    const extra=block.id==='vitals'?fields.splice(8):[]
    const populated=block.values.slice(8).some(v=>v.trim())
    const clock=def.target==='patient'?'':'<div class="blockTime"><label>'+glyph('Clock',17)+
      '<input type="datetime-local" aria-label="Observation time UTC" data-time step="1" value="'+htmlText(block.time)+'"><span>UTC</span></label>'+
      freeButton('data-free="now"','Now')+'</div>'
    const hint=def.medication?medicationHint(def,block):def.target==='patient'?'Updates case details. Blank fields stay unchanged.':
      def.worksheet?'Saves in progress unless you choose Complete.':''
    body='<div class="blockBody">'+clock+(hint?'<p class="entryHint">'+htmlText(hint)+'</p>':'')+
      '<div class="blockFields">'+fields.join('')+'</div>'+
      (extra.length?'<details'+(populated?' open':'')+'><summary>More vitals &amp; neuro'+glyph('Fold',17)+'</summary><div class="blockFields">'+extra.join('')+'</div></details>':'')+
      entryShortcuts(def,block)+'</div>'
  }
  if(legacy&&!fold)body='<p class="entryHint">Earlier draft. Copy any needed values into new sub-blocks, then remove this draft.</p><pre class="oldEntry">'+
    htmlText(earlierDraftText(block))+'</pre>'
  return '<section data-block="'+i+'" aria-label="'+htmlText(name)+'" data-tone="'+(def?.tone||'ink')+'">'+header+body+'</section>'
}
function freeFooter(){
  const options=[['hr','HR'],['bp','BP'],['spo2','SpO₂'],['rr','RR'],['glucose','Glucose']]
  return '<div class="freeFooter"><div class="freeActions">'+
    freeButton('data-free="pick"','Add field','Add')+freeButton('data-free="record"','Record all','Check','redBtn')+
    '</div><div class="freeStrip" role="group" aria-label="Append a vital">'+options.map(([id,short])=>{
      const b=freeDefinitions().get(id)
      return freeButton('data-append="'+id+'"',short,b.icon,'','aria-label="Add '+htmlText(b.label)+'" data-tone="'+b.tone+'"')
    }).join('')+'</div></div>'
}
function renderFreestyle(){
  if(freePicking||!freeBlocks.length){desk.innerHTML=freeLibraryView();return}
  const count=freeBlocks.length
  const label=count+(count===1?' entry':' entries')
  freeCategory=''
  const lists=freeBlocks.some(row=>row.id==='proc'||row.id==='med')?freeSuggestions():''
  desk.innerHTML=fastHeading('Freestyle','Freestyle','violet','<span class="blockCount">'+label+'</span>')+
    freeSearchBar()+'<p class="hint" id="stackHint">Add fields to an entry, or repeat it for a new observation.</p>'+
    '<div id="freeStack">'+freeBlocks.map(freeBlockView).join('')+'</div>'+freeFooter()+lists
}
function medicationHint(def,block){
  if(block.selected?.includes(def.fields.findIndex(f=>f.act==='weight')))return 'Weight changes apply to this entry only.'
  const weight=lastState.c.weight,basis=lastState.fields[15]
  return (weight&&basis&&basis!=='Unknown'?'Case weight · '+weight+' kg · '+basis+'. ':'Add weight and basis to record. ')+
    'Weight changes apply to this entry only.'
}
function freeSuggestions(){
  const list=(id,values)=>'<datalist id="'+id+'">'+values.map(v=>'<option value="'+htmlText(v)+'"></option>').join('')+'</datalist>'
  return list('freeDrugNames',JSON.parse(packs['Drug cards']).map(c=>c.title))+list('freeProcedureNames',procSuggestions)
}
function saveFreeDraft(){
  if(writable)persistSession(state)
}
function freeScroll(index){
  const node=desk.querySelector('[data-block="'+index+'"]')
  if(node)node.scrollIntoView({block:'start'})
}
function closeBlockPicker(){
  freePicking=false;renderFreestyle();scrollTo(0,freePickerY)
}
function showBlockGroup(category=''){
  freeCategory=category
  el('freeSearch').value=''
  updatePartResults('')
}
function appendBlock(id,selected){
  const def=freeDefinitions().get(id)
  if(!def)return
  const row={id,time:new Date().toISOString().slice(0,19),values:def.fields.map(()=>''),folded:false}
  if(selected)row.selected=selected.slice()
  freeBlocks.push(row)
  saveFreeDraft()
  freePicking=false
  renderFreestyle()
  if(freeBlocks.length===1)scrollTo(0,0)
  else freeScroll(freeBlocks.length-1)
}
function blockEntry(row,index){
  const def=freeDefinitions().get(row.id)
  function reject(message){throw Object.assign(new Error(message),{index})}
  if(!def||row.legacy||row.values.length!==def.fields.length)reject('Move this earlier draft into new sub-blocks before recording.')
  if(row.selected&&row.values.some((v,j)=>v.trim()&&!row.selected.includes(j)))reject('Review all entered fields before recording.')
  const pairs=blockValues(row,def)
  if(!pairs.length)reject('Enter a value or remove this empty block.')
  for(const [f,v] of pairs){
    if(f.kind==='multi'&&v.split('\n').some(x=>!f.opts.includes(x)))reject('Check '+f.label+'.')
    if(f.kind==='select'&&!f.opts.includes(v)&&!f.unitsByDelivery)reject('Choose a value for '+f.label+'.')
  }
  if(def.vital){
    const values=Object.fromEntries(pairs.map(([f,v])=>[f.key,v]))
    if(values.glucose&&!values.glucose_unit)reject('Choose mg/dL or mmol/L for glucose.')
    if(values.glucose_unit&&!values.glucose)reject('Enter a glucose reading or clear its unit.')
    if(values.glucose)values.glucose=values.glucose.toUpperCase()
    return {kind:'vitals',time:row.time,values}
  }
  if(def.target!=='note')return {kind:'native',def,time:row.time,values:row.values.map(v=>v.trim())}
  const detail=pairs.map(([f,v])=>f.label+': '+v).join('\n')
  return {kind:'note',time:row.time,title:'Freestyle · '+def.label,detail}
}
function recordFreestyle(){
  if(!freeOpen||!freeBlocks.length)return
  try{
    const entries=freeBlocks.map(blockEntry)
    const reviews=[],prior=state
    const result=recordBlocks(prior,entries,Date.now(),reviews)
    const before=lastState.c.events.length
    const added=JSON.parse(result).c.events.slice(before)
    const pending=added.filter(e=>e.pending).length
    const finish=()=>{
      if(state!==prior){inform('The case has changed. Review this stack again.');return}
      state=result
      freeBlocks=[];freeOpen=false;freePicking=false
      homeGroup='';modeKey=''
      while(trail.length&&['Freestyle','Overview'].includes(trail.at(-1).dest))trail.pop()
      send('go:Overview')
      saveFreeDraft()
      scrollTo(0,0)
      inform('Saved '+entries.length+(entries.length===1?' entry':' entries')+(pending?' · '+pending+' pending':'')+'.')
    }
    if(reviews.length||pending){
      popup('Review entries')
      line(entries.length+(entries.length===1?' entry':' entries')+(pending?' · '+pending+' pending':''))
      for(const item of reviews){
        line((item.pending?'Pending · ':'')+item.title).className='reviewName'
        line(item.detail).className='reviewBody'
      }
      for(const e of added)if(e.kind!=='Medication'){
        line((e.pending?'Pending · ':'')+e.label).className='reviewName'
        line(e.detail).className='reviewBody'
      }
      option('Confirm and record',()=>{device.close();finish()}).className='confirmStack'
      option('Keep editing',()=>device.close())
      device.scrollTop=0
    }else finish()
  }catch(error){
    const i=error.index
    if(!freeBlocks[i]){inform(error.message);return}
    freeBlocks[i].folded=false
    renderFreestyle()
    const node=desk.querySelector('[data-block="'+i+'"]')
    const warning=document.createElement('p')
    warning.className='blockError';warning.setAttribute('role','alert')
    warning.textContent='Block '+(i+1)+' · '+error.message
    node.querySelector('.blockHead').after(warning)
    node.querySelector('details')?.setAttribute('open','')
    freeScroll(i)
  }
}
function freeTyping(event){
  if(screenMode!=='freestyle')return
  const t=event.target
  if(t.id==='freeSearch'){
    if(event.type==='change')return
    updatePartResults(t.value);return
  }
  const node=t.closest('[data-block]')
  if(!node)return
  const row=freeBlocks[Number(node.dataset.block)]
  if(t.hasAttribute('data-time'))row.time=t.value
  else if(t.dataset.input!=null){
    const j=Number(t.dataset.input)
    row.values[j]=t.value
    const field=freeDefinitions().get(row.id).fields[j]
    if(field.choices?.length||field.key==='glucose'){
      for(const b of t.closest('[data-free-field]').querySelectorAll('[data-chip]')){
        const v=b.textContent
        b.setAttribute('aria-pressed',String(field.multi?t.value.split('\n').includes(v):v===t.value))
      }
    }
    if(field.unitsByDelivery&&(!t.value||field.opts.includes(t.value)))t.closest('[data-free-field]').querySelector('.blockError')?.remove()
  }else return
  node.querySelector(':scope > .blockError')?.remove()
  saveFreeDraft()
}
desk.addEventListener('input',freeTyping)
desk.addEventListener('change',freeTyping)
desk.addEventListener('click',event=>{
  if(screenMode!=='freestyle')return
  const button=event.target.closest('button')
  if(!button)return
  const {free,append,category,chip,part}=button.dataset
  if(part){
    const owner=button.closest('[data-block]')
    attachPart(part,owner?Number(owner.dataset.block):undefined)
    return
  }
  if(append){appendBlock(append);return}
  if(category||free==='all'){showBlockGroup(category);return}
  if(free==='pick'){
    freePickerY=scrollY;freePicking=true;renderFreestyle();scrollTo(0,0);return
  }
  if(free==='cancel'){closeBlockPicker();return}
  if(free==='record'){recordFreestyle();return}
  const node=button.closest('[data-block]')
  if(!node)return
  const i=Number(node.dataset.block), row=freeBlocks[i]
  if(free==='repeat'){appendBlock(row.id,row.selected);return}
  if(free==='remove'){
    if((!freeDefinitions().has(row.id)||row.values.some(v=>v.trim()))&&!confirm('Remove this block and its entries?'))return
    freeBlocks.splice(i,1)
    renderFreestyle()
  }else if(free==='fold'){
    row.folded=!row.folded
    node.outerHTML=freeBlockView(row,i)
    desk.querySelector('[data-block="'+i+'"] .blockLabel')?.focus({preventScroll:true})
  }else if(free==='now'){
    row.time=new Date().toISOString().slice(0,19)
    node.querySelector('[data-time]').value=row.time
  }else if(chip!=null){
    const field=button.closest('[data-free-field]')
    const j=Number(field.dataset.freeField)
    const f=freeDefinitions().get(row.id).fields[j]
    const previous=row.values[j],v=button.textContent
    const multiple=f.multi||f.kind==='multi'
    if(multiple){
      const lines=previous.split('\n').filter(Boolean)
      row.values[j]=(lines.includes(v)?lines.filter(x=>x!==v):[...lines,v]).join('\n')
    }else row.values[j]=previous===v?'':v
    const input=field.querySelector('[data-input]')
    if(input)input.value=row.values[j]
    for(const option of field.querySelectorAll('[data-chip]')){
      option.setAttribute('aria-pressed',String(multiple?row.values[j].split('\n').includes(option.textContent):row.values[j]===option.textContent))
    }
    if(f.act==='drug:delivery'){
      const def=freeDefinitions().get(row.id),unit=def.fields.findIndex(x=>x.unitsByDelivery)
      const control=node.querySelector('[data-free-field="'+unit+'"]')
      if(control)control.outerHTML=entryControl(def,row,unit)
    }
  }else return
  node.querySelector(':scope > .blockError')?.remove()
  saveFreeDraft()
})
