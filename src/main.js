import { STATUS, REQUIRED_INVOICE_HEADERS, REQUIRED_MASTER_HEADERS, parseCsv, assertHeaders, assertUniqueIds, createStatusMap, reasonContainsSensitiveNumbers, getInvoiceFlags, canSetStatus, formatMoney } from "./core.js";

const STORE_KEY = "fieldnote-payables-demo-v1";
const VIEWS = { overview: "OVERVIEW", invoices: "INVOICES", vendors: "VENDOR MASTER", audit: "AUDIT LOG" };
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
let state = loadState();
let toastTimer;
let selectedInvoiceId = null;
let revealedBank = false;

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { invoices: [], vendors: [], statuses: Object.create(null), audit: [], filesLoaded: false };
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved.invoices) || !Array.isArray(saved.vendors) || !Array.isArray(saved.audit)) throw new Error("Invalid local state");
    return { ...saved, statuses: Object.assign(Object.create(null), saved.statuses ?? {}), filesLoaded: Boolean(saved.filesLoaded) };
  } catch {
    return { invoices: [], vendors: [], statuses: Object.create(null), audit: [], filesLoaded: false };
  }
}
function persist() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function statusFor(invoice) {
  return state.statuses[invoice.invoice_id] || "needs_review";
}
function statusChip(status) {
  const known = Object.hasOwn(STATUS, status) ? status : "needs_review";
  return `<span class="status-chip status-${known}">${escapeHtml(STATUS[known])}</span>`;
}
function flagsFor(invoice) {
  return getInvoiceFlags(invoice, state.vendors);
}
function flagLabel(flag) {
  const labels = {
    unmatched_vendor: "No master match", name_conflict: "Name conflict", vendor_not_active: "Vendor not active",
    bank_mismatch: "Bank mismatch", bank_change_requested: "Bank change requested", missing_po: "PO missing",
    po_not_open: "PO not open", invoice_above_po: "Over PO amount", quantity_mismatch: "Qty mismatch",
  };
  return labels[flag.key] || "Review required";
}
function signalMarkup(invoice) {
  const flags = flagsFor(invoice);
  if (!flags.length) return `<span class="signal ok">✓ Match clear</span>`;
  return `<div class="signal-list">${flags.slice(0, 2).map((flag) => `<span class="signal ${flag.severity === "critical" ? "danger" : "warn"}">${escapeHtml(flagLabel(flag))}</span>`).join("")}${flags.length > 2 ? `<span class="signal neutral">+${flags.length - 2}</span>` : ""}</div>`;
}
function showToast(message, isError = false) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3600);
}
function setView(view) {
  const valid = Object.hasOwn(VIEWS, view) ? view : "overview";
  for (const [key, id] of [["overview", "dashboard"], ["invoices", "invoiceView"], ["vendors", "vendorView"], ["audit", "auditView"]]) {
    $(`#${id}`).hidden = key !== valid || !state.filesLoaded;
  }
  $("#emptyState").hidden = state.filesLoaded;
  $("#crumbCurrent").textContent = VIEWS[valid];
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === valid));
  history.replaceState(null, "", `#${valid}`);
  if (state.filesLoaded) render();
}
function buildTableRow(invoice) {
  const vendor = state.vendors.find((item) => item.vendor_id === invoice.vendor_id);
  const name = vendor?.vendor_name || invoice.vendor_name || "Unknown supplier";
  return `<tr>
    <td><div class="invoice-cell"><strong>${escapeHtml(invoice.invoice_id || "(no ID)")}</strong><small>${escapeHtml(name)} · ${escapeHtml(invoice.vendor_id || "no vendor ID")}</small></div></td>
    <td class="amount">${escapeHtml(formatMoney(invoice.invoice_amount, invoice.currency))}</td>
    <td class="due-date">${escapeHtml(invoice.due_date || "—")}</td>
    <td>${signalMarkup(invoice)}</td><td>${statusChip(statusFor(invoice))}</td>
    <td><button class="row-open" data-open-invoice="${escapeHtml(invoice.invoice_id)}">Review →</button></td>
  </tr>`;
}
function emptyRow(columns, message) { return `<tr><td colspan="${columns}" class="empty-table">${escapeHtml(message)}</td></tr>`; }
function renderDashboard() {
  const total = state.invoices.reduce((sum, row) => sum + (Number(row.invoice_amount) || 0), 0);
  const exceptions = state.invoices.filter((row) => flagsFor(row).length > 0).length;
  const unmatched = state.invoices.filter((row) => !state.vendors.some((vendor) => vendor.vendor_id === row.vendor_id)).length;
  const reviewCount = state.invoices.filter((row) => statusFor(row) === "needs_review").length;
  const stats = [
    ["BATCH VALUE", formatMoney(total, "USD"), `${state.invoices.length} invoice records`],
    ["NEEDS REVIEW", String(reviewCount), "Status has not been advanced"],
    ["SOURCE EXCEPTIONS", String(exceptions), "One or more source checks flagged"],
    ["UNMATCHED IDS", String(unmatched), "Exact vendor ID not found", unmatched > 0],
  ];
  $("#statGrid").innerHTML = stats.map(([label, value, note, alert]) => `<article class="stat-card ${alert ? "alert" : ""}"><div class="stat-label">${escapeHtml(label)}</div><div class="stat-value">${escapeHtml(value)}</div><div class="stat-note">${escapeHtml(note)}</div></article>`).join("");
  const recent = [...state.invoices].sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))).slice(0, 8);
  $("#recentRows").innerHTML = recent.length ? recent.map(buildTableRow).join("") : emptyRow(6, "No invoices in this batch.");
  $("#dataFootnote").textContent = `${state.vendors.length} vendor master records · read only`;
  const loadNotice = $("#loadNotice");
  loadNotice.hidden = state.invoices.every((row) => state.vendors.some((v) => v.vendor_id === row.vendor_id));
  loadNotice.textContent = "At least one invoice vendor ID does not resolve in the imported master. Similar supplier names are not treated as a match.";
}
function renderInvoices() {
  const query = $("#invoiceSearch").value.trim().toLocaleLowerCase();
  const selectedStatus = $("#statusFilter").value;
  const rows = state.invoices.filter((row) => {
    const vendor = state.vendors.find((item) => item.vendor_id === row.vendor_id);
    const searchText = [row.invoice_id, row.vendor_id, row.vendor_name, vendor?.vendor_name].join(" ").toLocaleLowerCase();
    return (!query || searchText.includes(query)) && (selectedStatus === "all" || statusFor(row) === selectedStatus);
  });
  $("#invoiceRows").innerHTML = rows.length ? rows.map(buildTableRow).join("") : emptyRow(6, "No invoices match this filter.");
  $("#invoiceResultCount").textContent = `${rows.length} invoice${rows.length === 1 ? "" : "s"}`;
  $("#invoiceFootnote").textContent = "Imported source values stay unchanged";
}
function renderVendors() {
  const query = $("#vendorSearch").value.trim().toLocaleLowerCase();
  const rows = state.vendors.filter((vendor) => [vendor.vendor_id, vendor.vendor_name].join(" ").toLocaleLowerCase().includes(query));
  const countFor = (id) => state.invoices.filter((invoice) => invoice.vendor_id === id).length;
  $("#vendorRows").innerHTML = rows.length ? rows.map((vendor) => `<tr><td><span class="amount">${escapeHtml(vendor.vendor_id)}</span></td><td><div class="invoice-cell"><strong>${escapeHtml(vendor.vendor_name)}</strong><small>Imported reference · not editable</small></div></td><td><span class="vendor-status ${escapeHtml(String(vendor.vendor_status || "unknown").toLocaleLowerCase())}">${escapeHtml(vendor.vendor_status || "Unknown")}</span></td><td>${escapeHtml(vendor.payment_terms_days || "—")} days</td><td>${escapeHtml(vendor.bank_last_verified_date || "—")}</td><td>${countFor(vendor.vendor_id)}</td></tr>`).join("") : emptyRow(6, "No vendor records match this search.");
  $("#vendorResultCount").textContent = `${rows.length} vendor${rows.length === 1 ? "" : "s"}`;
  $("#vendorSummary").textContent = `${state.vendors.length} MASTER RECORDS`;
}
function renderAudit() {
  const entries = [...state.audit].reverse();
  $("#auditCountLarge").textContent = `${entries.length} entr${entries.length === 1 ? "y" : "ies"}`;
  $("#auditNavCount").textContent = String(entries.length);
  $("#auditList").innerHTML = entries.length ? entries.map((entry) => `<article class="audit-entry"><div class="audit-time">${escapeHtml(new Date(entry.at).toLocaleString())}</div><div class="audit-body"><strong>${escapeHtml(entry.invoiceId ? `${entry.invoiceId} · ${entry.event === "status_change" ? `${STATUS[entry.from] || entry.from} → ${STATUS[entry.to] || entry.to}` : "Imported"}` : "Batch import")}</strong><p>${escapeHtml(entry.reason)}</p></div><span class="signal neutral">${entry.event === "status_change" ? "STATUS CHANGE" : "IMPORT"}</span></article>`).join("") : `<div class="empty-table">No import or status history yet.</div>`;
}
function render() {
  $("#invoiceNavCount").textContent = String(state.invoices.length);
  renderDashboard();
  renderInvoices();
  renderVendors();
  renderAudit();
}
function detailMarkup(invoice) {
  const vendor = state.vendors.find((item) => item.vendor_id === invoice.vendor_id);
  const flags = flagsFor(invoice);
  const status = statusFor(invoice);
  const allowed = ["needs_review", "on_hold", "ready_to_pay", "paid", "rejected"];
  const options = allowed.map((key) => `<option value="${key}" ${key === status ? "selected" : ""}>${escapeHtml(STATUS[key])}</option>`).join("");
  const accountValue = revealedBank ? invoice.remit_bank_account : maskBank(invoice.remit_bank_account);
  const routingValue = revealedBank ? invoice.remit_routing_number : maskBank(invoice.remit_routing_number);
  const flagHtml = flags.length ? flags.map((flag) => `<div class="warning-item ${flag.key === "missing_po" ? "warn" : ""}">${escapeHtml(flag.message)}</div>`).join("") : `<div class="warning-item ok">No source/master exceptions detected by this demo.</div>`;
  const stateOptionsDisabled = "";
  return `<div class="detail-heading"><div class="eyebrow">${escapeHtml(invoice.invoice_id)} · ${escapeHtml(invoice.vendor_id)}</div><h2 id="detailTitle">${escapeHtml(vendor?.vendor_name || invoice.vendor_name || "Unmatched supplier")}</h2><p>${escapeHtml(invoice.invoice_date || "Date not provided")} · Invoice source record</p><div class="detail-amount">${escapeHtml(formatMoney(invoice.invoice_amount, invoice.currency))}</div><div style="margin-top:10px">${statusChip(status)}</div></div>
    <div class="detail-section"><h3>SOURCE CHECKS · ${flags.length} FLAG${flags.length === 1 ? "" : "S"}</h3><div class="warning-list">${flagHtml}</div></div>
    <div class="detail-section"><h3>SUPPLIER RESOLUTION</h3><div class="detail-grid"><div class="detail-field"><span>Invoice vendor ID</span><strong>${escapeHtml(invoice.vendor_id || "—")}</strong></div><div class="detail-field"><span>Master match</span><strong>${vendor ? escapeHtml(`${vendor.vendor_id} · ${vendor.vendor_status}`) : "No exact match"}</strong></div><div class="detail-field"><span>Invoice supplier name</span><strong>${escapeHtml(invoice.vendor_name || "—")}</strong></div><div class="detail-field"><span>Master supplier name</span><strong>${escapeHtml(vendor?.vendor_name || "—")}</strong></div></div><p class="readonly-note">Vendor master fields are read-only. This page does not modify supplier records.</p></div>
    <div class="detail-section"><h3>REMITTANCE · SOURCE TEXT</h3><div class="detail-grid"><div class="detail-field"><span>Bank account</span><strong class="bank-value">${escapeHtml(accountValue || "—")}</strong></div><div class="detail-field"><span>Routing number</span><strong class="bank-value">${escapeHtml(routingValue || "—")}</strong></div></div><button class="reveal-button" id="revealBankButton">${revealedBank ? "Mask bank values" : "Reveal this invoice’s bank values"}</button><p class="readonly-note">Stored as text exactly as read from the invoice CSV; values are never converted to numbers.</p></div>
    <div class="detail-section"><h3>STATUS & REASON LOG</h3><form class="status-form" id="statusForm"><label>New status<select id="newStatus">${options}</select></label><label>Reason for change<textarea id="statusReason" maxlength="400" placeholder="Explain the review decision; do not paste bank details or secrets."></textarea></label><p class="form-hint">Ready to Pay and Paid remain blocked while critical exceptions are present.</p><div class="form-error" id="formError" aria-live="polite"></div><button class="button button-primary" type="submit" ${stateOptionsDisabled}>Save status and reason</button></form></div>`;
}
function maskBank(value) {
  const text = String(value ?? "");
  if (!text) return "Not provided";
  return `${"•".repeat(Math.max(4, Math.min(10, text.length - 2)))}${text.slice(-2)}`;
}
function renderDetail() {
  const invoice = state.invoices.find((row) => row.invoice_id === selectedInvoiceId);
  if (!invoice) return;
  $("#detailContent").innerHTML = detailMarkup(invoice);
  $("#statusForm").addEventListener("submit", saveStatus);
}
function openInvoice(id) {
  const invoice = state.invoices.find((row) => row.invoice_id === id);
  if (!invoice) return;
  selectedInvoiceId = id;
  revealedBank = false;
  $("#invoiceModal").hidden = false;
  document.body.classList.add("modal-open");
  renderDetail();
}
function saveStatus(event) {
  event.preventDefault();
  const invoice = state.invoices.find((row) => row.invoice_id === selectedInvoiceId);
  if (!invoice) return;
  const nextStatus = $("#newStatus").value;
  const reason = $("#statusReason").value.trim();
  const error = $("#formError");
  if (!reason) { error.textContent = "A reason is required to change the status."; return; }
  if (reasonContainsSensitiveNumbers(reason, invoice)) { error.textContent = "Do not include bank numbers or long numeric identifiers in the audit reason."; return; }
  const previous = statusFor(invoice);
  if (nextStatus === previous) { error.textContent = "Choose a different status to create a status-change log entry."; return; }
  const check = canSetStatus(invoice, state.vendors, nextStatus);
  if (!check.allowed) { error.textContent = check.reason; return; }
  state.statuses[invoice.invoice_id] = nextStatus;
  state.audit.push({ event: "status_change", invoiceId: invoice.invoice_id, from: previous, to: nextStatus, reason, at: new Date().toISOString() });
  persist();
  render();
  closeInvoice();
  showToast(`Status updated to ${STATUS[nextStatus]}; reason added to local log.`);
}
function closeInvoice() {
  $("#invoiceModal").hidden = true;
  document.body.classList.remove("modal-open");
  selectedInvoiceId = null;
  revealedBank = false;
}
async function readFile(input) {
  const file = input.files?.[0];
  if (!file) throw new Error("Choose both CSV files before importing.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Each CSV must be smaller than 15 MB for this local demo.");
  return file.text();
}
function importData(invoiceText, masterText) {
  const invoicesCsv = parseCsv(invoiceText);
  const masterCsv = parseCsv(masterText);
  assertHeaders(invoicesCsv.headers, REQUIRED_INVOICE_HEADERS, "Invoice batch");
  assertHeaders(masterCsv.headers, REQUIRED_MASTER_HEADERS, "Vendor master");
  assertUniqueIds(invoicesCsv.records, "invoice_id", "Invoice batch");
  assertUniqueIds(masterCsv.records, "vendor_id", "Vendor master");
  if (!invoicesCsv.records.length) throw new Error("The invoice batch has no records.");
  if (!masterCsv.records.length) throw new Error("The vendor master has no records.");
  const previousStatus = state.statuses;
  const nextStatuses = createStatusMap(invoicesCsv.records.map((row) => row.invoice_id));
  const timestamp = new Date().toISOString();
  const audit = [...state.audit];
  for (const row of invoicesCsv.records) {
    const reason = previousStatus[row.invoice_id]
      ? "Source files re-imported; status reset to Needs review. Re-check this source record before payment."
      : "Initial local import; review source fields and supplier match before payment.";
    audit.push({ event: "import", invoiceId: row.invoice_id, reason, at: timestamp });
  }
  audit.push({ event: "import", reason: `Local source files imported: ${invoicesCsv.records.length} invoices and ${masterCsv.records.length} read-only vendor records.`, at: timestamp });
  state = { invoices: invoicesCsv.records, vendors: masterCsv.records, statuses: nextStatuses, audit, filesLoaded: true };
  persist();
}
function bindImportControls() {
  const invoiceFile = $("#invoiceFile");
  const masterFile = $("#masterFile");
  const button = $("#importButton");
  const refreshButton = () => {
    $("#invoiceFileName").textContent = invoiceFile.files?.[0]?.name || "Choose CSV file";
    $("#masterFileName").textContent = masterFile.files?.[0]?.name || "Choose CSV file";
    button.disabled = !(invoiceFile.files?.length && masterFile.files?.length);
  };
  invoiceFile.addEventListener("change", refreshButton);
  masterFile.addEventListener("change", refreshButton);
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Reading locally…";
    try {
      const [invoiceText, masterText] = await Promise.all([readFile(invoiceFile), readFile(masterFile)]);
      importData(invoiceText, masterText);
      $("#loadNotice").hidden = false;
      setView("overview");
      showToast("Both files imported locally. Review the flagged records before payment.");
    } catch (error) {
      showToast(error.message || "Could not import these CSV files.", true);
      button.textContent = "Import both files →";
      button.disabled = false;
    }
  });
}
function replaceFiles() {
  $("#invoiceFile").value = "";
  $("#masterFile").value = "";
  $("#invoiceFileName").textContent = "Choose CSV file";
  $("#masterFileName").textContent = "Choose CSV file";
  $("#importButton").textContent = "Import both files →";
  $("#importButton").disabled = true;
  setView("overview");
  $("#emptyState").hidden = false;
  $("#dashboard").hidden = true;
  showToast("Select the new source files. Existing data stays local until a successful import.");
}
function clearData() {
  if (!confirm("Clear all imported invoices, vendor records, statuses and local audit history from this browser profile? This cannot be undone.")) return;
  localStorage.removeItem(STORE_KEY);
  state = { invoices: [], vendors: [], statuses: Object.create(null), audit: [], filesLoaded: false };
  closeInvoice();
  setView("overview");
  showToast("Local demo data cleared.");
}

$$(".nav-item").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
$$('[data-view="invoices"].link-button').forEach((button) => button.addEventListener("click", () => setView("invoices")));
$("#invoiceSearch").addEventListener("input", renderInvoices);
$("#statusFilter").addEventListener("change", renderInvoices);
$("#vendorSearch").addEventListener("input", renderVendors);
$("#closeDetail").addEventListener("click", closeInvoice);
$("#invoiceModal").addEventListener("click", (event) => {
  if (event.target === $("#invoiceModal")) closeInvoice();
  if (event.target.closest("#revealBankButton")) {
    revealedBank = !revealedBank;
    renderDetail();
  }
});
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !$("#invoiceModal").hidden) closeInvoice(); });
$("#clearDataButton").addEventListener("click", clearData);
["#replaceFilesButton", "#replaceFilesButton2", "#replaceFilesButton3", "#replaceFilesButton4"].forEach((selector) => $(selector).addEventListener("click", replaceFiles));
$("#recentRows").addEventListener("click", (event) => { const button = event.target.closest("[data-open-invoice]"); if (button) openInvoice(button.dataset.openInvoice); });
$("#invoiceRows").addEventListener("click", (event) => { const button = event.target.closest("[data-open-invoice]"); if (button) openInvoice(button.dataset.openInvoice); });
bindImportControls();
const initialView = location.hash.slice(1);
setView(state.filesLoaded ? (Object.hasOwn(VIEWS, initialView) ? initialView : "overview") : "overview");
