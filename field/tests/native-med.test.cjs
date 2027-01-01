'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path')
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8')
const prefix=read('engine.test.cjs').split('function control(')[0]
const {station}=vm.runInNewContext(prefix+'\n({station})',{require,process,__dirname,Buffer})
const {commitMedication,def}=vm.runInNewContext(
  read('../src/native-med.js')+'\n({commitMedication,def:medicationBlocks()[0]})',{
    call:({state,act,value,index})=>station(390,state)(act,value,index)
  })
const example={weight:'71','f:15':'Measured','f:33':'Example','drug:status':'Administered',
  'drug:delivery':'Bolus','f:34':'3','f:42':'mg','f:35':'IV','f:37':'Test entry'}
const initial=()=>JSON.parse(station()('go:Overview').state)
function record(original,input){
  const send=station(390,JSON.stringify(original)),reviews=[]
  let scratch
  const step=(...args)=>scratch=send(...args)
  commitMedication({step,snapshot:()=>JSON.parse(scratch.state),original,reviews,def,
    values:def.fields.map(field=>input[field.act]||'')})
  return reviews[0]
}
test('Medication exposes native status and delivery-specific units and records a structured event',()=>{
  const field=act=>def.fields.find(f=>f.act===act)
  assert.equal(def.fields.length,27)
  assert.ok(field('drug:status').opts.includes('Withheld'))
  assert.ok(field('f:42').unitsByDelivery.Bolus.includes('mg'))
  assert.ok(!field('f:42').unitsByDelivery.Bolus.includes('mg/min'))
  assert.ok(field('f:42').unitsByDelivery['Infusion start'].includes('mg/min'))
  assert.ok(!field('f:34').deliveries.includes('Infusion stop'))
  const o=initial(),review=record(o,{...example,'drug:x:site':'Test site','drug:x:response':'Example response'})
  const [event]=o.c.events
  assert.equal(event.kind,'Medication')
  assert.equal(review.pending,false)
  assert.equal(review.title,event.label)
  assert.equal(review.detail,event.detail)
  assert.match(review.detail,/71 kg · Measured/)
  const med=JSON.parse(event.structured)
  assert.equal(med.schema,'med-1')
  assert.equal(med.more.site,'Test site')
  assert.equal(med.more.response,'Example response')
  assert.equal(med.status,'Administered')
  assert.equal(med.dose,'3')
  assert.equal(med.route,'IV')
  assert.equal(med.unit,'mg')
  assert.equal(o.c.weight,'')
})
test('Case weight and basis carry forward, pending remains pending, and an existing draft remains untouched',()=>{
  const send=station()
  send('go:Medication')
  send('weight','51')
  send('f:15','Estimated',2)
  send('drug:other')
  send('f:33','Old draft')
  send('f:37','Old context')
  send('drug:more')
  send('drug:x:response','Prior response')
  send('drug:review')
  const before=send('go:Overview').state,o=JSON.parse(before)
  const review=record(o,{'f:33':'New entry'})
  assert.ok(review.pending)
  assert.match(review.detail,/51 kg · Estimated/)
  assert.doesNotMatch(review.detail,/Prior response|Old draft|Old context/)
  const second=record(o,{'f:33':'Next','drug:status':'Withheld','f:37':'Test reason'})
  assert.match(second.title,/Withheld/)
  assert.deepEqual(o.c.events.map(e=>e.id),[1,2])
  const eventView=station(390,JSON.stringify(o))('open:1')
  assert.ok(eventView.nodes.find(n=>n.act==='drug:edit'))
  o.c.events=[]
  assert.deepEqual(o,JSON.parse(before))
})
test('Medication rejects missing weight or basis, invalid values, and fields hidden by a delivery or status change',()=>{
  for(const invalid of [
    {weight:''},{weight:'zero'},{'f:15':''},{'f:15':'Unknown'},
    {'f:34':'bad'},{'f:42':'mg/min'},{'drug:delivery':'Infusion stop'},
    {'drug:status':'Withheld'},{'drug:status':'Ordered'},{'drug:status':'Unknown'}
  ]){
    const o=initial()
    assert.throws(()=>record(o,{...example,...invalid}))
    assert.equal(o.c.events.length,0)
  }
})

test('Orders, prepared doses, withheld doses and infusion stops retain distinct native statuses',()=>{
  for(const specific of [
    {'drug:status':'Ordered','drug:delivery':'Bolus','f:40':'Example order'},
    {'drug:status':'Prepared','drug:delivery':'Bolus','f:40':'Example order'},
    {'drug:status':'Withheld'},
    {'drug:status':'Administered','drug:delivery':'Infusion stop','f:35':'IV'}
  ]){
    const o=initial()
    const review=record(o,{'f:33':'Example','f:37':'Test',weight:'71','f:15':'Measured',...specific})
    const med=JSON.parse(o.c.events[0].structured)
    assert.equal(med.status,specific['drug:status'])
    assert.equal(med.delivery,specific['drug:delivery']||'')
    assert.equal(med.dose,'')
    assert.equal(med.unit,'')
    assert.equal(review.pending,false)
  }
})
