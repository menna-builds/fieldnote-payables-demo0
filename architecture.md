# Architecture and design

## Product architecture

A static browser-only application with no backend, database, analytics, or third-party runtime calls. The user selects the invoice batch and vendor master CSV files from their device. Parsing, matching, review, and persistence all occur in the browser. Source rows and review state are stored in browser `localStorage`; clearing browser storage removes them. The public repository contains application code and tests only, never supplier CSVs or exported financial data.

CSV parsing retains all field values as strings. Invoice bank account and routing values are stored without numeric conversion or formatting. Vendor lookup is an exact `vendor_id` match. The imported vendor master is displayed as read-only; exceptions are not silently corrected. Application status changes require a reason and append an immutable-style audit event in the local demo store. This is an instructional prototype, not a payment system or authoritative accounting record.

## Design direction: Audit Paper

- **Design Movement:** Contemporary archival stationery, pairing documentary clarity with a restrained operations dashboard.
- **Core Principles:** Legibility before decoration; explicit provenance; exceptions are visible but not alarmist; actions leave a trace.
- **Color Philosophy:** Warm paper backgrounds reduce the feel of a generic SaaS console; ink blue anchors structure and trust; terracotta and amber highlight attention states.
- **Layout Paradigm:** A narrow vertical navigation rail opens into a broad working ledger, with summary figures above a compact, scan-friendly table.
- **Signature Elements:** Fine ledger rules; small stamped status labels; document-style invoice detail sheets.
- **Interaction Philosophy:** The interface asks for deliberate reasons when status changes, keeps supplier master records non-editable, and makes risky discrepancies difficult to overlook.
- **Animation:** Subtle 140–180ms opacity/position transitions for panels and status feedback; no motion in the financial table; respect reduced-motion preferences.
- **Typography System:** DM Sans for interface and data; medium-weight titles, tabular numerals for money and counts, compact uppercase metadata labels.
- **Brand Essence:** A careful desk for demo payables review; precise, calm, accountable.
- **Brand Voice:** Direct and documentary. Examples: “Review the source before changing status.” “This supplier ID has no master record.”
- **Wordmark & Logo:** A bespoke ledger-stamp mark: two offset ruled lines inside a rounded square, paired with the uppercase wordmark “FIELDNOTE / PAYABLES”.
- **Signature Brand Color:** Ink blue `#24415A`.

## Technical structure

- `index.html`: Single-page app shell.
- `styles.css`: Responsive styling.
- `src/core.js`: CSV parser, exact-key matching, exception checks, and status transition policy.
- `src/main.js`: Browser-only UI, local storage, import workflow, and audit log.
- `tests/core.test.js`: Node built-in tests for CSV fidelity, matching and approval guardrails.
- `public/manus-routes.json`: Single-route preview manifest.

The Python standard-library HTTP server is used only to serve static project files in development. It does not receive uploaded CSV contents; file reads happen through browser APIs and no upload endpoint exists.
