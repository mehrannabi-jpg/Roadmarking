const STORAGE_KEY = "roadmarking.reports.v1";
const TOKEN_KEY = "roadmarking.session.token";
const USER_KEY = "roadmarking.session.user";
const form = document.getElementById("report-form");
const rows = document.getElementById("rows");
const template = document.getElementById("row-template");
const statusEl = document.getElementById("status");
const API_BASE = (window.ROADMARKING_API_URL || "").replace(/\/$/, "");
let remoteReportsCache = [];
let remoteInventoryCache = null;
const number = (selector, root = document) => Number(root.querySelector(selector)?.value || 0);
const fa = value => new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value);
const jalaliToday = () => {
  const parts = new Intl.DateTimeFormat("en-u-ca-persian", { year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(new Date());
  const get = type => parts.find(p => p.type === type)?.value || "";
  return get("year") + "/" + get("month") + "/" + get("day");
};
function jalaliToISO(value) {
  const digits = value.replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  const m = digits.trim().match(/^(\\d{4})[\\/-](\\d{1,2})[\\/-](\\d{1,2})$/);
  if (!m) throw new Error("تاریخ را به شکل سال/ماه/روز شمسی وارد کنید.");
  const wanted = m.slice(1).map(Number);
  const start = new Date(wanted[0] + 621, 2, 15);
  for (let offset=-35; offset<370; offset++) {
    const d = new Date(start); d.setDate(start.getDate()+offset);
    const p = new Intl.DateTimeFormat("en-u-ca-persian", {year:"numeric",month:"numeric",day:"numeric"}).formatToParts(d);
    const get = t => Number(p.find(x=>x.type===t)?.value);
    if (get("year")===wanted[0] && get("month")===wanted[1] && get("day")===wanted[2]) return d.toISOString().slice(0,10);
  }
  throw new Error("تاریخ شمسی واردشده معتبر نیست.");
}
function isoToJalali(value) {
  if (!value) return "";
  const d = new Date(value + "T12:00:00");
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
}
const readReports = () => { try { const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); return Array.isArray(data) ? data : []; } catch { return []; } };
const saveReports = reports => localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
const token = () => sessionStorage.getItem(TOKEN_KEY) || "";
const currentUser = () => { try { return JSON.parse(sessionStorage.getItem(USER_KEY) || "null"); } catch { return null; } };
const authHeaders = extra => ({ ...(extra || {}), ...(token() ? { Authorization: "Bearer " + token() } : {}) });

function updateAuthView() {
  const user = currentUser();
  document.getElementById("login-panel").hidden = !!user || !API_BASE;
  document.getElementById("session-panel").hidden = !user;
  document.getElementById("app-panels").hidden = false;
  document.getElementById("session-name").textContent = user ? user.display_name + " (" + (user.role === "admin" ? "مدیر" : "اپراتور") + ")" : "حالت آفلاین";
  document.getElementById("admin-panel").hidden = !user || user.role !== "admin";
  const operatorInput = document.getElementById("operator");
  if (user) { operatorInput.value = user.display_name; operatorInput.readOnly = true; }
  else operatorInput.readOnly = false;
  const supervisorInput = document.getElementById("supervisor");
  supervisorInput.value = user ? user.display_name : "";
  supervisorInput.readOnly = true;
  supervisorInput.placeholder = user ? "" : "برای ثبت نام ناظر وارد سامانه شوید";
  updateSyncStatus();
}
async function login(event) {
  event.preventDefault();
  if (!API_BASE) { document.getElementById("login-message").textContent = "نشانی سرور هنوز تنظیم نشده است."; return; }
  const message = document.getElementById("login-message");
  message.textContent = "در حال بررسی...";
  try {
    const response = await fetch(API_BASE + "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: document.getElementById("login-username").value.trim(), password: document.getElementById("login-password").value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "ورود انجام نشد");
    sessionStorage.setItem(TOKEN_KEY, data.access_token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(data.user));
    document.getElementById("login-form").reset();
    message.textContent = "";
    updateAuthView();
    await loadReports();
  } catch (error) { message.textContent = error.message || "ارتباط با سرور برقرار نشد."; }
}
function logout() {
  sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(USER_KEY);
  updateAuthView(); renderReports(readReports()); statusEl.textContent = "از حساب خارج شدید؛ ثبت آفلاین همچنان فعال است.";
}
async function createOperator(event) {
  event.preventDefault();
  const message = document.getElementById("operator-message");
  try {
    const response = await fetch(API_BASE + "/api/admin/operators", {
      method: "POST", headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        username: document.getElementById("new-username").value.trim(),
        display_name: document.getElementById("new-display-name").value.trim(),
        password: document.getElementById("new-password").value
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "ساخت حساب انجام نشد");
    message.textContent = "حساب اپراتور ساخته شد: " + data.display_name;
    document.getElementById("operator-form").reset();
  } catch (error) { message.textContent = error.message || "خطا در ساخت حساب"; }
}
function addRow() {
  const fragment = template.content.cloneNode(true);
  fragment.querySelector(".remove-row").addEventListener("click", event => { event.currentTarget.closest(".operation-row").remove(); updateTotals(); });
  fragment.querySelectorAll("input").forEach(input => input.addEventListener("input", updateTotals));
  rows.appendChild(fragment); updateTotals();
}
function collectRows() {
  return [...rows.querySelectorAll(".operation-row")].map(row => ({
    address: row.querySelector(".address").value.trim(),
    marking_type: row.querySelector(".marking-type").value.trim(),
    length_m: number(".length", row),
    filled_parts: number(".filled-parts", row),
    empty_parts: number(".empty-parts", row),
    fill_ratio: (number(".filled-parts", row) + number(".empty-parts", row)) > 0 ? number(".filled-parts", row) / (number(".filled-parts", row) + number(".empty-parts", row)) : 0,
    effective_length_m: number(".length", row) * ((number(".filled-parts", row) + number(".empty-parts", row)) > 0 ? number(".filled-parts", row) / (number(".filled-parts", row) + number(".empty-parts", row)) : 0)
  }));
}
function calculate() {
  return {
    white_consumed: number("#white-consumed"),
    yellow_consumed: number("#yellow-consumed")
  };
}
function updateOpeningBalances() {
  const localPending = readReports().filter(report => !report.synced);
  localPending.sort((a, b) => (Date.parse(b.created_at || "") || Number(b.id || 0)) - (Date.parse(a.created_at || "") || Number(a.id || 0)));
  const localLatest = localPending[0];
  const serverTime = Date.parse(remoteInventoryCache?.created_at || "") || 0;
  const localTime = localLatest ? (Date.parse(localLatest.created_at || "") || Number(localLatest.id || 0)) : 0;
  if (remoteInventoryCache && (!localLatest || serverTime >= localTime)) {
    document.getElementById("white-opening").value = Number(remoteInventoryCache.white_balance || 0);
    document.getElementById("yellow-opening").value = Number(remoteInventoryCache.yellow_balance || 0);
    return;
  }
  const reports = [...readReports(), ...remoteReportsCache];
  reports.sort((a, b) => (Date.parse(b.created_at || "") || Number(b.id || b.server_id || 0)) - (Date.parse(a.created_at || "") || Number(a.id || a.server_id || 0)));
  const latest = reports[0];
  document.getElementById("white-opening").value = latest ? Number(latest.white_balance || 0) : 0;
  document.getElementById("yellow-opening").value = latest ? Number(latest.yellow_balance || 0) : 0;
}
function updateTotals() {
  updateOpeningBalances();
  const totals = calculate();
  document.getElementById("white-total").textContent = fa(totals.white_consumed);
  document.getElementById("yellow-total").textContent = fa(totals.yellow_consumed);
  document.getElementById("white-balance").textContent = fa(number("#white-opening") + number("#white-received") - totals.white_consumed);
  document.getElementById("yellow-balance").textContent = fa(number("#yellow-opening") + number("#yellow-received") - totals.yellow_consumed);
}
function showDetails(report) {
  const lines = (report.items || []).map((item, i) => (i + 1) + ") " + item.address + " ـ " + item.marking_type + " ـ " + fa(item.length_m) + " متر ـ نسبت پر: " + fa((item.fill_ratio ?? ((item.filled_parts || 0) + (item.empty_parts || 0) > 0 ? (item.filled_parts || 0) / ((item.filled_parts || 0) + (item.empty_parts || 0)) : 0)) * 100) + "% ـ متراژ مؤثر: " + fa(item.effective_length_m ?? item.length_m)).join("\n");
  alert("تاریخ: " + report.report_date + "\nمنطقه: " + report.region + "\nاپراتور: " + report.operator + "\nکمک‌اپراتور: " + (report.assistant_operator || "—") +
    "\n\nسفید (موجودی/دریافتی/مصرف/مانده): " + [report.white_opening, report.white_received, report.white_consumed, report.white_balance].map(fa).join(" / ") +
    "\nزرد (موجودی/دریافتی/مصرف/مانده): " + [report.yellow_opening, report.yellow_received, report.yellow_consumed, report.yellow_balance].map(fa).join(" / ") + "\n\nردیف‌ها:\n" + lines);
}
function renderReports(reports, remoteReports = []) {
  const target = document.getElementById("reports"); target.replaceChildren();
  const all = [...remoteReports, ...reports];
  if (!all.length) { target.innerHTML = '<p class="muted">هنوز گزارشی ثبت نشده است.</p>'; return; }
  all.sort((a, b) => b.report_date.localeCompare(a.report_date) || String(b.id).localeCompare(String(a.id))).forEach(report => {
    const card = document.createElement("div"); card.className = "report-card";
    const info = document.createElement("div"), title = document.createElement("strong"), detail = document.createElement("p");
    title.textContent = "گزارش منطقه " + report.region + " ـ " + report.report_date;
    detail.textContent = "اپراتور: " + report.operator + " | ناظر: " + (report.supervisor_name || "—") + " | ردیف‌ها: " + (report.items || []).length + " | مانده سفید: " + fa(report.white_balance) + " | مانده زرد: " + fa(report.yellow_balance);
    info.append(title, detail);
    const button = document.createElement("button"); button.textContent = "جزئیات"; button.addEventListener("click", () => showDetails(report));
    card.append(info, button); target.append(card);
  });
}
async function loadReports() {
  const local = readReports(); let remote = [];
  if (API_BASE && navigator.onLine && token()) {
    try {
      const response = await fetch(API_BASE + "/api/reports", { headers: authHeaders() });
      if (response.status === 401) { logout(); throw new Error("نشست پایان یافته؛ دوباره وارد شوید."); }
      if (!response.ok) throw new Error("دریافت گزارش‌ها ناموفق بود");
      remote = await response.json();
      remoteReportsCache = remote;
      const inventoryResponse = await fetch(API_BASE + "/api/inventory/current", { headers: authHeaders() });
      if (inventoryResponse.ok) remoteInventoryCache = await inventoryResponse.json();
      updateOpeningBalances();
    } catch (error) { statusEl.textContent = error.message || "گزارش‌های سرور دریافت نشدند."; }
  }
  renderReports(local, remote); updateSyncStatus();
}
function updateSyncStatus() {
  const pending = readReports().filter(report => !report.synced).length;
  const syncButton = document.getElementById("sync");
  if (syncButton) syncButton.disabled = !API_BASE || !navigator.onLine || !token() || pending === 0;
  if (!API_BASE) statusEl.textContent = "حالت آفلاین: گزارش‌ها فقط روی همین گوشی ذخیره می‌شوند.";
  else if (!token()) statusEl.textContent = "برای همگام‌سازی و دیدن گزارش‌های مرکزی وارد حساب شوید؛ ثبت آفلاین فعال است.";
  else if (pending) statusEl.textContent = fa(pending) + " گزارش در انتظار همگام‌سازی است.";
}
async function syncReports() {
  if (!API_BASE || !token()) { statusEl.textContent = "برای همگام‌سازی ابتدا وارد حساب شوید."; return; }
  if (!navigator.onLine) { statusEl.textContent = "برای همگام‌سازی، اینترنت گوشی را وصل کنید."; return; }
  const reports = readReports(); let synced = 0;
  for (const report of reports) {
    if (report.synced) continue;
    const clientId = report.client_id || ("local-" + report.id);
    const payload = {
      client_id: clientId, report_date: report.report_date, region: report.region, operator: report.operator,
      assistant_operator: report.assistant_operator || "", white_received: report.white_received,
      yellow_received: report.yellow_received, white_consumed: report.white_consumed, yellow_consumed: report.yellow_consumed,
      items: report.items.map(({ address, marking_type, length_m, filled_parts, empty_parts }) => ({ address, marking_type, length_m, filled_parts, empty_parts }))
    };
    try {
      const response = await fetch(API_BASE + "/api/reports", {
        method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify(payload)
      });
      if (response.status === 401) { logout(); throw new Error("نشست پایان یافته؛ دوباره وارد شوید."); }
      if (!response.ok) throw new Error("sync failed");
      const saved = await response.json();
      report.synced = true; report.server_id = saved.id; report.client_id = clientId;
      synced++; saveReports(reports);
    } catch (error) { statusEl.textContent = error.message || "همگام‌سازی کامل نشد؛ اطلاعات روی گوشی محفوظ است."; break; }
  }
  if (synced) statusEl.textContent = fa(synced) + " گزارش با موفقیت به سرور ارسال شد.";
  updateSyncStatus(); await loadReports();
}
document.getElementById("login-form").addEventListener("submit", login);
document.getElementById("logout").addEventListener("click", logout);
document.getElementById("operator-form").addEventListener("submit", createOperator);
form.addEventListener("input", updateTotals);
document.getElementById("white-received").addEventListener("input", updateTotals);
document.getElementById("yellow-received").addEventListener("input", updateTotals);
document.getElementById("white-consumed").addEventListener("input", updateTotals);
document.getElementById("yellow-consumed").addEventListener("input", updateTotals);
document.getElementById("add-row").addEventListener("click", addRow);
document.getElementById("refresh").addEventListener("click", loadReports);
document.getElementById("sync").addEventListener("click", syncReports);
window.addEventListener("online", updateSyncStatus);
window.addEventListener("offline", updateSyncStatus);
form.addEventListener("submit", event => {
  event.preventDefault();
  const items = collectRows();
  if (!items.length || !document.getElementById("device-name").value.trim() || items.some(item => !item.address || !item.marking_type || item.filled_parts + item.empty_parts <= 0)) { statusEl.textContent = "حداقل یک ردیف کامل وارد کنید."; return; }
  const totals = calculate(), whiteOpening = number("#white-opening"), whiteReceived = number("#white-received");
  const yellowOpening = number("#yellow-opening"), yellowReceived = number("#yellow-received");
  const reports = readReports(), id = Date.now(), user = currentUser();
  const report = {
    id, client_id: "local-" + id, synced: false,
    report_date: jalaliToISO(document.getElementById("report-date").value),\n    device_name: document.getElementById("device-name").value.trim(),
    region: document.getElementById("region").value.trim(),
    operator: user ? user.display_name : document.getElementById("operator").value.trim(),
    assistant_operator: document.getElementById("assistant").value.trim(),
    supervisor_name: user ? user.display_name : "",
    white_opening: whiteOpening, white_received: whiteReceived,
    white_consumed: totals.white_consumed, white_balance: whiteOpening + whiteReceived - totals.white_consumed,
    yellow_opening: yellowOpening, yellow_received: yellowReceived,
    yellow_consumed: totals.yellow_consumed, yellow_balance: yellowOpening + yellowReceived - totals.yellow_consumed,
    created_at: new Date().toISOString(),
    items: items.map(item => ({ ...item, white_rate_per_meter: 0, yellow_rate_per_meter: 0, white_consumption: 0, yellow_consumption: 0 }))
  };
  try {
    reports.push(report); saveReports(reports);
    statusEl.textContent = "گزارش روی این گوشی ذخیره شد؛ برای انتقال به پایگاه مرکزی وارد حساب شوید و همگام‌سازی کنید.";
    form.reset(); document.getElementById("report-date").value = jalaliToday();
    rows.replaceChildren(); addRow(); updateAuthView(); loadReports(); updateOpeningBalances(); updateTotals();
  } catch { statusEl.textContent = "فضای ذخیره‌سازی دستگاه کافی نیست؛ از اطلاعات نسخه پشتیبان تهیه کنید."; }
});
document.getElementById("report-date").value = jalaliToday();
addRow(); updateAuthView(); loadReports();
