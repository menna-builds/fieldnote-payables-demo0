# Requirements

## User-facing requirements

1. Import a November supplier invoice batch and a vendor master from local CSV files.
2. Match invoices to suppliers using exact `vendor_id` values; do not infer identity from similar supplier names.
3. Keep the imported vendor master read-only in the interface.
4. Preserve invoice bank-account and routing values as strings exactly as decoded from their CSV fields; never parse them as numbers or reformat stored source values.
5. Surface unmatched supplier IDs, name conflicts, inactive/suspended suppliers, bank changes or differences, purchase-order exceptions, and quantity mismatches for review.
6. Add an application status to each invoice. Every status change requires a non-empty reason and creates a log entry containing invoice ID, old/new status, reason, and timestamp.
7. Do not allow an invoice with unresolved critical source/master exceptions to move to Ready to Pay or Paid.
8. Keep imported rows and review history local to the current browser profile; do not send source data to a server or third party.
9. Keep the source CSVs and all supplier/banking data out of the public Git repository.
10. This is a demo for review, not an ERP, payment processor, or authoritative system of record.

## Privacy and operating constraints

- No account credentials, public upload service, server-side data store, or network-based processing.
- Bank values remain hidden in the invoice table and are masked in detail view unless explicitly revealed.
- The vendor master is never edited by app controls. Re-importing a file replaces the local imported snapshot; it does not mutate the supplied file.
- Reasons should explain workflow decisions and must not contain secrets or full bank details.
- Local browser storage is not encrypted. Use only in an appropriate controlled demo environment; clear local data when finished.

## Acceptance checks

- Parser handles quoted commas, escaped quotes, CRLF and leading-zero bank fields without numeric coercion.
- Exact vendor IDs map to the master; missing IDs remain unmatched even when names look similar.
- Bank differences and change requests are flagged.
- A reason is required for status changes; each accepted change is logged.
- Critical exceptions block Ready to Pay and Paid.
- No raw uploaded CSV files are present in the repository.
