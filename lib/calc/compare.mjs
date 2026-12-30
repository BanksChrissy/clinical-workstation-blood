// Test-only oracle. No JavaScript calculator runs in the Blood application.
// Run with "node compare.mjs" or add --wasm for the second target. All inputs
// are synthetic and generated in memory. Build in an isolated temporary copy.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deepStrictEqual, equal } from "node:assert/strict";
import { calculateMedication, formatMedicationNumber, DOSE_UNITS } from "../../reference/v59/medication-calculator.mjs";

import { medicationReferences, medicationOptions } from "../../reference/v59/med-catalog.mjs";

import { shockReference, lifepakSteps, LIFEPAK15, causes } from "../../reference/v59/clinical.mjs";

const therapies = ["Defibrillation", "Synchronized cardioversion", "Pacing"];
const electrical = [];
for (const therapy of therapies) {
  electrical.push({mode:"Adult", therapy});
  for (const weight of ["0.1","1.03125","10","13.23","25","33.7","50","70","90","100","500"]) {
    const order = {mode:"Pediatric", therapy, weight, basis:"Measured"};
    if (therapy !== "Defibrillation") { electrical.push(order); continue; }
    for (const number of ["1","2","3","12"]) {
      for (const maximum of ["100","200","360"]) {
        // Skip contradictory future intervals. Blood withholds these and
        // the unit tests verify this deliberate departure from v59.
        if (+number > 2 && 4 * +weight > +maximum) continue;
        electrical.push({...order, number, maximum});
      }
    }
  }
}
const weights = ["0.1", "3", "5", "19.9", "20", "20.1", "23.467", "70", "200", "500", "501", ""];
const rows = [];
const base = {
  delivery: "Bolus", dose: "2", unit: "mg", per_kg: false, weight: "",
  basis: "", time_unit: "", duration: "", amount: "5", concentration_unit: "mg", volume: "1"
};
const add = patch => rows.push({ ...base, ...patch });

for (const unit of DOSE_UNITS)
  for (const concentration_unit of DOSE_UNITS)
    for (const mode of [
      {}, {delivery: "Infusion", time_unit: "min"},
      {delivery: "Infusion", time_unit: "hour"},
      {delivery: "Timed infusion", duration: "17.5"}
    ])
      for (const weight of [{}, {per_kg: true, weight: "17.32", basis: "Measured"},
                                 {per_kg: true, weight: "65.41", basis: "Estimated"}])
        add({unit, concentration_unit, dose: ".0723", amount: "3.7", volume: "110", ...mode, ...weight});

for (const dose of ["5e-324", "4e-324", "1e-323", "1e-300", "1e308", "1.7976931348623157e308",
    "1.7976931348623158e308", "1e400", "+.01", "1.", "1.00E+3", "0.000001", ".10000",
    "9007199254740993", "  1e2 ", "", "0", "0.0", "NaN", "1e", "1e+", "-1", "1mg",
    "0x10", "1/2", "1_000", "1,000", "1.2.3", "1..", "٠١"]) {
  add({dose});
  add({dose, unit:"mL"});
  add({amount:dose});
  add({volume:dose});
  add({delivery:"Timed infusion", duration:dose});
  add({weight:dose, basis:"Measured", per_kg:true});
}
for (const weight of ["500", "500.0000000000000000000001", "501", "499.999999999999999999"]) {
  add({weight, per_kg:true, basis:"Estimated"});
}
add({dose:"1e308", unit:"g", concentration_unit:"micrograms", amount:"1e308"});
add({dose:"1e308", per_kg:true, weight:"500", basis:"Measured", amount:"1e308"});
add({dose:"5e-324", per_kg:true, weight:"0.5", basis:"Measured", amount:"1"});
add({unit:"mcg"});
add({delivery:"Infusion", time_unit:"minutes"});
add({basis:"unknown", weight:"200", per_kg:true});
add({delivery:"Bolus ", amount:""});
add({delivery:"Timed infusion", duration:"0", unit:"mL"});

// Deterministic ratios expose errors in intermediate decimal conversion.
for (let i = 1; i <= 127; ++i) {
  add({delivery:"Timed infusion", unit:"micrograms", dose:String(i), duration:String(23*i+1),
       per_kg:true, basis:"Measured", weight:String(i/10), amount:String(i+2), volume:String(5*i)});
}
const expected = rows.map(r => calculateMedication({
  delivery:r.delivery, dose:r.dose, doseUnit:r.unit, perKg:r.per_kg, weightKg:r.weight,
  weightBasis:r.basis, timeUnit:r.time_unit, durationMinutes:r.duration,
  concentrationAmount:r.amount, concentrationUnit:r.concentration_unit, concentrationVolume:r.volume
}));
function verify(target, raw) {
  const [reports, names, batches, shocks, steps, levels, checklist] = raw.trim().split("\n").map(line => JSON.parse(line));
  deepStrictEqual(shocks, electrical.map(o => shockReference(o.mode, o.weight, o.therapy, o.number, o.maximum)));
  deepStrictEqual(steps, therapies.map(lifepakSteps));
  deepStrictEqual(levels, LIFEPAK15.energies);
  deepStrictEqual(checklist, causes);
  console.log(target+" compared "+shocks.length+" electrical references, all device steps, energies and reversible causes with v59.");
  deepStrictEqual(names, medicationOptions);
  let cursor = 0, checked = 0;
  for (const weight of weights)
    for (const mode of ["Adult", "Pediatric"])
      for (const name of medicationOptions) {
        const basis = weight === "70" ? "Estimated" : "Measured";
        const refs = medicationReferences(name, mode, weight, basis);
        const actual = batches[cursor++];
        const key = [name,mode,weight,basis].join(" / ");
        equal(actual.length, refs.length, key);
        for (const [i, row] of actual.entries()) {
          const r = refs[i];
          const e = row.entry;
          for (const field of ["note","unit","label","source","url","delivery"])
            equal(e[field], r[field] ?? "", key+" "+field);
          for (const [blood,js] of Object.entries({
            requires_order:"order",manual:"manual",paramedic_only:"paramedicOnly",supplemental:"supplemental"
          })) equal(e[blood], Boolean(r[js]), key+" "+js);
          deepStrictEqual(e.routes, r.routes, key);
          deepStrictEqual(e.pages, r.pages ?? [], key);
          equal(e.concentration,r.concentration ?? 0,key);
          equal(row.weighted,r.weighted,key);
          equal(row.disabled,Boolean(r.disabled),key);
          deepStrictEqual(row.values, r.values, key);
          for (const field of ["display","formula","volume"])
            equal(row[field],r[field] ?? "",key+" "+field);
          checked++;
        }
      }
  equal(cursor, batches.length);
  console.log(target+" compared "+checked+" rows across "+cursor+" views of all 53 medication cards with v59.");
  equal(reports.length, rows.length);
  for (const [index, actual] of reports.entries()) {
    const oracle = expected[index], label = JSON.stringify(rows[index]);
    equal(actual.ok, oracle.ok, label);
    if (!oracle.ok) {
      equal(Boolean(actual.error), true, label);
      equal(actual.volume + actual.rate + actual.resolved, "", label);
      continue;
    }
    for (const [blood, js] of Object.entries({
      dose_amount:"doseAmount", hourly_dose:"dosePerHour", volume_ml:"volumeMl",
      rate_ml_hour:"rateMlHour", concentration_per_ml:"concentrationPerMl"
    })) {
      equal(actual[blood], oracle[js] == null ? "" : formatMedicationNumber(oracle[js]), label + " " + blood);
    }
    for (const [blood, js] of Object.entries({
      order:"orderText",resolved:"resolvedDoseText",concentration:"concentrationText",
      steps:"steps", warnings:"warnings"
    })) deepStrictEqual(actual[blood], oracle[js], label + " " + blood);
  }
  const valid = expected.filter(r => r.ok).length;
  console.log(target + " compared " + valid + " successful and " + (rows.length-valid)
    + " rejected synthetic orders with v59; all matched.");
}

const work = mkdtempSync(join(tmpdir(), "calc-v59-"));
const input = JSON.stringify(rows);
const options = {cwd: work, encoding:"utf8", maxBuffer:16*1024*1024};
try {
  for (const src of ["package.blood","electrical.blood","calculator.blood","scoring.blood","decimal.blood","catalog.blood","catalog_data.blood"])
    copyFileSync(fileURLToPath(new URL(src, import.meta.url)), join(work, src));
  writeFileSync(join(work,"driver.blood"), `namespace calc
pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError, std.Malformed, std.json.Bad } {
    let data = std.sys.Stdio.read_all_bytes(16_777_216)?.to_str()?
    let orders = std.json.decode<Vec<Order>>(data)?
    let reports: Vec<Report> = []
    for order in orders { reports.push(calculate(order)) }
    std.sys.Stdio.write_out(std.json.encode(reports))?
    std.sys.Stdio.write_out("\\n")?
    std.sys.Stdio.write_out(std.json.encode(meds()))?
    std.sys.Stdio.write_out("\\n")?
    let batches: Vec<Vec<Reference>> = []
    for kg in ${JSON.stringify(weights)} {
        let basis = if kg == "70" { "Estimated" } else { "Measured" }
        for adult in [true, false] {
            for i in 0..meds().len() { batches.push(references(i, adult, kg, basis)) }
        }
    }
    std.sys.Stdio.write_out(std.json.encode(batches))?
    let shocks: Vec<str> = []
    let steps: Vec<Vec<str>> = []
    let exercises = std.json.decode<Vec<Shock>>(${JSON.stringify(JSON.stringify(electrical))})?
    for o in exercises { shocks.push(shock_reference(o)) }
    for t in ${JSON.stringify(therapies)} { steps.push(lifepak_steps(t)) }
    std.sys.Stdio.write_out("\\n")?
    std.sys.Stdio.write_out(std.json.encode(shocks))?
    std.sys.Stdio.write_out("\\n")?
    std.sys.Stdio.write_out(std.json.encode(steps))?
    std.sys.Stdio.write_out("\\n")?
    std.sys.Stdio.write_out(std.json.encode(lifepak_energies()))?
    std.sys.Stdio.write_out("\\n")?
    std.sys.Stdio.write_out(std.json.encode(reversible_causes()))?
}
`);
  const exe = process.platform === "win32" ? "calc-compare.exe" : "calc-compare";
  execFileSync("blood", ["build", "calc.main", "--dev", "-o", exe], options);
  verify("Native", execFileSync(join(work,exe), [], {...options,input}));
  if (process.argv.includes("--wasm")) {
    execFileSync("blood", ["build","calc.main","--target","wasm32-wasip1","--dev","-o","calc.wasm"], options);
    writeFileSync(join(work,"rows.json"), input);
    writeFileSync(join(work,"wasm.mjs"), `
      import {WASI} from "node:wasi";
      import {readFileSync,openSync} from "node:fs";
      const wasi = new WASI({version:"preview1", stdin:openSync("rows.json","r"), returnOnExit:true});
      const module = new WebAssembly.Module(readFileSync("calc.wasm"));
      process.exitCode = wasi.start(new WebAssembly.Instance(module,wasi.getImportObject()));
    `);
    verify("WASI", execFileSync(process.execPath, ["--no-warnings", "wasm.mjs"], options));
  }
} finally { rmSync(work,{recursive:true,force:true}); }
