'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const source = name => fs.readFileSync(path.join(__dirname,'../src',name),'utf8')
const header = source('field.html').match(/<header[\s\S]*?<\/header>/)[0]

// Run the header's real click handlers with a small station and dialog stub.
function setup() {
  function element() {
    return {
      textContent:'', dataset:{}, children:[],
      setAttribute(key,value){ this[key]=value },
      insertAdjacentHTML(_,value){ this.innerHTML=value },
      replaceChildren(){ this.children=[] },
      append(child){ this.children.push(child) }
    }
  }
  const ids = [...header.matchAll(/id="([^"]+)"/g)].map(m=>m[1])
  assert.equal(new Set(ids).size,ids.length)
  const controls = Object.fromEntries(ids.map(id=>[id,element()]))
  const timer = {act:'timer',text:'Start'}
  const app = {
    el:id=>controls[id], screenMode:'home', actions:[],
    frame:{nodes:[timer,{k:'text',y:18,color:'#DDF9F2',text:'00:30'}]},
    lastState:{dark:false,c:{opened:Date.parse('2027-01-01T12:10:00Z')}},
    hasNode:act=>app.frame.nodes.find(n=>n.act===act),
    navigateTo:route=>{app.route=route}, jumpMenu:()=>{app.jumped=true}, jumpReady:()=>true,
    layer:{}, ink:{paper:'#ffe'}, glyph:name=>name, htmlText:s=>s,
    specimenArt:()=>{app.layer.append([app.ink.red,app.ink.sheet])},
    document:{createElement:element}, panel:element(),
    device:{open:false,close(){this.open=false}},
    option:(_,onclick)=>({...element(),onclick}), line:element,
    settings:()=>{
      app.device.open=true
      app.panel.replaceChildren()
      app.addMastSettings()
    },
    send:act=>{
      app.actions.push(act)
      if (act==='palette') app.lastState.dark=!app.lastState.dark
      if (act==='timer') timer.text=timer.text==='Pause'?'Resume':'Pause'
      app.updateHeader()
    }
  }
  const homeBinding = source('field.js').match(/^el\('homeMark'\)\.onclick=.*$/m)
  assert.ok(homeBinding,'Missing Home binding')
  vm.runInNewContext(homeBinding[0]+'\n'+source('mast.js'), app)
  app.updateHeader()
  return app
}

test('the bag returns Home, the encounter edits the case, and settings owns both controls', () => {
  const app=setup(), {el}=app
  assert.match(header, /<button id="homeMark"[^>]*aria-label="Home"[^>]*>\s*<svg id="bag"/)
  assert.doesNotMatch(header, /themeSwitch|timerSwitch|sectionName|Start/)
  assert.equal(el('bag').children.length,1)
  assert.equal(el('mastTitle').textContent,'New encounter')
  assert.equal(el('mastMeta').textContent,'12:10 UTC')
  el('mastEncounter').onclick()
  assert.equal(app.route,'Patient')
  Object.assign(app.lastState.c,{title:'Case 4',age:33,sex:'F',weight:63,complaint:'Example'})
  app.screenMode='form'
  app.updateHeader()
  assert.equal(el('mastTitle').textContent,'Case 4')
  assert.equal(el('mastMeta').textContent,'12:10 UTC · 33 yr · F · 63 kg · Example')
  assert.equal(el('jumpTo').hidden,true)
  el('homeMark').onclick()
  assert.equal(app.route,'Overview')
  app.screenMode=''
  app.updateHeader()
  assert.equal(el('jumpTo').hidden,false)
  el('jumpTo').onclick()
  assert.ok(app.jumped)
  assert.deepEqual(app.actions,[])
})

test('theme changes keep Settings open and redraw a single specimen without starting a timer', () => {
  const app=setup(), {el,ink,layer}=app
  assert.deepEqual(el('bag').children,[['currentColor','var(--head)']])
  el('mastSettings').onclick()
  const [theme,timer]=app.panel.children[0].children
  assert.equal(theme.id,'themeSwitch')
  assert.equal(timer.id,'timerSwitch')
  assert.match(theme.innerHTML,/Dark mode/)
  theme.onclick()
  assert.equal(app.device.open,true)
  assert.match(theme.innerHTML,/Light mode/)
  assert.equal(el('bag').dataset.dark,'true')
  assert.deepEqual(el('bag').children,[['currentColor','var(--head)']])
  theme.onclick()
  assert.match(theme.innerHTML,/Dark mode/)
  assert.equal(el('bag').dataset.dark,'false')
  assert.equal(el('bag').children.length,1)
  assert.equal(app.layer,layer)
  assert.equal(app.ink,ink)
  assert.deepEqual(app.actions,['palette','palette'])
})

test('Settings sends one timer action per tap and the header reflects running and paused time', () => {
  const app=setup(), {el}=app
  for (const [action,status] of [['Start','Timer'],['Pause','Paused'],['Resume','Timer']]) {
    el('mastSettings').onclick()
    const timer=app.panel.children[0].children.find(b=>b.id==='timerSwitch')
    assert.equal(timer['aria-label'],action+' encounter timer')
    timer.onclick()
    assert.equal(app.device.open,false)
    assert.equal(el('mastMeta').textContent,'12:10 UTC · '+status+' 00:30')
  }
  assert.deepEqual(app.actions,['timer','timer','timer'])
})
