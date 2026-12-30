# Blood calculator and study references

Use only with fictional encounters. These tests measure agreement with Clinical Workstation v59. They do not establish clinical accuracy, verify protocols or validate the app for care.

The application imports the Blood package directly. JavaScript is used here only to regenerate the checked-in dataset and compare results with the frozen v59 source.

* `calculator.blood` and `decimal.blood` evaluate a manually entered bolus, infusion or timed infusion. The calculator keeps decimal values as ratios of arbitrary-precision integers through unit conversion and rounds each result once to binary64. Reports include the calculation steps and approximation warnings.
* `catalog.blood` resolves the display rows in `catalog_data.blood` for an explicitly selected patient group. It follows the separate v59 card rounding rules. A range stays a range. The card cannot fill the calculation or documentation fields.
* `log.blood` checks the entered medication status, delivery and supporting details. Incomplete entries carry a pending flag. The workstation requests a separate review before recording either a medication entry or a calculation note.
* `electrical.blood` reproduces the v59 electrical study text, LIFEPAK 15 steps, device settings and reversible-cause checklist. The user selects a group and study topic. Checklist marks track reading progress only. No therapy is inferred from a rhythm, shock history or checklist.
* `scoring.blood` totals complete GCS components. It returns an empty string for missing or untestable components.

## Verification

Run from this directory with Blood v0.0.26 and Node.js on the path.

```sh
blood check
blood lint
blood test --engine native
blood test --engine vm
node generate-catalog.mjs --check
node compare.mjs --wasm
```

Omit `--wasm` to compare only native output. The harness builds in a temporary directory. It compares 907 synthetic orders and 2,055 reference rows from all 53 cards in both age groups at 12 weight inputs. The same run checks 133 electrical examples, all 9 device steps, 25 energy settings and 11 cause descriptions against `clinical.mjs`. For rejected orders it checks rejection and absence of calculated outputs. For accepted orders it checks formatted quantities, steps and warnings. Card comparisons include source metadata, caution text, routes, formulas and calculated values. To regenerate the data from the frozen snapshot, run `node generate-catalog.mjs` without `--check`.

## Boundaries

The calculator returns the first input error. It accepts positive decimal numbers with optional scientific notation up to 1,024 bytes per trimmed token, rejects hexadecimal notation and checks the 500 kg limit before rounding. The workstation also withholds calculations with a numeric step token longer than 30 bytes. Cards withhold a dose or volume that would display as zero. Calculation notes record arithmetic only. They do not record administration.


Electrical study examples require an explicit group. Pediatric energy calculations require a valid weight and basis. Pediatric defibrillation also requires a positive whole shock number and a whole device maximum from 1 through 360 J. For later examples, the app withholds a contradictory interval if the source lower bound exceeds the device ceiling. The app also withholds values too small to display. The study panel never copies a calculated energy into the delivered field.
