// Verify the import bridge against the frozen v59 exporter and actual Blood editors.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createEncounterBackup} from '../reference/v59/encounter-workflow.mjs'
import {prepareMedicationRecord, medicationPending} from '../reference/v59/medication-entry.mjs'
import {treatmentWorksheetRows} from '../reference/v59/treatment-sheet.mjs'

const load = name => readFileSync(new URL('../build/' + name, import.meta.url))
const assets = JSON.parse(load('assets.json'))
const module = new WebAssembly.Module(load('station.wasm'))
const now = 1800000000000

function imported(t, events, overrides={}) {
  const e = new WebAssembly.Instance(module).exports
  e.__wasm_call_ctors?.()
  const capacity = 2 * 1024 * 1024
  const output = e.blood_alloc(capacity, 16)
  t.after(() => e.blood_free(output, capacity))
  let frame = {state:'',resource:''}
  const state = () => JSON.parse(frame.state)
  function step(act='', value='', index=0) {
    const {state, resource} = frame
    const data = Buffer.from(JSON.stringify({act,value,index,now,state,resource,payload:assets[resource]||'',width:390}))
    const address = e.blood_alloc(data.length,16)
    try {
      new Uint8Array(e.memory.buffer, address, data.length).set(data)
      const n = e.station_step(address, data.length, output, capacity)
      assert(n && n <= capacity, act)
      frame = JSON.parse(Buffer.from(e.memory.buffer,output,n))
    } finally { e.blood_free(address,data.length) }
    return frame.resource && frame.resource!==resource ? step() : frame
  }
  const source = JSON.stringify(createEncounterBackup({
    run:{Mode:'Adult','Weight (kg)':'84','Weight basis':'Measured'},
    team:[{id:'a1',name:'Fictional A'}], events,
    vitalsDraft:{'Heart rate (beats/min)':'90'}, narrativeDraft:'Unconfirmed',
    handoffDraft:'Draft only',...overrides
  },{now}))
  step()
  step('go:Cases')
  assert.match(step('import',source).notice, /Imported v59/)
  assert.equal(state().c.source_v59,source)
  assert.deepEqual(state().c.crew,['Fictional A'])
  return {state,step,source}
}

test('all 37 worksheet types reopen with exact labelled fields, repeat rows and bidirectional references',t=>{
  for (const area of ['Treatment','Operations']) {
    const forms = JSON.parse(assets[area])
    for (const [i,form] of forms.entries()) {
      const data = {Worksheet:form.title,'Worksheet status':'In progress','Linked records':['before','later']}
      const values=[], keys=[], extra=[]
      for (const f of form.fields) {
        data[f.label]='Exercise '+f.label
        values.push(data[f.label])
        keys.push((f.section||'Details')+' / '+f.label)
      }
      for (const [j,row] of treatmentWorksheetRows(form.title).entries()) {
        data[row.key] = []
        for (let k=1;k<=2;k++) {
          const d={}
          for(const f of row.fields) {
            d[f.label]='Test '+k+' '+f.label
            values.push(d[f.label])
            keys.push((row.label||row.key)+'  /  '+k+' / '+f.label)
          }
          data[row.key].push(d)
          extra.push(j)
        }
      }
      const {step,state} = imported(t,[
        {id:'before',t:100,type:'Note',data:{}},
        {id:'sheet',t:200,type:area+' worksheet',data},
        {id:'later',t:300,type:'Note',data:{}},
      ])
      const record=state().c.events[1]
      assert.equal(record.link,1)
      const result=JSON.parse(record.structured)
      assert.equal(result.form,i+1)
      assert.deepEqual(result.keys, keys, form.title)
      assert.deepEqual(result.draft.values,values,form.title)
      assert.deepEqual(result.draft.extra,extra)
      assert.deepEqual(result.draft.links,[1,3])
      assert(step('open:2').nodes.some(n=>n.act==='sheet:reopen'))
      const edit=step('sheet:reopen')
      assert.equal(state().worksheet,i+1)
      assert(edit.nodes.some(n=>n.act==='sheet:full'),form.title)
      assert.equal(state().c.events.length,3)
    }
  }
})

test('original drug snapshots remain fixed across import, correction and undo',t=>{
  const orders=[
    {Drug:'Other','Other drug / fluid':'Exercise',Status:'Administered',Context:'Simulation',Delivery:'Bolus','Actual dose / rate':'4','Dose units':'mg',Route:'IV'},
    {Drug:'Other','Other drug / fluid':'Exercise',Status:'Administered',Context:'Simulation',Delivery:'Bolus'},
    {Drug:'Sample',Status:'Prepared',Context:'Practice',Delivery:'Bolus','Ordered dose / rate':'Example only'},
    {Drug:'Sample',Status:'Withheld','Indication / reason withheld':'Simulation'},
    {Drug:'Sample',Status:'Withheld'},
  ].map(d=>prepareMedicationRecord(d,57,'Estimated'))
  const {step,state,source}=imported(t,orders.map((data,i)=>({id:'m'+i,t:200+i,type:'Medication',data})))
  assert.deepEqual(state().c.events.map(e=>e.pending), orders.map(medicationPending))
  step('open:1')
  const edit=step('drug:edit')
  assert.equal(state().med.weight,'57')
  assert.equal(state().med.basis,'Estimated')
  assert.equal(state().c.weight,'84')
  assert(edit.nodes.some(n=>n.act==='f:34' && n.text==='4'))
  step('f:34','3')
  step('drug:review')
  step('drug:save')
  assert.equal(JSON.parse(state().c.events.at(-1).structured).dose,'3')
  step('confirm:undo')
  assert.equal(JSON.parse(state().c.events.at(-1).structured).dose,'4')
  assert.equal(step('source').content,source)
})

test('draft vitals and wording stay out of clinical reports and survive workspace recovery',t=>{
  const {step,state,source}=imported(t,[
    {id:'n1',t:100,type:'Narrative',data:{Narrative:'Fictional case'}},
    {id:'v1',t:200,type:'Vitals',data:{'Heart rate (beats/min)':'82','Linked records':['n1']}}
  ])
  assert.equal(state().c.events[1].link,1)
  assert.equal(state().fields[15],'Measured')
  assert.equal(state().vit.hr,'90')
  assert.equal(state().handoff,'Draft only')
  assert.equal(state().care.current.values[0],'Unconfirmed')
  const report=step('report').content
  assert.match(report,/Fictional case/)
  assert.doesNotMatch(report,/HR 90|Unconfirmed|Draft only/)
  const saved=step('hand:workspace').content
  step('confirm:new')
  step('import',saved)
  assert.equal(state().c.source_v59,source)
  assert.equal(state().vit.hr,'90')
  assert.equal(state().care.current.values[0],'Unconfirmed')
  assert.equal(state().handoff,'Draft only')
})

test('unweighted medication edits never inherit the current weight, basis or patient group',t=>{
  const {step,state}=imported(t,[
    {id:'a',t:100,type:'Medication',mode:'Pediatric',data:{Drug:'Sample',Context:'Fictional',Status:'Administered',Delivery:'Bolus','Actual dose / rate':'2','Dose units':'mg',Route:'IV'}},
    {id:'b',t:200,type:'Medication',data:{Drug:'Other','Other drug / fluid':'Sample','Weight basis (snapshot)':'broken'}}
  ])
  assert.equal(JSON.parse(state().c.events[1].structured).mode,'Unspecified')
  step('open:1')
  const edit=step('drug:edit')
  assert.match(JSON.stringify(edit.nodes),/Original weight unavailable/)
  assert.equal(state().med.weight,'')
  assert.equal(state().med.basis,'')
  assert.equal(state().med.mode,'Pediatric')
  step('f:34','3')
  step('drug:review')
  step('drug:save')
  const saved=state().c.events.at(-1)
  assert.equal(saved.target,1)
  assert.equal(saved.t,100)
  assert.equal(JSON.parse(saved.structured).dose,'3')
  assert.match(saved.detail,/Original weight unavailable/)
  assert.doesNotMatch(saved.detail,/84 kg|Measured/)
  step('confirm:undo')
  assert.equal(JSON.parse(state().c.events.at(-1).structured).dose,'2')
})

test('long worksheet series retain rows and links, including a draft on a corrected record',t=>{
  const notes=Array.from({length:60},(_,i)=>({id:'x'+i,type:'Note',t:100+i,data:{'Clinical note':'row '+i}}))
  const attempts=Array.from({length:105},(_,i)=>({Details:'row '+i}))
  const record={Worksheet:'Intubation',Attempts:attempts,'Linked records':notes.map(e=>e.id)}
  const {step,state}=imported(t,[...notes,
    {id:'sheet',t:201,type:'Treatment worksheet',data:record},
    {id:'fix',t:202,type:'Correction',target:'sheet',data:{},replacement:{...record,'Airway assessment / concerns':'Amended'}}
  ],{worksheetDrafts:{sheet:{'Patient position':'Not yet recorded'}}})
  const draft=state().sheets.drafts[0]
  assert.equal(draft.target,61)
  assert.equal(draft.revision,62)
  assert.equal(draft.links.length,60)
  assert.equal(draft.extra.length,105)
  assert(draft.values.includes('Amended'))
  assert(draft.values.includes('Not yet recorded'))
  assert(!step('report').content.includes('Not yet recorded'))
  step('open:61')
  const edit=step('sheet:reopen')
  assert(edit.nodes.some(n=>n.act==='sheet:series'))
  assert(edit.nodes.length<130,'long repeats should not produce hundreds of controls')
  step('sheet:series','',100)
  assert.equal(state().sheets.section,104)
  step('sheet:review')
  step('sheet:record')
  const last=state().c.events.at(-1)
  assert.equal(last.target,61)
  assert.equal(last.t,201)
  const after=JSON.parse(last.structured).draft
  assert.deepEqual(after.values,draft.values)
  assert.deepEqual(after.links,draft.links)
})

test('source event updates, v59 scores and parallel drafts stay editable and separate from reports',t=>{
  const {step,state}=imported(t,[
    {id:'v',t:100,type:'Vitals',data:{'Heart rate (beats/min)':'92','Performed by':'Fictional A','Team color':'#00796B'}},
    {id:'m',t:200,type:'Medication',mode:'Adult',data:prepareMedicationRecord({Drug:'Other','Other drug / fluid':'Fictional agent',Status:'Administered',Delivery:'Bolus',Context:'Test'},63,'Estimated')},
    {id:'g',t:300,type:'GCS assessment',data:{'GCS eye':'4 · Spontaneous','GCS verbal':'5 · Oriented','GCS motor':'6 · Obeys commands'}},
    {id:'r',t:400,type:'Physical assessment',data:{'Region ID':'neck',Region:'Neck',View:'Anterior',Finding:'Swelling'}},
    {id:'c',t:500,type:'Clinical problem',data:{'Problem / working differential':'Test problem','ICD-10-CM code':'R06.02','Linked records':['v']}}
  ],{
    run:{Mode:'Adult','Weight (kg)':'84','Weight basis':'Measured','Clinical scope':'Trauma','Leader initials':'FA'},
    team:[{id:'a1',name:'Fictional A',color:'#00796B'}], doseDrafts:{m:{amount:'2',units:'mg',route:'IO'}},
    flowDrafts:{'Patient history':{'Last oral intake':'Draft meal'},'Primary survey':{Airway:'Uncertain'},
      'RASS assessment':{RASS:'0 · Alert / calm'},'Lab / investigation':{'Test / investigation':'Open test'}},
    modalDrafts:{'CPR details':{'Compressor initials':'XYZ'}},
    eventDrafts:{v:{'Heart rate (beats/min)':'107'}},
    vitalsAmendment:{eventId:'v',draft:{'Heart rate (beats/min)':'107'}}
  })
  const s=state()
  assert.equal(s.c.events[0].performer,'Fictional A')
  assert.equal(s.c.events[0].color,'#00796B')
  assert.equal(s.c.profile.colors[0],'#00796B')
  assert.equal(s.c.profile.details[5],'FA')
  assert.equal(s.c.profile.scope,'Trauma')
  assert.equal(s.c.profile.basis,'Measured')
  assert.equal(JSON.parse(s.c.events[2].structured).picks,'111')
  assert.equal(JSON.parse(s.c.events[3].structured).region_id,'neck')
  const problem=JSON.parse(s.c.events[4].structured)
  assert.deepEqual(problem.links,[1])
  assert.equal(problem.code,'R06.02')
  assert.equal(s.med.edit,2)
  assert.equal(s.med.weight,'63')
  assert.equal(s.fields[34],'2')
  assert.equal(s.fields[35],'IO')
  assert.equal(s.fields[42],'mg')
  assert.equal(s.care.saved[0].values[7],'Draft meal')
  assert.equal(s.assess.current.tool,5)
  assert.equal(s.exam.primary,'40000')
  assert.equal(s.encounter.forms.length,1)
  assert.equal(s.care.saved[1].values[0],'Open test')
  assert.equal(s.legacy.items.length,1)
  assert.equal(s.vit.hr,'90')
  assert.doesNotMatch(step('report').content,/Open test|Draft meal|XYZ|HR 107/)
  step('confirm:clearVitals')
  step('reviewWork')
  step('legacy:open','',1)
  step('legacy:load')
  assert.equal(state().vital_edit,1)
  assert.equal(state().vit.hr,'107')
  assert.equal(state().c.events.length,5)
})

test('procedure medication shortcuts preserve a separate draft, require weight, and maintain live backlinks',t=>{
  const {step,state}=imported(t,[],{run:{},narrativeDraft:'',medEntryDraft:{Drug:'Other','Other drug / fluid':'Separate draft'}})
  step('go:Treatment')
  step('sheet:open:0')
  const meds=step('sheet:med:show')
  const action=meds.nodes.find(n=>n.act==='sheet:med:add:Ketamine (Ketalar)').act
  step(action)
  assert.equal(state().c.events.length,0)
  assert.equal(state().sheets.drafts[0].med_pending,'Ketamine (Ketalar)')
  step('weight','71')
  const resume=step('f:15','Estimated')
  assert(resume.nodes.some(n=>n.act===action))
  step(action)
  step(action)
  assert.equal(state().c.events.length,1)
  const pending=state().c.events[0]
  assert.equal(pending.pending,true)
  assert.equal(JSON.parse(pending.structured).weight,'71')
  assert.equal(JSON.parse(pending.structured).status,'')
  assert.equal(state().fields[33],'Separate draft')
  assert.deepEqual(state().sheets.drafts[0].links,[1])
  const linked=step()
  const label=linked.nodes.find(n=>n.act==='sheet:med:open').opts[1]
  const entry=step('sheet:med:open',label,1)
  const back=entry.nodes.find(n=>n.act.startsWith('sheet:medreturn:'))
  assert(back)
  step(back.act)
  assert.equal(state().worksheet,1)
  step('sheet:med:remove',label,1)
  assert.deepEqual(state().sheets.drafts[0].links,[])
  step('sheet:med:link',label,1)
  step('sheet:review')
  step('sheet:record')
  const saved=state().c.events.at(-1)
  assert.equal(saved.kind,'Treatment worksheet')
  assert.deepEqual(JSON.parse(saved.structured).draft.links,[1])
  assert(step('open:1').nodes.some(n=>n.act==='open:2'))
  step('confirm:undo')
  assert(!step('open:1').nodes.some(n=>n.act==='open:2'))
})

test('v59 global findings and record modes survive, pending worksheet medication and weight stay unconfirmed',t=>{
  const {step,state}=imported(t,[
    {id:'sheet',t:10,type:'Treatment worksheet',data:{Worksheet:'Intubation'}},
    {id:'exam',t:20,type:'Diagnostic assessment',data:{'Finding-state snapshot':{schema:'resus-record.findings.v1',selection:'global',gates:[],findings:{Stridor:'present'},customNotes:'example'}}},
    {id:'bp',type:'Vitals',t:30,mode:'Adult',data:{'Heart rate (beats/min)':'80'}},
    {id:'lab',type:'Lab / investigation',mode:'Adult',t:40,data:{'Test / investigation':'BNP',Units:'pg/mL',Result:'60','Investigation status':'Reviewed'}}
  ],{pendingProcedureMedication:{worksheetId:'sheet',name:'Fentanyl'},weightDraft:{weight:'62',basis:'Estimated'}})
  let s=state()
  assert.equal(s.sheets.drafts[0].med_pending,'Fentanyl')
  assert.deepEqual(JSON.parse(s.c.events[1].structured).snapshot.global,[0])
  assert.equal(s.c.events[2].vitals.mode,'Adult')
  assert.equal(JSON.parse(s.c.events[3].structured).mode,'Adult')
  assert.equal(s.c.weight,'84')
  step('reviewWork')
  step('legacy:open','',1)
  step('legacy:load')
  assert.equal(state().c.weight,'62')
  assert.equal(state().fields[15],'Estimated')
  assert.equal(state().c.events.length,4)
})
