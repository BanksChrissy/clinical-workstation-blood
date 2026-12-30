'use strict'
// The browser is a second rendering target. The station library owns the
// layout, labels, actions and data model. Never load scripts from the snapshot.
const one = selector => document.querySelector(selector)
const canvas = one('canvas'), ctx = canvas.getContext('2d')
const promptBox = one('dialog'), choices = one('select'), input = one('textarea')
const output = one('output'), file = one('input[type=file]')
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', {fatal:true})
const limit = 64 * 1024 * 1024
const key = 'clinical-workstation-blood.session.v1'
let state = '', saved = null, writable = true, storageNotice = ''
let engine, packs, frame, width, scale, dpr, height, resource = ''
let offlineReady=false
const bloodMark=new Image()
bloodMark.onload=()=>schedule()
bloodMark.src='data:image/png;base64,/*MARK*/'
let hover, focus, editing, noticeTimeout, redraw = false, guideScroll = 0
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
// Keep positions in memory for direct workspace switches on this device.
// A changed form has different controls and must start at its own top.
const positions=new Map()
function readingPosition(next,act){
  if(!frame || act==='import' || act==='confirm:new' || act.startsWith('confirm:restore:')){
    positions.clear()
    return 0
  }
  if(act==='guide:back')return guideScroll
  if(width>=910 || frame.section===next.section || !(act==='switch'||act.startsWith('go:')))return 0
  const key=page=>page.nodes.filter(n=>n.act && !fixed(n)).map(n=>n.act).join('|')
  if(scrollY>90 && frame.section!=='Overview' && frame.section!=='Cases'){
    const n=frame.nodes.find(n=>n.act && !fixed(n) && n.y*scale>=scrollY+64)
    if(n)positions.set(frame.section,{key:key(frame),act:n.act,offset:n.y*scale-scrollY})
  }else positions.delete(frame.section)
  const prior=positions.get(next.section)
  if(!prior || prior.key!==key(next))return 0
  const n=next.nodes.find(n=>n.act===prior.act && !fixed(n))
  return n?Math.max(0,n.y*scale-prior.offset):0
}
function send(act = '', value = '', index = 0, persist = true) {
  try {
    if (act==='guide:open' || act==='guide:agency' || act.startsWith('guide:drug:') || act.startsWith('agency:')) guideScroll=scrollY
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
    if (persist && state!==next.state && writable) persistSession(next.state)
    const position=next.reset ? readingPosition(next,act) : 0
    state = next.state
    resource = next.resource
    frame = next
    document.body.style.height = Math.ceil(frame.height * scale) + 'px'
    if (frame.reset) scrollTo(0,position)
    focus = focus && !frame.reset ? frame.nodes.find(n => n.act === focus.act) : null
    hover = null
    paint()
    if (frame.notice) inform(frame.notice)
    if (frame.export_name) save(frame.export_name,frame.content)
  } catch (error) {
    if (!frame && state) {
      state = ''
      temporary('Cannot open this saved session. Original preserved. Temporary blank workspace.')
      send()
    } else failure(error)
  }
}
function tick() {
  if (!frame?.running || document.hidden || promptBox.open || device.open) return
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
// Blood supplies all geometry. Fixed controls stay reachable during long
// worksheet and reference views. Use exactly the same transform for hit tests.
const paths = {
  Note:'M5 4H15L19 8V21H5ZM14 4V9H19M8 13H16M8 17H14',
  Overview:'M3 10 12 3 21 10V21H15V14H9V21H3Z',
  Vitals:'M2 12H7L10 4 14 20 17 12H22',
  ECG:'M2 4H22V19H2ZM3 12H7L9 8 13 16 15 12H21',
  Medication:'M5 11 12 4A5.65 5.65 0 0 1 20 12L12 20A5.65 5.65 0 0 1 4 12ZM8 8 16 16',
  Timeline:'M12 3A9 9 0 1 1 11.99 3M12 7V12L15 15',
  Patient:'M12 3A4 4 0 1 1 11.99 3M4 21V19Q4 14 12 14T20 19V21',
  Workup:'M3 4H6M3 4V10A5 5 0 0 0 13 10V4H10M8 15Q8 21 14 21T20 14V12M20 8A2 2 0 1 1 19.99 8',
  Scores:'M5 18V13M12 18V4M19 18V9M2 21H22',
  Treatment:'M3 7H21V20H3ZM8 7V4H16V7M12 10V17M8.5 13.5H15.5',
  Resuscitation:'M12 21 4 13C-3 5 7 0 12 7C17 0 27 5 20 13ZM4 12H9L11 9 14 15 16 12H20',
  Calculator:'M5 2H19V22H5ZM8 6H16M8 11H10M14 11H16M8 15H10M14 15H16M8 19H10M14 19H16',
  Operations:'M4 5H20V21H4ZM9 3H15V7H9ZM8 12H16M8 16H14',
  Library:'M12 6Q6 2 2 5V20Q6 17 12 21Q17 17 22 20V5Q17 2 12 6V21',
  Handoff:'M3 12H21M15 6 21 12 15 18M5 5H11M5 19H11',
  Cases:'M2 5H10L13 8H22V20H2Z',
  More:'M4 4H10V10H4ZM14 4H20V10H14ZM4 14H10V20H4ZM14 14H20V20H14Z'
}
const glyphs = Object.fromEntries(Object.entries(paths).map(([id,d]) => [id,new Path2D(d)]))
function icon(id,x,y,size,color,ctx=canvas.getContext("2d")) {
  if (!glyphs[id]) return
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(size/24,size/24)
  ctx.lineCap=ctx.lineJoin='round'
  ctx.lineWidth=1.9
  ctx.strokeStyle=color
  ctx.stroke(glyphs[id])
  ctx.restore()
}
function fixed(n) {
  if (n.k==='dock') return 'dock'
  if (n.h>76 && n.y===0) return ''
  if (n.y<64) return 'header'
  if (width>=910 && n.x<208 && n.w<208 && height>=764) return 'rail'
  return ''
}
function placedY(n,top) {
  const pin=fixed(n)
  return pin==='dock' ? top+height-n.h : pin ? top+n.y : n.y
}
function insidePolygon(points,x,y) {
  let inside=false
  for (let i=0,j=points.length-2;i<points.length;j=i,i+=2) {
    const a=points[i], b=points[i+1], c=points[j], d=points[j+1]
    if ((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a) inside=!inside
  }
  return inside
}
function paint() {
  if (!frame) return
  const top = scrollY / scale
  ctx.setTransform(dpr*scale,0,0,dpr*scale,0,-top*dpr*scale)
  const dark = frame.nodes[0].fill === '#101C27'
  ctx.fillStyle = dark ? '#101C27' : '#F1F5F7'
  document.body.style.background = ctx.fillStyle
  document.documentElement.classList.toggle('night',dark)
  ctx.fillRect(0,top,width,height+1)
  const pinned=frame.nodes.filter(fixed)
  const normal=frame.nodes.filter(n=>!fixed(n))
  for (const n of normal.concat(pinned)) {
    const {x,w,h,k,text,sub,color,size,weight,fill} = n
    const y=placedY(n,top)
    if (y+h+6 < top || y-6 > top+height) continue
    const night = fill==='#1D3040', muted = night ? '#B1C6D4' : '#536976'
    if (k === 'box') shape(x,y,w,h,size,fill)
    if (k === 'status') {
      const ready=offlineReady&&!writing&&writable
      const desc=!writable?'Temporary':writing?'Saving…':ready?'Offline ready':'Saved here'
      shape(x,y,w,h,9,dark?'#1D3444':ready?'#D9EEE8':'#E2EBEF')
      shape(x+9,y+h/2-3,6,6,3,writable?'#119485':'#C94846')
      label(desc,x+20,y+h/2,w-23,12,dark?'#BBDFD7':'#24495A',600)
    }
    if (k === 'brand' && bloodMark.naturalWidth) {
      ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,h,12);ctx.clip()
      ctx.drawImage(bloodMark,x,y,w,h);ctx.restore()
    }
    if (k === 'dot') shape(x,y,w,h,w/2,fill||color)
    if (k === 'poly') {
      const points=n.points
      ctx.beginPath()
      for (let i=0;i<points.length;i+=2) ctx.lineTo(points[i],points[i+1])
      ctx.closePath()
      ctx.fillStyle=fill
      ctx.fill()
      ctx.lineJoin='round'
      ctx.lineWidth=n===hover||n===focus ? 3 : 1.5
      ctx.strokeStyle=n===hover||n===focus ? '#119485' : color
      ctx.stroke()
      continue
    }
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
      shape(x,y,w,h,9,fill)
      if(glyphs[sub] && w>=148) {
        const side=w<176?12:15
        icon(sub,x+side,y+h/2-10,20,dark||sub==='Resuscitation'?color:'#07685D')
        label(text,x+side+30,y+h/2,w-side-35,w<172?14:size,color,weight)
      } else {
        const caption = n.act==='palette' && jumpReady()?'Jump':text
        ctx.font=weight+' '+size+'px system-ui, sans-serif'
        if(ctx.measureText(caption).width>w-12 && !caption.includes('\n')){
          const words=caption.split(' ')
          const first=[]
          ctx.font=weight+' 13px system-ui, sans-serif'
          while(words.length>1 && ctx.measureText([...first,words[0]].join(' ')).width<=w-10) first.push(words.shift())
          if (first.length) {
            label(first.join(' '),x+5,y+h/2-8,w-10,13,color,weight,true)
            label(words.join(' '),x+5,y+h/2+8,w-10,13,color,weight,true)
          }else label(caption,x+5,y+h/2,w-10,13,color,weight,true)
        }else label(caption,x+6,y+h/2,w-12,size,color,weight,true)
      }
    }
    if (k === 'nav') {
      shape(x,y,w,h,7,fill)
      icon(text,x+11,y+9,18,color)
      label(text,x+41,y+h/2,w-44,size,color,weight)
    }
    if (k === 'dock') {
      shape(x,y,w+0.2,h,0,fill)
      icon(sub,x+w/2-10,y+10,20,color)
      label(text,x,y+44,w,12,color,650,true)
      if (color==='#B3FBE0') shape(x+w/2-13,y,26,3,1,color)
    }
    if (k === 'event') {
      shape(x,y,w,h,9,fill)
      const time=text.slice(0,8), title=text.slice(8).trim()
      label(time,x+10,y+h/2,66,13,muted,500)
      shape(x+77,y+12,2,h-24,1,night?'#456071':'#D7E5EA')
      label(title,x+90,y+18,w-119,15,color,650)
      label(sub,x+90,y+40,w-119,13,muted,450)
      chevron(x+w-15,y+h/2)
    }
    if (k === 'row') {
      shape(x,y,w,h,9,fill)
      label(text,x+16,y+21,w-42,15,color,650)
      label(sub,x+16,y+44,w-42,13,muted,400)
      if (n.act) chevron(x+w-17,y+h/2)
    }
    if (k === 'field') {
      shape(x,y,w,h,9,fill,night?'#456071':'#D5E0E6')
      if(h>=80) {
        ctx.font='600 13px system-ui, sans-serif'
        const words=sub.split(' '), first=[]
        while(words.length && ctx.measureText([...first,words[0]].join(' ')).width<=w-24)first.push(words.shift())
        label(first.join(' '),x+12,y+17,w-24,13,muted,600)
        label(words.join(' '),x+12,y+34,w-24,13,muted,600)
      }else label(sub,x+12,y+17,w-20,13,muted,600)
      label(text || '—',x+12,y+h-20,w-(n.opts.length ? 39 : 24),16,color)
      if (n.opts.length) chevron(x+w-19,y+h-20,true)
    }
    if (k === 'plot') plot(n)
    if (k === 'series') {
      const pts=n.points
      ctx.strokeStyle=ctx.fillStyle=color;ctx.lineWidth=2.5;ctx.lineJoin='round'
      ctx.beginPath()
      for(let i=0;i<pts.length;i+=2)ctx.lineTo(x+w*pts[i],y+h*(1-pts[i+1]))
      ctx.stroke()
      for(let i=0;i<pts.length;i+=2) {
        ctx.beginPath();ctx.arc(x+w*pts[i],y+h*(1-pts[i+1]),3.5,0,Math.PI*2);ctx.fill()
      }
    }
    if (n === hover || n === focus) shape(x+1,y+1,w-2,h-2,8,null,n===focus?'#129d98':'#6bbdba')
  }
}
function schedule() {
  if (redraw) return
  redraw=true
  requestAnimationFrame(() => { redraw=false; paint() })
}
// Re-anchor the visible field or section when the screen rotates.
function resize() {
  const above=scrollY/scale+68
  const anchor=frame && scrollY>80 && frame.nodes.find(n=>n.y>=above && !fixed(n) && (n.act || n.k==='text'))
  const offset=anchor ? anchor.y*scale-scrollY : 0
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
  if (old !== width || !frame) {
    send()
    if (anchor) {
      const target=frame.nodes.find(n=>n.k===anchor.k && n.act===anchor.act && (n.act || n.text===anchor.text))
      if(target)scrollTo(0, Math.max(0,target.y*scale-offset))
    }
  }
  else { document.body.style.height = Math.ceil(frame.height*scale) + 'px'; paint() }
}
function hit(event) {
  const x=(event.clientX-canvas.getBoundingClientRect().left)/scale
  const top=scrollY/scale, y=(event.clientY+scrollY)/scale
  const under=y-top
  const overlay=under<64 || (width<910 && under>=height-62)
  return frame?.nodes.findLast(n => {
    if (!n.act || (overlay && !fixed(n))) return false
    const ny=placedY(n,top)
    if (x<n.x || x>n.x+n.w || y<ny || y>ny+n.h) return false
    return n.k!=='poly' || insidePolygon(n.points,x,y)
  })
}
function save(name,text) {
  if (name.endsWith('.pdf')) {
    saveReport(name,text).catch(()=> {
      one('pre').textContent = text
      window.print()
    })
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text],{type:name.endsWith('.json')?'application/json':'text/plain'}))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href),60000)
}
const menu=one('#menu'), apply=one('#apply'), nextField=one('#next'), cancel=one('#cancel')
const numeric=/^(age|weight|guide:(volume|minutes|glucose|stock|dose|ml)|v:([0-7]|11|12|13|19)|f:(6|9|1[6-9]|20|21|45|46))$/
// Use existing visible section titles, never execute a record action on a jump.
function jumpReady(){return width<910 && scrollY>95 && frame?.height>height+120}
function jumpMenu() {
  popup(frame.section)
  const jump=y=>()=>{device.close();scrollTo(0,Math.max(0,y*scale-70))}
  option('↑  Top',jump(0))
  const named=new Set()
  for (const n of frame.nodes) {
    if(n.y<121 || fixed(n))continue
    const section=n.k==='text' && n.size>=17
    const target=n.k==='button' && /^(saveVitals|confirm:case:save|care:save|recordScore|exam:save|drug:review|sheet:done|log|hand:record|rapid:save|sheet:complete)$/.test(n.act)
    if((section||target) && !named.has(n.text) && named.size<30){
      named.add(n.text)
      option(n.text,jump(n.y))
    }
  }
  option('↓  Bottom',jump(frame.height))
  option('Field guide',()=>{device.close();send('guide:open')})
  option('Switch appearance',()=>{device.close();send('palette')})
}
const filter=one('#filter'), clock=one('#clock'), stamp=one('#stamp')
one('#now').onclick=()=>{stamp.value=new Date().toISOString().slice(0,19)}
one('#eraseTime').onclick=()=>{stamp.value=''}
function enteredValue(){return clock.hidden ? input.value : stamp.value.replace('T',' ')}
filter.oninput=()=>{
  const term=filter.value.trim().toLowerCase()
  for(const b of menu.children)b.hidden=!b.textContent.toLowerCase().includes(term)
}
function activate(n) {
  if (!n) return
  const {act,sub,text,opts}=n
  if (act==='palette' && jumpReady()) {jumpMenu();return}
  if (handleDevice(n)) return
  if (act.startsWith('confirm:') || act==='import') {
    const clears = ['confirm:new','import'].includes(act) || act.startsWith('confirm:restore:')
    const warning = clears ? '\nRecorded entries and local drafts will be archived.' : ''
    if (!confirm('Proceed with “'+text+'”?'+warning)) return
  }
  if (act==='import') { file.value=''; file.click(); return }
  if (n.k !== 'field' && !opts.length) { send(act); return }
  editing=n
  const quick=opts.length>0 && (opts.length<=20 || act==='switch' || (width<910 && opts.length<=200))
  filter.hidden = !quick || opts.length<=16
  filter.value=''
  one('#label').textContent = act==='switch'?'Workspaces':sub
  choices.hidden = !opts.length || quick
  // Preserve partially entered or invalid imported text for manual correction.
  clock.hidden=true
  if(width<910 && !opts.length && n.input_kind==='datetime-local'){
    stamp.value=text.replace(' ','T')
    clock.hidden=stamp.type!=='datetime-local' || (!!text && !stamp.value)
  }
  input.hidden = !!opts.length || !clock.hidden
  menu.hidden = !quick
  menu.replaceChildren()
  apply.hidden = quick
  nextField.hidden = !!opts.length || !following(n)
  choices.replaceChildren(...opts.map((o,i) => new Option(o || '—',String(i))))
  choices.selectedIndex = Math.max(0,opts.indexOf(text))
  input.value = text
  const digits=n.input_kind==='number' || numeric.test(act)
  input.inputMode = digits?'decimal':'text'
  input.rows = digits?1:act==='hand:wording'?10:n.input_kind==='textarea'?5:3
  input.enterKeyHint=digits && !nextField.hidden?'next':digits?'done':'enter'
  input.placeholder=n.input_kind==='datetime-local'?'YYYY-MM-DD HH:MM · UTC':''
  promptBox.classList.toggle('quick',quick)
  menu.className = act==='switch'?'workspaces':opts.every(o=>o.length<=15)?'short':''
  if (quick) opts.forEach((option,i)=>{
    const b=document.createElement('button')
    b.type='button'
    b.textContent=option||'Clear'
    b.classList.toggle('picked',option===(act==='switch'?frame.section:text))
    if (act==='switch'){
      const symbol=document.createElement('canvas')
      symbol.width=symbol.height=40
      symbol.style.width=symbol.style.height='20px'
      symbol.setAttribute('aria-hidden','true')
      const picked=b.classList.contains('picked')
      const night=document.documentElement.classList.contains('night')
      icon(option,0,0,40,night?(picked?'#123b33':'#9ff1d8'):(picked?'white':'#07685d'),symbol.getContext('2d'))
      const word=document.createElement('span')
      word.className='word'
      word.textContent=option
      b.replaceChildren(symbol,word)
    }
    b.onclick=()=>{promptBox.close();send(act,option,i)}
    menu.append(b)
  })
  setVoice(n)
  if (!promptBox.open)promptBox.showModal()
  if (quick) {menu.scrollTop=0;(menu.querySelector('.picked')||menu.firstChild).focus({preventScroll:true})}
  else if (opts.length) choices.focus()
  else if(!clock.hidden)stamp.focus()
  else {input.focus(); input.select()}
}
// Explicit, on-device speech input for narrative drafts. No fallback to
// remote recognition. The user's Apply action is still required.
const voice = one('#voice'), speech = one('#speech'), voiceHint = one('#voiceHint')
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
const fallbackHint = 'For voice input, use your keyboard microphone and review the text.'
let recognition = null
function endSpeech() {
  const previous = recognition
  recognition = null
  if (previous) {
    try { previous.abort() } catch {}
  }
  speech.disabled = false
  speech.textContent = 'Start dictation'
}
function setVoice(n) {
  endSpeech()
  voice.hidden = !/^(history|complaint|allergies|medications|f:(3|5)|hand:wording|care:value:.*|exam:notes|v:17)$/.test(n.act)
                  || !!n.opts.length || numeric.test(n.act) || !clock.hidden
  if (voice.hidden) return
  speech.hidden = !Speech || !('processLocally' in Speech.prototype)
  voiceHint.textContent = speech.hidden ? fallbackHint : 'On-device only. Review before applying.'
}
speech.onclick = () => {
  if (recognition) {
    speech.disabled = true
    voiceHint.textContent = 'Finishing dictation…'
    try { recognition.stop() } catch { endSpeech(); voiceHint.textContent=fallbackHint }
    return
  }
  try {
    const session = new Speech()
    session.processLocally = true
    if (session.processLocally !== true) throw Error('Local recognition unavailable')
    session.lang = 'en-US'
    session.continuous = true
    session.interimResults = false
    recognition = session
    const seen = new Set()
    session.onresult = ev => {
      if (recognition !== session || !promptBox.open) return
      for (let i=ev.resultIndex; i<ev.results.length; i++) {
        if (seen.has(i) || !ev.results[i].isFinal) continue
        seen.add(i)
        const text=ev.results[i][0].transcript.trim()
        if (text) input.value += (input.value && !/\s$/.test(input.value) ? ' ' : '') + text
      }
    }
    session.onerror = () => {
      if (recognition !== session) return
      endSpeech()
      voiceHint.textContent = fallbackHint
    }
    session.onend = () => {
      if (recognition !== session) return
      recognition = null
      endSpeech()
      voiceHint.textContent = 'Review before applying.'
    }
    speech.textContent = 'Stop dictation'
    voiceHint.textContent = 'Listening for draft text…'
    session.start()
  } catch {
    endSpeech()
    voiceHint.textContent = fallbackHint
  }
}
promptBox.addEventListener('close', () => { if (!promptBox.open) endSpeech() })
addEventListener('pagehide', endSpeech)
document.addEventListener('visibilitychange', () => { if (document.hidden) endSpeech() })

function following(n) {
  const at=frame.nodes.findIndex(v=>v.act===n.act)
  if(at<0 || n.act==='query')return
  return frame.nodes.slice(at+1).find(v=>v.k==='field' && !v.opts.length && v.act!=='query')
}
cancel.onclick = () => promptBox.close()
promptBox.addEventListener('click',e=>{
  if(e.target!==promptBox) return
  const b=promptBox.getBoundingClientRect()
  if(e.clientY<b.top||e.clientY>b.bottom||e.clientX<b.left||e.clientX>b.right)promptBox.close()
})
nextField.onclick = () => {
  const dest=following(editing)?.act
  send(editing.act,enteredValue())
  if (frame.notice || !dest) {promptBox.close();return}
  const next=frame.nodes.find(n=>n.act===dest)
  if (next) {
    scrollTo(0,Math.max(0,next.y*scale-130))
    activate(next)
  }else promptBox.close()
}
one('form').onsubmit = event => {
  event.preventDefault()
  const n=editing, i=choices.selectedIndex
  promptBox.close()
  if (n.opts.length) send(n.act, n.opts[i],i)
  else send(n.act,enteredValue())
}
input.onkeydown = e => {
  if (e.key==='Enter' && !e.shiftKey && !e.isComposing && editing.input_kind!=='textarea' && editing.act!=='hand:wording') {
    e.preventDefault()
    if(width<910 && input.enterKeyHint==='next') nextField.click()
    else one('form').requestSubmit()
  }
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
    if (!fixed(focus) && (focus.y*scale<scrollY+64 || (focus.y+focus.h)*scale>scrollY+innerHeight-62))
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
  try { await restoreSession() }
  catch { state=''; temporary('Previous storage unavailable. Existing save left untouched.') }
  if(!state && matchMedia('(prefers-color-scheme: dark)').matches){
    const first=call({state:'',act:'palette',value:'',index:0,now:Date.now(),width:390,resource:'',payload:''})
    state=first.state
    if(writable)persistSession(state)
  }
  resize()
  if (frame && frame.section!=='Library' && ['#snhd','#agency'].includes(location.hash)) {
    send(location.hash==='#agency'?'guide:agency':'guide:open')
  }
  addEventListener('resize',resize)
  addEventListener('scroll',() => {hover=null; schedule()}, {passive:true})
  addEventListener('afterprint',() => {one('pre').textContent=''})
  registerNavigation()
  setInterval(tick,1000)
}
