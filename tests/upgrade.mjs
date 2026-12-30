// Optional release check. Pass a station.wasm from the previous release.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

function client(path, state = '') {
  const e = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path))).exports
  e.__wasm_call_ctors?.()
  const cap = 1024 * 1024
  const output = e.blood_alloc(cap, 16)
  return (act = '', value = '') => {
    const input = Buffer.from(JSON.stringify({state, act, value, index:0, now:1800000000000,
      width:390, resource:'', payload:''}))
    const addr = e.blood_alloc(input.length, 16)
    new Uint8Array(e.memory.buffer, addr, input.length).set(input)
    const n = e.station_step(addr, input.length, output, cap)
    e.blood_free(addr, input.length)
    assert(n > 0 && n <= cap, 'Invalid upgrade frame for ' + act)
    const frame = JSON.parse(Buffer.from(e.memory.buffer, output, n))
    state = frame.state
    return frame
  }
}

assert(process.argv[2], 'Usage: node tests/upgrade.mjs path/to/previous/station.wasm')
const previous = client(process.argv[2])
previous()
previous('go:Patient')
previous('title', 'Fictional upgrade · Ω')
previous('go:Vitals')
previous('v:0', '86')
previous('saveVitals')
previous('go:Vitals')
previous('palette')
const last = previous('v:0', '83')
const before = JSON.parse(last.state)
assert.equal(before.vit.hr, '83')
assert.equal(before.c.events.at(-1).vitals.hr, '86')
assert.equal(before.c.title, 'Fictional upgrade · Ω')
const upgraded = client(new URL('../build/station.wasm', import.meta.url), last.state)
const first = JSON.parse(upgraded().state)
assert.equal(first.c.title, before.c.title)
assert.equal(first.dark, before.dark)
assert.equal(first.c.events.length, before.c.events.length)
for (const [i, event] of before.c.events.entries()) {
  for (const key of Object.keys(event)) assert.deepEqual(first.c.events[i][key], key==="vitals"?{mode:"",...event[key]}:event[key])
}
assert.deepEqual(first.vit, {mode:"",...before.vit})
assert.deepEqual(first.c.crew, [])
assert.equal(first.screen, 'Vitals')
assert.equal(JSON.parse(upgraded('saveVitals').state).c.events.at(-1).vitals.hr, '83')
const backup = previous('backup').content
assert(backup.length)
upgraded('go:Cases')
const imported = JSON.parse(upgraded('import', backup).state)
assert.equal(imported.c.events.length, before.c.events.length)
assert.equal(imported.c.events.at(-1).vitals.hr, '86')
assert.equal(imported.archives.length, 1)
console.log('Prior release session, draft, timeline, theme and backup restored.')

const newEngine=new URL('../build/station.wasm',import.meta.url)
const old=client(process.argv[2])
const clean=old()
const migrated=JSON.parse(client(newEngine,clean.state)().state)
assert.equal(migrated.c.title,'')
assert.equal(migrated.c.events.length,0)
assert.equal(migrated.archives.length,0)
const held=old('v:0','87')
const withDraft=JSON.parse(client(newEngine,held.state)().state)
assert.equal(withDraft.vit.hr,'87')
assert.deepEqual(withDraft.c.events.length,JSON.parse(held.state).c.events.length)
const archive=client(process.argv[2])
archive()
archive('confirm:new')
const live=archive('title','Saved on this device')
const next=JSON.parse(client(newEngine,live.state)().state)
assert.equal(next.c.title,'Saved on this device')
assert.equal(next.archives.length,0)
console.log('Untouched samples retired. User drafts and active cases retained.')
