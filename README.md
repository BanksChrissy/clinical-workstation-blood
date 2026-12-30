# Clinical Workstation · Blood

[Open the workstation](https://bankschrissy.github.io/clinical-workstation-blood/)

**Simulation only.** Use fictional EMS cases. The application and reference material have no clinical validation. Local saves and exports are unencrypted. Keep patient and employer data out of this workspace.

Blood runs the encounter logic, calculations, layout and controls. The web edition compiles to WebAssembly and draws on Canvas. The desktop edition uses a native Blood library and Qt.

![Workstation overview with a fictional encounter, vital trends and recent events](docs/overview.png)

## Try a case

1. Explore the training case or choose **Cases → New case**. On narrow screens, **More** opens the full list of workspaces. **Night** changes the appearance.
2. Enter a vital set. In **Workup**, record a partial ABCDE survey, mark a body region or choose a presenting problem and tap the observed findings.
3. Open an entry in **Timeline** to correct it, review revisions or add linked reassessment vitals. **Handoff** collects pending entries and unfinished drafts for review.
4. Open [Field guide](https://bankschrissy.github.io/clinical-workstation-blood/#snhd) from a worksheet to search 522 references. Save frequent topics and choose **Return** to resume. The [agency index](https://bankschrissy.github.io/clinical-workstation-blood/#agency) contains the 19 copied topics.
5. Use **Cases → Export case with drafts** to move the active simulation between devices. Choose **Export current case as JSON** to omit current Blood drafts. Imported cases also retain the original v59 JSON, which may contain old drafts.

## Offline use and storage

- **Web.** Load the [hosted app](https://bankschrissy.github.io/clinical-workstation-blood/) fully while online. Supported browsers can cache it for later offline use. Test reopening it offline before relying on the cache. Clearing site data may erase both the cache and local cases.
- **Standalone.** Run `make web` and open `build/Clinical_Workstation_Blood.html`. It includes the application and reference packs and makes no network requests.
- **Desktop.** Follow [BUILD.md](BUILD.md). Run `make demo` for a temporary session or `make run` for local autosave. The Linux package includes [launch instructions](docs/LINUX.txt).

There is no account sync. The web app saves locally when browser storage is available. Storage can be blocked, full or temporary. Export JSON before closing if a storage warning appears. Switching cases archives recorded entries and local drafts together, up to 20 saved cases. Export each archived case separately.

## Coverage

| Workspace | Available features |
| --- | --- |
| Overview, Patient, Vitals | Quick entry, recorder switching, structured history, run clock, serial measurements, four trend plots and a table |
| Workup, Scores | ABCDE, front and back body maps, 21 presentations with 98 distinct findings, differential review, diagnostic notes, RACE, NIHSS, Apgar, GCS, RASS, mental status exam and two conditional study models |
| ECG, Resuscitation | Lead-specific findings and notes, CPR cycle, active time, pauses, compressor changes, rhythm and pulse records, electrical events and a reversible-cause checklist |
| Treatment, Operations | 37 worksheets with quick entry, repeatable rows, linked records, pending items and structured corrections |
| Medication, Calculator | 53 reference cards, arrest shortcuts, order calculations and separate medication review and correction |
| Library | Protocol summaries, 219 chapters, pathways, tools, agency topics, ICD-10-CM search and a filterable Clark County facility map |
| Timeline, Handoff, Cases | Search, revision history, undo, investigations, narrative, disposition, editable handoff, text and PDF reports, JSON transfer and v59 import |

## Scope and verification

The [v59 snapshot](reference/v59) is copied from commit `bac824005ca823b8a7c2610f5f48568ed5636dd4`. Builds read the copy. The workstation does not open the original database. [Import notes](lib/chart/README.md) explain which v59 fields become editable and how to retrieve the retained source.

This port does not reproduce every v59 workflow or report layout. The facility map uses stored coordinates without live availability or routing. References are snapshots. There is no monitor connection, automatic ECG interpretation or ePCR submission. Browser dictation is limited to narrative drafts on devices that support local speech recognition. It requires a manual start and review. You can also type or use your keyboard microphone. Custom drawing limits screen-reader support. Desktop exports PDF directly. The browser opens its print dialog.

[Application code](app) and [Blood libraries](lib) are shared by the [two hosts](hosts). Run `make test` for native and VM tests, comparisons with v59, Qt checks and WebAssembly scenarios. These checks measure software behavior. See the [calculator](lib/calc/README.md) and [reasoning](lib/reason/README.md) notes for assumptions and limits.
