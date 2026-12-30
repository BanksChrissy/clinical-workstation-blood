// After building station.wasm and assets.json, run with node --test tests/guide.mjs.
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

import {groups, convert, drip, strokeFilter, distance} from '../reference/v59/county-tools.mjs'
import {countyDoseLevel, countyFormularyPage} from '../reference/v59/county-dose.mjs'
import {medicationCatalog} from '../reference/v59/med-catalog.mjs'
const docs = name => JSON.parse(assets[name])
const readJSON = name => JSON.parse(readFileSync(new URL('../reference/v59/' + name, import.meta.url)))
const protocols = readJSON('protocols.json').items
const facilities = readJSON('facilities.json').facilities

test('protocol scopes, source pages, drug levels and all county links match the copied index', () => {
  const pages=docs('Protocols'), cards=docs('Drug cards')
  assert.equal(pages.length,protocols.length)
  assert.equal(cards.length,medicationCatalog.length)
  for (const [i,page] of pages.entries()) {
    const original=protocols[i]
    assert.equal(page.page,original.page)
    assert(page.body.includes(original.summary))
    if(original.scope) assert(page.body.includes(original.scope))
    assert.equal(page.links[0].url,original.url)
    for (const p of original.related) assert(page.links.some(link => link.to==='Protocols' &&
        pages[link.id-1].page<=p && protocols[link.id-1].end>=p))
  }
  for(const [i,d] of cards.entries()){
    const m=medicationCatalog[i]
    assert.equal(d.title,m.name)
    for(const [j,group] of ['Adult','Pediatric'].entries()){
      assert.deepEqual(d.labels[j].split('\n'),m[group].map(r=>(countyDoseLevel(m.name,group,r)||'Check scope')+'   /   '+r.label))
    }
    const page=countyFormularyPage(m.name)
    if(page) assert(d.links.some(l=>l.to==='Protocols'&&pages[l.id-1].page===page))
  }
  for(const collection of ['Protocols','Drug cards','Facilities','Agency']) {
    for (const doc of docs(collection)) for (const l of doc.links) {
      if(l.url) assert.equal(new URL(l.url).protocol,'https:')
      else assert.equal(docs(l.to)[l.id-1].title,l.label)
    }
  }
  assert(docs('Agency')[0].links.some(x=>x.url.endsWith('#page=66')))
})

test('reader cross-links preserve search, provider choice, form and audit state', t=>{
  const {tap,state,node,visible}=desk(t,360)
  const chart=state().c
  tap('guide:open')
  tap('section','Protocols')
  tap('guide:category','Formulary')
  const list=tap('query','160')
  const doc=list.nodes.find(n=>n.act.startsWith('doc:') && n.text.toLowerCase().includes('adenosine'))
  assert(doc)
  const detail=tap(doc.act)
  assert.equal(node('guide:pdf').sub,'160')
  const link=detail.nodes.find(n=>n.act.startsWith('guide:link:')&&n.text.startsWith('Adenosine'))
  tap(link.act)
  tap('guide:provider','EMT')
  assert.match(visible(),/Outside the selected level/)
  tap('guide:provider','Paramedic')
  assert.doesNotMatch(visible(),/Outside the selected level|format changed/)
  tap('doc:0')
  assert.equal(state().directory.provider,'Paramedic')
  assert.equal(state().section,'Protocols')
  tap('doc:0')
  assert.equal(node('query').text,'160')
  assert.equal(node('guide:category').text,'Formulary')
  assert.deepEqual(state().c,chart)
})

test('specialties and site type filter both map and full list including missing locations',t=>{
  const {tap,visible}=desk(t,1200)
  tap('guide:open')
  tap('dir:open')
  tap('dir:area','All locations')
  for(const [option,kind] of [['Hospitals','hospital'],['Alternates','alternate']]){
    tap('dir:type',option)
    for(const tag of [...new Set(facilities.flatMap(x=>x.tags))]){
      const rows=tap('dir:tag',tag).nodes.filter(n=>n.act.startsWith('doc:'))
      const expected=facilities.filter(f=>f.tags.includes(tag)&&f.type===kind)
      assert.deepEqual(rows.map(n=>n.text),expected.map(f=>f.name))
      assert(visible().includes(expected.filter(f=>f.lat&&f.lng).length+' on map'))
    }
  }
})

test('scratch conversions and tubing factors agree with v59 and leave the record unchanged', t=>{
  const {tap,visible,state}=desk(t)
  const chart=state().c
  tap('guide:open')
  tap('guide:tool','Unit conversion')
  for(const group of groups) for(const unit of group){
    tap('guide:unit',unit)
    tap('guide:amount','27.5')
    for(const target of group) if(target!==unit){
      const label=visible().match(new RegExp('(-?[0-9.]+) '+target+'(?: |$)'))
      assert(label,visible())
      assert(Math.abs(Number(label[1])-convert('27.5',unit,target))<1e-6)
    }
  }
  tap('guide:unit','°C')
  tap('guide:amount','-40')
  assert.match(visible(),/-40 °F/)
  tap('guide:unit','lb')
  assert.match(visible(),/negative values/)
  tap('guide:tool','Gravity drip')
  tap('guide:volume','250')
  tap('guide:minutes','120')
  for(const factor of ['10','15','20','60']){
    tap('guide:factor',factor)
    const result=drip('250','120',factor)
    const [,rate,flow]=visible().match(/([0-9.]+) mL\/hr ([0-9.]+) gtt\/min/)
    assert.equal(Number(rate),result.rate)
    assert(Math.abs(Number(flow)-result.drops)<1e-6)
  }
  tap('guide:minutes','0')
  assert.doesNotMatch(visible(),/ mL\/hr/)
  assert.deepEqual(state().c,chart)
})

test('stroke filter requires an explicit adult record and fresh glucose confirmation',t=>{
  const {tap,node,state}=desk(t)
  tap('guide:open')
  tap('guide:tool','Stroke destinations')
  assert(!node('guide:glucose'))
  tap('guide:race')
  for(let i=0;i<7;i++){
    const n=node('score:'+i)
    if(n)tap(n.act,n.opts[i===0?1:2])
  }
  tap('recordScore')
  const chart=state().c
  tap('guide:open')
  tap('guide:tool','Stroke destinations')
  for(const value of ['59','60','400','401','1e2']){
    const controls=tap('guide:glucose',value).nodes.filter(n=>n.act.startsWith('guide:sites:'))
    const tag=strokeFilter(5,value,'Adult')
    assert.deepEqual(controls.map(n=>n.act),tag?['guide:sites:'+tag]:[])
  }
  tap('guide:glucose','95')
  tap('guide:sites:LVO')
  assert.equal(node('dir:tag').text,'LVO')
  assert.equal(state().guide.glucose,'')
  assert.deepEqual(state().c,chart)
})

test('coordinates are optional and local, sorting covers both pages of sites and matches v59', t=>{
  const {tap,step,node,state}=desk(t,390)
  const chart=state().c
  tap('guide:open')
  tap('dir:open')
  tap('dir:area','List only')
  assert.equal(node('doc:1').text,facilities[0].name)
  assert(node('dir:locate'))
  const nearest={lat:36.139,lng:-115.12}
  const ordered=facilities.map(f=>({f,miles:distance(nearest,f)})).sort((a,b)=>(a.miles??Infinity)-(b.miles??Infinity))
  const rows=frame=>frame.nodes.filter(n=>n.act.startsWith('doc:'))
  const first=step('dir:coordinates',nearest.lat+','+nearest.lng)
  const all=rows(first).concat(rows(tap('next')))
  assert.deepEqual(all.map(n=>n.text),ordered.map(o=>o.f.name))
  for(const [i,row] of all.entries()){
    const {f,miles}=ordered[i]
    assert.equal(row.act,'doc:'+(facilities.indexOf(f)+1))
    assert(row.sub.startsWith(miles==null?'No coordinates':'≈ '+miles.toFixed(1)+' mi'),row.sub)
  }
  tap('prev')
  tap(all[0].act)
  assert.equal(node('guide:note').sub,ordered[0].f.id)
  tap('doc:0')
  tap('dir:clear')
  assert.equal(state().guide.latitude,'')
  tap('dir:manual')
  tap('dir:lat',String(nearest.lat))
  assert.equal(rows(tap('dir:lng','181'))[0].text,facilities[0].name)
  assert.equal(rows(tap('dir:lng',String(nearest.lng)))[0].text,ordered[0].f.name)
  tap('guide:back')
  assert.equal(state().guide.longitude,'')
  assert.deepEqual(state().c,chart)
})

test('all 106 adult and pediatric reference views preserve labels across role filtering', t=>{
  const {tap,go,visible}=desk(t,360)
  for (const group of ['Adult','Pediatric']) {
    go('Patient')
    tap('group',group)
    tap('guide:open')
    tap('section','Drug cards')
    for(let i=1;i<=medicationCatalog.length;i++) {
      if(i===26||i===51)tap('next')
      tap('doc:'+i)
      const med=medicationCatalog[i-1]
      for(const role of ['EMT','AEMT','Paramedic']) {
        tap('guide:provider',role)
        const card=visible()
        assert.doesNotMatch(card,/format changed/)
        const restricted=[]
        for (const row of med[group]) {
          const level=countyDoseLevel(med.name,group,row)
          if ((role==='EMT'&&level==='AEMT')||(role!=='Paramedic'&&level==='Paramedic')) restricted.push(row)
          assert(card.includes(row.label.replace(/\s+/g,' ')),row.label)
        }
        assert.equal([...card.matchAll(/Outside the selected level/g)].length,restricted.length,med.name+' '+role)
      }
      tap('doc:0')
    }
    tap('guide:back')
  }
})
