'use strict'
// Exercise the actual embedded Blood engine without browser globals or a build tool.
// Override the file only when testing an unmodified checkout of the host.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {gunzipSync} = require('node:zlib')
const html = fs.readFileSync(process.env.BLOOD_HOST || path.join(__dirname,'../dist/index.html'), 'utf8')
const embedded = html.match(/start\('([a-zA-Z0-9+/=]+)',\s*'([a-zA-Z0-9+/=]+)'\)/)
assert.ok(embedded, 'Expected embedded engine and content packs')
const unpack = text => gunzipSync(Buffer.from(text, 'base64'))
const wasm = new WebAssembly.Module(unpack(embedded[1]))
const packs = JSON.parse(unpack(embedded[2]))
const now = Date.parse('2027-01-01T12:10:00Z')
const stamp = '2027-01-01 12:04:30'
const measured = Date.parse(stamp.replace(' ', 'T') + 'Z')

// Follow the host's byte-oriented request protocol and release both buffers on failure.
function station(width=390, state='') {
  const e = new WebAssembly.Instance(wasm, {}).exports
  e.__wasm_call_ctors?.()
  let resource = ''
  function step(request) {
    const raw = Buffer.from(JSON.stringify(request))
    const address = e.blood_alloc(raw.length, 16)
    assert.ok(address)
    try {
      new Uint8Array(e.memory.buffer, address, raw.length).set(raw)
      let capacity = 256 * 1024
      for(let pass=0; pass<2; pass++){
        const cap = capacity
        const output = e.blood_alloc(cap, 16)
        assert.ok(output)
        try {
          capacity = e.station_step(address, raw.length, output, cap)
          assert.ok(capacity > 0 && capacity <= 64 * 1024 * 1024)
          if(capacity <= cap) return JSON.parse(Buffer.from(e.memory.buffer, output, capacity).toString())
        } finally { e.blood_free(output, cap) }
      }
      assert.fail('Response size changed while retrying')
    } finally { e.blood_free(address, raw.length) }
  }
  return function send(act='', value='', index=0) {
    let frame = step({state, act, value, index, now, width, resource, payload:packs[resource] || ''})
    if(frame.resource && frame.resource !== resource) {
      resource = frame.resource
      assert.equal(typeof packs[resource], 'string')
      frame = step({state:frame.state, act:'', value:'', index:0, now, width, resource, payload:packs[resource]})
    }
    state = frame.state
    resource = frame.resource
    return frame
  }
}
function control(frame, act) {
  const node = frame.nodes.find(n => n.act === act)
  assert.ok(node, frame.section + ' is missing ' + act)
  return node
}
const events = frame => JSON.parse(frame.state).c.events

for (const [reading, unit] of [['HI','mg/dL'], ['LO','mmol/L'], ['108','mg/dL'], ['5.6','mmol/L']]) {
  test('BGL-only recording, explicit UTC time and timeline detail for ' + reading + ' ' + unit, () => {
    const send = station()
    send('go:Vitals')
    // The base engine accepts these actions even when the extra fields are collapsed.
    send('v:8', reading)
    send('v:9', unit, unit==='mg/dL' ? 1 : 2)
    send('case:time', stamp)
    const saved = send('saveVitals')
    assert.equal(events(saved).length, 1, saved.notice)
    const [event] = events(saved)
    assert.equal(event.kind, 'Vitals')
    assert.equal(event.vitals.glucose, reading)
    assert.equal(event.vitals.glucose_unit, unit)
    assert.equal(event.vitals.hr, '')
    assert.equal(event.t, measured)
    assert.equal(event.entered, now)
    const action = 'open:' + event.id
    const row = control(send('go:Timeline'), action)
    assert.ok(row.sub.includes(reading + ' ' + unit))
    assert.ok(row.text.includes('12:04:30'))
    control(send(action), 'editVitals')
    const edit = send('editVitals')
    assert.equal(control(edit, 'v:8').text, reading)
    assert.equal(control(edit, 'v:9').text, unit)
    assert.equal(events(edit).length, 1)
  })
}

test('Missing units or invalid BGL values preserve the unsaved draft', () => {
  const send = station()
  send('go:Vitals')
  send('v:8','LO')
  const missing = send('saveVitals')
  assert.equal(events(missing).length,0)
  assert.match(missing.notice,/units/i)
  assert.equal(JSON.parse(missing.state).vit.glucose,'LO')
  send('v:9','mg/dL',1)
  send('v:8','invalid')
  const invalid = send('saveVitals')
  assert.match(invalid.notice,/glucose/i)
  assert.equal(events(invalid).length,0)
})

test('Vitals and custom procedure drafts survive switches, serialization and viewport changes', () => {
  const name = 'Custom procedure (A&B) / β'
  let send = station(390)
  send('go:Vitals')
  send('v:0','73')
  send('v:8','108')
  send('v:9','mg/dL',1)
  send('case:time',stamp)
  send('go:Treatment')
  const quick = send('sheet:open:3')
  assert.deepEqual(control(quick,'sheet:field:4').opts,[])
  send('sheet:field:4',name)
  send('sheet:field:5','Left')
  send('sheet:field:11','Example finding')
  const away = send('go:Overview')
  assert.equal(events(away).length,0)
  send = station(820,away.state)
  send('go:Vitals')
  const fields = send('expandVitals')
  assert.equal(control(fields,'v:0').text,'73')
  assert.equal(control(fields,'v:8').text,'108')
  assert.equal(control(fields,'v:9').text,'mg/dL')
  assert.equal(control(fields,'case:time').text,stamp)
  const logged = send('saveVitals')
  assert.equal(events(logged).length,1)
  assert.equal(events(logged)[0].vitals.hr,'73')
  assert.equal(events(logged)[0].t,measured)
  send('go:Treatment')
  const restored = send('sheet:open:3')
  assert.equal(control(restored,'sheet:field:4').text,name)
  assert.equal(control(restored,'sheet:field:5').text,'Left')
  assert.equal(control(restored,'sheet:field:11').text,'Example finding')
  const review = send('sheet:review')
  control(review,'sheet:complete')
  control(review,'sheet:record')
  assert.equal(events(review).length,1)
  const completed = send('sheet:complete')
  assert.equal(events(completed).length,2)
  const event = events(completed)[1]
  assert.ok(event.detail.includes(name))
  const row = control(send('go:Timeline'),'open:' + event.id)
  assert.ok(row.sub.includes(name))
  control(send(row.act),'sheet:reopen')
})

test('Native procedure time and attempt time are separate from the worksheet save timestamp', () => {
  const send = station()
  send('go:Treatment')
  send('sheet:open:3')
  send('sheet:field:4','Test only')
  send('sheet:field:1',stamp)
  send('sheet:field:19','2027-01-01 12:05:00')
  send('sheet:review')
  const [event] = events(send('sheet:complete'))
  assert.ok(event.detail.includes('Procedure time: ' + stamp))
  assert.ok(event.detail.includes('Time: 2027-01-01 12:05:00'))
  // Current engine timestamps the worksheet at save. A timeline correction is audited.
  assert.equal(event.t,now)
  const action = 'open:' + event.id
  send('go:Timeline')
  control(send(action),'retimeUTC')
  const corrected = send('retimeUTC',String(measured))
  assert.equal(events(corrected).length,2)
  assert.equal(events(corrected)[1].target,event.id)
  assert.equal(events(corrected)[1].t,measured)
  assert.equal(events(corrected)[0].t,now)
  assert.match(control(corrected,action).text,/12:04:30/)
})

test('Workspace and shortcut navigation alone records no events', () => {
  for (const width of [360,390,810,1280]) {
    const send = station(width)
    const sections = ['Overview','Timeline','Patient','Vitals','Workup','Scores','ECG',
      'Treatment','Medication','Calculator','Resuscitation','Operations','Library','Handoff','Cases']
    for (const section of sections) {
      const frame = send('go:' + section)
      assert.equal(frame.section,section)
      assert.equal(events(frame).length,0)
    }
    send('go:Workup')
    control(send('exam:tab:2'),'exam:region:3')
    control(send('exam:region:3'),'exam:detail')
    send('go:Medication')
    control(send('drug:other'),'f:33')
    send('go:Handoff')
    control(send('case:forms'),'case:form:11')
    assert.equal(events(send('go:Overview')).length,0)
  }
})

test('All tools opens the labelled engine destination without recording care', () => {
  const source = fs.readFileSync(path.join(__dirname,'../src/field.js'),'utf8')
  // Run the actual route dispatcher with rendering and scrolling suppressed.
  const context = {
    frame:null, lastState:null, allTools:false, pagePositions:new Map(), scrollY:0, scale:1,
    discardModal(){}, showRail(){}, scrollTo(){}, inform(message){assert.fail(message)}
  }
  const step = station()
  context.send = (...args) => {
    context.frame = step(...args)
    context.lastState = JSON.parse(context.frame.state)
  }
  context.send()
  const groups = require('node:vm').runInNewContext(
    source.slice(source.indexOf('function hasNode('),source.indexOf("el('homeMark').onclick")) +
    source.slice(source.indexOf('const toolGroups='),source.indexOf('function toolsView(')) +
    '\ntoolGroups', context)
  const titles = {
    'sheet/5':'Note','sheet/15':'First response evaluate / release',
    'sheet/19':'Tracheostomy tube replacement','ops/3':'Hostile mass casualty incident',
    'ops/7':'Public intoxication / mental health crisis','ops/8':'Quality improvement review',
    'ops/13':'Policy variance / medical control','care/2':'Diagnostic'
  }
  const normalize = s => s.toLowerCase().replace(/[\s-]+/g,'')
  const destinations = new Set()
  for (const [,items] of groups) for (const [route,label] of items) {
    if (!/^(sheet|ops|score|form|care|region)\//.test(route)) continue
    context.goField(route)
    const f = context.frame
    const title = route.startsWith('score/') ? control(f,'tool').text :
      f.nodes.find(n => n.y>76 && !n.act && n.text)?.text.split(' · ')[0]
    assert.equal(normalize(title || ''),normalize(titles[route] || label),route)
    assert.equal(events(f).length,0,route)
    destinations.add(route)
  }
  assert.ok(destinations.size >= 79,'Expected all 79 indexed destinations')
})

test('Overview shows the latest recorded set, including amendments, without borrowing prior vitals', () => {
  const source = fs.readFileSync(path.join(__dirname,'../src/field.js'),'utf8')
  const ctx = {groupTitle:()=>'',navButton:()=>''}
  const render = require('node:vm').runInNewContext(
    source.slice(source.indexOf('function htmlText('),source.indexOf('function el(')) +
    source.slice(source.indexOf('function latestReading('),source.indexOf('function overview(')) +
    '\nlatestReading', ctx)
  const send = station()
  const read = () => {
    const view = send('go:Vitals')
    ctx.lastState = JSON.parse(view.state)
    return render(view)
  }
  assert.equal(read(),'')
  send('v:0','72')
  send('case:time',stamp)
  send('saveVitals')
  assert.match(read(),/Heart rate/)
  send('v:8','102')
  send('v:9','mg/dL',1)
  send('saveVitals')
  const first = read()
  assert.match(first,/Blood glucose.*102.*mg\/dL/)
  assert.doesNotMatch(first,/Heart rate/)
  send('go:Timeline')
  send('open:2')
  send('editVitals')
  send('v:8','110')
  send('saveVitals')
  const next = read()
  assert.match(next,/event\/2.*Blood glucose.*110/)
  assert.doesNotMatch(next,/102/)
})

// The real route dispatcher, Back stack and engine run together. Only the DOM
// and window scrolling are emulated, so navigation can be tested without a browser.
function navigationStation() {
  const source = fs.readFileSync(path.join(__dirname,'../src/field.js'),'utf8')
  const nav = fs.readFileSync(path.join(__dirname,'../src/navigation.js'),'utf8')
  const fragment = (start,end) => {
    const a = source.indexOf(start), b = source.indexOf(end,a)
    assert.ok(a>=0 && b>a, start)
    return source.slice(a,b)
  }
  const step = station()
  const nodes = {
    searchTools:{value:''},homeGrid:{},homeHeading:{focus(){}},
    catalog:{hidden:true,classList:{toggle(){}}},searchCount:{}
  }
  // Use groups from different tasks so a search confined to the current group
  // cannot accidentally pass the global search test.
  const groups = [['group2','race stroke'],['group4','needle decompression']].map(([id,search])=>{
    const buttons=[{dataset:{search}}]
    nodes[id]={
      id, hidden:true,
      querySelectorAll:selector=>selector==='button'?buttons:[]
    }
    return nodes[id]
  })
  const details = {open:false}
  const c = {
    frame:null, lastState:null, screenMode:'', scrollY:0, scale:1, routing:false,
    railOpen:false, keepTraditional:false, editingInline:false, editing:null, freeOpen:false,freePicking:false,
    promptBox:{open:false}, device:{open:false}, backStep:{hidden:true},
    pagePositions:new Map(), pausedInputs:new Map(), el:id=>nodes[id],
    desk:{
      querySelector(selector){
        if(selector==='details')return details
        if(selector==='details[open]')return details.open?details:null
        return {}
      },
      querySelectorAll(selector){return selector==='.toolGroup'?groups:[]}
    },
    scrollTo(x,y){c.scrollY=y},
    showRail(open){c.railOpen=open;c.syncBack()},
    refreshRail(){c.syncBack()},
    inform(message){assert.fail(message)}
  }
  require('node:vm').runInNewContext([
    fragment('function discardModal(', "el('homeMark').onclick"),
    fragment('function procedureDraft(', 'function suggestions('),
    fragment('const homeCategories=', 'const toolHints='),
    fragment('function filterHome(', 'function drawField('), nav
  ].join('\n'),c)
  c.send = (act='',...args) => {
    c.beforeStep(act)
    c.frame = step(act,...args)
    c.afterStep(act)
    const next = c.renderMode()
    if(next!==c.screenMode){
      details.open=false
      nodes.searchTools.value=''
    }
    c.screenMode=next
    c.syncBack()
  }
  c.send()
  return c
}

test('Freestyle is a distinct destination and Back restores its scroll position',()=>{
  const c=navigationStation()
  c.navigateTo('Freestyle')
  assert.equal(c.place().dest,'Freestyle')
  assert.equal(c.screenMode,'freestyle')
  c.scrollY=340
  c.navigateTo('Vitals')
  assert.equal(c.screenMode,'vitals')
  c.returnToPrevious()
  assert.equal(c.screenMode,'freestyle')
  assert.equal(c.scrollY,340)
  c.returnToPrevious()
  assert.equal(c.screenMode,'home')
  assert.equal(c.freeOpen,false)
  assert.equal(events(c.frame).length,0)
})

test('Home opens just the chosen group and Back restores both scroll positions', () => {
  const c=navigationStation()
  c.scrollY=87
  c.jumpHome('group4')
  assert.equal(c.place().sub,'group4')
  assert.equal(c.el('homeHeading').textContent,'Procedures')
  assert.equal(c.el('homeGrid').hidden,true)
  assert.equal(c.el('catalog').hidden,false)
  assert.equal(c.el('group4').hidden,false)
  assert.equal(c.el('group2').hidden,true)
  assert.equal(c.scrollY,0)
  assert.equal(c.backStep.hidden,false)
  c.scrollY=219
  c.navigateTo('sheet/6')
  assert.equal(c.place().dest,'sheet/6')
  c.returnToPrevious()
  assert.equal(c.screenMode,'home')
  assert.equal(c.place().sub,'group4')
  assert.equal(c.el('homeGrid').hidden,true)
  assert.equal(c.el('group4').hidden,false)
  assert.equal(c.el('group2').hidden,true)
  assert.equal(c.scrollY,219)
  c.returnToPrevious()
  assert.equal(c.place().sub,'')
  assert.equal(c.el('homeHeading').textContent,'Home')
  assert.equal(c.el('homeGrid').hidden,false)
  assert.equal(c.el('catalog').hidden,true)
  assert.equal(c.scrollY,87)
  assert.equal(c.backStep.hidden,true)
  assert.equal(events(c.frame).length,0)
})

test('Global search from a category returns through results, category and Home', () => {
  const c=navigationStation()
  c.jumpHome('group4')
  c.filterHome('stroke')
  assert.equal(c.el('homeHeading').textContent,'Search')
  assert.equal(c.el('searchCount').textContent,'1 result')
  assert.equal(c.el('group2').hidden,false)
  assert.equal(c.el('group4').hidden,true)
  c.navigateTo('score/RACE')
  assert.equal(control(c.frame,'tool').text,'RACE')
  c.returnToPrevious()
  assert.equal(c.el('searchTools').value,'stroke')
  assert.equal(c.el('group2').hidden,false)
  assert.equal(c.el('group4').hidden,true)
  c.returnToPrevious()
  assert.equal(c.el('searchTools').value,'')
  assert.equal(c.place().sub,'group4')
  assert.equal(c.el('homeHeading').textContent,'Procedures')
  assert.equal(c.el('homeGrid').hidden,true)
  assert.equal(c.el('group4').hidden,false)
  assert.equal(c.el('group2').hidden,true)
  c.returnToPrevious()
  assert.equal(c.el('homeGrid').hidden,false)
  assert.equal(c.backStep.hidden,true)
  assert.equal(events(c.frame).length,0)
})

test('Opening Home explicitly exits the category even at the top of its grid', () => {
  const c=navigationStation()
  c.jumpHome('group2')
  c.navigateTo('Overview')
  assert.equal(c.place().sub,'')
  assert.equal(c.el('homeGrid').hidden,false)
  assert.equal(c.el('catalog').hidden,true)
  assert.equal(c.el('searchTools').value,'')
  assert.equal(c.scrollY,0)
})

test('A new encounter forgets the previous category and its search', () => {
  const c=navigationStation()
  c.jumpHome('group4')
  c.filterHome('stroke')
  c.navigateTo('Cases')
  c.send('confirm:new')
  c.returnToPrevious()
  assert.equal(c.screenMode,'home')
  assert.equal(c.el('searchTools').value,'')
  assert.equal(c.place().sub,'')
  assert.equal(c.backStep.hidden,true)
})

test('Back closes the menu first and restores the same filtered Home position', () => {
  const c=navigationStation()
  assert.equal(c.backStep.hidden,true)
  c.filterHome('procedure')
  c.scrollY=318
  c.showRail(true)
  c.navigateTo('Procedure')
  assert.equal(c.railOpen,false)
  c.showRail(true)
  c.returnToPrevious()
  assert.equal(c.railOpen,false)
  assert.equal(c.screenMode,'procedure')
  c.returnToPrevious()
  assert.equal(c.screenMode,'home')
  assert.equal(c.el('searchTools').value,'procedure')
  assert.equal(c.scrollY,318)
  c.returnToPrevious()
  assert.equal(c.el('searchTools').value,'')
  assert.equal(c.backStep.hidden,true)
})

test('Back resumes review, procedure details and vitals in order, retaining edits and scroll', () => {
  const c=navigationStation()
  c.navigateTo('Vitals')
  c.send('v:0','75')
  c.scrollY=91
  c.navigateTo('Procedure')
  c.send('sheet:field:4','Custom test')
  c.desk.querySelector('details').open=true
  c.scrollY=411
  c.send('sheet:review')
  c.navigateTo('Forms')
  c.returnToPrevious()
  assert.equal(c.screenMode,'review')
  c.returnToPrevious()
  assert.equal(c.screenMode,'procedure')
  assert.equal(c.desk.querySelector('details').open,true)
  assert.equal(c.scrollY,411)
  assert.equal(c.procedureDraft().values[4],'Custom test')
  c.returnToPrevious()
  assert.equal(c.screenMode,'vitals')
  assert.equal(c.lastState.vit.hr,'75')
  assert.equal(c.scrollY,91)
  assert.equal(events(c.frame).length,0)
})

test('Back restores a selected region, body side, then the map without intermediate engine steps', () => {
  const c=navigationStation()
  c.navigateTo('Body')
  c.send('exam:side:1')
  c.send('exam:region:2')
  c.scrollY=147
  c.navigateTo('form/10')
  c.navigateTo('Vitals')
  c.returnToPrevious()
  assert.equal(c.place().dest,'form/10')
  c.returnToPrevious()
  assert.equal(c.lastState.exam.part,2)
  assert.equal(c.lastState.exam.back,true)
  assert.equal(c.scrollY,147)
  c.returnToPrevious()
  assert.equal(c.lastState.exam.part,13)
  assert.equal(c.lastState.exam.back,true)
  c.returnToPrevious()
  assert.equal(c.lastState.exam.back,false)
  c.returnToPrevious()
  assert.equal(c.screenMode,'home')
})

test('Back never reopens a saved procedure confirmation or duplicates a record', () => {
  const c=navigationStation()
  c.navigateTo('Timeline')
  c.navigateTo('Procedure')
  c.send('sheet:field:4','Example')
  c.send('sheet:review')
  c.send('sheet:complete')
  assert.equal(events(c.frame).length,1)
  c.goField('Overview')
  c.returnToPrevious()
  assert.equal(c.frame.section,'Timeline')
  c.returnToPrevious()
  assert.equal(c.screenMode,'home')
  assert.equal(events(c.frame).length,1)
})

test('Starting a new case clears old destinations even when opened within the same millisecond', () => {
  const c=navigationStation()
  c.navigateTo('Vitals')
  c.send('v:0','88')
  c.navigateTo('Cases')
  c.send('confirm:new')
  c.returnToPrevious()
  assert.equal(c.screenMode,'home')
  assert.equal(c.backStep.hidden,true)
  assert.equal(c.lastState.vit.hr,'')
})
