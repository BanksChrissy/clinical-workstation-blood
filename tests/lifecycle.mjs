// After building station.wasm and assets.json, run with node --test tests/flow.mjs.
// Exercise the actual Blood UI through its frame protocol. All data stays in memory.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

const read = name => readFileSync(new URL('../build/' + name, import.meta.url))
const module = new WebAssembly.Module(read('station.wasm'))
const assets = JSON.parse(read('assets.json'))
const start = 1800000000000

function desk(t, width = 390) {
  const e = new WebAssembly.Instance(module).exports
  e.__wasm_call_ctors?.()
  const capacity = 2 * 1024 * 1024
  const output = e.blood_alloc(capacity, 16)
  assert(output)
  t.after(() => e.blood_free(output, capacity))
  let frame = {state: '', resource: ''}, now = start
  const state = () => JSON.parse(frame.state)
  const node = act => frame.nodes.find(n => n.act === act)
  const visible = () => frame.nodes.map(n => n.text + ' ' + n.sub).join(' ').replace(/\s+/g, ' ')

  function step(act = '', value = '', index = 0) {
    const {state, resource} = frame
    const payload = resource ? assets[resource] : ''
    assert.equal(typeof payload, 'string', resource)
    const body = Buffer.from(JSON.stringify({state, act, value, index, now, width, resource, payload}))
    const input = e.blood_alloc(body.length, 16)
    assert(input)
    try {
      new Uint8Array(e.memory.buffer, input, body.length).set(body)
      const n = e.station_step(input, body.length, output, capacity)
      assert(n > 0 && n <= capacity, 'Invalid frame for ' + act)
      frame = JSON.parse(Buffer.from(e.memory.buffer, output, n))
    } finally {
      e.blood_free(input, body.length)
    }
    // The host satisfies an asset request with a redraw, never a replayed action.
    if (frame.resource && frame.resource !== resource) return step()
    return frame
  }
  function tap(act, value = '') {
    const control = node(act)
    assert(control, state().screen + ' has no ' + act)
    const index = control.opts.length ? control.opts.indexOf(value) : 0
    assert(index >= 0, act + ' has no choice ' + value)
    return step(act, value, index)
  }
  function go(screen) {
    const next = node('switch') ? tap('switch', screen) : tap('go:' + screen)
    assert.equal(state().screen, screen)
    assert(next.nodes.some(n => n.k === 'text' && n.text === screen))
    return next
  }
  function tick(ms) { now += ms; return step() }
  step()
  return {go, tap, state, node, visible, tick}
}

test('starts blank at phone and desktop widths with no demo route or phantom archive',t=>{
  for(const w of [360,375,390,393,402,430,852,1280]){
    const {go,tap,visible,state,node}=desk(t,w)
    assert.equal(state().c.events.length,0)
    assert.equal(state().group,'Unspecified')
    assert.equal(state().c.title+state().c.weight+state().c.recorder,'')
    assert(!node('trend:card:1'))
    assert.doesNotMatch(visible(),/Training case|Shortness of breath|Load demo/)
    go('Cases')
    assert(!node('confirm:demo'))
    tap('confirm:new')
    assert.equal(state().archives.length,0)
    assert.equal(state().c.events.length,0)
  }
})
test('team performer, recorder and profile travel in backups, snapshots remain unchanged',t=>{
  const {go,tap,state,node}=desk(t)
  go('Patient')
  tap('recorder','Recorder A')
  tap('case:team')
  tap('case:team:name','Operator B')
  tap('case:team:color','Purple')
  tap('case:team:save')
  tap('case:team:actor','Operator B')
  tap('case:scope','Trauma')
  tap('case:profile')
  tap('case:profile:5','Leader C')
  tap('weight','73')
  tap('f:15','Measured')
  tap('group','Adult')
  go('Vitals')
  tap('v:0','90')
  tap('saveVitals')
  go('Patient')
  tap('case:team:select','Operator B')
  tap('case:team:name','Renamed')
  tap('case:team:save')
  assert.equal(node('case:team:actor').text,'Renamed')
  const event=state().c.events[0]
  assert.equal(event.author,'Recorder A')
  assert.equal(event.performer,'Operator B')
  assert.equal(event.color,'Purple')
  assert.equal(event.vitals.mode,'Adult')
  go('Handoff')
  assert.match(tap('report').content,/Leader C/)
  const copy=tap('backup').content
  go('Cases')
  tap('confirm:new')
  assert.deepEqual(state().c.crew,['Renamed'])
  assert.equal(state().c.weight+state().rapid.performer+state().c.profile.scope,'')
  go('Cases')
  tap('confirm:new')
  assert.equal(state().archives.length,1,'an inherited roster alone does not consume another slot')
  go('Cases')
  tap('import',copy)
  assert.equal(state().fields[15],'Measured')
  assert.deepEqual(state().c.events[0],event)
})
test('separate vital amendment retains a new set across save and cancellation',t=>{
  const {tap,go,state}=desk(t)
  go('Vitals')
  tap('v:0','75')
  tap('saveVitals')
  go('Vitals')
  tap('v:0','62')
  for (const action of ['confirm:clearVitals','saveVitals']){
    tap('open:1')
    tap('editWhileDraft')
    assert.equal(state().vit.hr,'75')
    tap('v:0','77')
    tap(action)
    assert.equal(state().vit.hr,'62')
  }
  assert.equal(state().c.events[1].vitals.hr,'77')
  assert.equal(state().c.events[1].target,1)
})
test('closure reviews incomplete work, stops both clocks and permits only corrections or addenda until reopened',t=>{
  const {go,tap,tick,node,state}=desk(t)
  tap('timer')
  go('Resuscitation')
  tap('resus:CPR started')
  tick(7000)
  go('Handoff')
  tap('case:form:12')
  tap('case:value:0','Encounter completed')
  assert.match(tap('confirm:case:save').notice,/decision-maker/)
  tap('case:value:7','AB')
  tap('case:value:8','Scenario ended')
  assert.match(tap('confirm:case:save').notice,/incomplete/)
  tap('case:reason','Follow-up deferred')
  tap('confirm:case:save')
  assert.equal(state().c.events.at(-1).kind,'Run closed')
  assert(!tick(8000).running)
  assert(!node('timer'))
  go('Vitals')
  tap('v:0','76')
  assert.match(tap('saveVitals').notice,/closed/)
  assert.equal(state().vit.hr,'76')
  go('Handoff')
  tap('case:form:13')
  tap('case:value:1','Check equipment')
  tap('confirm:case:save')
  assert.equal(state().c.events.at(-1).kind,'Debrief')
  tap('confirm:case:reopen')
  assert.equal(state().c.events.at(-1).kind,'Run reopened')
  go('Vitals')
  tap('saveVitals')
  assert.equal(state().c.events.at(-1).vitals.hr,'76')
})
test('each detailed form opens without asserting care, holds raw drafts independently and reopens a recorded entry',t=>{
  const {go,tap,state,node}=desk(t)
  go('Handoff')
  tap('case:forms')
  let total=0
  for(let i=0;i<18;i++){
    const fields=tap('case:form:'+i).nodes.filter(n=>n.act.startsWith('case:value:'))
    total+=fields.length
    assert(fields.every(n=>!n.text))
    tap('case:forms')
  }
  assert.equal(total,174)
  assert.equal(state().c.events.length,0)
  tap('case:form:2')
  tap('case:value:1','105')
  tap('case:forms')
  tap('case:form:7')
  tap('case:value:2','99')
  tap('case:forms')
  tap('case:form:2')
  assert.equal(node('case:value:1').text,'105')
  tap('confirm:case:save')
  assert.doesNotMatch(tap('report').content,/99/)
  assert.match(tap('hand:audit').content,/99/)
  go('Timeline')
  tap('open:1')
  tap('case:edit')
  tap('case:value:1','106')
  tap('confirm:case:save')
  assert.equal(state().c.events[1].target,1)
  assert.match(state().c.events[1].detail,/106/)
})

test('explicit observation times drive charts, intervention markers and score placement',t=>{
  const {go,tap,tick,state,node,visible}=desk(t)
  go('Vitals')
  tap('v:0','81')
  tap('expandVitals')
  tap('case:time','2099-01-01 12:00')
  assert.match(tap('saveVitals').notice,/past/)
  tap('case:time',new Date(start-10000).toISOString().slice(0,19))
  tap('saveVitals')
  assert.equal(state().c.events[0].t,start-10000)
  assert.equal(state().c.events[0].entered,start)
  go('Resuscitation')
  tap('resus:CPR started')
  tick(1000)
  go('Vitals')
  tap('v:0','90')
  tap('saveVitals')
  tap('trend:card:1')
  assert(node('open:2'))
  assert.match(visible(),/Interventions/)
  for(let i=0;i<3;i++){
    go('Scores')
    tap('tool','NIHSS')
    tap('assess:next')
    for(let n=0;n<15;n++)tap('assess:tap:'+n+':1')
    if(i!==1)tap('assess:now')
    tap('recordScore')
    tick(2000)
  }
  go('Vitals')
  tap('trend')
  const f=tap('trend:show','NIHSS')
  assert.equal(f.nodes.find(n=>n.k==='series').points.length,4)
  assert.match(visible(),/Untimed or incomplete/)
})
