'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createHash } = require('node:crypto')
const read = (name, encoding) => fs.readFileSync(path.join(__dirname, '..', name), encoding)
const assets = read('pages.sha256', 'utf8').trim().split('\n').map(row => row.trim().split(/ +/))

test('assets match the release and dotted launcher sources and the host parses', () => {
  const icons=new Map()
  require('../src/launcher.cjs')(icons)
  assert.equal(icons.size,5)
  for (const [digest, name] of assets) {
    const bytes = read('dist/' + name)
    if(icons.has(name))assert.deepEqual(bytes,icons.get(name),name)
    else if (name !== 'index.html' && name !== 'sw.js') {
      assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, name)
    }
  }
  const html = read('dist/index.html', 'utf8')
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  assert.ok(scripts.length >= 2)
  for (const [, source] of scripts) new vm.Script(source)
  assert.equal(html.split("start('H4sI").length, 2)
  assert.match(html, /navigator\.serviceWorker\.register\('\.\/sw\.js'/)
})

function shell({fail = false} = {}) {
  const handlers = {}
  const scope = 'https://example.test/workbench/'
  const info = { installed: [], deleted: [], skipped: false, claimed: false }
  const before = ['blood-field-shell:%2Fworkbench%2F:old', 'blood-field-shell:%2Fworkbench%2Fother%2F:old', 'other-app']
  const cache = {
    async addAll(items) {
      if (fail) throw Error('Offline')
      info.installed = Array.from(items, item => item.url)
    },
    async match(key) { return info.installed.includes(key) ? key : undefined }
  }
  vm.runInNewContext(read('dist/sw.js', 'utf8'), {
    self: {
      registration: {scope},
      addEventListener: (name, fn) => { handlers[name] = fn },
      skipWaiting: async () => { info.skipped = true },
      clients: {claim: async () => { info.claimed = true }}
    },
    caches: {
      open: async name => { info.current = name; return cache },
      keys: async () => [...before, info.current],
      delete: async name => { info.deleted.push(name) }
    },
    URL, Request, Response,
    fetch: async () => { throw Error('Offline') }
  })
  const dispatch = (name, request) => {
    let result
    const register = promise => { result = promise }
    handlers[name]({request, waitUntil:register, respondWith:register})
    return result
  }
  return {info, scope, before, dispatch}
}

test('a failed installation leaves the previous shell intact', async () => {
  const {info, dispatch} = shell({fail:true})
  await assert.rejects(dispatch('install'), /Offline/)
  assert.equal(info.skipped, false)
  assert.equal(info.claimed, false)
  assert.deepEqual(info.deleted, [])
})

test('offline fallback serves this shell only and preserves sibling caches', async () => {
  const {info, scope, before, dispatch} = shell()
  await dispatch('install')
  const expected = assets.map(([,name]) => name).filter(name => name !== 'sw.js').map(name => scope + name)
  assert.deepEqual(info.installed.slice().sort(), expected.sort())
  assert.equal(info.skipped, true)
  await dispatch('activate')
  assert.equal(info.claimed, true)
  assert.deepEqual(info.deleted, [before[0]])
  const request = (url, mode = 'navigate', method = 'GET') => dispatch('fetch', {url, mode, method})
  assert.equal(await request(scope), scope + 'index.html')
  assert.equal(await request(scope + 'index.html?reload=1'), scope + 'index.html')
  assert.equal(await request(scope + 'pdf-lib.js', 'cors'), scope + 'pdf-lib.js')
  assert.equal(request(scope + 'case.json'), undefined)
  assert.equal(request(scope, 'cors'), undefined)
  assert.equal(request(scope, 'navigate', 'POST'), undefined)
  assert.equal(request('https://another.test/workbench/'), undefined)
})

test('navigation uses every available row and stays bottom anchored as the viewport changes', () => {
  const source = read('src/field.js','utf8')
  const rails = vm.runInNewContext(source.slice(source.indexOf('const rails='),source.indexOf('fieldGlyphs.Survey='))+'\nrails')
  const railScroll = {clientHeight:0, scrollTop:0}
  let step
  const railList = {clientWidth:0, style:{setProperty:(key,value)=>{step=parseFloat(value)}}}
  const layout = vm.runInNewContext(source.slice(source.indexOf('function positionRail('),source.indexOf('function viewportSizing('))+'\npositionRail',
    {rail:{hidden:false},railScroll,railList,rails,railBottom:0})
  for(const [width,height,columns] of [[232,765,1],[378,307,2],[212,533,1],[378,661,2],[232,920,1]]){
    railList.clientWidth=width
    railScroll.clientHeight=height
    const count=Math.ceil(rails.length/columns)
    Object.defineProperty(railScroll,'scrollHeight',{configurable:true,get:()=>Math.max(height,count*step)})
    layout()
    assert.ok(step>=44)
    assert.equal(Math.min(count,Math.floor((height+1e-6)/step)),Math.min(count,Math.floor(height/44)))
    assert.equal(railScroll.scrollTop+height,railScroll.scrollHeight)
  }
})

test('Home groups expose all 104 tools and use the same Arrest icon and destination', () => {
  const host = read('dist/index.html','utf8')
  const src = read('src/field.js','utf8')
  const ui = vm.runInNewContext([
    host.slice(host.indexOf('const paths = {'),host.indexOf('const glyphs=paths')),
    src.slice(src.indexOf('const fieldGlyphs='),src.indexOf('const backStep=')),
    src.slice(src.indexOf('const toolGroups='),src.indexOf('function filterHome(')),
    '({catalog:toolsView(),toolGroups,rails,homeCategories,fieldGlyphs,toolIcon})'
  ].join('\n'))
  assert.equal(ui.homeCategories.length,8)
  assert.equal(ui.toolGroups.length,ui.homeCategories.length)
  assert.match(ui.catalog,/id="catalog" hidden/)
  assert.doesNotMatch(ui.catalog,/undefined/)
  const destinations=ui.toolGroups.flatMap(([,items])=>items.map(([dest])=>dest))
  assert.equal(new Set(destinations).size,104)
  assert.equal((ui.catalog.match(/data-to="/g)||[]).length,104)
  assert.match(ui.catalog,/data-to="Resuscitation"[^>]*data-search="[^"]*arrest[^"]*resus/)
  const [,label,icon]=ui.rails.find(([dest])=>dest==='Resuscitation')
  assert.equal(label,'Arrest')
  assert.equal(icon,'Arrest')
  assert.equal(ui.toolIcon('Resuscitation',label,'Timeline'),icon)
  assert.ok(ui.fieldGlyphs[icon])
  assert.equal(new Set([2,3,4,5,6,7].map(i=>ui.toolIcon('form/'+i,'','Forms'))).size,6)
})
