# Encounter records in Blood

This pure library keeps an append-only fictional case log. It does no networking, clock reading or file access. The caller supplies epoch milliseconds and decides where to persist a successful checkpoint. Use synthetic cases only.

- Read the visible timeline through `effective`. Rows sort by observation time, original entry time and original id. Raw `Chart.events` includes superseded, voided and undo rows.
- Use `record_vitals` and `amend_vitals` for structured vital sets. Empty measurements stay absent. A partial set remains partial even if older values exist. A nonnumeric or out-of-bounds field rejects the entire set.
- `record` and `record_at` return zero on rejection. `undo` appends an inverse operation. `pending_items` and `resolve` track explicit documentation follow-up.
- `run_timing` derives elapsed milliseconds from the effective start, stop, resume and close events. `handoff` shows UTC times and the latest single vital set. It is a review aid and never fills in missing measurements.
- `backup` returns a versioned JSON string. An empty result means failure. `restore` returns None for an unsupported or invalid envelope. Keep the previous checkpoint intact until a replacement succeeds. These files are plain text and provide no confidentiality or authentication.

## Importing v59 fictional backups

Use `import_v59(text)` with the original editable JSON envelope, version 1. It never contacts the old site or reads its database. Input and output are capped at 25 MiB, including the embedded source. A chart can hold 10,000 audit entries. Invalid numeric values, unsupported vital observations without any recognized measurement, missing targets, forward corrections and oversized fields can reject the conversion. Check the result before replacing a case.

The projection includes run name, mode, weight, recorder, combined history, precipitating symptoms, event order, original times, corrected times, voids, manual timing and structured vital sets. Native ids count input rows starting at one. The exact original input survives in `Chart.source_v59` and is included in every Blood chart backup. Editing the imported chart leaves that source unchanged.

Other records become labeled text. Nested values remain JSON text. Team rosters, form drafts, prior acknowledgements, settings, hidden fields, relational links, unrecognized metadata and original string ids remain in the retained source. They do not become editable native controls. Imported medication records require review. No medication administration or clinical completeness is inferred. Drafts never become handoff observations. Native backups are a different format from v59.

## Checking the library

Run `blood check`, `blood lint`, `blood test --engine vm` and `blood test --engine native` in this directory with Blood 0.0.26. Tests include fictional corrected and voided v59 records, typed observation boundaries, elapsed time, repeated undo, invalid backups and generated action histories.
