# Fieldnote Payables Demo

A static, browser-only review desk for importing a supplier invoice batch and its vendor master. The vendor master is read-only in the UI; invoices are matched by exact `vendor_id`; status changes require a reason and are added to a local audit log.

## Privacy and safety

This is a demonstrator, not an ERP, bank portal, or payment system. It does not have a server endpoint for invoice data. CSV files are selected and parsed by the browser and the imported rows, including bank details, are saved in browser `localStorage` on the current profile. Bank fields are kept as text. Local browser storage is not encrypted: run only in a controlled environment and clear local data when finished. Never put source CSVs, supplier data, bank values, or production records in this public repository.

The UI masks bank details unless a reviewer explicitly reveals a value in a single invoice detail sheet. The app blocks `Ready to Pay` and `Paid` while critical source/master exceptions remain. This is a demo guardrail, not a payment authorization control.

Audit reasons are required for status changes. The form blocks long digit sequences and the current invoice's bank values to reduce the chance of storing account details in the local log; use short decision-focused reasons.

## Run locally

Python 3 is sufficient; there are no runtime package dependencies.

```sh
python3 -m http.server 3000 --bind 127.0.0.1
```

Open `http://127.0.0.1:3000`, choose both CSV files, and import. The app makes no runtime API calls. To clear imported files and review history, use **Clear local demo data**.

## Tests

```sh
npm test
```

The test suite uses Node's built-in test runner and synthetic, non-sensitive fixture strings. No supplier CSV data is included.
