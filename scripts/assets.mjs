// One-way build-time extraction. No v59 UI or scripts ship as executable code.
import {readFileSync, writeFileSync, readdirSync, mkdirSync} from 'node:fs'
import {treatmentWorksheetRows, clinicalWorksheetTypes, treatmentSheetDefinitions, operationsWorksheetTypes} from '../reference/v59/treatment-sheet.mjs'
import {agencyTopics, agencySources} from '../reference/v59/agency-topics.mjs'
import {diagnosticPathways, diagnosticTools, firstPass} from '../reference/v59/diagnostics-data.mjs'
const root = new URL('../reference/v59/', import.meta.url)
const read = name => JSON.parse(readFileSync(new URL(name,root),'utf8'))
const rows = (dir,prefix) => readdirSync(new URL(dir+'/',root)).filter(n=>n.startsWith(prefix)&&n.endsWith('.json')).sort().map(n=>read(dir+'/'+n))
const assets={}
const pretty=key=>key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase())
function prose(o) {
  if (Array.isArray(o)) return o.map(prose).join('\n')
  if (o && typeof o==='object') return Object.entries(o).filter(([k,v])=>k!=='id' && v!=null && v!=='').map(([k,v])=>pretty(k)+' · '+prose(v)).join('\n')
  return String(o??'')
}
const doc=(title,sub,body,tags='')=>({title,sub,body,tags})
function put(name,records) {
  assets[name]=JSON.stringify(records)
  console.log(name,records.length)
}
import {treatmentQuickFieldLabels} from '../reference/v59/treatment-catalogue.mjs'
import {treatmentSheetCategories} from '../reference/v59/treatment-sheet.mjs'
import {operationsCategories, operationsQuickOptions} from '../reference/v59/operations-catalogue.mjs'
// Same focused row fields as quickRowFields in treatment-sheet.mjs. Only
// labels, choices and validation constraints cross into the Blood renderer.
const quickRows = {
  'Intubation': ['Device / technique','Result'],
  'Needle decompression': ['Side','Site','Result','Observed response'],
  'Supraglottic airway': ['Device / technique','Device size','Result'],
  'Defibrillation': ['Delivery status','Time','Energy actually delivered (J)','Pre-delivery rhythm'],
  'Synchronized cardioversion': ['Delivery status','Time','Energy actually delivered (J)','Synchronization','Pre-delivery rhythm'],
  'Transcutaneous pacing': ['Observation type','Rate (beats/min)','Output (mA)','Electrical capture','Mechanical capture'],
  '12-lead ECG': ['Acquisition status','Acquisition time','Transmission status'],
  'Hemorrhage control': ['Method','Side','Site','Tourniquet application time','Hemostasis observation']
}
for(const kind of ['Treatment','Operations']){
 const sheets = clinicalWorksheetTypes.filter(n=>operationsWorksheetTypes.includes(n)===(kind==='Operations')).map(title=>{
  const src=treatmentSheetDefinitions[title]
  const ops=operationsQuickOptions.find(o=>o.kind===title)
  const category=treatmentSheetCategories.find(c=>c.types.includes(title))?.label ||
    operationsCategories.find(c=>c.id===ops?.category)?.label || 'Policy review'
  const spec=(f,section,core)=>({
    section,label:f.label,kind:f.type,opts:(f.options||[]).map(String),hint:f.hint||'',
    low:String(f.min??''),high:String(f.max??''),integer:Boolean(f.integer),positive:Boolean(f.positive),
    choices:(f.choices||f.presets||[]).map(String),multi:f.choiceMode==='multiple',quick:core.includes(f.label)
  })
  const rows=treatmentWorksheetRows(title).map(r=>{
    const primary=r.key!=='Reassessments' && r.quick!==false
    const core=(primary && quickRows[title]) || r.core || []
    return {label:r.label||r.key,primary,fields:r.fields.map(f=>spec(f,r.label||r.key,core))}
  })
  const context=rows.some(r=>r.primary)?['Care status','Procedure time','Care time','Indication / goal','Rhythm / clinical context','Symptoms / acquisition context','Injury / bleeding findings','Device / pads','Access result','Procedure result']:[]
  const quick=(treatmentQuickFieldLabels[title]||src.quickFields||[]).filter(label=>!context.includes(label))
  const fields=src.sections.flatMap(s=>s.fields.map(f=>spec(f,s.title||'',quick)))
  return {title,sub:src.description,category,fields,rows}
 })
 put(kind,sheets)
}
import {medicationCatalog} from '../reference/v59/med-catalog.mjs'
import {countyDoseLevel,countyFormularyPage} from '../reference/v59/county-dose.mjs'
import {sourcePages} from '../reference/v59/county-tools.mjs'
import {agencyTopicsForWorksheet, isAgencyMedication} from '../reference/v59/agency-context.mjs'
const proto=read('protocols.json')
const fac=read('facilities.json')
const byPage=page=>proto.items.findIndex(p=>p.page<=page && p.end>=page)
const pageLink=page=>{
  const idx=byPage(page)
  if(idx<0) throw Error('Page missing '+page)
  const p=proto.items[idx]
  return {label:p.title, caption:p.category+'   /   p. '+page, to:'Protocols', id:idx+1}
}
const ext=(label,url)=>({label,url})
const specials={63:'Stroke',29:'STEMI/PCI',25:'Burn',87:'Burn',129:'Peds',135:'Trauma',131:'Public intoxication',39:'L&D',41:'L&D',43:'L&D',97:'Peds'}
const groups=['Adult','Pediatric']
const roleLabel=(name,group,row)=>countyDoseLevel(name,group,row)||'Check scope'
const sourceList=(m,mode)=>[...new Set(m[mode].flatMap(sourcePages))]
const cardLink=(i,mode='')=>({label:medicationCatalog[i].name,caption:'Drug card',to:'Drug cards',id:i+1,mode})
put('Protocols',proto.items.map(x=>{
  const range=x.page===x.end?'p. '+x.page:'pp. '+x.page+'–'+x.end
  const tags=[x.keywords,x.summary,...Array.from({length:x.end-x.page+1},(_,i)=>x.page+i)].join(' ')
  const body=[x.summary,x.scope?'Scope   /   '+x.scope:'','SNHD · '+proto.edition+' · '+range,'Index summary only. Check the full pathway and current directives.'].filter(Boolean).join('\n\n')
  const links=[ext('SNHD PDF   ·   '+range,x.url)]
  if(x.updateUrl) links.push(ext('MAB update',x.updateUrl))
  for(const [i,m] of medicationCatalog.entries()) {
    if(countyFormularyPage(m.name)===x.page) {links.push(cardLink(i));continue}
    for(const mode of groups) {
      if(groups.includes(x.category)&&mode!==x.category) continue
      if(sourceList(m,mode).some(p=>p>=x.page&&p<=x.end)) links.push(cardLink(i,mode))
    }
  }
  links.push(...x.related.map(pageLink))
  return {...doc(x.title,x.category+'   /   '+range,body,tags),category:x.category,page:x.page,end:x.end,links,specialty:specials[x.page]||''}
}))
put('Facilities',fac.facilities.map(f=>{
  const directory=fac.sources[f.type]
  const links=[ext('SNHD directory   ·   '+fac.dates[f.type],directory)]
  if(f.phoneSource!==f.type && fac.sources[f.phoneSource])links.push(ext('Phone source',fac.sources[f.phoneSource]))
  links.push(pageLink(f.type==='alternate'&&!f.tags.includes('Remote ED')?131:134))
  for(const [tag,page] of [['Peds',129],['Trauma',135],['Stroke',63]]) if (f.tags.includes(tag)) links.push(pageLink(page))
  if (f.coordinateSource) links.push(ext('Location source',f.coordinateSource))
  const body=[f.trauma,f.note,fac.notice,'Directory snapshot '+fac.checked,
    f.coordinateSource?'Approximate campus location.':'No map coordinates on file.'].filter(Boolean).join('\n')
  return {...doc(f.name,[f.code,f.suffix,f.type,...f.tags].filter(Boolean).join('  ·  '),body,[f.aliases,f.address,f.trauma,f.phone,f.tags.includes('LVO')?'NIR':''].join(' ')),code:f.code,site_id:f.id,address:f.address,phone:f.phone,lat:f.lat??0,lng:f.lng??0,category:f.type,labels:f.tags,links}
}))
put('Agency',agencyTopics.map(t=>{
  const links=[]
  const body=t.blocks.map(b=>{
    const src=agencySources[b.source]
    if(src.url) {
      const page=b.page||b.pages.match(/\d+/)?.[0]
      const url=src.url+(page?'#page='+page:'')
      if(!links.some(l=>l.url===url))links.push(ext(src.label+'   ·   '+b.pages,url))
    }
    return [src.name,src.date,b.pages,...(src.review?['Review questions only. Confirm current local policy.']:[]),...b.lines].join('\n')
  }).join('\n\n')
  const labels=clinicalWorksheetTypes.filter(title=>agencyTopicsForWorksheet(title).includes(t.id))
  if(['controlled','waste'].includes(t.id))labels.push(...medicationCatalog.filter(m=>isAgencyMedication({Drug:m.name})).map(m=>m.name))
  return {...doc(t.title,'AMR / MedicWest   ·   '+[...new Set(t.blocks.map(b=>agencySources[b.source].label))].join(' · '),body,t.id+' '+t.tags+' '+labels.join(' ')),code:t.id,labels,links}
}))
put('Diagnostics',diagnosticPathways.map(({id,title,category,...rest})=>doc(title,category,prose(rest))))
put('Tools', [...diagnosticTools,...firstPass].map(({id,title,name,tier,...rest})=>doc(title||name,tier||'First pass',prose(rest))))
// Preserve the original chapter numbers used by existing bookmarks. Append
// assessment and supporting pages so all 362 source pages can be read offline.
const parts=rows('reference-pack','part-')
const chapters=parts.flatMap(x=>x.chapters).map(x=>doc(x.title,x.id+'   /   '+x.category,
  x.pages.map(p=>p.text).join('\n\n'),x.id+' '+x.pages.map(p=>'reference page '+p.page).join(' ')))
for (const [key,category] of [['assessment','Assessment'],['supplements','Supplement']]) {
  for(const {page,text} of parts.flatMap(p=>p[key]).sort((a,b)=>a.page-b.page)){
    const lines=text.split('\n').map(x=>x.trim()).filter(x=>x&&!/^\d+$/.test(x))
    const title=(lines[1]||lines[0]||category).split(/\s{3,}/)[0].trim()
    chapters.push(doc(title,category+'   /   Reference page '+page,text,category+' '+lines[0]))
  }
}
put('Chapters',chapters)
put('Drug cards',medicationCatalog.map(m=>{
  const page=countyFormularyPage(m.name)
  const links=page?[pageLink(page), pageLink(180)]:[]
  for(const mode of groups)for(const p of sourceList(m,mode)) {
    if(p>=120 || (mode==='Adult'?p<72:p>=72))links.push({...pageLink(p),mode})
  }
  if(isAgencyMedication({Drug:m.name}))for(const id of ['controlled','waste']) {
    const i=agencyTopics.findIndex(t=>t.id===id)
    links.push({label:agencyTopics[i].title,caption:'AMR / MedicWest',to:'Agency',id:i+1})
  }
  const terms=groups.flatMap(g=>m[g].flatMap(r=>[r.label,...r.routes,...sourcePages(r)])).join(' ')
  const levels=groups.map(mode=>m[mode].map(r=>roleLabel(m.name,mode,r)+'   /   '+r.label).join('\n'))
  const sub=page?'SNHD   /   formulary p. '+page:groups.some(g=>sourceList(m,g).length)?'SNHD   /   pathway':'Supplemental or manual'
  return {...doc(m.name,sub,'',terms),category:sub.startsWith('SNHD')?'SNHD':'Other',links,labels:levels}
}))
const index=[]
for (const category of ['Protocols','Drug cards','Facilities','Agency','Diagnostics','Tools','Chapters']) {
  JSON.parse(assets[category]).forEach(({title,sub,tags,page,end}, i)=>{
    index.push({...doc(title,sub,'',tags),category,code:String(i+1),page,end})
  })
}
index[0].links=[
  ext('Protocol index',proto.listing),ext('July change list',proto.changes),ext('Medical Advisory Board',proto.mab),
  ext('Receiving facilities',fac.sources.directory),ext('Hospital directory',fac.sources.hospital),
  ext('Alternate destinations',fac.sources.alternate),ext('Trauma system',fac.sources.trauma),
  ext('OpenStreetMap attribution',fac.sources.attribution)
]
put('Guide',index)
const codes=rows('data/icd10','codes-').flat()
assets.Codes=codes.map(([code,title,short,flag])=>[code.length>3?code.slice(0,3)+'.'+code.slice(3):code,title,flag,short].join('\t')).join('\n')
console.log('Codes',codes.length)
mkdirSync('build',{recursive:true})
writeFileSync('build/assets.json',JSON.stringify(assets))
