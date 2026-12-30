# Reasoning library

Use only with fictional encounters. This is a behavioral port of selected v59 logic, not an independently validated clinical instrument.

- `review` and `review_all` apply the original 21 presentation gates and 98 unique findings. Responses use 0 for unknown, 1 for present, 2 for absent and 3 for uncertain. Candidate order uses the number of distinct supporting associations and the source's title order. These counts are not probabilities. Later snapshots replace choices only within their own scope.
- `fields`, `active`, `choose` and `evaluate` expose component-level scoring for RACE, NIHSS, Apgar, GCS and RASS. Choice zero means unanswered. RACE uses the selected cortical branch and checks for contradictory motor findings. Assessment notes, timestamps and reasons for untestable items belong to the caller.
- Two optional updates use RACE or a separately entered available/reviewed BNP result in pg/mL. Each requires adult eligibility, affirmative study context and a prior that excludes the selected test. `context`, `source`, and `limitations` expose the study metadata. The only evidence is the explicit current test. This port does not infer clinical findings or select the latest result from historic chart entries.
- `build-tables.mjs` regenerates Blood constants from the unmodified v59 snapshot. Node is not part of the runtime.
- `blood test` exercises boundary conditions. `node parity.mjs` compares 548 synthetic gate reviews (ordered chapters, supporting/absent/uncertain/missing counts) and 2,186 assessment/model results against v59. Numeric tolerances are 1e-10. These are software comparisons only, not evidence of clinical accuracy.
