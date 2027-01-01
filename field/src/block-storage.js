// The local snapshot and the two drafts backups carry an optional extension.
// The engine, recorded-only backups and handoffs never receive unfinished blocks.
let freeBlocks=[], freeOpen=false
let freeArchives=[], savedFreeOpen=false

function blockDrafts(archives,local){
  if(!freeBlocks.length && !archives.some(stack=>stack.length) && !(local && freeOpen))return
  const drafts={version:2,current:freeBlocks,archives}
  if(local)drafts.open=freeOpen
  return drafts
}

function unpackBlockDrafts(data,count){
  const invalid=()=>{throw Error('Invalid Freestyle drafts.')}
  const stack=blocks=>{
    if(!Array.isArray(blocks))invalid()
    return blocks.map(block=>{
      if(!block || typeof block.id!=='string' || !block.id ||
         (block.time!==undefined && typeof block.time!=='string') ||
         !Array.isArray(block.values) || !block.values.every(v=>typeof v==='string') ||
         typeof block.folded!=='boolean')invalid()
      const row={id:block.id,time:block.time||'',values:block.values,folded:block.folded}
      if(block.selected!==undefined){
        if(!Array.isArray(block.selected)||!block.selected.length||
           !block.selected.every(i=>Number.isInteger(i)&&i>=0&&i<row.values.length)||
           new Set(block.selected).size!==block.selected.length)invalid()
        row.selected=block.selected
      }
      if(block.legacy||data.version===1&&/^(med$|proc$|assessment$|arrest$|ecg$|score\/|region\/|care\/|symptoms$)/.test(row.id))row.legacy=true
      return row
    })
  }
  if(data===undefined)return {current:[],archives:Array.from({length:count},()=>[])}
  if(!data || ![1,2].includes(data.version) || !Array.isArray(data.archives) || data.archives.length!==count)invalid()
  return {current:stack(data.current),archives:data.archives.map(stack),open:data.open===true}
}

function diskSnapshot(raw){
  // Keep the existing removal of ephemeral coordinates and review confirmations.
  const clean=engineSnapshot(raw)
  savedFreeOpen=freeOpen
  const drafts=blockDrafts(freeArchives,true)
  if(!drafts)return clean
  const session=JSON.parse(clean)
  session.bloodFreestyle=drafts
  return JSON.stringify(session)
}

function restoreBlockDrafts(raw){
  const session=raw?JSON.parse(raw):{}
  const drafts=unpackBlockDrafts(session.bloodFreestyle,session.archives?.length||0)
  freeBlocks=drafts.current
  freeArchives=drafts.archives
  savedFreeOpen=freeOpen=!!drafts.open
  if(!session.bloodFreestyle)return raw
  delete session.bloodFreestyle
  return JSON.stringify(session)
}

function readBlockImport(raw){
  let json
  try{json=JSON.parse(raw)}catch{return {raw}} // The engine reports unrecognized files.
  const all=json?.format==='blood-full-workspace'
  if(!all && json?.format!=='blood-workstation-drafts')return {raw}
  const count=all && Array.isArray(json.session?.archives)?json.session.archives.length:0
  const drafts=unpackBlockDrafts(json.bloodFreestyle,count)
  if(json.bloodFreestyle){
    delete json.bloodFreestyle
    raw=JSON.stringify(json)
  }
  return {raw,...drafts}
}

function syncBlockSession(act,raw,next,incoming){
  if(next.export_name && (act==='hand:workspace' || act==='archive:export')){
    const drafts=blockDrafts(act==='archive:export'?freeArchives:[],false)
    if(drafts){
      const backup=JSON.parse(next.content)
      backup.bloodFreestyle=drafts
      next.content=JSON.stringify(backup)
    }
  }
  // Archives use station indices, never timestamps. Copies may have identical
  // case IDs. A full import prepends its own archives before those retained.
  const drop=act.startsWith('confirm:drop:')
  const restore=act.startsWith('confirm:restore:')
  if(!drop && !(next.reset && (restore || act==='confirm:new' || act==='import')))
    return savedFreeOpen!==freeOpen
  const after=JSON.parse(next.state)
  const i=Number(act.split(':')[2])
  if(drop){
    if(after.archives.length!==freeArchives.length-1)return false
    freeArchives.splice(i,1)
    return true
  }
  const archives=freeArchives.slice()
  const active=restore?archives.splice(i,1)[0]:incoming?.current||[]
  if(incoming?.archives)archives.unshift(...incoming.archives)
  if(after.archives.length===archives.length && freeBlocks.length){
    // The station skips a blank case. A Freestyle-only draft is still a case
    // to restore, so retain its stripped workspace without nesting archives.
    if(archives.length>=20)throw Error('Case archive full. Your current draft is unchanged. Free a case slot before continuing.')
    const old=JSON.parse(engineSnapshot(raw))
    old.archives=[]
    old.archived_forms=[]
    after.archives.push(old.c)
    after.archived_forms.push(JSON.stringify(old))
    next.state=JSON.stringify(after)
  }
  if(after.archives.length===archives.length+1)archives.push(freeBlocks)
  if(after.archives.length!==archives.length || !active)throw Error('Could not match drafts to cases.')
  freeBlocks=active
  freeArchives=archives
  freeOpen=false
  return true
}
