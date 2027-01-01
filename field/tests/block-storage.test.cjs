'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path')
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8')
const {html,station}=vm.runInNewContext(
  read('engine.test.cjs').split('function control(')[0]+'\n({html,station})',
  {require,process,__dirname,Buffer})
const snapshot=html.match(/function (?:engine|disk)Snapshot\(raw\) \{[\s\S]*?\n\}/)[0]
  .replace('function diskSnapshot','function engineSnapshot')

// Use the actual station to decide which case it archives or restores. The
// fixture always uses one timestamp so duplicate case IDs exercise index order.
function app(saved=''){
  const context=vm.createContext({saved})
  vm.runInContext(snapshot+'\n'+read('../src/block-storage.js')+
    '\nlet state=restoreBlockDrafts(saved)',context)
  const run=code=>vm.runInContext(code,context)
  function send(act='',value=''){
    const incoming=act==='import'?run('readBlockImport')(value):undefined
    const raw=run('state')
    const next=station(390,raw)(act,incoming?.raw??value)
    run('syncBlockSession')(act,raw,next,incoming)
    context.next=next.state
    run('state=next')
    return next
  }
  send()
  return {
    send,
    raw:()=>run('state'),
    disk:()=>run('diskSnapshot(state)'),
    draft:text=>{context.sample=text;run('freeBlocks.push({id:"note",values:[sample],time:"2027-01-01T11:31",folded:true});freeOpen=true')},
    open:()=>run('freeOpen'),
    values:()=>JSON.parse(run('JSON.stringify(freeBlocks.map(block=>block.values[0]))'))
  }
}

test('local storage preserves repeated blocks, folding and route but strips transient review data',()=>{
  const a=app()
  a.draft('first')
  a.draft('second')
  a.send('dir:coordinates','33.4,-117.1')
  const disk=JSON.parse(a.disk())
  assert.equal(disk.guide.latitude,'')
  assert.equal(disk.bloodFreestyle.current[1].folded,true)
  assert.equal(disk.bloodFreestyle.current[1].time,'2027-01-01T11:31')
  const b=app(a.disk())
  assert.equal(b.open(),true)
  assert.deepEqual(b.values(),['first','second'])
  assert.ok(!b.raw().includes('bloodFreestyle'))
  assert.equal(JSON.parse(b.raw()).c.events.length,0)
})

test('selected field order survives reload and old note-shaped medication drafts stay read-only',()=>{
  const disk=JSON.parse(app().disk())
  const row={id:'med',values:['','65','Measured','Example'],selected:[3,1,2],folded:false}
  disk.bloodFreestyle={version:2,current:[row],archives:[],open:true}
  const read=()=>app(JSON.stringify(disk)).disk()
  assert.deepEqual(JSON.parse(read()).bloodFreestyle.current[0].selected,[3,1,2])
  for(const bad of [[0,0],[4],[-1],['1'],[]]){
    row.selected=bad
    assert.throws(read,/Invalid Freestyle/)
  }
  delete row.selected
  row.values=['Example','3 mg','IV','Administered','Test']
  disk.bloodFreestyle.version=1
  const restored=JSON.parse(read()).bloodFreestyle.current[0]
  assert.equal(restored.legacy,true)
  assert.deepEqual(restored.values,row.values)
})

test('blank and native cases retain distinct stacks through restore and removal',()=>{
  const a=app()
  a.draft('Freestyle only')
  a.send('confirm:new')
  assert.equal(a.open(),false)
  assert.deepEqual(a.values(),[])
  a.draft('with a Vitals draft')
  a.send('v:8','112')
  a.send('confirm:new')
  a.draft('most recent')
  a.send('confirm:restore:0')
  assert.deepEqual(a.values(),['Freestyle only'])
  a.send('confirm:drop:1')
  const b=app(a.disk())
  b.send('confirm:restore:0')
  assert.deepEqual(b.values(),['with a Vitals draft'])
  assert.equal(JSON.parse(b.raw()).vit.glucose,'112')
  b.send('confirm:restore:0')
  assert.deepEqual(b.values(),['Freestyle only'])
  assert.equal(JSON.parse(b.raw()).archives.length,1)
})

test('only draft exports carry blocks and a full import keeps both sets of archives',()=>{
  const a=app()
  a.draft('old import')
  a.send('confirm:new')
  a.draft('active import')
  const recorded=a.send('backup').content
  assert.ok(!recorded.includes('bloodFreestyle'))
  const single=a.send('hand:workspace').content
  assert.ok(!single.includes('old import'))
  const backup=a.send('archive:export').content
  assert.ok(!('open' in JSON.parse(backup).bloodFreestyle))
  const b=app()
  b.draft('older local')
  b.send('confirm:new')
  b.draft('current local')
  b.send('import',backup)
  assert.deepEqual(b.values(),['active import'])
  assert.equal(b.open(),false)
  assert.equal(JSON.parse(b.raw()).archives.length,3)
  for(const expected of ['old import','older local','current local']){
    b.send('confirm:restore:0')
    assert.deepEqual(b.values(),[expected])
  }
  b.send('import',single)
  assert.deepEqual(b.values(),['active import'])
  b.send('import',recorded)
  assert.deepEqual(b.values(),[])
})

test('a Freestyle-only draft cannot overflow the station archive on a case switch',()=>{
  const a=app()
  for(let i=0;i<20;i++){
    a.draft('case '+i)
    a.send('confirm:new')
  }
  a.draft('still active')
  assert.throws(()=>a.send('confirm:new'),/archive full/)
  const b=app(a.disk())
  assert.deepEqual(b.values(),['still active'])
  assert.equal(JSON.parse(b.raw()).archives.length,20)
  b.send('confirm:restore:0')
  assert.deepEqual(b.values(),['case 0'])
})

test('invalid imports retain drafts and older sessions have no active stack',()=>{
  const a=app()
  a.send('v:8','93')
  a.send('confirm:new')
  const older=app(a.raw())
  assert.deepEqual(older.values(),[])
  older.draft('keep')
  const broken=JSON.parse(older.send('hand:workspace').content)
  broken.bloodFreestyle.current[0].values=[{}]
  assert.throws(()=>older.send('import',JSON.stringify(broken)),/Invalid Freestyle/)
  older.send('import','{}')
  assert.deepEqual(older.values(),['keep'])
  older.send('confirm:restore:0')
  assert.deepEqual(older.values(),[])
  older.send('confirm:restore:0')
  assert.deepEqual(older.values(),['keep'])
})
