'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path')
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8')

test('Freestyle builds blank native blocks for every form, worksheet, section and repeat row',()=>{
  const prefix=read('engine.test.cjs').split('function control(')[0]
  const {html,packs,station}=vm.runInNewContext(prefix+'\n({html,packs,station})',{require,process,__dirname,Buffer})
  const source=read('../src/field.js')
  const app={packs,call:({state,act,width,value,index})=>{
    const frame=station(width,state)(act,value,index)
    assert.equal(JSON.parse(frame.state).c.events.length,0)
    return frame
  }}
  const {blocks,fieldGlyphs}=vm.runInNewContext([
    html.slice(html.indexOf('const paths = {'),html.indexOf('const glyphs=paths')),
    source.slice(source.indexOf('const fieldGlyphs='),source.indexOf('const backStep=')),
    source.slice(source.indexOf('const toolGroups='),source.indexOf('function toolsView(')),
    read('../src/native-med.js'),read('../src/native-exam.js'),read('../src/native-worksheets.js'),
    read('../src/block-catalog.js'),'({blocks:documentationBlocks(),fieldGlyphs})'
  ].join('\n'),app)
  const byId=new Map(blocks.map(b=>[b.id,b]))
  assert.equal(byId.size,blocks.length)
  assert.equal(blocks.length,207)
  const totals={}
  for(const b of blocks){
    const target=b.worksheet?'worksheet':b.medication?'medication':b.exam?'exam':b.target
    totals[target]=(totals[target]||0)+1
    assert.ok(typeof b.id==='string'&&b.id.trim()&&b.label&&b.group&&b.tone,b.id)
    assert.ok(typeof fieldGlyphs[b.icon]==='string'&&/^[Mm]/.test(fieldGlyphs[b.icon]),b.id)
    assert.ok(Array.isArray(b.fields)&&b.fields.length,b.id)
    for(const f of b.fields){
      assert.ok(f.label&&['number','text','textarea','select','multi','datetime-local'].includes(f.kind),b.id)
      assert.equal('value' in f,false)
      if(f.kind==='select'||f.kind==='multi')assert.ok(f.opts.length&&f.opts.every(v=>v.trim()),b.id)
    }
  }
  assert.deepEqual(totals,{medication:1,worksheet:146,exam:22,note:2,patient:5,care:6,form:18,ecg:1,rapid:6})
  for(const id of ['note','custom','assessment','med','proc','ecg','arrest'])assert.equal(byId.get(id)?.group,'Quick entry',id)
  for(let i=0;i<18;i++)assert.equal(byId.get('form/'+i)?.target,'form')
  for(let i=0;i<13;i++)assert.equal(byId.get('region/'+i)?.exam,true)
  assert.equal(byId.get('ecg').fields.find(f=>f.act==='lead').opts.length,12)
  const rapid=blocks.filter(b=>b.id.startsWith('rapid/'))
  assert.equal(new Set(rapid.map(b=>b.label)).size,5,'Arrest shortcuts need distinct labels')
  // Both independent section blocks and full worksheets address the same
  // field slots, including the appended slots of each repeating row.
  for(const [pack,route] of [['Treatment','sheet'],['Operations','ops']]){
    JSON.parse(packs[pack]).forEach((sheet,i)=>{
      const id=route+'/'+i,full=byId.get(id)
      assert.equal(full.worksheet.area,pack)
      assert.equal(full.worksheet.number,i)
      const sections=Array.from(new Set(sheet.fields.map(f=>f.section)),(_,j)=>id+'/section-'+j)
      const rows=sheet.rows.map((_,j)=>id+'/row-'+j)
      const expected=[...sheet.fields,...sheet.rows.flatMap(r=>r.fields)].map((_,j)=>'sheet:field:'+j)
      const subfields=[...sections,...rows].flatMap(key=>byId.get(key).fields)
      assert.deepEqual(subfields.map(f=>f.act),expected,id)
      assert.deepEqual(Array.from(full.fields.filter(f=>!f.status),f=>f.act),expected,id)
    })
  }
})
