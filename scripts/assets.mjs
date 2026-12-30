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
const proto=read('protocols.json')
put('Protocols',proto.items.map(x=>doc(x.title,x.category+'   /   p. '+x.page, x.summary+'\n\nEdition '+proto.edition+'   /   pp. '+x.page+'–'+x.end+'\n'+x.url,x.keywords)))
const fac=read('facilities.json')
put('Facilities',fac.facilities.map(f=>({...doc(f.name,[f.code,f.type,...f.tags].join('  ·  '),[f.address,f.phone,f.trauma,f.note,'',fac.notice,'Directory snapshot '+fac.checked].filter(Boolean).join('\n'),f.aliases),code:f.code,lat:f.lat??0,lng:f.lng??0,category:f.type})))
put('Agency',agencyTopics.map(t=>doc(t.title,'AMR / MedicWest   ·   v59',t.blocks.map(b=>[agencySources[b.source]?.name||b.source,b.pages,...b.lines].join('\n')).join('\n\n'),t.tags)))
put('Diagnostics',diagnosticPathways.map(({id,title,category,...rest})=>doc(title,category,prose(rest))))
put('Tools', [...diagnosticTools,...firstPass].map(({id,title,name,tier,...rest})=>doc(title||name,tier||'First pass',prose(rest))))
put('Chapters',rows('reference-pack','part-').flatMap(x=>x.chapters).map(x=>doc(x.title,x.id+'   /   '+x.category,x.pages.map(p=>p.text).join('\n\n'),x.id)))
import {medicationCatalog} from '../reference/v59/med-catalog.mjs'
put('Drug cards', medicationCatalog.map(m=>doc(m.name,'Medication reference','',
  [...m.Adult,...m.Pediatric].map(r=>r.label).join(' '))))
const index=[]
for (const category of ['Protocols','Drug cards','Facilities','Agency','Diagnostics','Tools','Chapters']) {
  JSON.parse(assets[category]).forEach(({title,sub,tags}, i)=>{
    if (category==='Protocols') {
      const {page,end}=proto.items[i]
      for (let p=Number(page);p<=Number(end);p++) tags+=' '+p
    }
    index.push({...doc(title,sub,'',tags),category,code:String(i+1)})
  })
}
put('Guide',index)
const codes=rows('data/icd10','codes-').flat()
assets.Codes=codes.map(([code,title])=>[code.length>3?code.slice(0,3)+'.'+code.slice(3):code,title].join('\t')).join('\n')
console.log('Codes',codes.length)
mkdirSync('build',{recursive:true})
writeFileSync('build/assets.json',JSON.stringify(assets))
