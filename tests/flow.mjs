// After building station.wasm and assets.json, run with node --test tests/flow.mjs.
// Exercise the actual Blood UI through its frame protocol. All data stays in memory.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {createEncounterBackup} from '../reference/v59/encounter-workflow.mjs'
import {ECG_LEAD_LAYOUT, ECG_FINDINGS, ECG_FINDING_GROUPS} from "../reference/v59/ecg-lead-picker.mjs"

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

test('mobile and desktop navigation agree, redraw and pause preserve run time', t => {
  const mobile = desk(t, 360), wide = desk(t, 1200)
  const pages = mobile.node('switch').opts
  assert.equal(pages.length, 15)
  for (const screen of pages) {
    const narrow = mobile.go(screen), full = wide.go(screen)
    assert.equal(narrow.state, full.state, screen)
    assert.equal(narrow.resource, full.resource)
    if (narrow.resource) assert(narrow.nodes.some(n => /^(sheet:open:|doc:)/.test(n.act)), screen)
  }
  const {tap, tick, node, visible} = mobile
  const started = tap('timer')
  assert(started.running)
  assert.equal(tick(61000).state, started.state)
  assert.match(visible(), /01:01/)
  assert.equal(tap('timer').running, false)
  tick(60000)
  assert.equal(node('timer').text, 'Resume')
  tap('timer')
  tick(3000)
  assert.match(visible(), /01:04/)
})

test('patient, serial vitals, draft protection, amendment and undo', t => {
  const {go, tap, node, state, visible, tick} = desk(t)
  go('Cases')
  tap('confirm:new')
  assert.equal(state().screen, 'Patient')
  tap('title', 'Practice Ω')
  tap('complaint', 'Fictional concern')
  tap('age', '56')
  assert(tap('age', '131').notice)
  assert.equal(node('age').text, '56')
  tap('weight', '68')
  assert(tap('weight', '-1').notice)
  assert.equal(node('weight').text, '68')
  tap('recorder', 'SIM')
  tap('go:Vitals')
  assert(tap('saveVitals').notice)
  tap('v:0', '84')
  tap('v:1', '78')
  tap('v:2', '120')
  assert.match(tap('saveVitals').notice, /pressure/i)
  assert.equal(state().c.events.length, 0)
  tap('v:1', '130')
  tap('v:2', '76')
  tap('saveVitals')
  assert.equal(state().screen, 'Overview')
  assert.match(visible(), /130\/76/)
  tick(1000)
  tap('go:Vitals')
  tap('v:0', '88')
  tap('open:1')
  assert.match(tap('editVitals').notice, /draft/i)
  go('Vitals')
  assert.equal(node('v:0').text, '88')
  const overview = tap('saveVitals')
  assert.deepEqual(overview.nodes.find(n => n.k === 'plot').points, [0, 1])
  tap('open:2')
  tap('editVitals')
  assert.equal(node('v:0').text, '88')
  tap('v:0', '81')
  const corrected = tap('saveVitals')
  assert.deepEqual(corrected.nodes.find(n => n.k === 'plot').points, [1, 0])
  assert.equal(state().c.events.at(-1).target, 2)
  tap('go:Timeline')
  assert.match(node('open:2').sub, /HR 81/)
  tap('confirm:undo')
  assert.match(node('open:2').sub, /HR 88/)
  assert.equal(state().c.events.at(-1).undo_of, 3)
  go('Handoff')
  const report = tap('report')
  assert.match(report.content, /Practice Ω/)
  assert.match(report.content, /HR 88/)
  assert.doesNotMatch(report.content, /HR 81/)
  assert.equal(tap('pdf').content, report.content)
})

test('pending review, corrected time, void and undo update search and handoff', t => {
  const {go, tap, state, node, visible} = desk(t)
  go('Cases')
  tap('confirm:new')
  go('Timeline')
  assert(tap('log').notice)
  tap('f:2', 'First entry')
  tap('log')
  tap('f:2', 'Unreviewed note')
  tap('f:3', 'Detail before review')
  tap('logPending')
  go('Handoff')
  assert.match(tap('report').content, /\[pending\]/)
  tap('pending')
  assert.equal(node('f:31').text, 'Pending')
  assert(!node('open:1'))
  tap('open:2')
  tap('f:4', 'Corrected note')
  tap('f:5', 'Delta detail')
  tap('amend')
  tap('open:2')
  assert.match(visible(), /Detail before review/)
  tap('f:6', '10081')
  assert(tap('retime').notice)
  tap('f:6', '2')
  tap('retime')
  assert.equal(state().c.events.at(-1).t, start - 120000)
  tap('open:2')
  tap('resolve')
  assert(!node('open:2'))
  tap('f:31', 'All events')
  assert(node('open:1').y < node('open:2').y)
  tap('query', 'DELTA note')
  assert(!node('open:1'))
  tap('open:2')
  tap('confirm:void')
  assert(!node('open:2'))
  go('Handoff')
  assert.doesNotMatch(tap('report').content, /Corrected note/)
  go('Timeline')
  tap('confirm:undo')
  assert.match(node('open:2').text, /Corrected note/)
  go('Handoff')
  const report = tap('report').content
  assert.match(report, /Delta detail/)
  assert.doesNotMatch(report, /Unreviewed note|Detail before review|\[pending\]/)
  assert(!node('pending'))
  const saved = tap('backup').content
  assert.deepEqual(JSON.parse(saved).state, state().c)
  go('Cases')
  tap('confirm:new')
  go('Cases')
  tap('import', saved)
  assert.deepEqual(state().c, JSON.parse(saved).state)
})

test('v59 export, correction projection, source retention and failed imports', t => {
  const {go, tap, state} = desk(t)
  const legacy = createEncounterBackup({
    run: {'Run name / number': 'Exercise V', Mode: 'Pediatric'}, team: [],
    narrativeDraft: 'Private draft marker',
    events: [
      {id: 'a', t: 1000, type: 'Note', data: {'Clinical note': 'Superseded note'}},
      {id: 'b', t: 2000, type: 'Vitals', data: {'Heart rate (beats/min)': '84'}},
      {id: 'c', t: 3000, type: 'Correction', target: 'a', data: {Reason: 'Review'},
        correctedTime: 2500, replacement: {'Clinical note': 'Revised note'}},
    ],
  }, {now: 4000})
  const source = JSON.stringify(legacy, null, 2)
  go('Cases')
  assert.match(tap('import', source).notice, /v59/)
  assert.equal(state().group, 'Pediatric')
  go('Handoff')
  const report = tap('report').content
  assert.match(report, /Revised note/)
  assert.match(report, /HR 84/)
  assert.doesNotMatch(report, /Superseded note|Private draft marker/)
  go('Cases')
  assert.equal(tap('source').content, source)
  const saved = tap('backup').content
  const broken = JSON.parse(saved)
  broken.state.events.at(-1).target = 999
  legacy.state.events[2].target = 'missing'
  const before = state()
  for (const bad of ['{', '{}', JSON.stringify(broken), JSON.stringify(legacy)]) {
    assert.match(tap('import', bad).notice, /invalid/i)
    assert.deepEqual(state(), before)
  }
  tap('confirm:new')
  go('Cases')
  tap('import', saved)
  go('Cases')
  assert.equal(tap('source').content, source)
})

test('archive limit refuses replacement but allows swaps and removal', t => {
  const {go, tap, state, node} = desk(t)
  go('Patient')
  tap('title','First test')
  const initial = state().c
  for (let i = 1; i <= 20; i++) {
    go('Cases')
    tap('confirm:new')
    tap('title', 'Exercise ' + i)
  }
  go('Cases')
  const before = state()
  assert.equal(before.archives.length, 20)
  assert.match(tap('confirm:new').notice, /full/i)
  assert.deepEqual(state(), before)
  assert.equal(node('confirm:restore:0').text, initial.title)
  tap('confirm:restore:0')
  assert.deepEqual(state().c, initial)
  assert.deepEqual(state().archives.at(-1), before.c)
  go('Cases')
  tap('confirm:drop:19')
  assert.equal(state().archives.length, 19)
  tap('confirm:new')
  assert.deepEqual(state().archives.at(-1), initial)
  assert.equal(state().c.events.length, 0)
  go('Cases')
  tap('confirm:new')
  assert.equal(state().archives.length, 20)
})

test('CPR clock follows recorded events and undo independently of the run timer', t => {
  const {go, tap, tick, node, visible, state} = desk(t)
  go('Cases')
  tap('confirm:new')
  go('Resuscitation')
  assert(tap('resus:Rhythm & pulse').notice)
  assert(tap('resus:Electrical therapy').notice)
  assert.equal(state().c.events.length, 0)
  assert(tap('resus:CPR started').running)
  tick(12000)
  assert.match(visible(), /CPR duration 00:12/)
  assert.equal(node('timer').text, 'Start')
  assert.equal(tap('resus:CPR stopped').running, false)
  tick(30000)
  tap('resus:CPR resumed')
  tick(3000)
  tap('resus:ROSC')
  assert.match(visible(), /CPR duration 00:15/)
  assert(tap('confirm:undo').running)
  tick(2000)
  assert.match(visible(), /CPR duration 00:17/)
  go('Handoff')
  assert.doesNotMatch(tap('report').content, /ROSC/)
})

test('pagination keeps tied timestamps stable and resets on search or new entry', t => {
  const {go, tap, node} = desk(t)
  go('Cases')
  tap('confirm:new')
  go('Timeline')
  for (let i = 1; i <= 26; i++) {
    tap('f:2', 'Observation ' + i)
    tap('log')
  }
  assert(node('open:26').y < node('open:2').y)
  assert(!node('open:1'))
  tap('next')
  assert(node('open:1'))
  assert(!node('open:2'))
  tap('query', 'Observation 26')
  assert(node('open:26'))
  assert(!node('prev'))
  tap('query', '')
  tap('next')
  tap('f:3', 'New entry')
  tap('log')
  assert.equal(node('open:27').sub, 'New entry')
  assert(!node('prev'))
})

test('a recorded group or recorder alone is preserved when changing cases', t => {
  const {go, tap, state} = desk(t)
  go('Cases')
  tap('confirm:new')
  for (const [field, value] of [['group', 'Pediatric'], ['recorder', 'SIM']]) {
    tap(field, value)
    const previous = state().c
    go('Cases')
    tap('confirm:new')
    assert.deepEqual(state().archives.at(-1), previous)
  }
  assert.equal(state().archives.length, 2)
})

test('ECG matches v59 lead order and choices, retains notes and leaves untouched leads blank', t => {
  const {go, tap, node, state, visible} = desk(t)
  go('Cases')
  tap('confirm:new')
  go('ECG')
  assert(!node('ecg:record'))
  for (const [i, lead] of ECG_LEAD_LAYOUT.entries()) assert.equal(node('ecg:lead:' + i).text, lead)
  tap('ecg:lead:0')
  for (const group of ECG_FINDING_GROUPS) assert(visible().includes(group.label))
  for (const [i, finding] of ECG_FINDINGS.entries()) {
    const act = 'ecg:toggle:' + i
    assert.equal(node(act).text, finding)
    tap(act)
    assert.notEqual(node(act).text, finding)
    tap(act)
    assert.equal(node(act).text, finding)
  }
  tap('ecg:note', 'Sample Ω; second clause')
  tap('ecg:toggle:3')
  tap('ecg:toggle:0')
  tap('ecg:lead:11')
  tap('ecg:toggle:4')
  tap('ecg:clear')
  tap('ecg:done')
  assert.equal(node('ecg:lead:11').text, 'V6')
  tap('ecg:lead:11')
  tap('ecg:toggle:14')
  tap('ecg:done')
  go('Overview')
  go('ECG')
  assert.equal(state().c.events.length, 0)
  tap('ecg:record')
  assert.equal(state().c.events.length, 1)
  assert.equal(state().c.events[0].detail,
    'Lead I findings: ST elevation; Peaked T wave; Sample Ω; second clause\nLead V6 findings: Artifact')
  assert(!node('ecg:record'))
  assert(node('open:1'))
  go('Handoff')
  assert.match(tap('report').content, /Lead V6 findings: Artifact/)
})

test('night mode sticks across case changes and preserves an amended vital draft', t => {
  const {go, tap, node, state} = desk(t)
  for (const hr of ['91','92']) {
    go('Vitals')
    tap('v:0',hr)
    tap('saveVitals')
  }
  go('Vitals')
  tap('open:2')
  tap('editVitals')
  tap('v:0', '89')
  go('Cases')
  const dark = tap('palette')
  assert.equal(dark.nodes[0].fill, '#101C27')
  go('Vitals')
  assert.equal(node('v:0').text,'89')
  tap('saveVitals')
  assert.equal(state().c.events.at(-1).target,2)
  go('Cases')
  tap('confirm:new')
  assert.equal(state().dark,true)
  assert.equal(state().vital_edit,0)
  go('Cases')
  tap('palette')
  assert.equal(state().dark,false)
})

test('all collections load offline and reference entries can be recorded and filtered', t => {
  const {go, tap, state, node, visible} = desk(t)
  go('Library')
  for (const section of node('section').opts) {
    tap('section', section)
    assert.doesNotMatch(visible(), /Collection unavailable/)
    if (section==='Codes') {
      const page = tap('query','R06.02')
      const code = page.nodes.find(n=>n.act.startsWith('code:R06.02'))
      assert(code)
      tap(code.act)
      assert.equal(state().c.events.at(-1).kind,'Differential')
    } else {
      assert(node('doc:1'),section)
      tap('doc:1')
      assert(node('reviewDoc'))
      tap('reviewDoc')
      assert.equal(state().c.events.at(-1).kind,'Reference')
      tap('doc:0')
    }
  }
  go('Timeline')
  tap('f:31','Reference')
  assert.match(visible(),/Review only/)
  assert.doesNotMatch(visible(),/ICD-10-CM candidate/)
})

test('field guide returns to the same form, with saved references outside the simulation file', t => {
  const {go, tap, state, node, visible} = desk(t)
  go('Treatment')
  tap('sheet:open:0')
  tap('sheet:full')
  const before = state()
  const topics = JSON.parse(assets.Guide)
  assert.equal(topics.length, 639)
  tap('guide:open')
  assert.equal(state().section, 'Guide')
  const result = tap('query','Adenosine').nodes.find(n=>n.text.startsWith('Adenosine') && n.sub.startsWith('Drug cards') && n.act.startsWith('doc:'))
  assert(result)
  tap(result.act)
  assert.match(visible(), /Adenosine/)
  assert.equal(state().section, 'Drug cards')
  tap('guide:pin')
  tap('doc:0')
  assert.equal(state().query, 'Adenosine')
  tap('query', '')
  const filtered = tap('guide:filter')
  assert.equal(filtered.nodes.filter(n=>n.act.startsWith('doc:')).length,1)
  assert(node(result.act))
  tap('guide:back')
  const restored = state()
  for(const k of ['screen','worksheet','query','item','offset','sheets','c','med']) assert.deepEqual(restored[k],before[k],k)
  assert(node('sheet:section'))
  go('Cases')
  assert.deepEqual(JSON.parse(tap('hand:workspace').content).workspace.favorites, [])
  tap('confirm:new')
  assert.equal(state().favorites.length, 1)
  tap('guide:open')
  tap('section', 'Facilities')
  tap('guide:back')
  assert.equal(state().screen, 'Patient')
})

test('the active and paused CPR cycle remains visible while consulting a reference', t => {
  const {go,tap,tick,state} = desk(t,360)
  go('Resuscitation')
  tap('resus:CPR started')
  tap('guide:open')
  const f = tick(35000)
  assert(f.nodes.some(n=>n.y<64 && /CPR +00:35/.test(n.text)))
  tap('guide:back')
  assert.equal(state().screen,'Resuscitation')
  tap('resus:CPR paused')
  tap('guide:open')
  assert(tick(3000).nodes.some(n=>n.y<64 && /Paused/.test(n.text)))
})

test('the phone dashboard opens time-scaled trends without mixing glucose units',t=>{
  const {go,tap,tick,node,state,visible}=desk(t,360)
  assert(!node('trend:card:1'))
  for (const hr of ['93','89','87','94','92','87']) {
    tick(500)
    go('Vitals')
    tap('v:0',hr)
    tap('saveVitals')
  }
  assert(node('trend:card:1'))
  const chart=tap('trend:card:1').nodes.find(n=>n.k==='series')
  assert.equal(chart.points.length,12)
  assert.equal(chart.points[0],0)
  assert.equal(chart.points.at(-2),1)
  assert.equal(node('trend:show').opts.length,19)
  go('Cases')
  tap('confirm:new')
  for(const [delta,value,units] of [[0,'88','mg/dL'],[500,'6','mmol/L'],[500,'94','mg/dL'],[3000,'87','mg/dL']]) {
    tick(delta)
    go('Vitals')
    tap('expandVitals')
    tap('v:8',value)
    tap('v:9',units)
    tap('saveVitals')
    assert.equal(state().screen,'Overview')
  }
  tap('trend')
  const page=tap('trend:show','Glucose · mg/dL')
  const points = page.nodes.find(n=>n.k==='series').points
  assert.deepEqual([points[0],points[2],points[4]],[0,0.25,1])
  assert(!node('open:2'))
  tap('trend:show','Glucose · mmol/L')
  assert(node('open:2'))
  assert.match(visible(),/Two numeric readings/)
})

test('complete workspace import keeps previous cases, editable drafts and exact corrected times', t=>{
  const a=desk(t), b=desk(t)
  b.go('Patient')
  b.tap('title','Earlier device')
  a.go('Vitals')
  a.tap('v:0','99')
  a.tap('saveVitals')
  a.go('Patient')
  a.tap('title','Older simulation')
  a.go('Cases')
  a.tap('confirm:new')
  a.tap('title','Fresh simulation')
  a.go('Handoff')
  a.tap('care:new:5')
  a.tap('care:value:0','Exercise concern')
  a.tap('care:value:1','Suspected')
  a.tap('care:save')
  a.tap('care:new:6')
  a.tap('care:value:0','Exercise management draft')
  a.go('Timeline')
  a.tap('open:1')
  assert.match(a.tap('retimeUTC',String(start+1)).notice,/past/)
  a.tap('retimeUTC',String(start-2048))
  assert.equal(a.state().c.events.at(-1).t,start-2048)
  a.go('Cases')
  const raw=a.tap('archive:export').content
  assert.equal(JSON.parse(raw).format,'blood-full-workspace')
  b.go('Cases')
  const bad=JSON.parse(raw)
  bad.session.archives[0].events[0].id=17
  const prior=b.state()
  assert.match(b.tap('import',JSON.stringify(bad)).notice,/invalid/i)
  assert.deepEqual(b.state(),prior)
  b.tap('import',raw)
  assert.equal(b.state().c.title,'Fresh simulation')
  assert.equal(b.state().archives.length,2)
  assert.equal(b.state().archives[0].title,'Older simulation')
  assert.equal(b.state().archives[1].title,prior.c.title)
  assert.equal(b.state().care.current.values[0],'Exercise management draft')
  b.go('Cases')
  b.tap('confirm:restore:0')
  assert.equal(b.state().c.title,'Older simulation')
})
