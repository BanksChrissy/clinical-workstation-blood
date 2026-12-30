// Device-only operations. PDF contents, private notes and storage settings do
// not enter the case engine or the offline shell cache.
const device=one('#device'), panel=one('#panel'), manualFile=one('#manual-input')
const sources=new Set(['media.southernnevadahealthdistrict.org','www.southernnevadahealthdistrict.org',
  'www.globalmedicalresponse.com','www.lvrhn.com','www.ncbi.nlm.nih.gov','www.openstreetmap.org'])
let requestedPage=0
function popup(title) {
  panel.replaceChildren()
  one('#device h2').textContent=title
  if(!device.open) device.showModal()
}
function line(text) {
  const p=document.createElement('p')
  p.textContent=text
  panel.append(p)
  return p
}
function option(name,run) {
  const b=document.createElement('button')
  b.type='button'
  b.textContent=name
  b.onclick=async()=>{
    b.disabled=true
    try { await run() }
    catch (e) { line(e.message) }
    finally { b.disabled=false }
  }
  panel.append(b)
  return b
}
one('#done').onclick=()=>device.close()
function storeValue(key,action='get',value) {
  return new Promise((resolve,reject)=>{
    const db=indexedDB.open('blood.local.v1',1)
    db.onupgradeneeded=()=>db.result.createObjectStore('device')
    db.onerror=()=>reject(Error('Local storage is unavailable.'))
    db.onsuccess=()=>{
      const tx=db.result.transaction('device',action==='get'?'readonly':'readwrite')
      const table=tx.objectStore('device')
      const r=action==='get'?table.get(key):action==='remove'?table.delete(key):table.put(value,key)
      tx.oncomplete=()=>{db.result.close();resolve(r.result)}
      tx.onabort=()=>{db.result.close();reject(Error('Could not access device storage. Check free space.'))}
    }
  })
}
function downloadBlob(blob,name) {
  const link=document.createElement('a')
  link.href=URL.createObjectURL(blob)
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
const manualKey='snhd-manual-2026-07'
async function manualDocument(buffer) {
  if(!buffer?.byteLength || buffer.byteLength>41943040) throw Error('Choose a PDF up to 40 MiB.')
  const doc=await PDFLib.PDFDocument.load(buffer,{updateMetadata:false})
  if(doc.getPageCount()!==183 || !/July 2026 Protocol Manual/i.test(doc.getTitle()||''))
    throw Error('Expected the 183-page July 2026 Protocol Manual. The saved copy is unchanged.')
  return doc
}
async function manualPanel(page=0) {
  requestedPage=page
  popup('SNHD manual')
  line('Choose the July 2026 SNHD manual PDF. Blood checks its title and page count only. Confirm the edition yourself. The file stays on this device.')
  option('Open manual source online',()=>openSource('https://media.southernnevadahealthdistrict.org/download/ems/ems-protocol-manual.pdf'))
  option('Choose PDF from device',()=>{manualFile.value='';manualFile.click()})
  const raw=await storeValue(manualKey)
  if (!device.open || !raw) return
  const ready=line('Local copy available')
  if(page>0) {
    const record=JSON.parse(packs.Protocols).find(d=>d.page===page)
    const end=Number(record?.body.match(/pp\.\s*\d+[–-](\d+)/)?.[1]||page)
    if(!Number.isInteger(page) || page<1 || end<page || end>183)throw Error('Invalid page selection.')
    option('Open saved '+(page===end?'page '+page:'pages '+page+'–'+end),async()=>{
      const pdf=await manualDocument(raw)
      const part=await PDFLib.PDFDocument.create()
      const pages=await part.copyPages(pdf,Array.from({length:end-page+1},(_,i)=>i+page-1))
      for(const p of pages) {
        for (const name of ['AA','Annots']) p.node.delete(PDFLib.PDFName.of(name))
        part.addPage(p)
      }
      downloadBlob(new Blob([await part.save()],{type:'application/pdf'}),'SNHD-'+page+'-'+end+'.pdf')
      ready.textContent='Saved section exported'
    })
  }
  option('Remove local manual',async()=>{
    if(!confirm('Remove the saved manual from Blood?'))return
    await storeValue(manualKey,'remove')
    await manualPanel(page)
  })
}
manualFile.onchange=async()=>{
  const file=manualFile.files[0]
  if(!file)return
  try {
    if(file.size>41943040)throw Error('Choose a PDF up to 40 MiB.')
    const bytes=await file.arrayBuffer()
    await manualDocument(bytes)
    await storeValue(manualKey,'put',bytes)
    if(device.open)await manualPanel(requestedPage)
  } catch(e){line(e.message)}
}
function openSource(raw) {
  const u=new URL(raw)
  // Per-campus citations must exactly match the bundled directory URL.
  const cited=()=>JSON.parse(packs.Facilities).some(d=>d.links.some(l=>l.url===raw))
  if (u.protocol!=='https:' || (!sources.has(u.hostname)&&!cited()) || u.username || u.password || u.port)
    throw Error('Unavailable source link.')
  window.open(u.href,'_blank','noopener,noreferrer')
}
// The request lasts only for this session. A suspended page must ask again.
let keepAwake=false, wakeLease=null, wakeRequest=0
async function syncWake() {
  const request=++wakeRequest
  if (!keepAwake || document.hidden) {
    const previous=wakeLease
    wakeLease=null
    await previous?.release()
    return
  }
  if (wakeLease && !wakeLease.released) return
  try {
    const lease=await navigator.wakeLock.request('screen')
    if(request!==wakeRequest || !keepAwake || document.hidden){await lease.release();return}
    wakeLease=lease
    lease.addEventListener('release',()=>{
      if(wakeLease!==lease)return
      wakeLease=null
      if(!document.hidden) {
        keepAwake=false
        inform('Screen lock resumed. Check device power settings.')
        if(device.open && one('#wake'))settings()
      }
    })
  } catch {
    if(request!==wakeRequest)return
    keepAwake=false
    throw Error('Cannot keep the screen awake on this device.')
  }
}
document.addEventListener('visibilitychange',()=>{
  if(keepAwake)syncWake().catch(error=>inform(error.message))
})
async function saveAndUpdate(){
  const ready=()=>writable && !writing && saved && localStorage.getItem(key)===saved
  if(!ready())throw Error('Check your active tabs and wait for this case to finish saving.')
  if(!navigator.onLine)throw Error('Reconnect before checking for an update.')
  if(!confirm('Save drafts on this device and reload Blood? Temporary location and dose confirmations will clear.'))return
  const current=state
  await persistSession(current)
  if(!ready())throw Error('Could not verify the saved case. Reload canceled.')
  const registration=await navigator.serviceWorker?.getRegistration('./')
  if(registration)await registration.update()
  if(!ready() || state!==current || !device.open)throw Error('Reload canceled. Check the saved case before trying again.')
  location.reload()
}
function settings() {
  popup('Blood')
  line(writing?'Saving changes…':writable?'Saved on this device.':'Temporary session. Export before closing.')
  line(offlineReady?'Offline app ready.':'Offline access depends on this browser and its storage settings.')
  if(navigator.wakeLock)option(keepAwake?'Allow screen to sleep':'Keep screen awake',async()=>{
    keepAwake=!keepAwake
    await syncWake()
    if(device.open && one('#wake'))settings()
  }).id='wake'
  if(location.protocol.startsWith('http'))option('Save drafts & update',saveAndUpdate)
  option('Training and renewal dates',credentials)
  option('Offline protocol manual',()=>manualPanel())
  option('Save case including drafts',()=>{device.close();send('hand:workspace')})
  option('Export all cases and drafts',()=>{device.close();send('archive:export')})
  option('Keyboard shortcuts',()=>{
    popup('Keyboard shortcuts')
    line('Use Tab and Shift + Tab to move between controls. Press Enter or Space to select. Escape closes the current dialog.')
    line('Alt + 1  Home   ·   Alt + 2  Vitals   ·   Alt + 3  Medications')
    line('Alt + 4  Timeline   ·   Alt + 5  Workup   ·   Alt + G  Field guide')
  })
  line('Simulation only. Use fictional data. Case files and browser storage are unencrypted.')
  option('Clear local data…',resetPanel)
}
let fixId=0
function handleDevice(n) {
  if(n.act==='guide:cert'){credentials().catch(e=>inform(e.message));return true}
  if(['guide:apple','guide:google','guide:call'].includes(n.act)){
    // Resolve only the public directory entry. Neither user coordinates nor
    // text from the encounter are permitted in outgoing links.
    const site=JSON.parse(packs.Facilities).find(d=>d.site_id===n.sub)
    if(!site||!site.address){inform('Directory entry unavailable.');return true}
    if(n.act==='guide:call'){
      const digits=site.phone.replace(/[^0-9]/g,'')
      if(digits.length===10 && confirm('Open the dialer for '+site.title+' at '+site.phone+'?'))location.href='tel:+1'+digits
      return true
    }
    const destination=encodeURIComponent(site.address)
    const link=n.act==='guide:apple'?'https://maps.apple.com/?daddr='+destination+'&dirflg=d':
        'https://www.google.com/maps/dir/?api=1&destination='+destination+'&travelmode=driving'
    window.open(link,'_blank','noopener,noreferrer')
    return true
  }
  if (n.act==='dir:clear' || n.act==='dir:manual')fixId++
  if(n.act==='retimeUTC') {
    popup('Correct timestamp')
    line('Use UTC. The original entry and correction time stay in the audit history.')
    const control=deviceInput('Observation date and time · UTC','datetime-local')
    control.step='1'
    control.value=new Date(Number(n.sub)).toISOString().slice(0,19)
    option('Apply corrected time',()=>{
      const stamp=Date.parse(control.value+'Z')
      if(!Number.isFinite(stamp)||stamp<=0||stamp>Date.now())throw Error('Choose a valid past time.')
      device.close(); send('retimeUTC',String(stamp))
    })
    return true
  }
  if(n.act==='dir:locate'){
    if(!navigator.geolocation){inform('Location unavailable. Enter coordinates manually.');return true}
    if (!confirm('Use your location once to sort facilities on this device? Coordinates are excluded from saves and reports.'))return true
    const original=JSON.parse(state).c.opened, id=++fixId
    navigator.geolocation.getCurrentPosition(pos=>{
      const current=JSON.parse(state)
      if(id===fixId && !document.hidden && current.c.opened===original && current.screen==='Library' &&
          current.section==='Facilities' && !current.item)
        send('dir:coordinates',pos.coords.latitude+','+pos.coords.longitude)
    },()=>inform('Position unavailable. Enter coordinates manually.'),{timeout:12000,maximumAge:0})
    return true
  }
  if(n.act==='guide:note'){facilityNote(n.sub).catch(e=>inform(e.message));return true}
  if (n.act==='guide:url') {try{openSource(n.sub)}catch(e){inform(e.message)};return true}
  if (n.act==='guide:pdf') {manualPanel(Number(n.sub)).catch(e=>line(e.message));return true}
  if (n.act==='device') {settings();return true}
  return false
}
addEventListener('keydown',e=>{
  if(!frame||promptBox.open||device.open||!e.altKey||e.ctrlKey||e.metaKey||e.repeat)return
  const action=({'1':'go:Overview','2':'go:Vitals','3':'go:Medication','4':'go:Timeline','5':'go:Workup','g':'guide:open'})[e.key.toLowerCase()]
  if(action){e.preventDefault();send(action)}
})

// A passphrase is only read on a deliberate save or unlock. Neither plaintext
// nor an unlocked note goes into a Blood session, export, URL or cache.
function deviceInput(label,type='text',size=160) {
  const box=document.createElement('label')
  box.textContent=label
  const field=document.createElement('input')
  field.type=type;field.maxLength=size;field.autocomplete='off'
  field.autocapitalize='off';field.spellcheck=false
  box.append(field);panel.append(box)
  return field
}
device.addEventListener('close',()=>{if(!device.open)panel.replaceChildren()})
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)return
  fixId++
  if(device.open)device.close()
  // Ephemeral coordinates are already stripped on disk. Hiding a tab must
  // never replace a newer committed workspace with an in-memory snapshot.
  if(frame?.resource==='Facilities')send('dir:clear','',0,false)
})
async function facilityNote(id) {
  if(!id||id.length>128)throw Error('A unique facility code is required.')
  popup('Private note · '+id)
  line('Stored only in this browser, separately from records. Use a unique passphrase of 12 or more characters. No password recovery. Fictional data only.')
  const pass=deviceInput('Passphrase','password',256)
  const field=deviceInput('Note · up to 160 characters')
  const key='facility-note:'+id
  const record=await storeValue(key)
  if(!pass.isConnected)return
  let unlocked=!record
  if(record) option('Unlock saved note',async()=>{
    const plain=await readNote(id,record,pass.value)
    if(!field.isConnected)return
    field.value=plain; unlocked=true
    pass.value=''
    setTimeout(()=>{
      if(field.isConnected){field.value=pass.value='';unlocked=false;device.close()}
    },30000)
    line('The note locks again in 30 seconds. Re-enter your passphrase to save changes.')
  })
  option('Save and lock',async()=>{
    if(!unlocked)throw Error('Unlock the saved note before editing it.')
    const ciphertext=await sealNote(id,field.value,pass.value)
    await storeValue(key,'put',ciphertext)
    if(field.isConnected){device.close();inform('Note locked on this device.')}
  })
  if(record)option('Remove saved note',async()=>{
    if(!confirm('Delete this local facility note?'))return
    await storeValue(key,'remove')
    device.close()
  })
}
function localDay(date) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
}
function certificateFile(card) {
  const name=card.name.replace(/[\\,;]/g,c=>'\\'+c).replace(/[\r\n]/g,' ')
  const dt=card.day.replace(/-/g,'')
  const text=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Blood//Local training calendar//EN',
    'BEGIN:VEVENT','UID:'+card.id+'@blood.local','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z/,'Z'),
    'DTSTART;VALUE=DATE:'+dt,'SUMMARY:Renew '+name,'BEGIN:VALARM','TRIGGER:-P30D','ACTION:DISPLAY',
    'DESCRIPTION:Renewal due in 30 days','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n')
  downloadBlob(new Blob([text],{type:'text/calendar'}),'Blood-renewal.ics')
}
async function credentials() {
  popup('Renewal dates')
  const msg=line('Store training and renewal dates on this device. Export a calendar reminder for an alert 30 days before the date.')
  const records=(await storeValue('renewals'))||[]
  if(!msg.isConnected)return
  const name=deviceInput('Credential','text',40), day=deviceInput('Renewal date','date')
  option('Save renewal',async()=>{
    if(!name.value.trim()||!day.value||!day.validity.valid)throw Error('Enter a credential and date.')
    const card={id:crypto.randomUUID(),name:name.value.trim(),day:day.value}
    await storeValue('renewals','put',records.concat(card))
    await credentials()
  })
  const then=new Date()
  then.setDate(then.getDate()+30)
  for(const card of records.sort((a,b)=>a.day.localeCompare(b.day))) {
    const due=card.day<localDay(new Date())?'Overdue · ':card.day<=localDay(then)?'Due soon · ':''
    line(due+card.name+' · '+card.day)
    option('Add to calendar',()=>certificateFile(card))
    option('Remove '+card.name,async()=>{
      if(confirm('Remove this renewal from Blood?')) {
        await storeValue('renewals','put',records.filter(c=>c.id!==card.id))
        await credentials()
      }
    })
  }
}

// Existing v1/v2 sessions remain readable. Keep fast synchronous saves for
// small charts. A large session is published only after its transaction
// commits and the previous tab's revision still matches.
const pointer='blood:idb:'
let queued=null, writing=false
function diskSnapshot(raw) {
  if(!raw.includes('"latitude"'))return raw
  const json=JSON.parse(raw)
  const guide=json.guide
  if(!guide || (!guide.latitude && !guide.longitude && !guide.glucose && !guide.review?.key))return raw
  // Location, glucose checks and regimen confirmations apply only to this live review.
  guide.latitude=guide.longitude=guide.glucose=''
  delete guide.review
  return JSON.stringify(json)
}
async function restoreSession() {
  saved=localStorage.getItem(key)
  state=saved||''
  if(!state.startsWith(pointer))return
  state=await storeValue(saved)
  if(!state || typeof state!=='string')throw Error('Missing local workspace.')
}
async function persistSession(raw) {
  queued=diskSnapshot(raw)
  if(writing)return
  writing=true
  try {
    while(queued!=null && writable) {
      const next=queued
      queued=null
      if(localStorage.getItem(key)!==saved){temporary('Another tab changed the saved session.');return}
      if(saved===next)continue
      const prior=saved
      if(next.length<1600000) {
        try {
          localStorage.setItem(key,next)
          saved=next
        }catch(error){if(error.name!=='QuotaExceededError')throw error}
      }
      if(saved!==next) {
        const token=pointer+crypto.randomUUID()
        await storeValue(token,'put',next)
        if(localStorage.getItem(key)!==prior){
          temporary('Another tab changed the saved session.')
          await storeValue(token,'remove')
          return
        }
        localStorage.setItem(key,token)
        saved=token
      }
      if(prior?.startsWith(pointer))storeValue(prior,'remove').catch(()=>{})
    }
  }catch{temporary('Browser storage unavailable or full.')}
  finally{writing=false;schedule()}
}
addEventListener('beforeunload',ev=>{
  if(writing){ev.preventDefault();ev.returnValue=''}
})
const enc=new TextEncoder();
async function localKey(pass,salt){
 const key=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function sealNote(id,value,pass){
 if(!value.trim()||value.length>160||pass.trim().length<12)throw Error('Use a note up to 160 characters and a passphrase of at least 12 characters.');
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const content=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},await localKey(pass,salt),enc.encode(value));
 return {v:1,salt:[...salt],iv:[...iv],data:[...new Uint8Array(content)]};
}
async function readNote(id,record,pass){
 try{
  if(record.v!==1)throw Error();
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(record.iv),additionalData:enc.encode(id)},await localKey(pass,new Uint8Array(record.salt)),new Uint8Array(record.data));
  return new TextDecoder().decode(raw);
 }catch{throw Error('Could not unlock. Check the passphrase or replace the note.');}
}

function resetPanel(){
  popup('Clear Blood on this device')
  line('This removes all Blood cases, drafts, settings, private notes, renewal dates and the local manual from this browser. Downloaded files and the offline app stay available.')
  const check=deviceInput('Type CLEAR to continue','text',5)
  option('Delete local Blood data',async()=>{
    if(check.value!=='CLEAR')throw Error('Type CLEAR to confirm.')
    if(writing || !writable || saved!==localStorage.getItem(key))throw Error('Check your active tabs and wait for saves to finish before clearing.')
    if(!confirm('Delete Blood cases and local settings permanently?'))return
    await new Promise((resolve,reject)=>{
      const db=indexedDB.open('blood.local.v1',1)
      db.onupgradeneeded=()=>db.result.createObjectStore('device')
      db.onerror=()=>reject(Error('Device database unavailable.'))
      db.onsuccess=()=>{
        const tx=db.result.transaction('device','readwrite')
        tx.onabort=()=>{db.result.close();reject(Error('Clear failed.'))}
        tx.oncomplete=()=>{db.result.close();resolve()}
        if(localStorage.getItem(key)!==saved){tx.abort();return}
        tx.objectStore('device').clear()
      }
    })
    if(localStorage.getItem(key)!==saved)throw Error('Another tab changed the workspace. Its new case was retained.')
    writable=false
    localStorage.removeItem(key)
    location.reload()
  })
}

// Preserve v59's optional navigation tool. Only fixed routes and anchors are
// exposed. Tool calls never return case contents or accept chart actions.
function registerNavigation(){
  if(!document.modelContext?.registerTool)return
  const routes=new Map([
    ['Overview',['Overview']],['Timeline',['Timeline']],['Medication entry',['Medication']],
    ['History',['Patient','history']],['Primary survey',['Workup',null,'exam:tab:1']],
    ['Diagnostics',['Library',null,'section','Diagnostics']],
    ['Physical assessment',['Workup',null,'exam:tab:2']],['Vitals',['Vitals']],
    ['Investigations',['Handoff','care:new:2']],['Clinical problems',['Handoff','care:new:5']],
    ['Management',['Treatment']],['Operations',['Operations']],
    ['Reassessment',['Handoff','care:new:1']],['Encounter record',['Handoff']],
    ['Narrative',['Handoff','care:new:3']],['Handoff',['Handoff','hand:edit']],
    ['Medication calculator',['Calculator']],['Patient weight',['Patient','weight']],
    ['Interventions',['Resuscitation']],['Finish details',['Handoff','reviewWork']],
    ['H’s & T’s',['Resuscitation','f:49']],['Post-ROSC',['Resuscitation','case:form:7']],
    ['Reference',['Library',null,'section','Guide']]
  ])
  const tool={
    name:'open_record_section',title:'Open record section',
    description:'Navigate to a Blood workspace without recording an event.',
    inputSchema:{type:'object',properties:{section:{type:'string',enum:[...routes.keys()]}},required:['section'],additionalProperties:false},
    annotations:{readOnlyHint:false,untrustedContentHint:false},
    execute(request){
      if(!request || Object.keys(request).length!==1 || !Object.hasOwn(request,'section') || !routes.has(request.section))
        throw Error('Unknown section.')
      if(promptBox.open || device.open)throw Error('Finish or cancel the open dialog first.')
      const [screen,target,tab,value]=routes.get(request.section)
      send('go:'+screen)
      if(frame.section!==screen)throw Error('Unable to open that section.')
      if(tab)send(tab,value)
      const node=target && frame.nodes.find(n=>n.act===target)
      scrollTo(0,node?Math.max(0,node.y*scale-100):0)
      return {section:request.section}
    }
  }
  try{Promise.resolve(document.modelContext.registerTool(tool)).catch(()=>{})}catch{}
}
