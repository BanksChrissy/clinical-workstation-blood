// Run after building the Blood station module and the v59 catalog.
// This isolated WASM host never opens the desktop autosave or a database.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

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
      const page = send('sheet:open:' + i)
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
      let offset = form.fields.length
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
      for (const pattern of form.rows) assert(rows[0].detail.includes(pattern.label))
    }
    console.log(screen, forms.length, 'worksheets,', controls, 'controls')
  }
  console.log(cycles, 'WASM requests passed')
} finally {
  e.blood_free(output, capacity)
}
