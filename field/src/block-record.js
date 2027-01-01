// Replay only the recording actions in a private copy of the station. Never
// publish its screen, cleared drafts, or partial results back to the host.
function recordBlocks(raw,entries,now=Date.now(),reviews=[]){
  let index=0
  try{
    const original=JSON.parse(raw)
    const events=original.c.events, ids=new Set(events.map(e=>e.id))
    let scratch=raw
    function step(act,value=''){
      const result=call({state:scratch,act,value,index:0,now,width,resource:'',payload:''})
      if(!result.state||result.resource)throw Error('Could not open this block.')
      scratch=result.state
      if(act!=='log'&&act!=='saveVitals'&&result.notice)throw Error(result.notice)
      return result
    }
    function clean(value){
      if(typeof value!=='string')throw Error('Check the text in this block.')
      return value.trim()
    }
    if(!Array.isArray(entries)||!entries.length)throw Error('Add a block before recording.')
    for(const entry of entries){
      scratch=JSON.stringify(original)
      const time=clean(entry.time??'').replace(' ','T')
      let measured=now
      if(time){
        measured=Date.parse(time+'Z')
        if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(time)||
           !Number.isFinite(measured)||new Date(measured).toISOString().slice(0,time.length)!==time)
          throw Error('Enter a valid UTC date and time.')
        if(measured>now)throw Error('Choose a time that is not in the future.')
      }
      if(entry.kind==='native'){
        const count=events.length
        commitNativeBlock(original,entry,measured,time.replace('T',' '),reviews)
        if(entry.def.target!=='patient'){
          const saved=events.at(-1)
          if(events.length!==count+1||!saved||!saved.structured||ids.has(saved.id)||
             saved.target||saved.voided||saved.kind==='Note')throw Error('Check the new '+entry.def.label+' entry.')
          ids.add(saved.id)
        }
        index++
        continue
      }
      const vitals=entry.kind==='vitals'
      let result,title,detail,values
      if(vitals){
        values=entry.values
        if(!values||typeof values!=='object'||Array.isArray(values)||
           Object.keys(values).some(k=>!vKeys.includes(k)))throw Error('Check the vital fields.')
        values=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,clean(v)]))
        if(values.glucose&&!['mg/dL','mmol/L'].includes(values.glucose_unit))
          throw Error('Choose mg/dL or mmol/L for this reading.')
        if(!values.glucose&&values.glucose_unit)throw Error('Enter a glucose reading or deselect its unit.')
        step('go:Vitals')
        // Canceling a pending amendment may restore a previous measurement.
        // Clear that draft too, without changing the real vitals editor.
        step('confirm:clearVitals')
        step('confirm:clearVitals')
        for(const [key,value] of Object.entries(values)){
          if(value)step('v:'+vKeys.indexOf(key),value)
        }
        step('case:time',time.replace('T',' '))
        result=step('saveVitals')
      }else if(entry.kind==='note'){
        title=clean(entry.title)
        detail=clean(entry.detail)
        if(!title||!detail)throw Error('Enter a title and content for this block.')
        // The note action always timestamps at entry. Keep observation time
        // in the body instead of generating a correction to the event.
        if(time)detail='Observed '+time.replace('T',' ')+' UTC\n'+detail
        if(encoder.encode(title).length>4096||encoder.encode(detail).length>32768)
          throw Error('Shorten the title or split the note into smaller blocks.')
        step('note')
        step('f:2',title)
        step('f:3',detail)
        result=step('log')
      }else throw Error('Unknown block type.')
      const next=JSON.parse(scratch).c.events
      if(next.length!==events.length+1)throw Error(result.notice||'Could not record this block.')
      const event=next.at(-1)
      if(ids.has(event.id)||event.link||event.target||event.pending||event.voided||
         (vitals ? event.kind!=='Vitals'||event.t!==measured||
             vKeys.some(k=>event.vitals[k]!== (values[k]||'')) :
           event.kind!=='Note'||event.label!==title||event.detail!==detail))
        throw Error('The recorded entry did not match this block. Check its fields.')
      ids.add(event.id)
      events.push(event)
      index++
    }
    return JSON.stringify(original)
  }catch(error){
    throw Object.assign(Error(error.message),{index})
  }
}
