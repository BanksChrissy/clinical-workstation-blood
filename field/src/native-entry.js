// Stage one form entry on an isolated copy of the current encounter. The
// original editor, pending changes and other entries must never be replayed.
function commitNativeBlock(original,entry,measured,time,reviews){
  const {def,values}=entry
  let scratch=JSON.stringify(original),resource=''
  function step(act,value='',index=0){
    const req={state:scratch,act,value,index,now:measured,width,resource,payload:packs[resource]||''}
    let next=call(req)
    if(next.resource&&next.resource!==resource){
      const first=next
      next=call({...req,state:first.state,act:'',value:'',index:0,resource:first.resource,payload:packs[first.resource]})
      if(first.notice)next.notice=first.notice
    }
    if(!next.state||!next.nodes)throw Error('Cannot open '+def.label+'.')
    resource=next.resource||''
    scratch=next.state
    return next
  }
  const snapshot=()=>JSON.parse(scratch)
  const ctx={def,values,step,snapshot,original,time,measured,reviews}
  for(const [i,f] of def.fields.entries()){
    if(values[i]&&f.showIf&&!f.showIf(values))throw Error('Clear '+f.label+' or check the related selection.')
  }
  if(def.medication)return commitMedication(ctx)
  if(def.worksheet)return commitWorksheet(ctx)
  if(def.exam)return commitExam(ctx)

  const target=def.target
  const copy=snapshot(),blank=JSON.parse(blankForm('go:Overview').state)
  const reset={form:'encounter',ecg:'ecg',rapid:'rapid',care:'care'}[target]
  if(reset)copy[reset]=blank[reset]
  if(target==='rapid')for(const j of [0,7,8,9])copy.fields[j]=''
  scratch=JSON.stringify(copy)
  const items=def.fields.map((f,i)=>[f,values[i]]).filter(([,v])=>v)
  const fieldValues=Object.fromEntries(items.map(([f,v])=>[f.act,v]))
  function put(f,value){
    const input=f.kind==='datetime-local'?value.replace('T',' '):value
    const index=f.options?.length?f.options.indexOf(input):0
    if(index<0)throw Error('Check '+f.label+'.')
    const next=step(f.act,input,index)
    if(next.notice)throw Error(next.notice)
    return input
  }
  if(target==='patient'){
    step('go:Patient')
    const changes=[]
    for(const [f,v] of items){
      put(f,v)
      const after=snapshot()
      const read=o=>f.act.startsWith('case:profile:')?o.c.profile.details[Number(f.act.split(':')[2])]||'':
        f.act==='group'?o.group:f.act==='f:15'?o.fields[15]:f.act==='case:scope'?o.c.profile.scope:o.c[f.act]
      if(read(after)!==v)throw Error('Check '+f.label+'.')
      const prior=read(original)
      if(prior&&prior!==v)changes.push(f.label+' · '+prior+' → '+v)
    }
    const updated=snapshot()
    // Keep the event array shared with recordBlocks for subsequent entries.
    const {events,...details}=updated.c
    Object.assign(original.c,details)
    original.group=updated.group
    original.fields[15]=updated.fields[15]
    if(changes.length)reviews.push({title:'Update case details',detail:changes.join('\n')})
    return
  }
  let result,schema
  if(target==='form'||target==='care'){
    const care=target==='care'
    const i=def.id==='symptoms'?0:Number(def.id.split('/')[1])
    const page=step((care?'care:new:':'case:form:')+i)
    if(care&&page.nodes.some(n=>n.act==='care:expand'))step('care:expand')
    if(!items.some(([f])=>f.act!=='status'))throw Error('Enter at least one finding.')
    const expected=[]
    for(const [f,v] of items)if(f.act!=='status')expected.push([f,put(f,v)])
    result=step(!care?'confirm:case:save':fieldValues.status==='Save pending'?'care:pending':'care:save')
    schema=care?'care-v1':'encounter-v1'
    if(snapshot().c.events.length>original.c.events.length){
      const payload=JSON.parse(snapshot().c.events.at(-1).structured)
      if((care?payload.id:payload.form)!==i)throw Error('Check the form selection.')
      for(const [f,v] of expected){
        const [,slot,id]=f.act.split(':')
        if(payload[slot==='extra'?'extra':'values'][id]!==v)throw Error('Check '+f.label+'.')
      }
    }
  }else if(target==='ecg'){
    const [lead,findings,note]=values
    if(!lead||(!findings&&!note))throw Error('Choose the lead and add a finding.')
    const i=def.fields[0].opts.indexOf(lead)
    step('go:ECG');step('ecg:lead:'+i)
    const picks=findings.split('\n').filter(Boolean)
    for(const text of picks)step('ecg:toggle:'+def.fields[1].opts.indexOf(text))
    if(note)step('ecg:note',note)
    step('ecg:done')
    result=step('ecg:record')
    schema='lead-findings-v1'
    if(snapshot().c.events.length>original.c.events.length){
      const saved=JSON.parse(snapshot().c.events.at(-1).structured).leads[i]
      if(!saved||saved.note!==note||picks.length!==saved.picks.length||!picks.every(v=>saved.picks.includes(v)))
        throw Error('Review the findings selected for this lead.')
    }
  }else if(target==='rapid'){
    step('go:Resuscitation')
    if(!values[0])throw Error('Select the arrest event.')
    for(const [f,v] of items)if(f!==def.fields[0])put(f,v)
    result=def.id==='arrest'?step('resus:'+values[0]):step(def.fields[0].act,values[0],def.fields[0].options.indexOf(values[0]))
    schema='rapid-v1'
  }else throw Error('No recording action for this entry.')
  const after=snapshot(),event=after.c.events.at(-1)
  if(after.c.events.length!==original.c.events.length+1||!event?.structured||
    JSON.parse(event.structured).schema!==schema)throw Error(result.notice||'Check '+def.label+'.')
  original.c.events.push(event)
  if(target==='rapid')original.rapid.receipt=event.id
}
