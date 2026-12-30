// Offline build utility. The only source of medication data is the frozen v59
// catalog. No new clinical recommendations or interpretation are added here.
import {medicationCatalog} from "../../reference/v59/med-catalog.mjs";
import {writeFileSync,readFileSync} from "node:fs";
import {equal,ok} from "node:assert/strict";
const out = new URL("./catalog_data.blood", import.meta.url);
const quote = s => JSON.stringify(s).replaceAll("$", () => "$$");
const float = n => {
  ok(typeof n === "number" && Number.isFinite(n) && n > 0);
  return Number.isInteger(n) ? n+".0" : String(n);
};
const allowed = new Set(["label","amount","unit","routes","pages","source","url",
  "note","factor","cap","manual","order","min","concentration","supplemental",
  "below","above","weightCap","factorUnit","delivery","paramedicOnly"]);
function encode(med, r) {
  for(const key of Object.keys(r)) ok(allowed.has(key), "Unexpected field "+key);
  const fields = [
    "label: "+quote(r.label),
    "routes: "+quote(r.routes)
  ];
  if(r.pages) fields.push("pages: "+quote(r.pages));
  const note = [med.note,r.note].filter(Boolean).join(" ");
  if(note) fields.push("note: "+quote(note));
  for(const [key,field] of Object.entries({
    unit:"unit",source:"source",url:"url",factorUnit:"factor_unit",delivery:"delivery"
  })) if(r[key]) fields.push(field+": "+quote(r[key]));
  for(const [key,field] of Object.entries({
    manual:"manual",order:"requires_order",paramedicOnly:"paramedic_only",supplemental:"supplemental"
  })) if(r[key]) fields.push(field+": true");
  for(const [key,field] of Object.entries({
    cap:"cap",min:"minimum",below:"below",above:"above",weightCap:"weight_cap",concentration:"concentration"
  })) if(r[key]!=null) fields.push(field+": "+float(r[key]));
  if(!r.manual) {
    const values = [r.factor ?? r.amount].flat();
    ok(values.length >= 1 && values.length <= 2);
    fields.push("inputs: ["+values.map(float).join(", ")+"]");
    if(r.factor!=null) fields.push("per_kg: true");
  }
  return "            Entry {\n                "+fields.join(",\n                ")+",\n            },";
}
equal(medicationCatalog.length,53);
const names = medicationCatalog.map(m=>m.name);
equal(new Set(names).size,names.length);
const lines = [
  "namespace calc", "",
  "// Generated from reference/v59/med-catalog.mjs by node generate-catalog.mjs.",
  "// Preserve original ordering, age modes, thresholds, restrictions and source labels.",
  "pub fn meds() -> Vec<str> {",
  "    [", ...names.map(s=>"        "+quote(s)+","), "    ]", "}", "",
  "priv fn entries(idx: u64, adult: bool) -> Vec<Entry> {",
  "    match idx {",
  ...medicationCatalog.map((_,i)=>"        "+i+" => med_"+i+"(adult),"),
  "        _ => [],", "    }", "}", ""
];
for(const [idx,m] of medicationCatalog.entries()) {
  lines.push("// "+m.name, "priv fn med_"+idx+"(adult: bool) -> Vec<Entry> {",
    "    if adult {", "        [", ...m.Adult.map(r=>encode(m,r)), "        ]",
    "    } else {","        [", ...m.Pediatric.map(r=>encode(m,r)), "        ]","    }","}","");
}
const data = lines.join("\n");
if(process.argv.includes("--check")) {
  equal(readFileSync(out,"utf8"),data,"Regenerate lib/calc/catalog_data.blood from v59.");
} else writeFileSync(out,data);
