'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const {gunzipSync}=require('node:zlib')
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8')
const host=read('dist/index.html')
const wasm=host.match(/start\('([a-zA-Z0-9+/=]+)'/)[1]
const engine=new WebAssembly.Instance(new WebAssembly.Module(gunzipSync(Buffer.from(wasm,'base64'))),{}).exports
engine.__wasm_call_ctors?.()
const {call,recordBlocks,vKeys}=vm.runInNewContext([
  host.slice(host.indexOf('function call(request)'),host.indexOf('// Keep positions in memory')),
  read('src/field.js').match(/^const vKeys=.*$/m)[0],
  read('src/block-record.js'),
  '({call,recordBlocks,vKeys})'
].join('\n'),{engine,width:390,limit:64*1024*1024,encoder:new TextEncoder(),decoder:new TextDecoder()})
const now=Date.parse('2027-01-01T12:10:00.375Z')
const step=(state,act,value='')=>call({state,act,value,index:0,now,width:390,resource:'',payload:''})
const blank=step('','go:Overview').state
const note={kind:'note',title:'Freestyle · Test',detail:'Line 1\nLine 2'}
const glucose={kind:'vitals',values:{glucose:'5.2',glucose_unit:'mmol/L'}}

function formFixture(){
  const source=read('src/field.js')
  const fragment=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end))
  const desk={addEventListener(){},querySelector(){}}
  return vm.runInNewContext([
    source.match(/^function htmlText.*$/m)[0],
    fragment('const glucodes=','function editInput('),
    fragment('const moreVitals=','function updateGlucose('),
    read('src/sub-blocks.js'),read('src/freestyle.js'),
    ';({desk,appendBlock,freeDefinitions,blockEntry,freeBlocks,freeBlockView})'
  ].join('\n'),{desk,freeBlocks:[],documentationBlocks:()=>[],writable:false,
    fastHeading:()=>'',glyph:()=>'',scrollTo(){}})
}

test('Full set, partial updates and repeat blocks start blank and record only their own values',()=>{
  const f=formFixture()
  f.appendBlock('vitals')
  assert.match(f.desk.innerHTML,/Blood glucose/)
  assert.match(f.desk.innerHTML,/Add Glucose/)
  const full=f.freeDefinitions().get('vitals')
  assert.deepEqual(Array.from(full.fields,x=>x.key).sort(),Array.from(vKeys).sort())
  f.freeBlocks[0].values[0]='78'
  f.freeBlocks[0].time='2027-01-01T12:00:00'
  f.appendBlock('glucose')
  f.freeBlocks[1].values=['104','mg/dL']
  f.freeBlocks[1].time='2027-01-01T12:01:00'
  f.appendBlock('glucose')
  assert.deepEqual(Array.from(f.freeBlocks[2].values),['',''])
  assert.throws(()=>f.freeBlocks.map(f.blockEntry),e=>e.index===2)
  f.freeBlocks[2].values=['5.2','mmol/L']
  f.freeBlocks[2].time='2027-01-01T12:02:00'
  f.freeBlocks[2].folded=true
  assert.match(f.freeBlockView(f.freeBlocks[2],2),/12:02:00 UTC.*Blood glucose 5.2 · mmol\/L/)
  const recorded=recordBlocks(blank,f.freeBlocks.map(f.blockEntry),now)
  const events=JSON.parse(step(recorded,'go:Overview').state).c.events
  assert.deepEqual(events.map(e=>[e.t,e.vitals.hr,e.vitals.glucose,e.vitals.glucose_unit]),[
    [Date.parse('2027-01-01T12:00:00Z'),'78','',''],
    [Date.parse('2027-01-01T12:01:00Z'),'','104','mg/dL'],
    [Date.parse('2027-01-01T12:02:00Z'),'','5.2','mmol/L']
  ])
})

test('Each individual vital can be recorded alone, including BP and GCS component groups',()=>{
  const f=formFixture()
  const readings={hr:['84'],bp:['124','76'],spo2:['98'],rr:['16'],glucose:['HI','mg/dL'],
    etco2:['32'],temp:['37.1'],pain:['3'],gcs:['3','4','5'],oxygen:['Example'],flow:['2'],
    map:['85'],refill:['2'],rass:['-1'],nihss:['0'],race:['0'],vitalNotes:['Example observation']}
  const singles=[...f.freeDefinitions().values()].filter(x=>x.group==='Single vitals')
  assert.equal(singles.length,Object.keys(readings).length)
  for(const def of singles){
    const row={id:def.id,values:readings[def.id],time:'2027-01-01T12:00'}
    const raw=recordBlocks(blank,[f.blockEntry(row,0)],now)
    const [event]=JSON.parse(raw).c.events
    assert.deepEqual(Object.fromEntries(Object.entries(event.vitals).filter(([,v])=>v)),
      Object.fromEntries(def.fields.map((field,i)=>[field.key,row.values[i]])),def.id)
  }
})

test('Freestyle records ordered, independent events while keeping an existing note, vitals edit and worksheet draft',()=>{
  let raw=blank
  for(const [act,value] of [
    ['note'],['f:1','Procedure'],['f:2','Other title'],['f:3','Other details'],
    ['go:Treatment'],['sheet:open:3'],['sheet:field:4','Other worksheet'],
    ['go:Vitals'],['v:0','90'],['case:time','2027-01-01 12:00:02'],['saveVitals'],
    ['go:Timeline'],['open:1'],['editVitals'],['v:0','91'],['case:time','2027-01-01 12:00:35'],['go:Overview']
  ])raw=step(raw,act,value).state
  const prior=JSON.parse(raw)
  assert.equal(prior.vital_edit,1)
  assert.equal(prior.vit.hr,'91')
  assert.equal(prior.fields[2],'Other title')
  const out=recordBlocks(raw,[
    glucose,{...note,time:'2027-01-01T12:01'},note,
    {kind:'vitals',values:{hr:'72'},time:'2027-01-01T12:02:12'}
  ],now)
  const restored=JSON.parse(step(out,'go:Overview').state)
  const events=restored.c.events.splice(1)
  assert.deepEqual(restored,prior)
  assert.deepEqual(events.map(e=>e.id),[2,3,4,5])
  assert.deepEqual(events.map(e=>e.kind),['Vitals','Note','Note','Vitals'])
  assert.ok(events.every(e=>!e.link&&!e.target&&!e.pending))
  assert.equal(events[0].t,now)
  assert.equal(events[0].vitals.hr,'')
  assert.equal(events[0].vitals.glucose,'5.2')
  assert.equal(events[1].detail,'Observed 2027-01-01 12:01 UTC\n'+note.detail)
  assert.equal(events[1].t,now)
  assert.equal(events[2].detail,note.detail)
  assert.equal(events[3].t,Date.parse('2027-01-01T12:02:12Z'))
  assert.equal(events[3].vitals.glucose,'')
  assert.equal(events[3].vitals.hr,'72')
})

test('All 21 Freestyle vital inputs map to the intended station fields',()=>{
  const values={hr:'85',sbp:'121',dbp:'67',spo2:'96',rr:'15',etco2:'32',temp:'36.5',pain:'3',
    glucose:'HI',glucose_unit:'mg/dL',oxygen:'Example',flow:'2',map:'78',refill:'2',
    eye:'2',verbal:'3',motor:'4',notes:'a\nb',rass:'-3',nihss:'5',race:'8'}
  assert.equal(Object.keys(values).length,vKeys.length)
  const [e]=JSON.parse(recordBlocks(blank,[{kind:'vitals',values,time:'2027-01-01T12:00'}],now)).c.events
  for(const [key,value] of Object.entries(values))assert.equal(e.vitals[key],value)
})

test('Invalid entries abort the entire stack and identify the failing block',()=>{
  for(const entry of [
    {kind:'vitals',values:{hr:'x'}},{kind:'vitals',values:{glucose:'123'}},
    {kind:'vitals',values:{glucose_unit:'mg/dL',hr:'72'}},{kind:'vitals',values:{}},
    {...note,detail:' '},{...note,detail:'🩸'.repeat(8193)},{...note,title:'x'.repeat(4097)},
    {...note,time:'2027-02-30T10:00'},{...glucose,time:'2027-01-01T12:11'},
    {kind:'other'}
  ]){
    assert.throws(()=>recordBlocks(blank,[note,glucose,entry],now),e=>e.index===2&&!!e.message)
    assert.equal(JSON.parse(step(blank,'go:Overview').state).c.events.length,0)
  }
  assert.throws(()=>recordBlocks(blank,[],now),e=>e.index===0)
})
