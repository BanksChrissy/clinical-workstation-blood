// A tile selects one observation (including inseparable parts such as a
// glucose unit). Field indices always point back to the native form schema.
let subCatalog
const medLabels={
  'f:33':'Name','drug:status':'Status','drug:delivery':'Delivery','f:37':'Indication / reason',
  'f:34':'Dose & unit','f:35':'Route','f:40':'Ordered dose','drug:x:c':'Concentration',
  'drug:x:time':'Administration time',weight:'Weight & basis','drug:x:response':'Response'
}
const medOrder=['f:33','drug:status','f:34','f:35','drug:delivery','f:37','weight','f:40','drug:x:time','drug:x:response']
function partList(def){
  const parts=[],used=new Set()
  const add=(label,indices)=>{
    const slots=indices.filter(i=>i>=0&&!used.has(i))
    if(!slots.length)return
    slots.forEach(i=>used.add(i))
    parts.push({id:def.id+'#'+slots[0],parent:def.id,label,slots,icon:def.icon,tone:def.tone})
  }
  if(def.vital){
    if(def.id!=='vitals')add(def.label,def.fields.map((_,i)=>i))
    return parts
  }
  if(def.id==='note'||def.id==='custom'||def.id.startsWith('region/')){
    add(def.label,def.fields.map((_,i)=>i))
    return parts
  }
  if(def.medication){
    const ids=def.fields.map(f=>f.act)
    for(const act of [...medOrder,...ids]){
      const i=ids.indexOf(act)
      if(i<0||used.has(i))continue
      const partner={'f:34':'f:42',weight:'f:15','drug:x:c':'drug:x:cu'}[act]
      add(medLabels[act]||def.fields[i].label,[i,ids.indexOf(partner)])
    }
    return parts
  }
  def.fields.forEach((f,i)=>{
    let label=f.status?'Worksheet status':f.label
    if(def.id==='ecg'&&i===1)label='Lead findings'
    add(label,[i])
  })
  return parts
}
function subBlocks(){
  if(subCatalog)return subCatalog
  const catalog=freeDefinitions(),parts=new Map()
  const priority=['med','proc','assessment','ecg','arrest','note','custom','patient','primary','symptoms','form/14']
  const defs=[...catalog.values()].filter(def=>def.vital).concat(
    priority.map(id=>catalog.get(id)).filter(Boolean),
    [...catalog.values()].filter(d=>!d.vital&&!priority.includes(d.id)))
  for(const d of defs){
    // Sections are aliases for slots already listed in the full worksheet.
    // Use one canonical parent so picking from two sections creates one entry.
    if(d.id==='sheet/3'||d.id.startsWith('patient/')||/^(sheet|ops)\/\d+\//.test(d.id))continue
    const heading=d.vital?'Vitals':d.target==='note'?'Notes':d.label.replace(/ · Full$/,'')
    const group=d.vital?'Vitals':d.group==='Quick entry'?heading:d.group
    for(const part of partList(d)){
      const fields=part.slots.map(i=>d.fields[i])
      const detail=fields.map(f=>[f.label,f.section].filter(Boolean).join(' ')).join(' ')
      const text=[heading,part.label,detail,d.keywords,group].join(' ')
      parts.set(part.id,{...part,heading,group,search:partText(text),name:partText(part.label+' '+detail)})
    }
  }
  subCatalog=parts
  return parts
}
function partText(s){return s.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()}
function partButton(part,cls='freeTile'){
  return freeButton('data-part="'+htmlText(part.id)+'"',part.label,part.icon,cls,'data-tone="'+part.tone+'"')
}
function freeResults(query=''){
  const all=[...subBlocks().values()]
  const words=partText(query).split(' ').filter(Boolean)
  const matches=all.filter(p=>words.length?words.every(w=>p.search.includes(w)):!freeCategory||p.group===freeCategory)
  if(words.length){
    const rank=p=>words.reduce((n,w)=>n+Number(p.name.includes(w))+2*Number(partText(p.label)===w),0)
    matches.sort((a,b)=>rank(b)-rank(a))
  }
  const groups=new Map()
  for(const part of matches){
    if(!groups.has(part.heading))groups.set(part.heading,[])
    groups.get(part.heading).push(part)
  }
  const browsing=words.length||freeCategory
  const browse=browsing?groupTitle(matches.length+' '+(matches.length===1?'match':'matches'),
    freeButton('data-free="all"','All fields','Back','inlineBtn')):
    '<div class="partTabs" role="group" aria-label="Filter by form">'+[...new Set(all.map(p=>p.group))].map(group=>
      freeButton('data-category="'+htmlText(group)+'"',group,'','')).join('')+'</div>'
  const html=[...groups].map(([heading,items])=>{
    const grid=items.map(p=>partButton(p)).join('')
    return '<section class="partSection" aria-label="'+htmlText(heading)+'">'+groupTitle(htmlText(heading))+
      '<div class="freeTiles">'+grid+'</div></section>'
  }).join('')
  return browse+(html||'<p class="hint">No matching fields. Try another name.</p>')
}
function freeSearchBar(contents=''){
  return '<div class="toolSearch">'+glyph('Search')+'<input id="freeSearch" type="search" autocomplete="off" autocorrect="off" placeholder="Search all sub-blocks" aria-label="Search all sub-blocks">'+
    '<button data-free="all" type="button" aria-label="Clear search" hidden>'+glyph('Close',19)+'</button></div><div id="freeResults">'+contents+'</div>'
}
function updatePartResults(query){
  const search=el('freeSearch')
  const open=freePicking||!freeBlocks.length||!!query.trim()
  el('freeResults').innerHTML=open?freeResults(query):''
  search.nextElementSibling.hidden=!query
  if(el('freeStack'))el('freeStack').hidden=open
  const footer=desk.querySelector('.freeFooter')
  if(footer)footer.hidden=open
  const intro=el('stackHint')
  if(intro)intro.hidden=open
  scrollTo(0,0)
}
function freeLibraryView(){
  freeCategory=''
  const cancel=freeBlocks.length?freeButton('data-free="cancel"','Cancel','Close','inlineBtn'):''
  return fastHeading(freeBlocks.length?'Add sub-block':'Freestyle','Freestyle','violet',cancel)+
    freeSearchBar(freeResults())
}
function attachPart(id,targetIndex){
  const part=subBlocks().get(id)
  if(!part)return
  const i=targetIndex??freeBlocks.length-1
  const row=freeBlocks[i]
  if(row?.id===part.parent&&row.selected&&!row.legacy&&!row.folded&&
      part.slots.every(j=>!row.selected.includes(j))){
    row.selected.push(...part.slots)
    freePicking=false
    saveFreeDraft()
    renderFreestyle()
    desk.querySelector('[data-block="'+i+'"] [data-free-field="'+part.slots[0]+'"]')?.scrollIntoView({block:'center'})
  }else appendBlock(part.parent,part.slots)
}
function entryShortcuts(def,row){
  if(!row.selected||def.vital||row.legacy)return ''
  const missing=partList(def).filter(p=>p.slots.every(j=>!row.selected.includes(j)))
  if(!missing.length)return ''
  const buttons=parts=>'<div class="partExtras">'+parts.map(p=>freeButton('data-part="'+htmlText(p.id)+'"',p.label,'Add','partPlus')).join('')+'</div>'
  const top=def.medication?missing.filter(p=>medOrder.includes(def.fields[p.slots[0]].act)).slice(0,6):[]
  const rest=missing.filter(p=>!top.includes(p))
  return (top.length?buttons(top):'')+(rest.length?'<details class="addParts"><summary>'+
    (top.length?'More medication fields':'Add to this entry')+glyph('Fold',17)+'</summary>'+buttons(rest)+'</details>':'')
}
