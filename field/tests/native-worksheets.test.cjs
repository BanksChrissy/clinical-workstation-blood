'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path')
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8')
const prefix=read('engine.test.cjs').split('function control(')[0]
const {packs,station,now}=vm.runInNewContext(prefix+'\n({packs,station,now})',{require,process,__dirname,Buffer})
const source=read('../src/field.js')
const {blocks,commit}=vm.runInNewContext([
  source.slice(source.indexOf('const rails='),source.indexOf('fieldGlyphs.Survey=')),
  source.slice(source.indexOf('const toolGroups='),source.indexOf('function toolsView(')),
  read('../src/native-worksheets.js'),'({blocks:worksheetBlocks(),commit:commitWorksheet})'
].join('\n'),{packs})
function record(original,def,values){
  const send=station(390,JSON.stringify(original))
  let frame={state:JSON.stringify(original)}
  commit({original,def,values,measured:now,step:(...args)=>frame=send(...args),
    snapshot:()=>JSON.parse(frame.state)})
  return original.c.events.at(-1)
}
const fresh=()=>JSON.parse(station()().state)

test('every worksheet, standalone section and repeat row creates a structured native event',()=>{
  assert.equal(blocks.length,146)
  for(const def of blocks){
    const values=def.fields.map(()=>'')
    const field=def.fields[0]
    const first=field.opts?.find(v=>v!=='Not recorded')||({number:'1','datetime-local':'2027-01-01 12:00:00'}[field.kind]||'Test entry')
    values[0]=first
    let event
    try{event=record(fresh(),def,values)}catch(e){assert.fail(def.id+' '+e.message)}
    assert.equal(event.kind,def.worksheet.area+' worksheet')
    assert.equal(event.pending,true)
    const d=JSON.parse(event.structured).draft
    assert.equal(d.values[Number(field.act.split(':')[2])],first)
    assert.equal(d.values.filter(Boolean).length,1)
  }
})

test('quick procedure preserves old drafts, records each new entry once and can reopen',()=>{
  const send=station()
  send('go:Treatment');send('sheet:open:3')
  const original=JSON.parse(send('sheet:field:4','Old draft').state)
  const drafts=JSON.stringify(original.sheets)
  const def=blocks.find(b=>b.id==='proc')
  for(const name of ['Test A','Test B']){
    const event=record(original,def,def.fields.map(f=>f.status?'Complete':f.act==='sheet:field:4'?name:''))
    assert.equal(event.pending,false)
    assert.equal(JSON.parse(event.structured).draft.values[4],name)
    assert.equal(JSON.stringify(original.sheets),drafts)
  }
  assert.equal(original.c.events.length,2)
  const reopen=station(390,JSON.stringify(original))
  reopen('go:Timeline');reopen('open:'+original.c.events[0].id)
  assert.equal(reopen('sheet:reopen').nodes.find(n=>n.act==='sheet:field:4').text,'Test A')
})

test('an invalid field fails without posting a partial event or changing the draft',()=>{
  const original=fresh(),before=JSON.stringify(original)
  const def=blocks.find(b=>b.id==='proc')
  const values=def.fields.map(f=>f.act==='sheet:field:4'?'Example':f.act==='sheet:field:8'?'-1':'')
  assert.throws(()=>record(original,def,values),/Attempt count/)
  assert.equal(JSON.stringify(original),before)
})
