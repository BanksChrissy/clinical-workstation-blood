// Run after building the Blood station module and the v59 catalog.
// This isolated WASM host never opens the desktop autosave or a database.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {policyDocumentationGaps, CONTROLLED_RECONCILIATION, POLICY_VARIANCE} from '../reference/v59/policy-variance.mjs'

const load = name => readFileSync(new URL('../build/' + name, import.meta.url))
const assets = JSON.parse(load('assets.json'))
const module = new WebAssembly.Module(load('station.wasm'))
const e = new WebAssembly.Instance(module).exports
e.__wasm_call_ctors?.()
const capacity = 2 * 1024 * 1024
const output = e.blood_alloc(capacity, 16)
assert(output)

let cycles = 0
function openCase(resource) {
  let state = ''
  function send(act, value = '', index = 0) {
    const body = Buffer.from(JSON.stringify({
      state, act, value, index, now: 1800000000000, width: 390,
      payload: assets[resource], resource,
    }))
    const input = e.blood_alloc(body.length, 16)
    assert(input)
    try {
      new Uint8Array(e.memory.buffer, input, body.length).set(body)
      const n = e.station_step(input, body.length, output, capacity)
      assert(n && n <= capacity, resource + ' / ' + act)
      const frame = JSON.parse(Buffer.from(e.memory.buffer, output, n))
      state = frame.state
      ++cycles
      return frame
    } finally {
      e.blood_free(input, body.length)
    }
  }
  send('confirm:new')
  send('go:' + resource)
  return send
}

function sample(field) {
  return field.opts.find(x => x && x !== 'Not recorded') ||
    ({number: '1', 'datetime-local': '2024-06-12 09:00'})[field.kind] || 'Practice'
}
const fieldsOnPage = page => page.nodes.filter(n => n.act.startsWith('sheet:field:'))

try {
  for (const [screen, expected] of [['Treatment', 22], ['Operations', 15]]) {
    const forms = JSON.parse(assets[screen])
    assert.equal(forms.length, expected)
    let controls = 0
    for (const [i, form] of forms.entries()) {
      const send = openCase(screen)
      const quick = send('sheet:open:' + i)
      const primary = form.rows.find(row => row.primary)
      const focusedFields = form.fields.concat(primary?.fields || []).filter(f => f.quick)
      assert.equal(fieldsOnPage(quick).length, focusedFields.length, form.title)
      assert(focusedFields.length, 'No quick fields for ' + form.title)
      const page = send('sheet:full')
      assert(page.nodes.some(n => n.act === 'sheet:field:0'), form.title)
      const sections = [...new Set(form.fields.map(f => f.section))]
      for (const [j, name] of sections.entries()) {
        const visible = fieldsOnPage(send('sheet:section', name, j))
        const expectedFields = form.fields.filter(f => f.section === name)
        assert.equal(visible.length, expectedFields.length, form.title + ' / ' + name)
        controls += visible.length
      }
      send('sheet:section', sections[0], 0)
      const first = sample(form.fields[0])
      send('sheet:field:0', first)
      let offset = form.fields.length + (primary?.fields.length || 0)
      for (const [j, row] of form.rows.entries()) {
        const added = send('sheet:add:' + j)
        assert.equal(fieldsOnPage(added).length, row.fields.length, row.label)
        controls += row.fields.length
        send('sheet:field:' + offset, sample(row.fields[0]))
        offset += row.fields.length
      }
      const review = send('sheet:review')
      assert.equal(JSON.parse(review.state).c.events.length, 0, form.title)
      const result = send('sheet:record')
      const rows = JSON.parse(result.state).c.events
      assert.equal(rows.length, 1, form.title + ' / ' + result.notice)
      assert.equal(rows[0].kind, screen + ' worksheet')
      assert(rows[0].label.includes(form.title))
      assert(rows[0].detail.includes(first))
      assert.equal(rows[0].pending, true)
      const record = JSON.parse(rows[0].structured)
      assert.equal(record.draft.values[0], first)
      assert.equal(record.draft.extra.length, form.rows.length + (primary ? 1 : 0))
      assert.equal(record.keys.length, record.draft.values.length)
      send('go:Timeline')
      assert(send('open:1').nodes.some(n => n.act === 'sheet:reopen'), form.title)
      const reopened = send('sheet:reopen')
      assert.equal(JSON.parse(reopened.state).screen, screen)
      const full = send('sheet:full')
      assert.equal(full.nodes.find(n => n.act === 'sheet:field:0')?.text, first)
      send('sheet:review')
      const amended = send('sheet:complete')
      const events = JSON.parse(amended.state).c.events
      assert.equal(events.length, 2, amended.notice)
      assert.equal(events[1].target, 1)
      assert.equal(events[1].pending, form.category === 'Policy review', form.title)
      assert.equal(JSON.parse(events[1].structured).completed, true)
      assert.deepEqual(events[0], rows[0])
      send('go:Timeline')
      const undo = send('confirm:undo')
      assert.deepEqual(JSON.parse(undo.state).c.events.at(-1).structured, rows[0].structured)
      for (const pattern of form.rows) assert(rows[0].detail.includes(pattern.label))
    }
    console.log(screen, forms.length, 'worksheets,', controls, 'controls')
  }
  // Compare follow-up state against the frozen v59 workflow. These are
  // fictional documentation examples, never recommendations or submissions.
  const cases = [
    [POLICY_VARIANCE, {
      Situation: 'Other', 'Medical control status': 'Not contacted', 'Action status': 'Not performed',
      'Brief factual account / rationale': 'Simulation', 'Policy / protocol and section': 'Exercise A',
    }, {'Current policy verification':'Verification pending'}],
    [CONTROLLED_RECONCILIATION, {
      'Medication / product': 'Simulation', 'Waste status': 'No remainder to waste',
      'Available vial volume (mL)': '0.3', 'Administered volume (mL)': '0.1',
      'Remaining / waste volume (mL)': '0', 'Other accounted volume (mL)': '0.2',
      'Other volume / reconciliation explanation': 'Practice only', 'Administering provider': 'SIM',
      'ePCR administration documentation': 'Completed in official system', 'ePCR reference': 'Demo',
      'Approved controlled-substance tracking entry': 'Completed in official system',
      'Tracking transaction reference': 'Demo'
    }, {'Other accounted volume (mL)': '0.199999999999999999'}],
  ]
  for (const [title, values, patch] of cases) {
    const form = JSON.parse(assets.Operations).find(f => f.title === title)
    const send = openCase('Operations')
    send('go:Medication')
    const jumped = send('sheet:jump:' + title)
    assert.equal(JSON.parse(jumped.state).screen, 'Operations')
    const fill = inputs => {
      send('sheet:full')
      const sections = [...new Set(form.fields.map(f => f.section))]
      for (const [name,value] of Object.entries(inputs)) {
        const i = form.fields.findIndex(f => f.label === name)
        assert(i >= 0, name)
        const section = form.fields[i].section
        send('sheet:section', section, sections.indexOf(section))
        assert.equal(send('sheet:field:' + i, value).notice, '', name)
      }
      send('sheet:review')
      const result = send('sheet:complete')
      return JSON.parse(result.state).c.events.at(-1)
    }
    const base = fill(values)
    assert.equal(base.pending, policyDocumentationGaps(title, values).length > 0, base.detail)
    assert.equal(base.pending, false)
    const saved = send('backup').content
    send('confirm:new')
    send('import', saved)
    send('go:Timeline')
    send('open:1')
    send('sheet:reopen')
    const changed = fill(patch)
    assert.equal(changed.target, 1)
    assert.equal(changed.pending, policyDocumentationGaps(title, {...values,...patch}).length > 0)
    assert(changed.pending)
    if (title === CONTROLLED_RECONCILIATION) assert(changed.detail.includes('0.000000000000000001 mL'))
    assert(send('sheet:resume:1').nodes.some(n => n.act === 'sheet:full'))
  }
  const send = openCase('Treatment')
  send('go:Timeline')
  send('f:2', 'Fictional linked note')
  send('log')
  send('go:Treatment')
  const note = JSON.parse(assets.Treatment).findIndex(f => f.title === 'Note')
  const quick = send('sheet:open:' + note)
  const now = quick.nodes.find(n => n.act.startsWith('sheet:now:'))
  assert(now)
  send(now.act)
  const review = send('sheet:review')
  const links = review.nodes.find(n => n.act === 'sheet:link')
  send('sheet:link', links.opts[1], 1)
  const linked = JSON.parse(send('sheet:record').state).c.events.at(-1)
  assert.deepEqual(JSON.parse(linked.structured).draft.links, [1])
  assert(linked.detail.includes('Fictional linked note'))
  assert(linked.detail.includes(new Date(1800000000000).toISOString().slice(0,19).replace('T',' ')))
  console.log(cycles, 'WASM requests passed')
} finally {
  e.blood_free(output, capacity)
}
