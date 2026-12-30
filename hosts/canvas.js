'use strict'
// The browser is a second rendering target. The station library owns the
// layout, labels, actions and data model. Never load scripts from the snapshot.
const one = selector => document.querySelector(selector)
const canvas = one('canvas'), ctx = canvas.getContext('2d')
const promptBox = one('dialog'), choices = one('select'), input = one('textarea')
const output = one('output'), file = one('input')
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', {fatal:true})
const limit = 64 * 1024 * 1024
const key = 'clinical-workstation-blood.session.v1'
let state = '', saved = null, writable = true, storageNotice = ''
let engine, packs, frame, width, scale, dpr, height, resource = ''
let hover, focus, editing, noticeTimeout, redraw = false
function inform(msg, sticky = false) {
  clearTimeout(noticeTimeout)
  output.textContent = msg
  if (!sticky) noticeTimeout = setTimeout(() => { output.textContent = storageNotice }, 5000)
}
function failure(error) {
  console.error(error)
  inform('Unable to complete that operation. ' + error.message, true)
}
function temporary(msg) {
  writable = false
  storageNotice = msg + ' Use Cases to save JSON.'
  inform(storageNotice, true)
}
async function unpack(text) {
  const raw = Uint8Array.from(atob(text), c => c.charCodeAt(0))
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}
function call(request) {
  const raw = encoder.encode(JSON.stringify(request))
  if (raw.length > limit) throw Error('Request exceeds 64 MiB.')
  const e = engine, address = e.blood_alloc(raw.length, 16)
  if (!address) throw Error('No memory for the request.')
  let size = 256 * 1024
  try {
    new Uint8Array(e.memory.buffer, address, raw.length).set(raw)
    for (let pass=0; pass<2; pass++) {
      const cap = size, dest = e.blood_alloc(cap, 16)
      if (!dest) throw Error('No memory for the response.')
      try {
        size = e.station_step(address, raw.length, dest, cap)
        if (size <= 0 || size > limit) throw Error('The engine rejected this request.')
        if (size <= cap) return JSON.parse(decoder.decode(new Uint8Array(e.memory.buffer, dest, size)))
      } finally { e.blood_free(dest, cap) }
    }
    throw Error('Unexpected response size.')
  } finally { e.blood_free(address, raw.length) }
}
function send(act = '', value = '', index = 0) {
  try {
    const request = {state, act, value, index, now:Date.now(), width, resource, payload:packs[resource] || ''}
    let next = call(request)
    // A pack request consumes the action. Continue from the new state exactly once.
    if (next.resource && next.resource !== request.resource) {
      const name = next.resource
      if (typeof packs[name] !== 'string') throw Error('Missing collection ' + name)
      const detail = call({...request, state:next.state, act:'', value:'', index:0,
                           resource:name, payload:packs[name]})
      if (detail.resource !== name) throw Error('Invalid collection.')
      for (const k of ['notice','reset','export_name','content']) if (next[k]) detail[k] = next[k]
      next = detail
    }
    if (!next.state || !next.nodes || !next.height) throw Error('Incomplete response.')
    if (state !== next.state && writable) {
      try {
        if (localStorage.getItem(key) !== saved) temporary('Another tab changed the saved session.')
        else {
          localStorage.setItem(key, next.state)
          saved = next.state
        }
      } catch { temporary('Browser storage unavailable or full.') }
    }
    state = next.state
    resource = next.resource
    frame = next
    document.body.style.height = Math.ceil(frame.height * scale) + 'px'
    if (frame.reset) scrollTo(0,0)
    focus = focus && !frame.reset ? frame.nodes.find(n => n.act === focus.act) : null
    hover = null
    paint()
    if (frame.notice) inform(frame.notice)
    if (frame.export_name) save(frame.export_name,frame.content)
  } catch (error) {
    if (!frame && state) {
      state = ''
      temporary('Cannot open this saved session. Original preserved. Temporary demo.')
      send()
    } else failure(error)
  }
}
function tick() {
  if (!frame?.running || document.hidden || promptBox.open) return
  try {
    const now = call({state,act:'',value:'',index:0,now:Date.now(),width,resource:'',payload:''})
    const changed = new Map()
    const id = n => [n.k,n.x,n.y,n.w,n.h].join('/')
    for (const n of now.nodes) {
      if ((!resource || n.y < 76) && (n.k === 'text' || n.k === 'body')) changed.set(id(n), n)
    }
    frame.nodes = frame.nodes.map(n => changed.get(id(n)) || n)
    schedule()
  } catch (error) { frame.running = false; failure(error) }
}
function shape(x,y,w,h,r,fill,stroke) {
  ctx.beginPath()
  ctx.roundRect(x,y,w,h,r)
  if (fill) { ctx.fillStyle=fill; ctx.fill() }
  if (stroke) { ctx.strokeStyle=stroke; ctx.lineWidth=1.5; ctx.stroke() }
}
function label(text,x,y,w,size,color,weight=500,center=false) {
  if (!text || w <= 0) return
  ctx.font = weight + ' ' + size + 'px system-ui, sans-serif'
  ctx.fillStyle = color
  ctx.textAlign = center ? 'center' : 'left'
  ctx.textBaseline = 'middle'
  text = text.replace(/[\r\n]+/g,' ')
  if (ctx.measureText(text).width > w) {
    let l=0, r=text.length
    while (r-l > 1) {
      const i = Math.floor((l+r)/2)
      if (ctx.measureText(text.slice(0,i)+'…').width <= w) l=i
      else r=i
    }
    text = text.slice(0,l) + '…'
  }
  ctx.fillText(text, center ? x+w/2 : x, y, w)
}
function chevron(x,y,down=false) {
  ctx.beginPath()
  if (down) { ctx.moveTo(x-5,y-2); ctx.lineTo(x,y+3); ctx.lineTo(x+5,y-2) }
  else { ctx.moveTo(x-2,y-5); ctx.lineTo(x+3,y); ctx.lineTo(x-2,y+5) }
  ctx.lineWidth = 1.8
  ctx.strokeStyle = '#708d9c'
  ctx.stroke()
}
function plot({x,y,w,h,points,color}) {
  if (points.length<2) return
  ctx.beginPath()
  points.forEach((v,i) => ctx.lineTo(x+i*w/(points.length-1), y+h-h*v))
  ctx.lineJoin = 'round'
  ctx.strokeStyle = color
  ctx.lineWidth = 2.4
  ctx.stroke()
  ctx.lineTo(x+w,y+h+4)
  ctx.lineTo(x,y+h+4)
  const wash = ctx.createLinearGradient(x,y,x,y+h+4)
  wash.addColorStop(0,color+'30')
  wash.addColorStop(1,color+'03')
  ctx.fillStyle = wash
  ctx.fill()
  ctx.beginPath()
  ctx.arc(x+w,y+h-h*points.at(-1),3.5,0,2*Math.PI)
  ctx.fillStyle = color
  ctx.fill()
}
function paint() {
  if (!frame) return
  const top = scrollY / scale
  ctx.setTransform(dpr*scale,0,0,dpr*scale,0,-top*dpr*scale)
  const night = frame.nodes[0].fill === '#101C27'
  ctx.fillStyle = night ? '#101C27' : '#F1F5F7'
  document.body.style.background = ctx.fillStyle
  promptBox.style.colorScheme = night ? 'dark' : 'light'
  promptBox.style.color = night ? '#E7F0F6' : '#142F40'
  ctx.fillRect(0,top,width,height+1)
  for (const n of frame.nodes) {
    const {x,y,w,h,k,text,sub,color,size,weight,fill} = n
    if (y+h+6 < top || y-6 > top+height) continue
    const night = fill==='#1D3040', muted = night ? '#B1C6D4' : '#536976'
    if (k === 'box') shape(x,y,w,h,size,fill)
    if (k === 'text') label(text,x,y+h/2,w,size,color,weight)
    if (k === 'body') {
      ctx.font = weight + ' ' + size + 'px system-ui, sans-serif'
      ctx.fillStyle = color
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      const lines = text.split('\n')
      for (let i=Math.max(0,Math.floor((top-y)/22)); i<lines.length && y+i*22<top+height; i++)
        ctx.fillText(lines[i],x,y+i*22+11,w)
    }
    if (k === 'button') {
      shape(x,y,w,h,8,fill)
      label(text,x+7,y+h/2,w-14,size,color,weight,true)
    }
    if (k === 'nav') {
      shape(x,y,w,h,8,fill)
      label(sub,x+14,y+h/2,28,12,color,500)
      label(text,x+46,y+h/2,w-51,size,color,weight)
    }
    if (k === 'row') {
      shape(x,y,w,h,9,fill)
      label(text,x+16,y+21,w-42,15,color,650)
      label(sub,x+16,y+44,w-42,13,muted,400)
      if (n.act) chevron(x+w-17,y+h/2)
    }
    if (k === 'field') {
      shape(x,y,w,h,9,fill,night?'#456071':'#D5E0E6')
      label(sub,x+14,y+17,w-24,12,muted,600)
      label(text || '—',x+14,y+42,w-(n.opts.length ? 43 : 28),15,color)
      if (n.opts.length) chevron(x+w-19,y+42,true)
    }
    if (k === 'plot') plot(n)
    if (n === hover || n === focus) shape(x+1,y+1,w-2,h-2,8,null,n===focus?'#129d98':'#6bbdba')
  }
}
function schedule() {
  if (redraw) return
  redraw=true
  requestAnimationFrame(() => { redraw=false; paint() })
}
function resize() {
  const pixels = Math.min(1440, document.documentElement.clientWidth)
  const old = width
  width = Math.max(360,pixels)
  scale = pixels/width
  height = innerHeight/scale
  dpr = Math.min(3,devicePixelRatio)
  canvas.width = Math.ceil(pixels*dpr)
  canvas.height = Math.ceil(innerHeight*dpr)
  canvas.style.width = pixels + 'px'
  canvas.style.height = innerHeight + 'px'
  if (old !== width || !frame) send()
  else { document.body.style.height = Math.ceil(frame.height*scale) + 'px'; paint() }
}
function hit(event) {
  const x=(event.clientX-canvas.getBoundingClientRect().left)/scale
  const y=(event.clientY+scrollY)/scale
  return frame?.nodes.findLast(n => n.act && x>=n.x && x<=n.x+n.w && y>=n.y && y<=n.y+n.h)
}
function save(name,text) {
  if (name.endsWith('.pdf')) {
    one('pre').textContent = text
    window.print()
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text],{type:name.endsWith('.json')?'application/json':'text/plain'}))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href),60000)
}
function activate(n) {
  if (!n) return
  const {act,sub,text,opts}=n
  if (act.startsWith('confirm:') || act==='import') {
    const clears = ['confirm:demo','confirm:new','import'].includes(act) || act.startsWith('confirm:restore:')
    const warning = clears ? '\nRecorded data will be archived. Unrecorded drafts will be cleared.' : ''
    if (!confirm('Proceed with “'+text+'”?'+warning)) return
  }
  if (act==='import') { file.value=''; file.click(); return }
  if (n.k !== 'field') { send(act); return }
  editing=n
  one('#label').textContent = sub
  choices.hidden = !opts.length
  input.hidden = !!opts.length
  choices.replaceChildren(...opts.map((o,i) => new Option(o || '—',String(i))))
  choices.selectedIndex = Math.max(0,opts.indexOf(text))
  input.value = text
  promptBox.showModal()
  if (opts.length) choices.focus()
  else {input.focus(); input.select()}
}
one('button[type=button]').onclick = () => promptBox.close()
one('form').onsubmit = event => {
  event.preventDefault()
  const n=editing, i=choices.selectedIndex
  promptBox.close()
  if (n.opts.length) send(n.act, n.opts[i],i)
  else send(n.act,input.value)
}
input.onkeydown = e => {
  if (e.key==='Enter' && !e.shiftKey && !e.isComposing) {e.preventDefault(); one('form').requestSubmit()}
}
file.onchange = async () => {
  if (!file.files.length) return
  try {
    if (file.files[0].size > 25*1024*1024) throw Error('JSON exceeds 25 MiB.')
    send('import',await file.files[0].text())
  } catch(error) { failure(error) }
}
canvas.onclick = event => {focus=null; activate(hit(event))}
canvas.onpointermove = event => {
  if (event.pointerType==='touch') return
  const node=hit(event)
  if (hover!==node) { hover=node; canvas.style.cursor=hover?'pointer':'default'; schedule() }
}
canvas.onpointerleave = () => {hover=null; schedule()}
canvas.onkeydown = event => {
  if (!frame) return
  if (event.key==='Tab') {
    const list=frame.nodes.filter(n => n.act)
    const i=list.indexOf(focus)
    const next=i<0 ? (event.shiftKey ? list.at(-1) : list[0]) : list[i+(event.shiftKey?-1:1)]
    focus=next
    schedule()
    if (!focus) return
    event.preventDefault()
    canvas.setAttribute('aria-label',[focus.sub,focus.text].filter(Boolean).join(' · '))
    if (focus.y*scale<scrollY || (focus.y+focus.h)*scale>scrollY+innerHeight)
      scrollTo(0,Math.max(0,focus.y*scale-innerHeight/3))
  } else if (focus && (event.key==='Enter' || event.key===' ')) {
    event.preventDefault()
    activate(focus)
  }
}
async function start(wasm, assets) {
  const [module, raw] = await Promise.all([unpack(wasm),unpack(assets)])
  engine = (await WebAssembly.instantiate(module,{})).instance.exports
  engine.__wasm_call_ctors?.()
  packs = JSON.parse(decoder.decode(raw))
  output.textContent=''
  try { saved=localStorage.getItem(key); state=saved || '' }
  catch { temporary('No browser storage.') }
  resize()
  addEventListener('resize',resize)
  addEventListener('scroll',() => {hover=null; schedule()}, {passive:true})
  addEventListener('afterprint',() => {one('pre').textContent=''})
  setInterval(tick,1000)
}
