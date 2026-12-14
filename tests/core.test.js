import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, assertHeaders, assertUniqueIds, createStatusMap, reasonContainsSensitiveNumbers, findVendor, getInvoiceFlags, canSetStatus, STATUS } from "../src/core.js";

const invoice = (overrides = {}) => ({
  invoice_id: "INV-DEMO-1", vendor_id: "V001", vendor_name: "Example Supplier",
  invoice_amount: "125.00", currency: "USD", po_number: "PO-1", po_amount: "150.00",
  po_status: "open", invoiced_quantity: "1", received_quantity: "1",
  remit_bank_account: "001234500", remit_routing_number: "021000021",
  bank_change_requested: "N", ...overrides,
});
const vendor = (overrides = {}) => ({
  vendor_id: "V001", vendor_name: "Example Supplier", vendor_status: "active",
  bank_account_on_file: "001234500", routing_number_on_file: "21000021",
  ...overrides,
});

test("CSV parser retains leading zeros, commas, escaped quotes and multiline fields", () => {
  const parsed = parseCsv('invoice_id,remit_bank_account,description\r\nINV-1,001234500,"Box, large"\r\nINV-2,0000123,"He said ""pay""\nand wait"\r\n');
  assert.equal(parsed.records[0].remit_bank_account, "001234500");
  assert.equal(parsed.records[0].description, "Box, large");
  assert.equal(parsed.records[1].remit_bank_account, "0000123");
  assert.equal(parsed.records[1].description, 'He said "pay"\nand wait');
});

test("CSV parser rejects malformed widths and unclosed quotes", () => {
  assert.throws(() => parseCsv("a,b\n1"), /expected 2/);
  assert.throws(() => parseCsv('a,b\n1,"open'), /unclosed/);
});

test("header and duplicate identity checks are explicit", () => {
  assert.throws(() => assertHeaders(["invoice_id"], ["invoice_id", "vendor_id"], "Invoice batch"), /vendor_id/);
  assert.throws(() => assertUniqueIds([{ vendor_id: "V1" }, { vendor_id: "V1" }], "vendor_id", "Master"), /duplicate/);
});

test("status map safely accepts special invoice identifiers", () => {
  const statuses = createStatusMap(["__proto__", "constructor"]);
  assert.equal(Object.getPrototypeOf(statuses), null);
  assert.equal(statuses.__proto__, "needs_review");
  assert.equal(statuses.constructor, "needs_review");
});

test("audit reasons reject long digit strings and the invoice's bank values", () => {
  const record = invoice();
  assert.equal(reasonContainsSensitiveNumbers("Checked with procurement; hold for review.", record), false);
  assert.equal(reasonContainsSensitiveNumbers("Verified account 001234500 by email", record), true);
  assert.equal(reasonContainsSensitiveNumbers("Routing was 021 000 021", record), true);
  assert.equal(reasonContainsSensitiveNumbers("Reference 12345678", record), true);
});

test("exact vendor ID match does not infer a supplier from a similar name", () => {
  const record = invoice({ vendor_id: "V061", vendor_name: "Dell Technology Services LLC" });
  const master = [vendor({ vendor_id: "V024", vendor_name: "Dell Technologies" })];
  assert.equal(findVendor(record, master), null);
  assert.equal(getInvoiceFlags(record, master)[0].key, "unmatched_vendor");
});

test("routing comparison tolerates a dropped leading zero without mutating invoice text", () => {
  const record = invoice({ remit_routing_number: "021000021" });
  assert.equal(getInvoiceFlags(record, [vendor({ routing_number_on_file: "21000021" })]).length, 0);
  assert.equal(record.remit_routing_number, "021000021");
});

test("bank differences and change requests block payment status", () => {
  const record = invoice({ remit_bank_account: "009999", bank_change_requested: "Y" });
  const flags = getInvoiceFlags(record, [vendor()]);
  assert.ok(flags.some((flag) => flag.key === "bank_mismatch"));
  assert.ok(flags.some((flag) => flag.key === "bank_change_requested"));
  assert.equal(canSetStatus(record, [vendor()], "ready_to_pay").allowed, false);
  assert.equal(canSetStatus(record, [vendor()], "paid").allowed, false);
  assert.equal(canSetStatus(record, [vendor()], "on_hold").allowed, true);
});

test("a clean record can be approved but every status comes from the fixed set", () => {
  const record = invoice();
  const master = [vendor()];
  assert.deepEqual(getInvoiceFlags(record, master), []);
  assert.deepEqual(canSetStatus(record, master, "ready_to_pay"), { allowed: true, reason: "" });
  assert.equal(canSetStatus(record, master, "made_up").allowed, false);
  assert.ok(Object.hasOwn(STATUS, "needs_review"));
});
