'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path')
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8')
const prefix=read('engine.test.cjs').split('function control(')[0]
const {station,packs}=vm.runInNewContext(prefix+'\n({station,packs})',{require,process,__dirname,Buffer})
const source=read('../src/field.js')
const app={packs,rails:[],call:({state,act,width,value,index})=>station(width,state)(act,value,index)}
const {defs,commitExam}=vm.runInNewContext([
  source.slice(source.indexOf('const toolGroups='),source.indexOf('function toolsView(')),
  read('../src/block-catalog.js'),read('../src/native-exam.js'),'({defs:examBlocks(),commitExam})'
].join('\n'),app)
const block=id=>defs.find(b=>b.id===id)
const empty=()=>JSON.parse(station()().state)
function commit(id,data,original=empty()){
  const def=block(id),send=station(390,JSON.stringify(original))
  const values=def.fields.map(f=>typeof data[f.act]==='number'?f.opts[data[f.act]]:data[f.act]||'')
  let raw
  const ctx={original,def,values,reviews:[],time:'2027-01-01 12:04:30',
    step(...args){const f=send(...args);raw=f.state;return f},
    snapshot(){return JSON.parse(raw)}}
  commitExam(ctx)
  return original.c.events.at(-1)
}

test('native ABCDE and diagnostic assessments isolate their drafts from existing Workup findings',()=>{
  const send=station()
  send('go:Workup');send('exam:tab:1');send('exam:note:0','prior A')
  send('exam:tab:0');send('exam:observation','prior B');send('exam:all:0:1:1')
  send('exam:tab:4')
  const chart=JSON.parse(send('exam:doc:7','prior C').state)
  const survey=commit('primary',{'exam:primary:0':1,'exam:note:2':'limitation'},chart)
  assert.equal(survey.kind,'Primary survey')
  assert.equal(JSON.parse(survey.structured).limits,'limitation')
  const dx=commit('assessment',{'exam:doc:2':'current finding','exam:doc:1':1},chart)
  assert.equal(dx.kind,'Diagnostic assessment')
  assert.match(dx.detail,/current finding/)
  assert.doesNotMatch(survey.detail+dx.detail,/prior|Abrupt choking/)
  assert.equal(chart.exam.note,'prior B')
  assert.equal(chart.exam.notes[0],'prior A')
  assert.equal(chart.exam.documents[7],'prior C')
  assert.equal(chart.exam.saved,dx.id)
})

test('all 13 body regions commit native findings with the chosen view and location',()=>{
  for(let i=0;i<13;i++){
    const id='region/'+i
    const event=commit(id,{'exam:body':'Pain','exam:detail':'example','exam:side':i%2})
    assert.equal(event.kind,'Physical assessment')
    const body=JSON.parse(event.structured)
    assert.ok(block(id).label.includes(body.part))
    assert.equal(body.view,i%2?'Posterior':'Anterior')
    assert.equal(body.detail,'example')
    assert.equal(body.finding,'Pain')
  }
})

test('all seven instruments compute native structured results, preserving the score editor',()=>{
  const tools=defs.filter(b=>b.id.startsWith('score/'))
  assert.equal(tools.length,7)
  const send=station()
  send('go:Scores')
  const chart=JSON.parse(send('assess:v:19','prior context').state)
  for(const def of tools){
    const data={'assess:v:18':'Actual'}
    for(const field of def.fields)if(field.act.startsWith('score:'))data[field.act]=0
    if(def.id==='score/MSE')Object.assign(data,{'assess:v:0':'observed','assess:v:13':'Complete'})
    if(def.id==='score/BNP')data['f:20']='215'
    const event=commit(def.id,data,chart)
    assert.equal(event.kind,def.id==='score/MSE'?'Mental status examination':'Assessment')
    assert.equal(event.label,def.id.slice(6))
    assert.equal(event.pending,false)
    assert.doesNotMatch(event.detail,/prior context/)
    const score=JSON.parse(event.structured)
    assert.equal(score.schema,'score-v1')
    assert.equal(score.values[17],'2027-01-01 12:04:30')
  }
  assert.equal(chart.assess.current.values[19],'prior context')
  assert.equal(chart.c.events.length,7)
})

test('motor side controls the RACE branch and incomplete scores require explicit pending',()=>{
  const race=block('score/RACE')
  const values=['Left-sided weakness']
  assert.equal(race.fields.find(f=>f.act==='score:5').showIf(values),false)
  assert.equal(race.fields.find(f=>f.act==='score:6').showIf(values),true)
  assert.throws(()=>commit('score/GCS',{'score:0':0}),/Complete/)
  const gcs=commit('score/GCS',{'score:0':'NT · Not testable','assess:why:0':'example limitation',scoreStatus:'Save pending'})
  assert.equal(gcs.pending,true)
  assert.equal(JSON.parse(gcs.structured).reasons[0],'example limitation')
})
