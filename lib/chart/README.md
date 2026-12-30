# Encounter records in Blood

This library manages a fictional chart in memory. The host supplies epoch milliseconds and persists successful changes. Saves and exports are unencrypted.

## Timeline

- `Chart.events` stores original entries, revisions, voids and undo operations. IDs start at one. A revision targets an original entry. An optional `link` points to an earlier original entry, such as the source of linked reassessment vitals.
- `effective` returns the current nonvoided entries in observation order, breaking ties by original entry time and ID. `lookup` resolves an original ID. `revisions` returns its history. `undo` appends an inverse operation.
- `record` and `record_at` return zero on rejection. `pending_items` and `resolve` track follow-up. `record_vitals` and `amend_vitals` validate a whole set. Missing readings stay blank.
- `Event.structured` stores form-specific data for supported Blood entries. The application checks each form before reopening it. A generic text amendment clears that revision’s structured data so older values cannot silently override the amended text.
- `run_timing` uses explicit start, pause, resume and close events. `handoff` uses effective entries, UTC times and the latest single vital set. Pending entries are flagged. Drafts stay outside the chart.

## Backup formats

| Cases action | Contents |
| --- | --- |
| Export current case as JSON | `clinical-workstation-blood` version 1. One chart, crew, recorded entries, audit history and any retained v59 source. |
| Export case with drafts | `blood-workstation-drafts` version 1. One active workspace including its chart and local drafts. The [application](../../app/workflow.blood) handles this format. |
| Export all cases and drafts | `blood-full-workspace` version 1. Includes active and archived cases and drafts. |
| Export retained v59 source | The original imported JSON, without subsequent Blood edits. |

Single-case exports exclude the archive. All three Blood backup options have a 25 MiB limit. A chart supports up to 10,000 audit rows and 20 crew names. `backup` returns an empty string on validation or size failure. `restore` returns `None` for invalid or unsupported chart envelopes. Preserve the previous checkpoint until the replacement succeeds.

## Importing v59

`import_v59(text)` accepts the editable `resus-record-backup` version 1 envelope. The input and resulting Blood chart backup must each fit within 25 MiB. Since the backup includes the original source, even a smaller input can exceed the output limit. Conversion is all-or-nothing. Invalid measurements, unsupported vital sets, duplicate IDs, forward corrections and oversized fields can reject a case.

The chart preserves recorded values, event order, corrected times, voids, recorder labels and the original v59 file. Run details include the weight and explicit weight basis when available. The crew picker accepts the first 20 unique names of up to 160 bytes. The original team, including colors, remains in the retained JSON.

- All 22 treatment and 15 operations worksheet types have field-name mappings. Compatible records reopen in the Blood editor with scalar fields, up to 40 repeated rows and up to 40 links. A live schema check guards against applying a correction after field labels change. Unsupported forms and larger series remain available as text and in the source.
- Medication records with usable historical weight snapshots reopen in the medication editor. A missing group remains unspecified. The importer never substitutes the current case weight for a missing event snapshot. Such records stay in text form for review. The original metadata for presets and calculations remains in the source.
- Recorded history and narrative values have structured editors. Vitals support separate pressure readings and legacy combined pressure pairs. The importer validates linked identifiers against original events and translates them to local IDs. The first prior source is available from the timeline. Worksheet links also retain forward references.
- New vital sets in progress, narrative drafts and handoff wording reopen as separate drafts. The clinical report excludes them. Other v59 drafts, settings, unsupported fields and form-specific metadata remain in the retained source. Use **Export retained v59 source** to recover the original file.

`node lib/chart/generate-v59.mjs --check` verifies worksheet import labels against the snapshot. After building WebAssembly and the collections, `node tests/legacy.mjs` exercises the import bridge with the v59 exporter and Blood editors.

Run `make test-native` and `make test-vm` from the repository root with Blood 0.0.26. See [BUILD.md](../../BUILD.md) for end-to-end tests.
