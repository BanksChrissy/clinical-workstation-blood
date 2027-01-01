'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8')
const prefix=read('tests/engine.test.cjs').split('function control(')[0]
const {html,packs,wasm,station,now}=vm.runInNewContext(prefix+'\n({html,packs,wasm,station,now})',
  {require,process,__dirname,Buffer})
const engine=new WebAssembly.Instance(wasm,{}).exports
engine.__wasm_call_ctors?.()
const source=read('src/field.js')
const {blocks,recordBlocks}=vm.runInNewContext([
  html.slice(html.indexOf('function call(request)'),html.indexOf('// Keep positions in memory')),
  source.match(/^const vKeys=.*$/m)[0],
  html.slice(html.indexOf("const paths = {"),html.indexOf("const glyphs=paths")),
  source.slice(source.indexOf('const fieldGlyphs='),source.indexOf('const backStep=')),
  source.slice(source.indexOf('const toolGroups='),source.indexOf('function toolsView(')),
  ...['native-med','native-exam','native-worksheets','block-catalog','native-entry','block-record'].map(s=>read('src/'+s+'.js')),
  '({blocks:documentationBlocks(),recordBlocks})'
].join('\n'),{engine,packs,width:390,limit:64*1024*1024,encoder:new TextEncoder(),decoder:new TextDecoder()})
const blank=station()().state
const byId=new Map(blocks.map(b=>[b.id,b]))
function entry(id,answers){
  const def=byId.get(id)
  const values=def.fields.map(f=>answers[f.status?'status':f.act]||'')
  for(const key of Object.keys(answers))assert.ok(def.fields.some(f=>(f.status?'status':f.act)===key),id+' '+key)
  return {kind:'native',def,values}
}
const med=entry('med',{weight:'71','f:15':'Measured','f:33':'Example','drug:status':'Administered',
  'drug:delivery':'Bolus','f:34':'3','f:42':'mg','f:35':'IV','f:37':'Test entry'})
const vital={kind:'vitals',values:{hr:'70',glucose:'102',glucose_unit:'mg/dL'}}
const patient=entry('patient',{title:'Example case',age:'30',sex:'Female',group:'Adult',weight:'71','f:15':'Measured','case:scope':'General medical','case:profile:3':'Yes',history:'Saved case history'})
const form=entry('form/0',{'case:value:0':'Alert','case:value:1':'Testing 123'})
const symptoms=entry('symptoms',{'care:value:0':'Abrupt','care:extra:1':'Example history','care:extra:8':'Patient'})
const care=entry('care/1',{'care:value:0':'Changed','care:extra:3':'Observed','care:extra:1':'2027-01-01T12:09:00'})
const ecg=entry('ecg',{lead:'V1',findings:'ST elevation\nT-wave inversion','ecg:note':'Test finding'})
const rapid=entry('arrest',{action:'CPR started','rapid:performer':'AB'})
const proc=entry('proc',{'sheet:field:4':'Example procedure','sheet:field:11':'Example finding',status:'Complete'})
const exam=entry('score/GCS',{'score:0':'4 · Spontaneous','score:1':'5 · Oriented','score:2':'6 · Obeys commands'})
const stack=[patient,med,vital,exam,proc,form,symptoms,care,ecg,rapid]
function withDrafts(){
  const send=station()
  for(const [act,v] of [
    ['go:Vitals'],['v:0','92'],
    ['go:Scores'],['assess:v:19','prior score draft'],
    ['go:Treatment'],['sheet:open:3'],['sheet:field:4','prior worksheet draft'],
    ['go:Medication'],['drug:other'],['f:33','prior med draft'],
    ['case:form:0'],['case:value:1','prior encounter draft'],
    ['care:new:0'],['care:value:0','prior symptoms draft'],
    ['go:ECG'],['ecg:lead:0'],['ecg:note','prior ECG draft'],['ecg:done'],
    ['go:Resuscitation'],['f:0','prior compressor draft']
  ])send(act,v)
  return send('go:Overview').state
}

const resume=raw=>JSON.parse(station(390,raw)('go:Overview').state)
const payload=e=>JSON.parse(e.structured)

test('a mixed stack updates the profile and creates independent native records in order',()=>{
  const reviews=[]
  const {c}=resume(recordBlocks(blank,stack,now,reviews))
  assert.equal(c.title,'Example case')
  assert.equal(c.mode,'Adult')
  assert.equal(c.age,'30')
  assert.equal(c.sex,'Female')
  assert.equal(c.weight,'71')
  assert.equal(c.profile.basis,'Measured')
  assert.equal(c.profile.scope,'General medical')
  assert.equal(c.profile.details[3],'Yes')
  assert.equal(c.history,'Saved case history')
  assert.deepEqual(c.events.map(e=>e.kind),[
    'Medication','Vitals','Assessment','Treatment worksheet','Initial assessment',
    'Patient history','Reassessment','ECG','Resuscitation'
  ])
  assert.deepEqual(c.events.map(e=>e.id),[1,2,3,4,5,6,7,8,9])
  const [drug,reading,gcs,sheet,initial,hx,check,strip,cpr]=c.events
  const m=payload(drug)
  assert.deepEqual([m.schema,m.status,m.custom,m.dose,m.unit,m.route,m.weight],
    ['med-1','Administered','Example','3','mg','IV','71'])
  assert.ok(reviews.some(r=>r.title===drug.label))
  assert.deepEqual([reading.vitals.hr,reading.vitals.glucose,reading.vitals.glucose_unit],['70','102','mg/dL'])
  assert.equal(payload(gcs).schema,'score-v1')
  assert.match(gcs.detail,/GCS 15 \/ 15/)
  assert.equal(payload(sheet).draft.values[4],'Example procedure')
  assert.equal(sheet.pending,false)
  assert.equal(payload(initial).schema,'encounter-v1')
  assert.deepEqual(payload(initial).values,['Alert','Testing 123'])
  assert.equal(payload(hx).schema,'care-v1')
  assert.equal(payload(hx).values[0],'Abrupt')
  assert.equal(payload(hx).extra[8],'Patient')
  assert.equal(payload(check).extra[1],'2027-01-01 12:09:00')
  assert.equal(payload(check).extra[3],'Observed')
  assert.equal(payload(strip).schema,'lead-findings-v1')
  const lead=payload(strip).leads[byId.get('ecg').fields[0].opts.indexOf('V1')]
  assert.deepEqual(lead.picks,['ST elevation','T-wave inversion'])
  assert.equal(lead.note,'Test finding')
  assert.equal(payload(cpr).schema,'rapid-v1')
  assert.equal(payload(cpr).choice,'CPR started')
  assert.equal(payload(cpr).actor,'AB')
})

test('native blocks do not submit, clear or copy any existing editor draft',()=>{
  const raw=withDrafts()
  const before=JSON.parse(raw)
  assert.equal(before.vit.hr,'92')
  assert.equal(raw.match(/prior /g).length,7)
  const recorded=resume(recordBlocks(raw,stack.slice(1),now))
  const events=recorded.c.events.splice(0)
  assert.equal(events.length,9)
  assert.doesNotMatch(JSON.stringify(events),/prior \w+ draft/)
  assert.equal(recorded.rapid.receipt,events.at(-1).id)
  before.rapid.receipt=events.at(-1).id
  assert.deepEqual(recorded,before)
})

test('repeated entries retain independent values, status, times and rapid details',()=>{
  const entries=[
    {...entry('symptoms',{'care:value:0':'First',status:'Save pending'}),time:'2027-01-01T12:05:00'},
    {...entry('symptoms',{'care:value:1':'Second',status:'Record'}),time:'2027-01-01T12:06:00'},
    entry('arrest',{action:'Rhythm & pulse','f:7':'VF','f:8':'Absent'}),
    entry('rapid/access',{'rapid:access':'IV attempt','rapid:performer':'CD'})
  ]
  const [first,second,rhythm,access]=resume(recordBlocks(blank,entries,now)).c.events
  assert.equal(first.pending,true)
  assert.equal(second.pending,false)
  assert.equal(first.t,Date.parse('2027-01-01T12:05:00Z'))
  assert.equal(second.t,Date.parse('2027-01-01T12:06:00Z'))
  assert.deepEqual(payload(first).values.slice(0,2),['First',''])
  assert.deepEqual(payload(second).values.slice(0,2),['','Second'])
  assert.deepEqual([payload(rhythm).rhythm,payload(rhythm).pulse],['VF','Absent'])
  assert.deepEqual([payload(access).choice,payload(access).actor,payload(access).rhythm],['IV attempt','CD',''])
})

test('invalid native forms reject the transaction at the failing index without mutating the original case',()=>{
  const raw=withDrafts(),prior=resume(raw)
  for(const invalid of [
    entry('form/0',{'case:value:6':'not a number'}),
    entry('patient',{age:'invalid'}),
    entry('med',{'f:33':'Sample','drug:status':'Administered','drug:delivery':'Bolus','f:34':'bad'}),
    entry('score/GCS',{'score:0':'4 · Spontaneous'}),
    entry('proc',{}),
    entry('ecg',{lead:'V1'}),
    entry('symptoms',{status:'Save pending'}),
    entry('arrest',{action:'ROSC','f:9':'15'})
  ]){
    assert.throws(()=>recordBlocks(raw,[patient,vital,med,invalid,rapid],now),
      err=>err.index===3 && !!err.message,invalid.def.id)
    assert.deepEqual(resume(raw),prior)
  }
})

function pickerFixture(){
  const fragment=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end))
  const desk={addEventListener(){},querySelector(){}}
  const pick=vm.runInNewContext([
    source.match(/^function htmlText.*$/m)[0],
    fragment('const glucodes=','function editInput('),
    fragment('const moreVitals=','function updateGlucose('),
    read('src/sub-blocks.js'),read('src/freestyle.js'),
    ';({subBlocks,freeResults,attachPart,blockEntry,freeBlocks,freeDefinitions,entryControl})'
  ].join('\n'),{
    desk,freeBlocks:[],documentationBlocks:()=>blocks,writable:false,packs,procSuggestions:[],
    lastState:JSON.parse(blank),fastHeading:()=>'',glyph:()=>'',groupTitle:t=>t,scrollTo(){}
  })
  const parts=[...pick.subBlocks().values()]
  const add=(parent,label)=>{
    const part=parts.find(p=>p.parent===parent&&p.label===label)
    assert.ok(part,parent+' / '+label)
    pick.attachPart(part.id)
  }
  return {...pick,parts,add}
}

test('Freestyle searches individual sub-blocks without offering full forms or duplicate section shortcuts',()=>{
  const {parts,freeResults,freeDefinitions}=pickerFixture()
  assert.equal(parts.some(p=>p.parent==='vitals'||/^(patient\/|(sheet|ops)\/\d+\/)/.test(p.parent)),false)
  assert.ok(parts.every(p=>p.slots.length>0&&p.slots.every(i=>freeDefinitions().get(p.parent).fields[i])))
  const matches=query=>Array.from(freeResults(query).matchAll(/data-part="([^"]+)"/g),m=>parts.find(p=>p.id===m[1]))
  assert.deepEqual(matches('medication name').map(p=>[p.parent,p.label]),[['med','Name']])
  assert.deepEqual(matches('bgl').map(p=>p.parent),['glucose'])
  assert.equal(matches('procedure name').filter(p=>p.heading==='Procedure').length,1)
  const vitalKeys=parts.filter(p=>p.heading==='Vitals').flatMap(p=>p.slots.map(i=>freeDefinitions().get(p.parent).fields[i].key))
  assert.deepEqual(vitalKeys.sort(),Array.from(freeDefinitions().get('vitals').fields,f=>f.key).sort())
  for(const id of ['med','proc','assessment','ecg','arrest','patient','form/0','score/GCS']){
    const def=freeDefinitions().get(id)
    const selected=parts.filter(p=>p.parent===id).flatMap(p=>p.slots).sort((a,b)=>a-b)
    assert.deepEqual(selected,Array.from(def.fields,(_,i)=>i),id)
  }
})

test('dose units reflect the chosen delivery and preserve mismatched values for review',()=>{
  const {add,freeBlocks,entryControl}=pickerFixture()
  add('med','Delivery')
  add('med','Dose & unit')
  const row=freeBlocks[0],def=med.def
  const unit=def.fields.findIndex(f=>f.act==='f:42'),delivery=def.fields.findIndex(f=>f.act==='drug:delivery')
  row.values[delivery]='Bolus'
  assert.doesNotMatch(entryControl(def,row,unit),/mg\/min/)
  row.values[unit]='mg'
  row.values[delivery]='Infusion start'
  const choices=entryControl(def,row,unit)
  assert.match(choices,/mg\/min/)
  assert.match(choices,/Check this unit/)
  assert.equal(row.values[unit],'mg')
})

test('selected medication fields combine in one native record with an independent glucose reading',()=>{
  const {add,freeBlocks,blockEntry}=pickerFixture()
  for(const label of ['Name','Status','Dose & unit','Route','Delivery','Indication / reason','Weight & basis'])add('med',label)
  assert.equal(freeBlocks.length,1)
  const row=freeBlocks[0]
  for(const i of row.selected)row.values[i]=med.values[i]
  row.time='2027-01-01T12:08:00'
  add('glucose','Glucose')
  assert.equal(freeBlocks.length,2)
  freeBlocks[1].values=['104','mg/dL']
  freeBlocks[1].time='2027-01-01T12:09:00'
  const events=resume(recordBlocks(blank,freeBlocks.map(blockEntry),now,[])).c.events
  assert.deepEqual(events.map(e=>e.kind),['Medication','Vitals'])
  const drug=payload(events[0])
  assert.deepEqual([drug.custom,drug.dose,drug.unit,drug.route,drug.status],['Example','3','mg','IV','Administered'])
  assert.deepEqual([events[1].vitals.glucose,events[1].vitals.glucose_unit],['104','mg/dL'])
})

test('selecting the same sub-block again starts an empty entry and preserves earlier selections',()=>{
  const {add,freeBlocks,parts,attachPart}=pickerFixture()
  add('med','Name')
  const first=freeBlocks[0],name=first.selected[0]
  first.values[name]='First'
  add('med','Name')
  assert.equal(freeBlocks.length,2)
  assert.equal(freeBlocks[1].values[name],'')
  assert.equal(first.values[name],'First')
  const route=parts.find(p=>p.parent==='med'&&p.label==='Route')
  attachPart(route.id,0)
  assert.deepEqual(Array.from(first.selected),[name,...route.slots])
  assert.deepEqual(Array.from(freeBlocks[1].selected),[name])
})
