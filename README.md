# Blood

[Open Blood](https://bankschrissy.github.io/clinical-workstation-blood/) · [Field guide](https://bankschrissy.github.io/clinical-workstation-blood/#snhd) · [Agency references](https://bankschrissy.github.io/clinical-workstation-blood/#agency)

Blood is a local-first EMS simulator written in Blood. The web and desktop apps use the Blood engine for charting and calculations. The [field interface](field/BUILD.md) on GitHub Pages uses touch controls, native scrolling and a WebAssembly build of that engine.

**Simulation only.** Use invented encounters. Clinical and operational validation are outstanding. Keep real patient and employer information out of Blood. Cases, drafts and exports are unencrypted.

[Compare the workflows with Clinical Workstation v59](docs/parity.md)

![Blank Blood overview with quick entry and record controls](docs/overview.png)

## Try it

- On iPhone, open the link in Safari and choose **Share → Add to Home Screen**. The shortcut uses the name **Blood** and the blood bag icon. Open online once and check for **Offline ready**. An old shortcut may retain its original name and icon.
- Blood starts blank. Tap the encounter banner to edit case details. **Cases → New case** archives work you have entered. Upgrading removes untouched examples while keeping edited cases and drafts.
- Tap the blood bag for Home. The menu button on the right opens navigation, and Back returns to the previous view. Settings is in the upper right.
- Choose a full form from Home or open **Freestyle** to search individual fields. Add related fields to one entry, repeat a measurement, then tap **Record all**. Freestyle writes to the same encounter records as the full forms. Older incompatible drafts stay readable for manual re-entry.
- Use **Workup** for the focused exam, ABCDE, body map or differential. **Scores** stores separate drafts. **Arrest** logs quick actions immediately. The CPR cycle remains visible while consulting a reference.
- Review incomplete entries and draft work under **Handoff**. Use **All forms** for detailed events or **Close case** for disposition and closure. Open a Timeline row to add linked observations, edit, retime or void it. Corrections retain the original entry. Handoff wording requires review after a change.
- **Settings** on the web opens device tools for the manual, renewal dates and local storage. The installed site also offers **Save drafts & update** and a session-only screen wake option on supported devices. The desktop version displays the storage location. Neither edition syncs to an account.

## Field guide

Search 639 topics, including 112 protocol summaries, 53 medication cards, 43 facilities, 19 agency topics, 34 diagnostic pathways, 42 tools, 219 chapters, 25 assessment pages and 92 supporting pages. The separate code index includes 74,114 ICD-10-CM entries. Source links require internet access. Verify current authorized policies independently. The provider filter is a study aid and cannot establish scope.

The facility directory supports manual coordinates and straight-line distance sorting. In the web edition, **Locate once** requests a position only after confirmation. Position data stays out of saved cases. It is not live routing or availability. Optional facility notes are stored separately in the browser and encrypted with a user-supplied passphrase. Losing the passphrase loses access to that note.

The web edition can store a user-selected July 2026 SNHD PDF and export the selected section offline. The title and 183-page count provide an edition check only. Browser dictation uses explicit on-device recognition where available, or the keyboard. Review the wording before applying.

## Records and portability

The browser saves locally and uses IndexedDB for larger sessions. Clearing site data may erase cases, settings and offline access. Keep exports before changing browsers, deleting a shortcut or moving devices.

| Cases action | What travels |
| --- | --- |
| Export current case as JSON | Recorded entries, revisions and retained import source |
| Export case with drafts | One active case plus unrecorded work |
| Export all cases and drafts | Active case and local archives, subject to a 25 MiB limit |
| Import | One case, a full Blood workspace or an editable v59 export |

An import preserves existing cases, subject to a limit of 20 archived cases. Device-only notes, renewal dates and manual files stay on the device. The full workspace includes local display choices and favorites. The clinical, handoff, reviewed and audit PDF reports serve different review needs. Full audit includes draft information. Browser reports use the print dialog if the PDF fonts cannot reproduce the text.

The original [v59 snapshot](reference/v59) is preserved at commit `bac824005ca823b8a7c2610f5f48568ed5636dd4`. Blood never opens its autosave. The importer maps all 37 worksheet types. Historical medications with missing weight stay unweighted during correction. Check imported wall times and review any unresolved drafts. Some legacy fields remain available only in the retained JSON. See [import limits](lib/chart/README.md). Report layouts and some editor interactions differ from v59.

## Build and verify

To reproduce the published GitHub Pages app, follow the [field build and test instructions](field/BUILD.md). See [BUILD.md](BUILD.md) for the compiler and desktop toolchain. `make web` builds the original Canvas host in `build/Blood.html` and `build/pages/`. Use `make demo` for a temporary desktop session or `make run` for local autosave. Desktop and browser saves are separate.

Run `make test` for both Blood engines, v59 comparisons, Qt checks, worksheet coverage, rapid logging, recovery, imports and guide tests. Additional browser checks are in [BUILD.md](BUILD.md). These checks measure software behavior. See [calculation](lib/calc/README.md) and [assessment](lib/reason/README.md) assumptions and limits.
