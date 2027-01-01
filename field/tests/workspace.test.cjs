'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path')
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8')
const field=read('../src/field.js')
const prefix=read('engine.test.cjs').split('function control(')[0]
const station=vm.runInNewContext(prefix+'\nstation',{require,process,__dirname,Buffer})
function slice(start,end){return field.slice(field.indexOf(start),field.indexOf(end,field.indexOf(start)))}
const view=[
  slice('function htmlText','function el('),
  slice('const rails=', 'fieldGlyphs.Survey'),
  slice('const toneFor=', 'const backStep='),
  slice('function currentRoute(', 'function stepIfAvailable('),
  slice('function titleRow(', 'function eventsList('),
  slice('function groupTitle(', 'function titleRow('),
  slice('const scoreIcons=', 'function toolsView('),
  read('../src/workspace.js')
].join('\n')
function open(width){
  const step=station(width), app={
    screenMode:'workspace',desk:{addEventListener(_,fn){app.click=fn}},
    glyph:name=>'<i>'+name+'</i>',
    hasNode:act=>app.frame.nodes.find(n=>n.act===act),
    send(...args){
      const f=step(...args)
      f.nodes=f.nodes.filter(n=>!['nav','dock'].includes(n.k)&&!(width>=910&&n.x<208&&n.y>=64))
      app.frame=f
      app.lastState=JSON.parse(f.state)
    }
  }
  vm.runInNewContext(view,app);app.send()
  return app
}
function check(app){
  const {frame:f}=app
  assert.equal(app.supportsWorkspace(),true,f.section)
  const markup=app.workspaceContent()
  const buttons=new Set(Array.from(markup.matchAll(/ data-node="(\d+)"/g),m=>+m[1]))
  const missing=f.nodes.filter((n,i)=>n.y>=64&&n.act&&n.act!=='palette'&&!buttons.has(i)).map(n=>n.act)
  assert.equal(missing.length,0,f.section+' missing '+missing.join(', '))
  assert.doesNotMatch(markup,/data-tone="undefined"/)
  return markup
}
test('Reflow keeps every form field and station action at phone and tablet widths',()=>{
  for(const width of [375,1024]){
    const app=open(width)
    for(const name of ['Patient','Medication','Timeline','Calculator','ECG','Resuscitation','Scores','Workup','Handoff','Library','Cases']){
      app.send('go:'+name);check(app)
    }
    for(let i=0;i<18;i++){
      app.send('case:form:'+i)
      const content=check(app)
      assert.match(content,/Record/)
      if(i===0)assert.match(content,/data-pane="2"/)
    }
    for(const [name,count] of [['Treatment',22],['Operations',15]]){
      app.send('go:'+name);check(app)
      for(let i=0;i<count;i++){
        app.send('sheet:open:'+i);check(app)
        if(app.hasNode('sheet:full')){app.send('sheet:full');check(app)}
        app.send('sheet:review');check(app)
        app.send('sheet:back')
      }
    }
    assert.equal(app.lastState.c.events.length,0)
  }
})
test('Map polygons and named region buttons use the same live actions',()=>{
  const app=open(390)
  app.send('go:Workup')
  app.send('exam:tab:2')
  for(const side of [0,1]){
    app.send('exam:side:'+side)
    const body=check(app)
    assert.equal((body.match(/<polygon /g)||[]).length,13)
    assert.equal((body.match(/class="wsTile wsRow"/g)||[]).length,13)
  }
  app.send('exam:region:1');check(app)
})
test('Direct picks use the original choice index, preserve escaped text and do not record care',()=>{
  const app=open(390)
  app.send('case:form:0')
  const n=app.hasNode('case:value:0'),node=app.frame.nodes.indexOf(n),pick=n.opts.indexOf('Alert')
  assert.ok(check(app).includes('data-node="'+node+'" data-pick="'+pick+'"'))
  app.click({target:{closest:()=>({dataset:{node,pick}})}})
  assert.equal(app.hasNode('case:value:0').text,'Alert')
  app.send('case:value:1','<b>draft</b>')
  assert.match(check(app),/&lt;b&gt;draft&lt;\/b&gt;/)
  assert.equal(app.lastState.c.events.length,0)
})
test('Arrest keeps direct log fields behind an explicit picker and the ECG grid reflects selection',()=>{
  const app=open(390)
  app.send('go:Resuscitation')
  const n=app.frame.nodes.indexOf(app.hasNode('rapid:rhythm'))
  const arrest=check(app)
  assert.ok(arrest.includes('Log on selection'))
  assert.ok(!arrest.includes('data-node="'+n+'" data-pick='))
  app.send('go:ECG');app.send('ecg:lead:1')
  const ecg=check(app)
  assert.match(ecg,/aria-pressed="true">aVR/)
  assert.equal(app.lastState.c.events.length,0)
})

