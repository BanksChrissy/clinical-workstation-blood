// Use the station's "Other drug / fluid" entry for explicitly documented
// medications. Looking up field definitions never touches the active case.
function medicationBlocks(){
  let state=''
  function read(act,value='',index=0){
    const frame=call({state,act,value,index,width:390,now:0,resource:'',payload:''})
    state=frame.state
    return frame.nodes.filter(n=>n.k==='field')
  }
  read('go:Medication')
  read('drug:other')
  read('drug:more')
  const all=read('drug:status','Administered',3)
  const unitsByDelivery={}
  const delivery=all.find(n=>n.act==='drug:delivery')
  for(const [i,choice] of delivery.opts.entries()){
    const unit=read('drug:delivery',choice,i).find(n=>n.act==='f:42')
    if(unit)unitsByDelivery[choice]=unit.opts.filter(Boolean)
  }
  const fields=all.map(({act,sub,opts})=>{
    const numeric=['weight','f:34','drug:x:c','drug:x:no','drug:x:vol'].includes(act)
    const memo=['f:38','drug:x:concern','drug:x:response'].includes(act)
    const field={act,label:sub.replace(/\s+/g,' '),kind:numeric?'number':memo?'textarea':'text'}
    if(opts.length){
      field.kind='select'
      field.opts=opts.filter(Boolean)
    }
    if(act==='drug:status')field.label='Status · blank for pending'
    if(act==='f:37')field.label='Indication / context or reason withheld'
    if(act==='drug:delivery')field.statuses=['Ordered','Prepared','Administered']
    if(['f:34','f:42','f:35','drug:x:vol','drug:x:site','drug:x:time'].includes(act))
      field.statuses=['Administered']
    if(act==='f:34'||act==='f:42')field.deliveries=Object.keys(unitsByDelivery)
    if(act==='f:42')field.unitsByDelivery=unitsByDelivery
    return field
  })
  return [{id:'med',label:'Medication',medication:true,fields,group:'Quick entry',
    icon:'Medication',tone:'gold',keywords:'drug fluid med meds order dose bolus infusion'}]
}

// Prepare the station's actual timeline entry for the stack review. Only the
// host's explicit confirmation installs the resulting transaction.
function commitMedication(ctx){
  const {step,snapshot,original,def,values,reviews}=ctx
  const input=Object.fromEntries(def.fields.map((field,i)=>[field.act,values[i]||'']))
  if(!def.fields.some(({act})=>!['weight','group','f:15'].includes(act)&&input[act]))
    throw Error('Enter a medication or a detail for a pending entry.')
  if(input.weight&&input.weight!==original.c.weight&&!input['f:15'])
    throw Error('Choose Measured or Estimated for the entered weight.')

  // An editor, review or amendment may already be open. Discard it only in
  // the private working copy, never in the user's actual medication draft.
  let view=step('go:Medication')
  const find=act=>view.nodes.find(n=>n.act===act)
  if(find('drug:cancel'))view=step('drug:cancel')
  if(find('drug:back'))view=step('drug:back')
  if(find('drug:discard'))view=step('drug:discard')
  if(view.section!=='Medication')view=step('go:Medication')
  if(!find('drug:other'))throw Error('Could not open a fresh medication entry.')
  view=step('drug:other')
  if(!find('drug:x:c'))view=step('drug:more')
  if(!find('f:33')||snapshot().med.edit)throw Error('Could not start a new medication event.')

  for(const field of def.fields){
    const {act,label}=field,value=input[act]
    if(!value)continue
    const node=find(act)
    if(!node)throw Error('Clear '+label+' or select a compatible status and delivery.')
    const index=node.opts.length?node.opts.indexOf(value):0
    if(index<0)throw Error('Choose a valid '+label.toLowerCase()+' for this entry.')
    if(node.text!==value)view=step(act,value,index)
    if(find(act)?.text!==value)throw Error(view.notice||'Check '+label+'.')
  }
  if(!find('weight')?.text||!['Measured','Estimated'].includes(find('f:15')?.text))
    throw Error('Enter weight in kg and choose Measured or Estimated.')
  const weight=find('weight').text,basis=find('f:15').text
  view=step('drug:review')
  if(!find('drug:save'))throw Error(view.notice||'Check the medication entry before saving.')
  const pending=find('drug:save').text==='Save pending'
  const calculation=view.nodes.find(n=>n.k==='body'&&n.text.startsWith('Calculated volume /'))?.text
  const result=step('drug:save')
  const events=snapshot().c.events,event=events.at(-1)
  if(events.length!==original.c.events.length+1||event.kind!=='Medication'||event.target||
     event.voided||event.pending!==pending)throw Error(result.notice||'Could not record this medication.')
  const saved=JSON.parse(event.structured)
  if(saved.schema!=='med-1'||saved.drug!=='Other'||saved.weight!==weight||saved.basis!==basis||
     saved.custom!==input['f:33']||saved.status!==input['drug:status'])
    throw Error('The medication record did not match this block.')
  // Weight and basis belong to this event. Do not overwrite the case's
  // weight, calculator settings, or an unrelated medication / amendment.
  const detail=calculation?event.detail+'\n'+calculation.replace(/\n/g,' '):event.detail
  reviews.push({title:event.label,detail,pending:event.pending})
  original.c.events.push(event)
}
