'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const read = name => fs.readFileSync(path.join(__dirname,name),'utf8')
function fragment(source,start,end){
  const a=source.indexOf(start), b=source.indexOf(end,a)
  assert.ok(a>=0 && b>a,start)
  return source.slice(a,b)
}

// Reuse the real station protocol, including BLOOD_HOST, without registering its tests twice.
const setup=fragment(read('engine.test.cjs'),"'use strict'",'function control(')
const station=vm.runInNewContext(setup+'\nstation',{require,process,__dirname,Buffer})
const field=read('../src/field.js')
const views=[
  fragment(field,'function htmlText(','function el('),
  fragment(field,'function navButton(','function eventsList('),
  fragment(field,'const glucodes=','function updateGlucose('),
  fragment(field,'function procedureDraft(','function suggestions('),
  fragment(field,'function setDraft(','function applyInline('),
  read('../src/fast.js')
].join('\n')

function editor(){
  const step=station(), listeners={}
  const app={
    editingInline:false, glyph:name=>name, hasNode:act=>app.frame.nodes.find(n=>n.act===act),
    desk:{addEventListener(type,fn){listeners[type]=fn},querySelector(){return null}},
    send(...args){
      app.frame=step(...args)
      app.lastState=JSON.parse(app.frame.state)
    },
    click:target=>listeners.click({target})
  }
  vm.runInNewContext(views,app)
  return app
}

// Take the options and indexes from the actual controls rendered for this field.
function choices(app,markup,act){
  const group=fragment(markup,'data-fast-field="'+act+'"','</div>')
  const row={dataset:{fastField:act},querySelectorAll:()=>buttons}
  const buttons=[...group.matchAll(/data-fast-option="([^"]+)" data-choice-index="(\d+)" aria-pressed="(\w+)"/g)]
    .map(([,fastOption,choiceIndex,pressed])=>({
      dataset:{fastOption,choiceIndex},pressed,
      closest(selector){return selector==='button'?this:selector==='.fastPanel'?{}:row},
      getAttribute(key){assert.equal(key,'aria-pressed');return this.pressed},
      setAttribute(key,value){assert.equal(key,'aria-pressed');this.pressed=value}
    }))
  return value=>{
    const button=buttons.find(b=>b.dataset.fastOption===value)
    assert.ok(button,act+' lacks '+value)
    const clear=button.pressed==='true'
    app.click(button)
    assert.deepEqual(buttons.filter(b=>b.pressed==='true'),clear?[]:[button])
  }
}

test('Vitals keeps BGL and all vital fields available, including clearable neuro scores',()=>{
  const app=editor()
  app.send('go:Vitals')
  const html=app.vitalsView()
  for(let i=0;i<21;i++){
    if(i!==9)assert.ok(html.includes('"v:'+i+'"'),'missing v:'+i)
  }
  const core=fragment(html,'id="fast-core"','</section>')
  assert.match(core,/id="glucose"/)
  for(const unit of ['mg/dL','mmol/L'])assert.ok(core.includes('data-unit="'+unit+'"'))
  for(const [i,key,value] of [[14,'eye','NT'],[15,'verbal','5'],[16,'motor','4'],[18,'rass','0'],[20,'race','0']]){
    const pick=choices(app,html,'v:'+i)
    pick(value)
    assert.equal(app.lastState.vit[key],value)
    pick(value)
    assert.equal(app.lastState.vit[key],'')
  }
  assert.equal(app.lastState.c.events.length,0)
})

test('Procedure choices change only the draft and Review escapes the entered text',()=>{
  const app=editor()
  app.send('go:Treatment')
  app.send('sheet:open:3')
  const html=app.procedureView()
  for(const i of [0,1,2,3,4,5,6,7,8,9,10,11,15,16,17,18])
    assert.ok(html.includes('"sheet:field:'+i+'"'),'missing procedure field '+i)
  for(const [i,value] of [[0,'Attempted'],[10,'No result obtained'],[15,'Mixed / uncertain'],[16,'Complication observed']]){
    const pick=choices(app,html,'sheet:field:'+i)
    pick(value)
    assert.equal(app.procedureDraft().values[i],value)
    pick(value)
    assert.equal(app.procedureDraft().values[i],'')
  }
  const result=choices(app,html,'sheet:field:10')
  result('Partial result')
  result('Uncertain')
  assert.equal(app.procedureDraft().values[10],'Uncertain')
  app.setDraft('sheet:field:4','Test <procedure>')
  app.send('sheet:review')
  const review=app.reviewView()
  assert.match(review,/Test &lt;procedure&gt;/)
  assert.doesNotMatch(review,/<procedure>/)
  assert.match(review,/data-op="sheet:edit"/)
  assert.equal(app.lastState.c.events.length,0)
})

test('Changing entry sections preserves the draft and hides save controls in history',()=>{
  const app=editor()
  app.send('go:Vitals')
  app.setDraft('v:0','75')
  const html=app.vitalsView(), panels={}, actions={}, trail=[]
  const tabs=[...html.matchAll(/data-fast-tab="(\w+)"[^>]*aria-pressed="(\w+)"/g)].map(([,fastTab,pressed])=>{
    const id='fast-'+fastTab
    panels[id]={hidden:pressed!=='true',classList:{contains:cls=>cls==='fastPanel'}}
    return {
      dataset:{fastTab},pressed,
      getAttribute(key){return key==='aria-controls'?id:this.pressed},
      setAttribute(key,val){assert.equal(key,'aria-pressed');this.pressed=val},
      closest(selector){return selector==='button'?this:null}
    }
  })
  assert.deepEqual(tabs.map(t=>t.dataset.fastTab),['core','extra','neuro','history'])
  app.el=id=>panels[id]
  app.desk.querySelectorAll=()=>tabs
  app.desk.querySelector=selector=>selector==='.fastActions'?actions:null
  app.place=()=>tabs.find(t=>t.pressed==='true').dataset.fastTab
  app.remember=prev=>trail.push(prev)
  app.syncBack=()=>{}
  app.scrollTo=()=>{}
  for(const tab of [tabs[2],tabs[3],tabs[3],tabs[0]]){
    app.click(tab)
    const active=tab.dataset.fastTab
    assert.equal(app.place(),active)
    assert.equal(actions.hidden,active==='history')
    assert.deepEqual(Object.keys(panels).filter(id=>!panels[id].hidden),['fast-'+active])
  }
  assert.deepEqual(trail,['core','neuro','history'])
  assert.equal(app.lastState.vit.hr,'75')
  assert.equal(app.lastState.c.events.length,0)
})
