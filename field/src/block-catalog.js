// Read blank controls from the same station and packs as the full-screen forms.
// Never use an active encounter's answers when creating a new block.
function blankForm(...actions){
  let state='',frame
  for(const item of actions){
    const [act,value='',index=0]=Array.isArray(item)?item:[item]
    frame=call({state,act,value,index,now:0,width:390,resource:'',payload:''})
    state=frame.state
    if(frame.resource)frame=call({state,act:'',value:'',index:0,now:0,width:390,
      resource:frame.resource,payload:packs[frame.resource]})
    state=frame.state
  }
  return frame
}
function stationFields(frame,pattern){
  return frame.nodes.filter(n=>n.k==='field'&&pattern.test(n.act)).map(n=>{
    const opts=n.opts.filter(Boolean)
    let label=n.sub, kind=opts.length?'select':n.input_kind||'text'
    if(kind==='datetime-local'&&!label.includes('UTC'))label+=' · UTC'
    if(['history','allergies','medications','complaint'].includes(n.act))kind='textarea'
    return {act:n.act,label,kind,opts,options:n.opts}
  })
}
function documentationBlocks(){
  const blocks=[...medicationBlocks(),...worksheetBlocks(),...examBlocks()]
  const quick='Quick entry',history='History & assessment'
  function add(id,label,group,icon,tone,fields,keywords='',target='form'){
    blocks.push({id,label,group,icon,tone,fields,keywords,target})
  }
  const memo=label=>({label,kind:'textarea'})
  add('note','Note',quick,'Notes','ink',[memo('Notes')],'free text jot','note')
  add('custom','Custom block',quick,'Pencil','violet',[{label:'Heading',kind:'text'},memo('Details')],'custom free text','note')
  const patient=stationFields(blankForm('go:Patient','case:profile'),/./)
  add('patient','Case details',history,'Patient','blue',patient,'patient demographics','patient')
  for(const f of patient.filter(f=>['complaint','history','allergies','medications'].includes(f.act)))
    add('patient/'+f.act,f.label,history,'Patient','blue',[f],'patient case','patient')
  const careNames=['Symptom history','Reassessment','Investigations','Narrative','Disposition','Problem list']
  const careIcons=['Speech','Survey','Lab','Notes','File','Workup']
  for(let i=0;i<careNames.length;i++){
    const open='care:new:'+i
    const page=blankForm(open)
    const expanded=page.nodes.some(n=>n.act==='care:expand')?blankForm(open,'care:expand'):page
    const fields=stationFields(expanded,/^care:(value|extra):/)
    fields.push({label:'Record status',kind:'select',act:'status',opts:['Record','Save pending']})
    add(i?'care/'+i:'symptoms',careNames[i],i>0&&i<5?'Record & reference':history,careIcons[i],'blue',
      fields,i?'care':'OPQRST onset', 'care')
  }
  for(const [group,items] of toolGroups)for(const [id,title] of items){
    if(!id.startsWith('form/'))continue
    const frame=blankForm('case:form:'+id.split('/')[1])
    const icon=toolIcon(id,title,'Forms')
    add(id,title,group,icon,toneFor[id]||iconTones[icon]||'ink',stationFields(frame,/^case:value:/),toolHints[id])
  }
  const ecg=blankForm('go:ECG','ecg:lead:0')
  const labels=prefix=>ecg.nodes.filter(n=>n.act.startsWith(prefix)).map(n=>n.text)
  add('ecg','ECG',quick,'ECG','teal',[
    {act:'lead',label:'Lead',kind:'select',opts:labels('ecg:lead:'),buttons:true},
    {act:'findings',label:'Lead findings',kind:'multi',opts:labels('ecg:toggle:')},
    {act:'ecg:note',label:'Custom findings',kind:'textarea'}
  ],'ekg 12 lead tracing','ecg')
  const arrest=blankForm('go:Resuscitation')
  const rapid=stationFields(arrest,/^(rapid:performer|f:(0|7|8|9))$/)
  const eventNames=['CPR started','ROSC','Rearrest','Rhythm & pulse','Compressor change','Electrical therapy']
  const tied=['Compressor change','Rhythm & pulse','Rhythm & pulse','Electrical therapy']
  for(const f of rapid)if(f.act.startsWith('f:')){
    const event=tied[['f:0','f:7','f:8','f:9'].indexOf(f.act)]
    f.showIf=values=>values[0]===event
  }
  add('arrest','Arrest',quick,'Arrest','red',[
    {act:'action',label:'Event',kind:'select',opts:eventNames},...rapid
  ],'CPR ROSC resuscitation shock pulse rhythm','rapid')
  for(const f of stationFields(arrest,/^rapid:(rhythm|airway|access|electrical|more)$/)){
    f.label=arrest.nodes.find(n=>n.act===f.act).text
    add('rapid/'+f.act.slice(6),'Arrest · '+f.label,'Encounter forms','Arrest','red',
      [f,rapid.find(n=>n.act==='rapid:performer')],'CPR resuscitation '+f.opts.join(' '),'rapid')
  }
  return blocks
}
