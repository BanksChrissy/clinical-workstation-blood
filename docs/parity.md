# Clinical Workstation v59 compared with Blood

[Open Blood](https://bankschrissy.github.io/clinical-workstation-blood/) · [Original feature notes](../reference/v59/README.md) · [Build and test](../BUILD.md)

The comparison uses the frozen [v59 source](../reference/v59) at `bac824005ca823b8a7c2610f5f48568ed5636dd4`. The two projects have separate saves. Blood reads an original case only when you import its editable JSON file. Use fictional data only. Local case files are unencrypted, and these software tests establish no clinical or operational approval.

## Find a workflow on iPhone

| Original feature | Where to go in Blood | What to expect |
| --- | --- | --- |
| Start or resume | Home → Edit, Cases | A new workspace is blank. A saved workspace resumes. The upgrade removes untouched stock examples, including archived ones. A changed chart or a draft is kept. |
| Phone tool rail | Bottom bar → More | Home, Vitals, Meds and Timeline stay visible. More opens all 15 workspaces. Long forms have a Jump menu after scrolling. |
| Encounter setup | Patient → More encounter details | Age, group, weight and basis, scope, history, resuscitation context and team details. New cases keep the team roster and clear the selected performer. |
| Crew attribution | Patient → Manage team | Separate recorder and performer, editable initials and colors. Existing events retain their original attribution. |
| Chart review | Timeline | Search and filter, inspect links, amend, correct time, resolve, void or undo. History retains prior entries. A separate vital correction can coexist with a new set. |
| Serial observations | Vitals → More measurements or Trends | Explicit UTC measurement times, 18 series, separate glucose units, missing-reading ticks, intervention markers and links back to entries. |
| Primary and focused assessment | Workup | Survey, front and back body map, focused findings and repeat assessments. |
| Live differential | Workup → Review | 98 findings, including absent and uncertain choices. Source times, links and corrections feed the review. Optional RACE and BNP models check the source, eligibility and entered context. |
| Neurologic and newborn exams | Scores | RACE, NIHSS, GCS, RASS, Apgar and mental status forms, individual drafts, time, source links and limitations. Trend points require usable times and numeric results. |
| Problem list and planning | Handoff → Clinical problem or Management plan | Free wording, optional ICD-10-CM from 74,114 entries, linked observations and reassessment. Changing coded wording detaches the old code. |
| ECG | Home → ECG | Record and amend per-lead findings, with multiple selections and notes. The procedure worksheet also supports repeated recordings. |
| Procedures | Home → Procedures or More → Treatment | 22 worksheets with quick and expanded views, repeated rows, links and pending review. 19 support medication shortcuts. Selecting a medication records a pending entry immediately. Save the worksheet to commit its link. |
| Operations | Home → Operations | 15 worksheets including variance and controlled substance reconciliation. Related agency references follow explicit selections. Saving does not submit a report or sign a transaction. |
| Medication records | Meds | Search and pin cards, start incomplete entries, review weight and basis, confirm presets, amend historical records and inspect totals. Historical weights are independent of current weight. |
| Arithmetic | More → Calculator | Order and infusion calculations, unit choices and transfer to a draft. Review is separate from recording administration. |
| Arrest and rapid actions | Home → Resus | Timed CPR and circulation events, compressor changes, rhythm, access, airway, electrical entries and explicit medication selections. The cycle clock stays visible in the guide. |
| Documentation and closure | Handoff → All forms | 18 additional forms with 174 field definitions from v59. Review drafts, record a disposition, close, debrief and reopen. Closing stops the clocks. |
| Handoff and reports | Handoff | Review linked entries, edit wording and recheck after changes. Export clinical, handoff, reviewed or audit PDFs. Only the full audit includes unrecorded work. |
| County and agency references | Field guide | 639 indexed topics including 112 protocols, 53 medication cards, 43 facilities and 19 agency topics. Search, favorites, provider filtering, linked sources and a return to the prior form. |
| County medication review | Field guide → Drug cards | Preparation, route, eligibility and confirmation checks. Transfer goes to an unsaved medication draft. Reloading clears temporary confirmations. |
| Facilities | Field guide → Facilities | Specialty and type filters, optional one-time location, map controls, straight-line distances, handoff draft, public phone and maps links. Only the selected public address goes into a map link. |
| Device tools | Cases → Settings | Optional local manual, renewal dates, calendar export, keyboard shortcuts, scoped reset, screen wake where supported and a save-and-update action on the hosted site. |
| Backup and recovery | Cases | Case JSON, single case with drafts, entire workspace, retained v59 source and import review. The web version supports larger workspaces through IndexedDB. |

## Differences to check when moving from v59

- Blood autosaves draft fields after Apply or Next. Most worksheet entries and amendments need an explicit save before they appear as recorded care. Rapid actions and pending medication shortcuts log at selection time. The active text inside an open dialog needs to be applied before closing the app.
- Detailed ECG editing and the procedure worksheet use separate editors. The mobile map uses buttons for pan and zoom. Navigation uses the Blood workspace menu. The optional v59 WebMCP tool accepts the original 23 section names. It opens a workspace or scrolls to a control and returns the requested section name only.
- Legacy text and some competing or incomplete drafts are available for review only. Check imported times because v59 worksheet wall times can lack a time zone. The original JSON stays recoverable. See [import rules](../lib/chart/README.md) for size, row and link limits.
- Full offline protocol pages require a user-selected copy of the July 2026 PDF. External links, the dialer, speech support and screen wake depend on the browser and device. Browser and Qt storage are separate.

## Verification

The build checks both Blood engines, 37 worksheet schemas, the extra form definitions, the Qt desktop host and the compiled WebAssembly application. Cross-checks against v59 cover 2,055 medication rows, 907 synthetic orders including rejection paths, 133 electrical references, 548 review lists and 2,186 assessment and model results. See [calculation coverage](../lib/calc/README.md) and [reasoning limits](../lib/reason/README.md).

The [Pages check](../tests/pages_test.py) exercises the packaged site under a subpath with a touch browser at 360, 375, 390, 393, 402 and 430 pixels wide and in landscape. It tests the menu, time picker, recovery through updates, offline restart, home-screen metadata and cache contents. The screen wake and optional section navigation tests use simulated browser APIs. These checks run in Chromium. Physical iPhone and Safari behavior remain unverified.
