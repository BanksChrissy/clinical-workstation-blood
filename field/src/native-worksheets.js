// Worksheet definitions come directly from the same pinned packs as the station.
// A section references its original field slots, even when stacked on its own.
function worksheetBlocks(){
  const packsByRoute={sheet:JSON.parse(packs.Treatment),ops:JSON.parse(packs.Operations)}
  const blocks=[]
  for(const [group,items] of toolGroups)for(const [route,caption] of items){
    const [type,id]=route.split('/')
    if(type!=='sheet'&&type!=='ops')continue
    const number=Number(id),sheet=packsByRoute[type][number]
    const area=type==='sheet'?'Treatment':'Operations'
    const icon=toolIcon(route,caption,type==='ops'?'Operations':'Procedure')
    const tone=iconTones[icon]||(type==='ops'?'rust':'plum')
    const keywords=[toolHints[route],sheet.category,sheet.title].join(' ').trim()
    const sections=new Map()
    function control(f,index){
      const label=f.kind==='datetime-local'?f.label+' · UTC':f.label
      const result={label,kind:f.kind,act:'sheet:field:'+index,section:f.section}
      if(f.opts.length)result.opts=f.opts.filter(v=>v.trim())
      if(f.choices.length){result.choices=f.choices.filter(v=>v.trim());result.multi=f.multi}
      return result
    }
    const base=sheet.fields.map(control)
    for(const f of base){
      if(!sections.has(f.section))sections.set(f.section,[])
      sections.get(f.section).push(f)
    }
    // The station opens primary rows automatically. Additional rows are
    // allocated only if their fields have observations to record.
    let start=base.length
    const rows=sheet.rows.map((row,i)=>row.fields.map(f=>({...control(f,start++),row:i})))
    const worksheet={area,number,title:sheet.title}
    const status={label:'Worksheet status · blank saves in progress',kind:'select',
      opts:['In progress','Complete'],status:true,section:'Documentation'}
    const fullRows=rows.flatMap((row,i)=>row.map(f=>({...f,label:sheet.rows[i].label+' · '+f.label})))
    if(route==='sheet/3'){
      const order=[4,1,5,8,10,11,0,2,3,6,15,16,17,18]
      const quick=order.map(i=>base[i])
      quick[0]={...quick[0],label:'Procedure name'}
      blocks.push({id:'proc',label:'Procedure',group:'Quick entry',icon:'Procedure',tone:'plum',
        keywords:'free entry intervention '+keywords,
        fields:[...quick,...base.filter((f,i)=>!order.includes(i)),...fullRows,status],worksheet})
    }
    blocks.push({id:route,label:caption+' · Full',group,icon,tone,keywords,
      fields:[...base,...fullRows,status],worksheet})
    function section(key,name,fields){
      const label=name===caption?caption:caption+' · '+name
      blocks.push({id:route+'/'+key,label,group,icon,tone,keywords,fields,worksheet})
    }
    let i=0
    for(const [name,fields] of sections)section('section-'+i++,name,fields)
    rows.forEach((fields,j)=>section('row-'+j,sheet.rows[j].label,fields))
  }
  return blocks
}

function commitWorksheet({step,snapshot,original,def,values,measured}){
  const {area,number,title}=def.worksheet
  const draft=()=>snapshot().sheets.drafts.find(d=>d.area===area&&d.title===title&&!d.target)
  const fields=def.fields
  if(values.length!==fields.length)throw Error('Check this worksheet before recording.')
  const observations=fields.map((f,i)=>[f,values[i]]).filter(([f,v])=>!f.status&&v)
  if(!observations.length)throw Error('Enter an observation for '+def.label+'.')
  const status=values[fields.findIndex(f=>f.status)]||'In progress'
  if(!['In progress','Complete'].includes(status))throw Error('Choose a worksheet status.')
  const complete=status==='Complete'
  const action=complete?'sheet:complete':'sheet:record'
  // Only the private scratch station is cleared. Existing native drafts,
  // unfinished amendments and their linked events stay intact in original.
  const existing=draft()
  step('go:'+area)
  let page=step('sheet:open:'+number)
  if(existing&&draft()){
    step('sheet:clear')
    if(snapshot().sheets.confirm==='clear')step('sheet:clear')
    if(draft())throw Error('Could not isolate this worksheet from an existing draft.')
    page=step('sheet:open:'+number)
  }
  const initial=draft()
  if(!initial||initial.links.length||initial.values.some(Boolean)||snapshot().sheets.editing)
    throw Error(page.notice||'Could not open a blank '+title+' worksheet.')
  const rows=new Set(observations.map(([f])=>f.row).filter(i=>i!==undefined))
  for(const row of rows){
    if(initial.extra.includes(row))continue
    const added=step('sheet:add:'+row)
    if(!draft()?.extra.includes(row))throw Error(added.notice||'Could not add this row.')
  }
  const expected=draft().values.slice()
  for(const [f,value] of observations){
    const slot=Number(f.act.split(':')[2])
    // Use the station's UTC format and validation, including numeric limits.
    const input=f.kind==='datetime-local'?value.replace('T',' '):value
    const result=step(f.act,input)
    if(result.notice)throw Error(result.notice)
    expected[slot]=input
  }
  const review=step('sheet:review')
  if(!review.nodes.some(n=>n.act===action))throw Error(review.notice||'Check the worksheet entries.')
  const saved=step(action)
  const events=snapshot().c.events,event=events.at(-1)
  if(events.length!==original.c.events.length+1||event.kind!==area+' worksheet'||
      event.target||event.link||event.voided||event.t!==measured||event.pending===complete||
      original.c.events.some(e=>e.id===event.id))
    throw Error(saved.notice||'Could not record '+title+'.')
  const result=JSON.parse(event.structured)
  if(result.completed!==complete||result.form!==number+1||result.draft.title!==title||
      result.draft.area!==area||JSON.stringify(result.draft.values)!==JSON.stringify(expected))
    throw Error('Recorded fields did not match '+def.label+'.')
  original.c.events.push(event)
}
