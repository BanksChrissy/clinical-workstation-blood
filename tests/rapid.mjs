// After building station.wasm and assets.json, run with node --test tests/rapid.mjs.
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
  return {go, tap, state, node, visible, tick, step}
}

function simulation(t,width) {
  const d=desk(t,width)
  d.go('Cases')
  d.tap('confirm:new')
  d.tap('recorder','Recorder')
  d.tap('crew:add')
  d.tap('recorder','Actor')
  d.tap('crew:add')
  d.tap('crew:set','Recorder')
  d.go('Resuscitation')
  d.tap('rapid:performer','Actor')
  return d
}

test('all 39 v59 choices record the actual tap once and preserve separate performer and recorder',t=>{
  const {tap, state, node, tick, go}=simulation(t,360)
  let total=0
  for(const [key,count] of Object.entries({rhythm:15,airway:8,access:8,electrical:3,more:5})){
    const action='rapid:'+key
    const choices=node(action).opts
    assert.equal(choices.length,count)
    for(const option of choices) {
      tick(1000)
      const before=state().c.events.length
      tap(action,option)
      tap(action,option)
      const rows=state().c.events
      assert.equal(rows.length,before+1,option)
      const row=rows.at(-1), value=JSON.parse(row.structured)
      assert.equal(row.t,start+(++total)*1000)
      assert.equal(row.pending,true)
      assert.equal(row.author,'Recorder')
      assert.equal(value.actor,'Actor')
      assert.equal(value.choice,option)
      if (key==='rhythm') assert.notEqual(!!value.pulse,!!value.rhythm)
      if (key==='electrical') assert.equal(value.energy+value.current,'')
    }
  }
  assert.equal(total,39)
  tap('rapid:performer','Recorder')
  go('Cases')
  const exported=tap('backup').content
  tap('confirm:new')
  go('Cases')
  tap('import',exported)
  assert.equal(state().c.events.length,39)
  assert.equal(JSON.parse(state().c.events[0].structured).actor,'Actor')
})

test('electrical entries require actual values to finish and preserve observation time through edits and undo',t=>{
  const {tap,node,state,visible,tick}=simulation(t,1200)
  tap('rapid:shock')
  assert.match(visible(),/Shocks · 1/)
  tick(10000)
  tap('open:1')
  tap('rapid:edit')
  assert.equal(node('rapid:actor').text,'Actor')
  for(const bad of ['','-5','0','2.5','3 mA']) {
    tap('rapid:j',bad)
    assert(tap('rapid:save').notice)
    assert.equal(state().c.events.length,1)
  }
  tap('rapid:j','150')
  tap('rapid:hide')
  tap('rapid:mark')
  tap('rapid:resume')
  assert.equal(node('rapid:j').text,'150')
  tap('rapid:save')
  const amended=state().c.events.at(-1)
  assert.equal(amended.target,1)
  assert.equal(amended.t,start)
  assert.equal(amended.entered,start+10000)
  assert.equal(amended.pending,false)
  assert.match(amended.detail,/150 J delivered/)
  tap('confirm:undo')
  tap('open:1')
  tap('rapid:edit')
  assert.equal(node('rapid:j').text,'')
  tap('rapid:cancel')
  tap('rapid:cancel')
  tap('rapid:electrical','Pacing started')
  const id=state().c.events.at(-1).id
  tap('open:'+id)
  tap('rapid:edit')
  assert(!node('rapid:j'))
  tap('rapid:ma','40')
  tap('rapid:save')
  assert.match(state().c.events.at(-1).detail,/40 mA/)
  assert.match(visible(),/Shocks · 1/)
})

test('explicit bolus starts the arrest clock without replacing another draft, stale actions and repeated ROSC are rejected',t=>{
  const {tap,step,node,state,tick,go,visible}=simulation(t,390)
  go('Medication')
  tap('drug:other')
  tap('f:33','Open draft')
  go('Resuscitation')
  tap('rapid:hot:Epinephrine')
  assert.equal(state().c.events.length,0)
  tap('group','Pediatric')
  tap('weight','22')
  tap('f:15','Measured')
  const action=()=>tick(0).nodes.find(n=>n.act.startsWith('rapid:give:') && n.act.endsWith('-IV')).act
  const stale=action()
  tap('weight','23')
  tap('f:15','Estimated')
  step(stale)
  assert.equal(state().c.events.length,0)
  const pick=action()
  tap(pick)
  step(pick)
  assert.equal(state().c.events.length,1)
  const e=state().c.events[0],m=JSON.parse(e.structured)
  assert.equal(m.drug,'Epinephrine')
  assert.equal(m.route,'IV')
  assert.equal(m.basis,'Estimated')
  assert.equal(m.weight,'23')
  assert.equal(m.status,'Administered')
  assert.equal(m.source,'Preset')
  assert.equal(m.notes,'Performed by · Actor')
  assert.equal(m.more.recorder,'Recorder')
  assert.equal(state().fields[33],'Open draft')
  tick(59000)
  assert.match(visible(),/Epi · arrest bolus 00:59/)
  tap('resus:ROSC')
  tick(2000)
  tap('resus:ROSC')
  assert.equal(state().c.events.length,2)
  assert.match(visible(),/Epi · arrest bolus —/)
  tap('resus:Rearrest')
  assert.match(visible(),/Epi · arrest bolus —/)
  tap('confirm:undo')
  tap('confirm:undo')
  assert.match(visible(),/Epi · arrest bolus 01:01/)
  tap('rapid:hot:Amiodarone')
  tap('rapid:back')
  assert(node('rapid:hot:Lidocaine'))
})

test('active CPR has a changing checkpoint and a paused interval, combined logging never infers pulse', t=>{
  const {tap,tick,state,visible}=simulation(t,360)
  tap('resus:CPR started')
  tick(119000)
  assert.match(visible(),/Checkpoint in 00:01/)
  tick(1000)
  assert.match(visible(),/2 min checkpoint reached/)
  tap('resus:CPR cycle reset')
  assert.match(visible(),/Checkpoint in 02:00/)
  tap('resus:CPR paused')
  tick(17000)
  tap('resus:CPR resumed')
  assert.match(state().c.events.at(-1).detail,/Interruption · 00:17/)
  tap('rapid:rhythm','VF')
  const e=state().c.events.at(-1)
  assert.equal(JSON.parse(e.structured).pulse,'')
  tap('open:'+e.id)
  tap('rapid:edit')
  tap('rapid:p','Absent')
  tap('rapid:save')
  const rev=state().c.events.at(-1)
  assert.equal(rev.pending,false)
  assert.equal(JSON.parse(rev.structured).rhythm,'VF')
  assert.equal(JSON.parse(rev.structured).pulse,'Absent')
})

import {medicationCatalog} from '../reference/v59/med-catalog.mjs'
import {prepareMedicationRecord,medicationPending,medicationName} from '../reference/v59/medication-entry.mjs'

test('53 v59 medication cards and unnamed event capture pending identity and weight only, without navigation or stale actions', t=>{
  const {go,tap,state,step,tick,node}=simulation(t,390)
  go('Medication')
  const buttons=()=>tick(0).nodes.filter(n=>n.act.startsWith('drug:add:'))
  assert.equal(buttons().length,0)
  tap('weight','67')
  assert.equal(buttons().length,0)
  tap('f:15','Measured')
  const controls=buttons()
  assert.equal(controls.length,54)
  tap('weight','72')
  tap('f:15','Estimated')
  step(controls[0].act)
  assert.equal(state().c.events.length,0)
  for (const [i,card] of [...medicationCatalog,{name:''}].entries()) {
    const name=card.name
    const expected=prepareMedicationRecord({Drug:name||'Not entered'},'72','Estimated')
    const q=name.split(' ')[0] || 'unnamed'
    tap('query',q)
    const control=buttons().find(n=>n.act.startsWith('drug:add:'+i+':'))
    assert(control,q)
    const event=tap(control.act)
    assert.equal(event.reset,false)
    tap(control.act)
    const s=state()
    assert.equal(s.query,q)
    assert.equal(s.screen,'Medication')
    assert.equal(s.fields[32],'')
    assert.equal(s.c.events.length,i+1)
    const e=s.c.events.at(-1), m=JSON.parse(e.structured)
    assert.equal(e.pending,medicationPending(expected))
    assert.equal(m.drug==='Other'?m.custom:m.drug,medicationName(expected))
    assert.equal(m.status+m.route+m.dose+m.delivery+m.context+m.unit+m.more.performed,'')
    assert.equal(m.weight+' kg; '+m.basis,expected['Weight basis (snapshot)'])
    assert.equal(e.author,'Recorder')
    assert(!e.detail.includes('Administered'))
    assert(node('open:'+e.id))
  }
  tap('weight','40')
  tap('f:15','Measured')
  tap('open:54')
  tap('drug:edit')
  tap('f:33','Simulation medicine')
  tap('drug:review')
  tap('drug:save')
  assert.equal(JSON.parse(state().c.events.at(-1).structured).weight,'72')
})

test('dose totals follow corrections and undo without merging route, units, context or incomplete entries', t=>{
  const {go,tap,state,visible,tick}=simulation(t,1280)
  go('Medication')
  tap('group','Adult')
  tap('weight','70')
  tap('f:15','Measured')
  function add(dose,route='IV',unit='mg',context='Scene') {
    tap('drug:other')
    tap('f:33','Fictional')
    tap('drug:status','Administered')
    tap('drug:delivery','Bolus')
    tap('f:37',context)
    tap('f:34',dose)
    tap('f:42',unit)
    if (route) tap('f:35',route)
    tap('drug:review')
    tap('drug:save')
    tick(1000)
  }
  add('0.1')
  add('0.2')
  add('1.1','IO')
  add('0.9','IV','g')
  add('0.4','IV','mg','Transport')
  add('99','','mg')
  assert(state().c.events.at(-1).pending)
  go('Timeline')
  tap('open:1')
  tap('drug:edit')
  assert.match(visible(),/IV · custom · 2 bolus entries \(#1, #2\) · 0.3 mg/)
  assert.match(visible(),/IO · custom · 1 bolus entr\w+ \(#3\) · 1.1 mg/)
  assert.match(visible(),/1 incomplete bolus entr\w+ excluded/)
  tap('f:34','0.5')
  tap('drug:review')
  tap('drug:save')
  const totals = () => {
    go('Handoff')
    const text=tap('report').content
    assert(text.includes('RECORDED BOLUS TOTALS'))
    return text.split('RECORDED BOLUS TOTALS')[1].split('Saved Blood records only.')[0]
  }
  const reported=totals()
  assert.match(reported,/2 bolus entries \(#1, #2\) · 0.7 mg/)
  assert.match(reported,/\(#4\) · 0.9 g/)
  assert.match(reported,/Transport .+0.4 mg/)
  assert.doesNotMatch(reported,/99 mg/)
  go('Resuscitation')
  tap('confirm:undo')
  assert.match(totals(),/2 bolus entries \(#1, #2\) · 0.3 mg/)
})
