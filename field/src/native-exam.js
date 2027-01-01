// Obtain labels, choices and native action IDs from blank station views. No
// live patient, score editor or Workup draft is used to construct a block.
function examBlocks(){
  const definitions=[]
  function field(n){
    const opts=n.opts.filter(Boolean)
    const kind=opts.length?'select':/^f:2[01]$/.test(n.act)?'number':
      /^(exam:doc:|exam:note:|assess:v:|assess:extra:|assess:why:)/.test(n.act)?'textarea':'text'
    return {act:n.act,label:n.sub.trim().replace(/\s+/g,' '),kind,...(opts.length?{opts}:{})}
  }
  for(const [id,label,tab,group] of [
    ['assessment','Assessment',4,'Quick entry'],['primary','Primary survey',1,'History & assessment']
  ]){
    const fields=blankForm('go:Workup','exam:tab:'+tab).nodes
      .filter(n=>/^exam:(doc|primary|note):/.test(n.act)).map(field)
    definitions.push({id,label,fields,group,icon:'Survey',tone:'blue',exam:true,
      keywords:tab===4?'exam diagnostic assessment findings workup':'ABCDE'})
  }
  const body=blankForm('go:Workup','exam:tab:2').nodes
  const back=blankForm('go:Workup','exam:tab:2','exam:side:1').nodes
  const sides=body.filter(n=>n.act.startsWith('exam:side:'))
  const region=blankForm('go:Workup','exam:tab:2','exam:region:0').nodes
  const findings=region.filter(n=>n.act.startsWith('exam:body:'))
  const tools=blankForm('go:Scores').nodes.find(n=>n.act==='tool').opts
  for(const [group,items] of toolGroups)for(const [id,title] of items){
    if(id.startsWith('region/')){
      const posterior=back.find(n=>n.act==='exam:region:'+id.slice(7)).text
      const label=title===posterior?title:title+' / '+posterior
      definitions.push({id,label,group,icon:toolIcon(id,title,'Survey'),exam:true,
        tone:title.startsWith('Left')?'teal':'blue',keywords:'body exam physical assessment',
        fields:[
          {act:'exam:body',label:'Finding',kind:'select',opts:findings.map(n=>n.text)},
          field(region.find(n=>n.act==='exam:detail')),
          {act:'exam:side',label:'View',kind:'select',opts:sides.map((n,i)=>
            title===posterior?n.text:n.text+' · '+(i?posterior:title))}
        ]})
    }
    if(!id.startsWith('score/'))continue
    const instrument=['tool',title,tools.indexOf(title)]
    const nodes=blankForm('go:Scores',instrument).nodes
    const fields=[]
    // The time control at the top of every block drives assess:v:17.
    function pushItem(n,showIf){
      const index=fields.length
      fields.push({...field(n),showIf})
      const untestable=n.opts.find(v=>/^(Unable to assess$|NT ·|UN ·)/.test(v))
      if(untestable && n.act.startsWith('score:')){
        fields.push({act:'assess:why:'+n.act.slice(6),kind:'textarea',
          label:n.sub+' · Why untestable?',
          showIf:v=>(!showIf||showIf(v))&&v[index]===untestable})
      }
    }
    for(const node of nodes){
      if(!/^(score:|assess:(v|extra):|group$|confirmModel$|f:2[01]$)/.test(node.act) ||
         node.act==='assess:v:17')continue
      pushItem(node)
      if(title==='RACE'&&node.act==='score:4'){
        const side=nodes.find(n=>n.act==='score:0')
        for(const choice of [1,2]){
          const variant=blankForm('go:Scores',instrument,[side.act,side.opts[choice],choice])
          const item=variant.nodes.find(n=>n.act==='score:'+(4+choice))
          pushItem(item,v=>v[0]===side.opts[choice] || (choice===1 && v[0]===side.opts[3]))
        }
      }
    }
    fields.push({label:'Save as',act:'scoreStatus',kind:'select',opts:['Record result','Save pending']})
    const icon=toolIcon(id,title,'Scores')
    definitions.push({id,label:title+' score',group,fields,icon,tone:iconTones[icon]||'violet',
      keywords:toolHints[id]||'',exam:true})
  }
  return definitions
}

function commitExam(ctx){
  const {def,values,step,original}=ctx
  let frame,action,kind,pending=false
  const move=(...args)=>{frame=step(...args)}
  const node=act=>frame.nodes.find(n=>n.act===act)
  function input(act,value){
    const n=node(act),index=n?.opts.length?n.opts.indexOf(value):0
    if(!n || index<0)throw Error('Check the selection for '+(n?.sub||def.label)+'.')
    move(act,value,index)
    if(node(act)?.text!==value)throw Error(frame.notice||'Check '+n.sub+'.')
  }
  function fill(){
    def.fields.forEach((f,i)=>{
      if(!values[i] || (f.showIf&&!f.showIf(values)) || f.act==='scoreStatus')return
      input(f.act,values[i])
    })
  }
  if(def.id.startsWith('score/')){
    move('go:Scores')
    input('tool',def.id.slice(6))
    move('confirm:resetScore')
    fill()
    if(ctx.time)input('assess:v:17',ctx.time)
    pending=values.at(-1)==='Save pending'
    action=pending?'assess:pending':'recordScore'
    kind=def.id==='score/MSE'?'Mental status examination':'Assessment'
    if(!node(action))throw Error(pending?'This assessment is complete. Choose Record result.':
      'Complete the assessment or choose Save pending.')
  }else{
    move('go:Workup')
    if(def.id.startsWith('region/')){
      move('exam:tab:2')
      const [finding,detail,view]=values
      const side=node('exam:side:'+def.fields[2].opts.indexOf(view))
      if(!side)throw Error('Choose Front or Back for '+def.label+'.')
      move(side.act)
      move('exam:region:'+def.id.slice(7))
      input('exam:detail',detail||'')
      action=frame.nodes.find(n=>n.act.startsWith('exam:body:')&&n.text===finding)?.act
      if(!action)throw Error('Choose a finding for '+def.label+'.')
      kind='Physical assessment'
    }else if(def.id==='primary'){
      move('exam:tab:1')
      move('confirm:exam:primary')
      fill()
      action='exam:saveSurvey'
      kind='Primary survey'
    }else if(def.id==='assessment'){
      // Workup embeds a copy of active findings. Clear only in the scratch
      // station to avoid recording unrelated, unsubmitted exam observations.
      move('exam:tab:0')
      move('confirm:exam:clear')
      move('exam:tab:4')
      move('confirm:exam:notes')
      fill()
      action='exam:document'
      kind='Diagnostic assessment'
    }else throw Error('Unsupported exam block.')
  }
  move(action)
  const after=ctx.snapshot(),events=after.c.events,event=events.at(-1)
  if(events.length!==original.c.events.length+1 || event.kind!==kind || event.target ||
     event.pending!==pending || !event.structured || original.c.events.some(e=>e.id===event.id))
    throw Error(frame.notice||'Check the fields for '+def.label+'.')
  original.c.events.push(event)
  if(def.id==='assessment')original.exam.saved=after.exam.saved
  if(def.id.startsWith('score/'))ctx.reviews?.push({title:event.label,detail:event.detail,pending:event.pending})
}
