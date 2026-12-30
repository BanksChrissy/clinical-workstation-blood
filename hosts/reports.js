// The Blood engine selects and orders the contents. This adapter only
// typesets them locally. Throw before downloading if the browser's Unicode
// print path is needed, never silently drop a character from an entry.
async function saveReport(name, text) {
  const { PDFDocument, StandardFonts, rgb } = window.PDFLib
  const doc = await PDFDocument.create()
  const [regular,bold,symbol] = await Promise.all(
    [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.Symbol]
      .map(font => doc.embedFont(font)))
  const logo = typeof bloodMark !== 'undefined' ? await doc.embedPng(bloodMark.src) : null
  const title = name.startsWith('audit-') ? 'Encounter audit'
    : name.startsWith('reviewed-') ? 'Reviewed handoff'
    : name.startsWith('handoff-') ? 'Handoff' : 'Clinical record'
  doc.setTitle('Blood · ' + title)
  doc.setSubject('Fictional case only')
  doc.setCreator('Blood')
  const stamp = new Date().toISOString().slice(0,16).replace('T',' ') + ' UTC'
  const ink=rgb(.07,.16,.23), dim=rgb(.3,.4,.47), teal=rgb(.01,.36,.34)
  const line=rgb(.8,.86,.89), tint=rgb(.92,.96,.96), red=rgb(.66,.1,.17)
  const left=42, right=570, bottom=56
  const winAnsi=new Set(regular.getCharacterSet()), symbols=new Set(symbol.getCharacterSet())
  const widths=new Map()
  let page, y, section='', inset=0

  function put(value, x, baseline, size=10.5, font=regular, color=ink) {
    if (value) page.drawText(value, {x,y:baseline,size,font,color})
  }
  function flushRight(value, baseline, size, font, color) {
    put(value, right-font.widthOfTextAtSize(value,size), baseline, size, font, color)
  }
  function rule(at) {
    page.drawLine({start:{x:left,y:at},end:{x:right,y:at},color:line,thickness:0.65})
  }
  function addPage(continued=true) {
    page=doc.addPage([612,792])
    if (logo) page.drawImage(logo,{x:left,y:728,width:32,height:32})
    const x=left+(logo?42:0)
    put('Blood',x,744,17,bold)
    put('FICTIONAL CASE ONLY',x,730,8,bold,red)
    flushRight(title,744,16,bold,ink)
    flushRight(stamp,730,9,regular,dim)
    rule(716)
    y=697
    if (continued && section) {
      put(section+'   /   continued',left,y,9,bold,teal)
      y-=21
    }
  }
  function heading(label) {
    if (y<bottom+68) addPage(false)
    section=label
    inset=0
    page.drawRectangle({x:left,y:y-10,width:right-left,height:25,color:tint})
    page.drawRectangle({x:left,y:y-10,width:3,height:25,color:teal})
    put(label,left+10,y-1,11,bold,teal)
    y-=29
  }

  // Use unkerned advances, matching PDF text operators. Group adjacent
  // letters so ordinary prose stays searchable, including in long notes.
  function glyph(char,font) {
    const key=(font===bold?'b':'r')+char
    if (widths.has(key)) return widths.get(key)
    const point=char.codePointAt(0)
    let size=10.5, dy=0
    if (point>=0x2080 && point<=0x2089) {
      char=String(point-0x2080)
      size=7.6
      dy=-2
    } else if (!winAnsi.has(point)) {
      if (!symbols.has(point)) throw Error('The system print dialog is needed for this alphabet.')
      font=symbol
    }
    const result={char,font,size,dy,width:font.widthOfTextAtSize(char,size)}
    widths.set(key,result)
    return result
  }
  function paragraph(value, x, font, color) {
    let row=[], advance=0, breakAt=-1
    const emit=()=>{
      if (y<bottom) addPage()
      let run='', from=x, cursor=x, previous
      const flush=()=>{
        if (run) put(run,from,y+previous.dy,previous.size,previous.font,color)
        run=''
        from=cursor
      }
      for (const g of row) {
        if (previous && (g.font!==previous.font || g.dy!==previous.dy)) flush()
        previous=g
        run+=g.char
        cursor+=g.width
      }
      flush()
      y-=14.5
    }
    for (const char of value.replace(/\t/g, '    ')) {
      const g=glyph(char,font)
      if (advance+g.width>right-x) {
        const rest=breakAt>=0 ? row.splice(breakAt+1) : []
        emit()
        row=rest
        advance=rest.reduce((sum,o)=>sum+o.width,0)
        breakAt=-1
      }
      if (char===' ') breakAt=row.length
      row.push(g)
      advance+=g.width
    }
    if (row.length) emit()
    y-=3
  }

  addPage()
  const lines=text.split(/\r\n|[\n\r\u2028\u2029]/)
  const header=/^(BLOOD|HANDOFF|REVIEWED HANDOFF) +\/ +FICTIONAL CASE ONLY$/
  const sections=new Set(['Handoff · UTC','Complete timeline · UTC',
    'AUDIT HISTORY  /  every revision, including voids','UNRECORDED WORK  /  excluded from the handoff'])
  for (const [i,value] of lines.entries()) {
    if (i===0 && header.test(value)) continue
    if (!value.trim()) { if (y<695) y-=5; continue }
    if (sections.has(value)) { heading(value); continue }
    const event=/^(\d{2}:\d{2}:\d{2})\s+(#\d+\s+.+)$/.exec(value)
    const revision=/^#\d+\s+(?:revises #\d+\s+)?(?:ENTRY|VOID|PENDING)\b/.test(value)
    if (event || revision) {
      if (y<bottom+(revision?58:41)) addPage()
      else if (y<650) { rule(y+6); y-=8 }
      inset=event ? 66 : 0
      if (event) put(event[1],left,y,10,bold,teal)
      paragraph(event?event[2]:value,left+inset,bold,ink)
    } else {
      const entered=/^Entered \d{2}:\d{2}:\d{2} UTC/.test(value)
      paragraph(value,left+inset,regular,entered?dim:ink)
    }
  }
  const pages=doc.getPages()
  for (const [index,current] of pages.entries()) {
    page=current
    rule(41)
    put('Blood    /    Simulation only',left,25,9,bold,dim)
    flushRight('Page '+(index+1)+' of '+pages.length,25,9,regular,dim)
  }
  const bytes=await doc.save()
  downloadBlob(new Blob([bytes],{type:'application/pdf'}),name)
}
