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
| Export retained v59 source | The original imported JSON, without subsequent Blood edits. |

Neither export of a Blood case includes the local archive. Both have a 25 MiB limit. A chart supports up to 10,000 audit rows and 20 crew names. `backup` returns an empty string on validation or size failure. `restore` returns `None` for invalid or unsupported chart envelopes. Preserve the previous checkpoint until the replacement succeeds.

## Importing v59

`import_v59(text)` accepts the editable `resus-record-backup` version 1 envelope. The input and resulting Blood chart backup must each fit within 25 MiB. Since the backup includes the original source, even a smaller input can exceed the output limit. Conversion is all-or-nothing. Invalid measurements, unsupported vital sets, duplicate IDs, forward corrections and oversized fields can reject a case.

Run name, mode, weight, recorder, combined history, precipitating symptoms, event order, corrected times, voids and recognized vital measurements transfer to the chart. Other events become labeled text, with nested values retained as JSON text. Imported medication records require review. The importer does not rebuild editable v59 worksheets, team rosters, drafts, settings or relationships. The original data remains in `Chart.source_v59` and can be exported from Cases.

Run `make test-native` and `make test-vm` from the repository root with Blood 0.0.26. See [BUILD.md](../../BUILD.md) for end-to-end tests.
