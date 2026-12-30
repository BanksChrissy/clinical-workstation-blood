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

function imported(t, events) {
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
    handoffDraft:'Draft only'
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
