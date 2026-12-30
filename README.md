# Clinical Workstation · Blood

A native desktop rewrite of Clinical Workstation v59 for fictional EMS encounters. Blood handles the encounter, calculations, screens, layout and interaction rules. Qt paints the desktop window directly. There is no browser, HTML or CSS in the native app.

**Simulation only.** Use invented cases. The software and copied references have no clinical validation. Local saves and exports are unencrypted.

![Native overview showing a fictional encounter, vital trends and timeline](docs/overview.png)

## Try it

See [the build guide](BUILD.md) for the tested Linux toolchain, installation and other targets. Once Blood 0.0.26, Clang, Node, Python and PySide6 are available, run the following from the repository root.

```sh
make demo
```

The demo starts with six sets of observations and keeps changes in memory. **Cases → New case** opens a blank encounter. Switch the appearance in **Cases**. Use **Vitals** to record observations, select a row on **Timeline** to correct it, then open **Handoff** to check what will be exported. Choose `make run` for local autosave. The narrow layout has a workspace selector at the top.

For the optional offline browser edition, run `make web` and open `build/Clinical_Workstation_Blood.html`. The same Blood module compiles to WebAssembly. A Canvas host draws the scene and uses browser controls for text entry, choices, printing and file access. It runs from one file with no external requests. Desktop and browser sessions are separate. Transfer a fictional record using a JSON backup.

## What works

| Workspace | Implemented in Blood |
| --- | --- |
| Overview, Patient, Vitals | Case details, run timer, structured observations, four serial plots and corrections |
| ECG | 3 × 4 lead grid, multiple observations per lead, custom notes and repeated recordings |
| Workup, Scores | 21 presentations, 98 distinct findings, linked reference chapters, RACE, NIHSS, Apgar, GCS, RASS and study-specific probability models |
| Treatment, Operations | 22 treatment and 15 operations worksheets, repeatable rows, field checks, draft review and recorded excerpts |
| Medication, Calculator | 53 study cards, manually entered orders, unit conversions and separate reviewed medication documentation |
| Resuscitation | CPR duration, rhythm and pulse entries, electrical event logging, device reference and reversible-cause checklist |
| Library | Offline search across 112 protocol summaries, 219 chapters, 34 pathways, 42 tools, 19 agency topics, 43 facilities and 74,114 ICD-10-CM entries |
| Timeline, Handoff, Cases | Append-only revisions, undo, pending work, filters, UTC handoff, text and PDF output, JSON backup, v59 import and up to 20 archived cases |

## Boundaries of this port

- The [preserved v59 tree](reference/v59) contains all 172 tracked files at [bac8240](https://github.com/BanksChrissy/resus-record/tree/bac824005ca823b8a7c2610f5f48568ed5636dd4). This repository has its own history. The build reads only the local snapshot. It never updates the other repository or opens the old application database.
- v59 imports keep the original JSON for export. Some structured details, settings, relationships and unrecorded drafts remain only in that source. [Import notes](lib/chart/README.md) describe the projection. Backups contain one recorded case. Save work before changing cases.
- The new worksheets record reviewed text excerpts. Full structured re-editing, cross-linked orders and procedures, voice dictation, the anatomical and county maps, and the original PDF layout remain outside this version. Desktop PDF export writes a report directly. The browser uses Print to PDF.
- A reference selection or calculation never records an administration. The calculator and electrical study views deliberately withhold certain invalid or ambiguous results. See [calculation notes](lib/calc/README.md) and [assessment notes](lib/reason/README.md). No ECG interpretation is inferred.
- The reference material is a snapshot. There is no live protocol update, account sync, device integration or ePCR submission. The custom drawing surfaces have limited screen-reader support.

## Code and tests

- [app](app) owns the screen definitions, navigation, state transitions and drawing commands. [bridge.blood](app/bridge.blood) exports `station_step`. One UTF-8 request produces one frame and a new session snapshot. A resource request continues from the returned state so the original action runs once.
- [lib/chart](lib/chart), [lib/reason](lib/reason) and [lib/calc](lib/calc) keep record handling, assessments and arithmetic independent of the display.
- [hosts](hosts) contains the Qt and Canvas adapters. [scripts](scripts) contains the offline collection builder, bundler, installer and Linux packaging tools. Node reads selected local v59 modules at build time. The archived application code does not run inside either client.
- `make test` runs Blood tests on native and VM engines, comparison fixtures against v59, Qt tests, every worksheet and end-to-end WebAssembly scenarios. [BUILD.md](BUILD.md) includes a separate offline Chromium test. The comparisons check software behavior only.
