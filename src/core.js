export const STATUS = Object.freeze({
  needs_review: "Needs review",
  on_hold: "On hold",
  ready_to_pay: "Ready to pay",
  paid: "Paid",
  rejected: "Rejected",
});

export const REQUIRED_INVOICE_HEADERS = [
  "invoice_id", "vendor_id", "vendor_name", "invoice_date", "due_date",
  "invoice_amount", "currency", "po_number", "po_amount", "po_status",
  "invoiced_quantity", "received_quantity", "remit_bank_account",
  "remit_routing_number", "bank_change_requested",
];

export const REQUIRED_MASTER_HEADERS = [
  "vendor_id", "vendor_name", "vendor_status", "bank_account_on_file",
  "routing_number_on_file", "bank_last_verified_date", "payment_terms_days",
];

/** Parse RFC4180-style comma CSV without coercing any field values. */
export function parseCsv(text) {
  if (typeof text !== "string") throw new Error("CSV content must be text.");
  const input = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let endedOnRowBreak = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      endedOnRowBreak = false;
      continue;
    }
    if (char === '"') {
      if (field.length) throw new Error(`Unexpected quote at character ${i + 1}.`);
      quoted = true;
      endedOnRowBreak = false;
    } else if (char === ",") {
      row.push(field);
      field = "";
      endedOnRowBreak = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
      endedOnRowBreak = true;
    } else {
      field += char;
      endedOnRowBreak = false;
    }
  }
  if (quoted) throw new Error("CSV has an unclosed quoted field.");
  if (!endedOnRowBreak || field !== "" || row.length) {
    row.push(field);
    if (row.some((value) => value !== "")) rows.push(row);
  }
  if (!rows.length) throw new Error("The selected CSV is empty.");

  const headers = rows[0].map((header) => header.trim());
  if (headers.some((header) => !header)) throw new Error("CSV contains an empty column name.");
  if (new Set(headers).size !== headers.length) throw new Error("CSV contains duplicate column names.");
  const records = rows.slice(1).map((cells, index) => {
    if (cells.length !== headers.length) {
      throw new Error(`Row ${index + 2} has ${cells.length} fields; expected ${headers.length}.`);
    }
    return Object.fromEntries(headers.map((header, column) => [header, cells[column]]));
  });
  return { headers, records };
}

export function assertHeaders(headers, required, label) {
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`${label} is missing required column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`);
}

export function assertUniqueIds(records, key, label) {
  const seen = new Set();
  const duplicates = new Set();
  for (const record of records) {
    const value = record[key];
    if (!value) throw new Error(`${label} contains a blank ${key}.`);
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  if (duplicates.size) throw new Error(`${label} contains duplicate ${key} value${duplicates.size > 1 ? "s" : ""}: ${[...duplicates].join(", ")}.`);
}

export function createStatusMap(invoiceIds, status = "needs_review") {
  const statuses = Object.create(null);
  for (const invoiceId of invoiceIds) statuses[invoiceId] = status;
  return statuses;
}

export function reasonContainsSensitiveNumbers(reason, invoice = {}) {
  const text = String(reason ?? "");
  if (/\d{7,}/.test(text)) return true;
  const compactReason = text.replace(/\D/g, "");
  return [invoice.remit_bank_account, invoice.remit_routing_number].some((value) => {
    const digits = String(value ?? "").replace(/\D/g, "");
    return digits.length >= 4 && compactReason.includes(digits);
  });
}

function numericValue(value) {
  if (typeof value !== "string" || value.trim() === "") return NaN;
  return Number(value);
}

// Routing identifiers are nine decimal digits in the U.S. Some CSV exports
// drop their first zero. This helper is comparison-only; source values are never changed.
function comparableRouting(value) {
  const text = String(value ?? "");
  if (!/^\d{1,9}$/.test(text)) return text;
  return text.padStart(9, "0");
}

export function findVendor(invoice, masterRecords) {
  return masterRecords.find((vendor) => vendor.vendor_id === invoice.vendor_id) ?? null;
}

export function getInvoiceFlags(invoice, masterRecords) {
  const vendor = findVendor(invoice, masterRecords);
  const flags = [];
  if (!vendor) {
    flags.push({ key: "unmatched_vendor", severity: "critical", message: `Vendor ID ${invoice.vendor_id || "(blank)"} has no exact match in the master.` });
  } else {
    if (invoice.vendor_name && vendor.vendor_name && invoice.vendor_name.trim().toLocaleLowerCase() !== vendor.vendor_name.trim().toLocaleLowerCase()) {
      flags.push({ key: "name_conflict", severity: "critical", message: "Invoice supplier name differs from the supplier name on the matched vendor ID." });
    }
    const supplierStatus = (vendor.vendor_status ?? "").trim().toLocaleLowerCase();
    if (supplierStatus !== "active") {
      flags.push({ key: "vendor_not_active", severity: "critical", message: `Supplier status is ${vendor.vendor_status || "blank"}; confirm eligibility before payment.` });
    }
    const account = String(invoice.remit_bank_account ?? "");
    const masterAccount = String(vendor.bank_account_on_file ?? "");
    const routing = String(invoice.remit_routing_number ?? "");
    const masterRouting = String(vendor.routing_number_on_file ?? "");
    if (account !== masterAccount || comparableRouting(routing) !== comparableRouting(masterRouting)) {
      flags.push({ key: "bank_mismatch", severity: "critical", message: "Invoice remittance details do not match the vendor master. Verify independently; do not use invoice instructions to update the master." });
    }
  }
  if ((invoice.bank_change_requested ?? "").trim().toLocaleUpperCase() === "Y") {
    flags.push({ key: "bank_change_requested", severity: "critical", message: "Invoice requests a bank change. Verify it through a known, independent contact channel." });
  }
  if (!invoice.po_number || !invoice.po_amount) {
    flags.push({ key: "missing_po", severity: "critical", message: "Purchase order reference or amount is missing." });
  } else {
    const poState = (invoice.po_status ?? "").trim().toLocaleLowerCase();
    if (poState !== "open") flags.push({ key: "po_not_open", severity: "critical", message: `Purchase order status is ${invoice.po_status}; review before payment.` });
    const amount = numericValue(invoice.invoice_amount);
    const poAmount = numericValue(invoice.po_amount);
    if (Number.isFinite(amount) && Number.isFinite(poAmount) && amount > poAmount + 0.01) {
      flags.push({ key: "invoice_above_po", severity: "critical", message: "Invoice amount is above the purchase order amount." });
    }
  }
  const quantity = numericValue(invoice.invoiced_quantity);
  const received = numericValue(invoice.received_quantity);
  if (Number.isFinite(quantity) && Number.isFinite(received) && quantity !== received) {
    flags.push({ key: "quantity_mismatch", severity: "critical", message: "Invoiced and received quantities do not match." });
  }
  return flags;
}

export function canSetStatus(invoice, masterRecords, nextStatus) {
  if (!Object.hasOwn(STATUS, nextStatus)) return { allowed: false, reason: "Choose a valid status." };
  if (!["ready_to_pay", "paid"].includes(nextStatus)) return { allowed: true, reason: "" };
  const critical = getInvoiceFlags(invoice, masterRecords).filter((flag) => flag.severity === "critical");
  if (critical.length) return { allowed: false, reason: `Cannot set ${STATUS[nextStatus]} while ${critical.length} critical exception${critical.length === 1 ? "" : "s"} remain. Resolve the source/master record first.` };
  return { allowed: true, reason: "" };
}

export function formatMoney(value, currency = "USD") {
  const amount = numericValue(String(value ?? ""));
  if (!Number.isFinite(amount)) return "—";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD", maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency || "USD"} ${amount.toFixed(2)}`;
  }
}
