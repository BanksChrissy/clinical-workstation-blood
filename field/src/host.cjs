'use strict'
// Adapt the SVG host around the original renderer. Keep the engine and data untouched.
module.exports = function transform(html) {
  function change(from,to) {
    if (!html.includes(from)) throw Error('Missing Pages anchor: '+from)
    html=html.replace(from,()=>to)
  }
  change('width=device-width, initial-scale=1','width=device-width, initial-scale=1, viewport-fit=cover')
  change('function styleLayout(next){',`function styleLayout(next){
  // Replace both mobile dock and wide left column with a single DOM rail.
  next.nodes=next.nodes.filter(n=>n.k!=='dock' && n.k!=='nav' &&
    !(width>=910 && n.x<208 && n.y>=64))
  `)
  change("    document.body.style.height = frame.height * scale + 'px'", "    setCanvasHeight()")
  change("    if(scale!==oldScale)document.body.style.height=frame.height*scale+'px'", "    if(scale!==oldScale)setCanvasHeight()")
  change("    if (frame.reset) scrollTo(0,position)", "    if(frame.reset)scrollTo(0,position)")
  change("else if(n.y===76&&size>=22)printLabel", `else if(n.y===76&&frame.section==='Resuscitation'&&text==='Resuscitation'){
        symbol(fieldGlyphs.Arrest,x,y+4,1.45,ink.red,1.55)
        printLabel('ARREST',x+43,y+h/2-1,w-43,34,ink.ink,display)
      }
      else if(n.y===76&&size>=22)printLabel`)
  change('  if(!controlsOnly){\n    document.body.style.background',`  if(drawField(controlsOnly))return
  if(!controlsOnly){
    document.body.style.background`)
  change("sheet.setAttribute('viewBox','0 0 '+width+' '+frame.height)", "sheet.setAttribute('viewBox',viewBounds(frame.height))")
  change("canvas.setAttribute('viewBox','0 0 '+width+' '+height)", "canvas.setAttribute('viewBox',viewBounds(height))")
  change("    if(fixed(n)==='header')header(n,y)", "    if(fixed(n)==='header')continue")
  change("width*scale===pixels","Math.round(viewWidth()*scale)===pixels")
  change('width = Math.max(360,pixels)\n  scale = pixels/width',`width = pixels>=702 ? pixels+208 : Math.max(360,pixels)
  scale = pixels/viewWidth()`)
  change('if (anchor) {','if (anchor && !screenMode) {')
  change("  const x=(event.clientX-bounds.left)*width/bounds.width", "  const x=(event.clientX-bounds.left)*viewWidth()/bounds.width+(width>=910?208:0)")
  change("  const overlay=under<64 || (width<910 && under>=height-62)", "  const overlay=under<64")
  change('const list=frame.nodes.filter(n => n.act)',"const list=frame.nodes.filter(n=>n.act && n.y>=64)")
  change('  setVoice(n)',`  setVoice(n)
  resumeEntry(n)`)
  change("  if (act==='palette' && jumpReady())",`  if (routeShortcut(n))return
  if (act==='palette' && jumpReady())`)
  change('    const request = {state, act,',`    let incoming
    if(act==='import'){
      try { incoming=readBlockImport(value);value=incoming.raw }
      catch { inform('Invalid Freestyle drafts. Existing case retained.');return }
    }
    beforeStep(act)
    const request = {state, act,`)
  change('    if (persist && state!==next.state && writable) persistSession(next.state)',`    const draftsChanged=syncBlockSession(act,state,next,incoming)
    if (persist && writable && (draftsChanged || state!==next.state)) persistSession(next.state)`)
  change('function diskSnapshot(raw) {','function engineSnapshot(raw) {')
  change(`  if(!state.startsWith(pointer))return
  state=await storeValue(saved)
  if(!state || typeof state!=='string')throw Error('Missing local workspace.')`,`  if(state.startsWith(pointer)){
    state=await storeValue(saved)
    if(!state || typeof state!=='string')throw Error('Missing local workspace.')
  }
  state=restoreBlockDrafts(state)`)
  change("      temporary('Cannot open this saved session.", "      restoreBlockDrafts('')\n      temporary('Cannot open this saved session.")
  change("    frame = next", "    frame = next\n    afterStep(act)")
  change("  option('Switch appearance',()=>{device.close();send('palette')})",'')
  change("  popup('Blood')", "  popup('Settings')\n  addMastSettings()")
  change("const quick=opts.length>0 && (opts.length<=20 || act==='switch' || (width<910 && opts.length<=200))","const quick=opts.length>0")
  change("    scrollTo(0,Math.max(0,next.y*scale-130))","    if(screenMode==='workspace')revealNode(next)\n    else scrollTo(0,Math.max(0,next.y*scale-130))")
  change("if(showingJump!==jumpReady())paint(true)", "if(!screenMode && showingJump!==jumpReady())paint(true)")
  return html
}
