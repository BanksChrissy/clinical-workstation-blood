// Run after building station.wasm. Compare fictional quick-entry choices
// against the read-only v59 implementation and exercise the actual Blood UI.
import {test} from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {arrestPresets,arrestPresetData,presetSource} from "../reference/v59/med-presets.mjs"

const wasm=new WebAssembly.Module(readFileSync(new URL("../build/station.wasm",import.meta.url)))
function desk(t,width=1180) {
  const e=new WebAssembly.Instance(wasm).exports
  e.__wasm_call_ctors?.()
  const cap=2**21, out=e.blood_alloc(cap,16)
  assert(out)
  t.after(()=>e.blood_free(out,cap))
  let frame={state:""}, now=1800000000000
  const node=act=>frame.nodes.find(n=>n.act===act)
  const state=()=>JSON.parse(frame.state)
  const body=()=>frame.nodes.map(n=>n.text).join(" ").replace(/\s+/g," ")
  function step(act="",value="") {
    const index=act ? Math.max(0,node(act)?.opts.indexOf(value)??0) : 0
    const data=Buffer.from(JSON.stringify({act,value,index,resource:"",payload:"",state:frame.state,now:now++,width}))
    const ptr=e.blood_alloc(data.length,16)
    try {
      new Uint8Array(e.memory.buffer,ptr,data.length).set(data)
      const n=e.station_step(ptr,data.length,out,cap)
      assert(n>0 && n<=cap,act)
      frame=JSON.parse(Buffer.from(e.memory.buffer,out,n))
    } finally {e.blood_free(ptr,data.length)}
    return frame
  }
  function tap(act,value="") {
    const ctrl=node(act)
    assert(ctrl,"Unavailable action "+act+" in "+state().screen)
    if (ctrl.opts.length) assert(ctrl.opts.includes(value),act+" has no "+value)
    return step(act,value)
  }
  step()
  step("go:Medication")
  step("group","Adult")
  step("weight","68")
  return {step,tap,body,node,state}
}

test("every enabled arrest preset agrees with v59 before explicit confirmation",t=>{
  const {tap,step,state,node}=desk(t)
  let count=0
  for (const [mode,weight,basis] of [["Adult","68","Estimated"],["Pediatric","12.1875","Measured"],["Pediatric","128","Estimated"]]) {
    tap("group",mode)
    tap("weight",weight)
    tap("f:15",basis)
    for (const drug of ["Epinephrine","Amiodarone","Lidocaine"]) {
      for(const expected of arrestPresets(drug,mode,weight,basis)) {
        const data=arrestPresetData(expected)
        const before=state().c.events.length
        tap("drug:quick")
        tap("drug:hot:"+drug)
        tap("drug:preset:"+expected.id+":"+weight+":"+basis)
        assert.equal(state().c.events.length,before)
        assert(node("drug:save"))
        tap("drug:save")
        const row=state().c.events.at(-1), m=JSON.parse(row.structured)
        assert.equal(row.pending,false)
        assert.equal(m.drug,data.Drug)
        assert.equal(m.status,data.Status)
        assert.equal(m.delivery,data.Delivery)
        assert.equal(m.dose,data["Actual dose / rate"])
        assert.equal(m.unit,data["Dose units"])
        assert.equal(m.context,data.Context)
        assert.equal(m.route,data.Route)
        assert.equal(m.more.concentration,data.Concentration??"")
        assert(m.evidence.includes(presetSource))
        if(expected.formula) assert(m.evidence.includes(expected.formula))
        step("drug:save")
        assert.equal(state().c.events.length,before+1)
        count++
      }
    }
  }
  assert.equal(count,26)
})

test("weight or mode changes block old shortcuts and stale reviews",t=>{
  const {tap,step,state,node}=desk(t,380)
  tap("drug:quick")
  tap("drug:hot:Epinephrine")
  tap("group","Pediatric")
  tap("weight","25")
  const action="drug:preset:Epinephrine-Pediatric-arrest-IV:25:Measured"
  assert(!node(action))
  tap("f:15","Measured")
  assert(node(action))
  tap("weight","30")
  tap("f:15","Measured")
  step(action)
  assert.equal(state().fields[32],"")
  tap(action.replace("25","30"))
  const before=state().c.events.length
  tap("group","Adult")
  assert(!node("drug:save"))
  step("drug:save")
  assert.equal(state().c.events.length,before)
})

test("pending correction uses the immutable weight snapshot and appends audit rows",t=>{
  const {tap,step,state,node,body}=desk(t)
  tap("f:15","Estimated")
  tap("drug:other")
  tap("drug:review")
  tap("drug:save")
  const original=state().c.events.at(-1)
  assert.equal(original.pending,true)
  tap("weight","77")
  tap("f:15","Measured")
  tap("open:"+original.id)
  tap("drug:edit")
  assert(!node("weight"))
  tap("f:33","Fentanyl")
  tap("drug:status","Administered")
  tap("drug:delivery","Bolus")
  tap("f:37","Practice")
  tap("f:34","0.1")
  tap("f:42","mg")
  tap("f:35","IV")
  tap("drug:more")
  tap("drug:x:c","0.2")
  tap("drug:x:cu","mg/mL")
  assert.match(body(),/Calculated volume.*0.5 mL/)
  assert.equal(node("drug:x:vol").text,"")
  tap("drug:x:vol","0.5")
  tap("drug:x:response","Practice note")
  tap("drug:review")
  tap("drug:save")
  const events=state().c.events, rev=events.at(-1), value=JSON.parse(rev.structured)
  assert.deepEqual(events[original.id-1],original)
  assert.equal(rev.target,original.id)
  assert.equal(rev.t,original.t)
  assert.equal(rev.pending,false)
  assert.equal(value.weight,"68")
  assert.equal(value.basis,"Estimated")
  assert.equal(value.more.response,"Practice note")
  assert.equal(state().c.weight,"77")
  assert(node("agency:controlled") && node("agency:waste"))
  assert(node("sheet:jump:Controlled substance reconciliation"))
  tap("drug:edit")
  assert.match(body(),/0.1 mg Saved Blood/)
  tap("f:38","Do not overwrite a newer correction")
  tap("drug:review")
  step("confirm:undo")
  step("go:Medication")
  const before=state().c.events.length
  step("drug:save")
  assert.equal(state().c.events.length,before)
})

test("order transfer never asserts an administration and changes invalidate evidence",t=>{
  const {tap,state,node}=desk(t)
  tap("f:15","Measured")
  tap("go:Calculator")
  tap("f:41","Example fluid")
  tap("f:16","2")
  tap("f:18","5")
  tap("f:19","1")
  const before=state().c.events.length
  tap("drug:fromCalc")
  assert.equal(state().c.events.length,before)
  assert.equal(state().fields[34]+state().fields[35]+state().fields[36],"")
  assert.equal(state().fields[40],"2 mg")
  tap("drug:status","Ordered")
  assert(node("drug:review"))
  tap("f:40","3 mg")
  assert(!node("drug:review"))
  tap("drug:detach")
  assert.equal(state().med.evidence,"")
})
