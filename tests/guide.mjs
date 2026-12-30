// After building station.wasm and assets.json, run with node --test tests/guide.mjs.
// Exercise the actual Blood UI through its frame protocol. All data stays in memory.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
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
import {countyDoseLevel, countyFormularyPage, countyRegimens, countyDoseResult} from '../reference/v59/county-dose.mjs'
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
  tap('switch','Patient');tap('group','Adult')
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
  tap('switch','Patient');tap('group','Adult')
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

function openCounty(ui, mode, kg, provider, name) {
  const {go,tap,node}=ui
  go("Medication")
  tap('group',mode)
  tap('weight',String(kg))
  tap('f:15','Measured')
  tap('guide:open')
  tap('section','Drug cards')
  tap('guide:provider',provider)
  if (name) {
    tap('query',name)
    const act='doc:'+(medicationCatalog.findIndex(m=>m.name===name)+1)
    assert.equal(node(act).text,name)
    tap(act)
  }
}

test('every eligible county regimen matches the v59 volume result and requires explicit review',t=>{
  const ui=desk(t,375)
  const {tap,node,visible,state,step}=ui
  let count=0
  for (const [mode,kg] of [['Adult',70],['Pediatric',15]]) {
    openCounty(ui,mode,kg,'Paramedic')
    step('age','')
    const chart=state().c
    for (const [i,{name}] of medicationCatalog.entries()) {
      if(i===25||i===50)tap('next')
      tap('doc:'+(i+1))
      const ctx={name,provider:'Paramedic',patient:{mode,weightKg:kg,weightBasis:'Measured'}}
      const ref=countyRegimens(ctx)
      for(const [j,r] of ref.entries()) {
        const select='guide:regimen:'+j
        assert.equal(!!node(select),!r.unavailable,name+' '+r.label)
        if (r.unavailable)continue
        tap(select)
        assert(!node('guide:toMed'))
        const input={index:r.index,route:r.routes[0],amountUnit:r.unit,amount:r.concentration||1,
          volume:1,dose:r.values[0],age:true,order:true}
        if(name==='Lidocaine, IO analgesia')input.amount=10
        const expected=countyDoseResult(ctx,input)
        assert(expected.ok,name)
        tap('guide:route',input.route)
        if(node('guide:dose'))tap('guide:dose',String(input.dose))
        if(node('guide:stock')){
          tap('guide:stock',String(input.amount))
          tap('guide:ml',String(input.volume))
        }
        for(const check of ['guide:orderOK','guide:ageOK']){
          if(!node(check))continue
          assert(!node('guide:toMed'))
          tap(check)
        }
        const result=visible()
        assert(node('guide:toMed'),result)
        if(expected.nonLiquid)assert.match(result,/No liquid conversion/)
        else assert(result.includes(String(expected.result.volumeMl)+' mL'),name+' '+JSON.stringify(expected.result)+' '+result)
        assert.deepEqual(state().c,chart)
        tap('guide:change')
        count++
      }
      tap('doc:0')
    }
    tap('guide:back')
  }
  assert(count>100)
})

test('county review guards provider, routes, strength, age, changed context and decimal precision', t=>{
  const ui=desk(t,360)
  const {tap,node,visible,step,state}=ui
  openCounty(ui,'Pediatric',15,'AEMT','Epinephrine 0.1 mg/mL')
  assert(!node('guide:regimen:0'))
  tap('guide:provider','Paramedic')
  tap('guide:regimen:0')
  tap('guide:route','IV')
  tap('guide:stock','1')
  tap('guide:ml','1')
  assert.match(visible(),/Strength mismatch/)
  tap('guide:ml','10')
  assert.match(visible(),/1.5 mL/)
  assert(node('guide:toMed'))
  tap('guide:stockUnit','micrograms')
  assert.equal(node('guide:ml').text,'')
  assert.equal(node('guide:stock').text,'')
  assert(!node('guide:toMed'))
  tap('guide:ml','1')
  for (const value of ['0','.','1e2','100.','-10','100 mg','100.00000000000001']){
    tap('guide:stock',value)
    assert(!node('guide:toMed'))
  }
  tap('guide:stock','100')
  assert(node('guide:toMed'))
  tap('guide:route','IO')
  assert(!node('guide:toMed'))
  tap('guide:stock','0.1')
  tap('guide:ml','1')
  assert(node('guide:toMed'))
  step('f:15','Estimated')
  step('guide:toMed')
  assert.equal(state().screen,'Library')
  assert(!node('guide:toMed'))
  tap('guide:back')
  openCounty(ui,'Pediatric',12,'AEMT','Dextrose 10% (D10W)')
  tap('guide:regimen:0')
  tap('guide:route','IO')
  assert(!node('guide:toMed'))
  tap('guide:ioOK')
  assert(node('guide:toMed'))
  assert.match(visible(),/60 mL/)
  tap('guide:back')
  openCounty(ui,'Pediatric',20,'Paramedic','Glucagon')
  for(let i=0;i<3;i++)assert(!node('guide:regimen:'+i))
  assert(node('guide:regimen:3'))
  tap('guide:back')
  openCounty(ui,'Pediatric',28,'Paramedic','Droperidol (Inapsine)')
  step('age','14')
  tap('guide:regimen:0')
  tap('guide:route','IV')
  tap('guide:stock','1')
  tap('guide:ml','1')
  tap('guide:ageOK')
  assert.match(visible(),/recorded age conflicts/)
  assert(!node('guide:toMed'))
})

test('county route and indication transfer only to an unsaved draft, never an order or administration',t=>{
  const ui=desk(t)
  const {tap,state,node,visible}=ui
  openCounty(ui,'Adult',110,'Paramedic','Ketamine (Ketalar)')
  const chart=state().c
  tap('guide:regimen:3')
  tap('guide:route','IM')
  tap('guide:stock','50')
  tap('guide:ml','1')
  for(const dose of ['329','401','1e2','']){tap('guide:dose',dose);assert(!node('guide:toMed'))}
  tap('guide:dose','350')
  assert.match(visible(),/7 mL/)
  assert.match(visible(),/Exceeds label volume/)
  tap('guide:toMed')
  assert.equal(state().screen,'Medication')
  const v=state().fields
  assert.equal(v[32],'Ketamine (Ketalar)')
  assert.equal(v[35],'IM')
  assert.equal(v[37],'Behavioral emergency')
  for(const i of [34,36,40,42,43])assert.equal(v[i],'')
  assert(!state().med.extra.volume)
  assert.deepEqual(state().c,chart)
  tap('drug:status','Administered')
  tap('drug:delivery','Bolus')
  assert.equal(node('f:35').text,'IM')
  tap('f:35','IV')
  assert(!node('drug:review'))
  tap('drug:detach')
  assert.equal(state().med.source,'')
  const draft=state().fields
  tap('guide:drug:25')
  tap('guide:regimen:3')
  tap('guide:route','IM')
  tap('guide:stock','50')
  tap('guide:ml','1')
  tap('guide:dose','350')
  assert.match(tap('guide:toMed').notice,/Finish or discard/)
  tap('guide:back')
  assert.deepEqual(state().fields,draft)
  assert.deepEqual(state().c,chart)
})

test('quick links, exact manual pages and map controls keep the patient chart unchanged',t=>{
  const {tap,node,visible,state,step}=desk(t,360)
  const chart=state().c
  tap('guide:open')
  tap('guide:browse:Protocols')
  assert.deepEqual(tap('query','3').nodes.filter(n=>n.act.startsWith('doc:')&&n.act!=='doc:0').map(n=>n.act),['doc:1'])
  tap('doc:1')
  assert.equal(node('guide:pdf').sub,'1')
  tap('doc:0')
  assert.equal(node('query').text,'3')
  tap('doc:0')
  tap('guide:quick:Gravity drip')
  assert(node('guide:volume'))
  tap('guide:close')
  tap('dir:open')
  step('dir:coordinates','36.15,-115.18')
  assert.match(visible(),/Position/)
  const pin=tap('dir:map:+').nodes.find(n=>n.act.startsWith('dir:pin:'))
  assert.equal(state().directory.zoom,2)
  tap(pin.act)
  tap('dir:map:focus')
  assert.equal(state().directory.zoom,4)
  tap('dir:map:fit')
  tap('dir:map:W')
  assert(state().directory.east<0)
  const first=tap('dir:map:fit').nodes.find(n=>n.act.startsWith('doc:')&&n.act!=='doc:0')
  assert.equal(state().directory.zoom,1)
  assert.equal(state().directory.east,0)
  assert(visible().includes(facilities.filter(s=>s.lat&&s.lng).length+' on map'))
  tap(first.act)
  for(const name of ['apple','google','call'])assert.equal(node('guide:'+name).sub,facilities[Number(first.act.slice(4))-1].id)
  step('dir:clear')
  assert(!state().guide.latitude&&!state().guide.longitude)
  assert.deepEqual(state().c,chart)
})

test('a dose reference expands in place and survives its county guide detour',t=>{
  const {tap,node,go,state,visible}=desk(t,375)
  go('Medication')
  tap('group','Adult')
  tap('weight','70')
  tap('f:15','Measured')
  tap('query','Fentanyl')
  const chart=state().c
  tap('drug:ref:18')
  assert.match(visible(),/70 micrograms/)
  tap('guide:drug:18')
  assert.match(visible(),/Fentanyl/)
  tap('guide:back')
  assert.equal(node('query').text,'Fentanyl')
  assert.match(visible(),/70 micrograms/)
  tap('drug:ref:18')
  assert.doesNotMatch(visible(),/70 micrograms/)
  assert.deepEqual(state().c,chart)
})

import {createEncounterBackup} from '../reference/v59/encounter-workflow.mjs'
import {agencyTopicsForEncounter} from '../reference/v59/agency-context.mjs'

test('case-specific agency references follow structured v59 worksheet and disposition selections only',t=>{
  for (const [type,data] of [
    ['Operations worksheet',{Worksheet:'Inter-facility transfer','Transfer status':'Cancelled'}],
    ['Operations worksheet',{Worksheet:'Policy variance / medical control',Situation:'Documentation / equipment issue'}],
    ['Operations worksheet',{Worksheet:'Public intoxication / mental health crisis','Disposition status':'Transported'}],
    ['Treatment worksheet',{Worksheet:'First response evaluate / release',Disposition:'Refusal documented'}],
    ['Treatment worksheet',{Worksheet:'First response evaluate / release',Disposition:'Care transferred'}],
    ['Medication',{Drug:'Other','Other drug / fluid':'Versed',Status:'Prepared'}],
    ['Medication',{Drug:'Other','Other drug / fluid':'Dilaudid',Status:'Withheld'}],
    ['Airway & breathing',{Intervention:'Endotracheal tube'}],
    ['Handoff / closure',{Outcome:'Stabilized / transferred'}],
    ['Note',{Notes:'Versed Endotracheal tube Refusal documented'}],
  ]){
    const {tap,step}=desk(t)
    const events=[{id:'entry',t:100,type,data}]
    const source=JSON.stringify(createEncounterBackup({run:{Mode:'Adult'},team:[],events},{now:start}))
    step('import',source)
    step('guide:agency')
    const found=tap('guide:relevant').nodes.filter(n=>n.act.startsWith('doc:')).map(n=>docs('Agency')[Number(n.act.slice(4))-1].code)
    assert.deepEqual(found.sort(),agencyTopicsForEncounter(events).sort(),JSON.stringify(data))
  }
})

import {createICD10Index, searchICD10} from '../reference/v59/icd10-search.mjs'
test('ICD-10-CM supports reversed terms, short descriptions and optional provenance flags',t=>{
  const {tap,state}=desk(t)
  const rows=Array.from({length:19},(_,i)=>readJSON('data/icd10/codes-'+String(i+1).padStart(2,'0')+'.json')).flat()
  const index=createICD10Index(rows)
  const chart=state().c
  tap('guide:open')
  tap('section','Codes')
  for (const query of ['breath shortness','R06.02','spcf enterocolitis','A7741']){
    const hits=tap('query',query).nodes.filter(n=>n.act.startsWith('code:'))
    const expected=searchICD10(index,query,{limit:25}).matches.map(x=>x.displayCode)
    assert.deepEqual(hits.map(n=>n.act.split('\t')[0].slice(5)),expected,query)
    if(query==='A7741')assert(hits[0].act.endsWith('\tY'))
  }
  assert.deepEqual(state().c,chart)
})

test('all 362 source pages are in the offline reader with stable chapter numbers',t=>{
  const dir=new URL('../reference/v59/reference-pack/',import.meta.url)
  const parts=readdirSync(dir).filter(x=>x.startsWith('part-')).sort().map(x=>JSON.parse(readFileSync(new URL(x,dir))))
  const docs=JSON.parse(assets.Chapters), pages=[]
  const chapters=parts.flatMap(x=>x.chapters)
  assert.equal(chapters.length,219)
  for (const [i,c] of chapters.entries()){
    assert.equal(docs[i].title,c.title)
    for(const p of c.pages){assert(docs[i].body.includes(p.text));pages.push(p.page)}
  }
  for(const k of ['assessment','supplements'])for(const p of parts.flatMap(x=>x[k])){
    assert(docs.slice(219).some(d=>d.body===p.text && d.sub.endsWith('page '+p.page)))
    pages.push(p.page)
  }
  assert.deepEqual(pages.sort((a,b)=>a-b),Array.from({length:362},(_,i)=>i+1))
  const {go,tap,node,visible,state}=desk(t,375)
  go('Library')
  tap('section','Chapters')
  for(const id of [220,336]){
    const term=docs[id-1].sub
    tap('query',term)
    assert(node('doc:'+id))
    tap('doc:'+id)
    assert(visible().includes(docs[id-1].title))
    tap('doc:0')
  }
  assert.equal(state().c.events.length,0)
})
