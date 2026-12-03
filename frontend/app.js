const STORAGE_KEY = "roadmarking.reports.v1";
const form = document.getElementById("report-form");
const rows = document.getElementById("rows");
const template = document.getElementById("row-template");
const statusEl = document.getElementById("status");
const number = (selector, root = document) => Number(root.querySelector(selector)?.value || 0);
const fa = value => new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value);
const localDate = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const readReports = () => { try { const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); return Array.isArray(data) ? data : []; } catch { return []; } };
const saveReports = reports => localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));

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
    white_rate_per_meter: number(".white-rate", row),
    yellow_rate_per_meter: number(".yellow-rate", row)
  }));
}
function calculate(items) {
  return {
    white_consumed: items.reduce((s, x) => s + x.length_m * x.white_rate_per_meter, 0),
    yellow_consumed: items.reduce((s, x) => s + x.length_m * x.yellow_rate_per_meter, 0)
  };
}
function updateTotals() {
  const items = collectRows(), totals = calculate(items);
  document.getElementById("white-total").textContent = fa(totals.white_consumed);
  document.getElementById("yellow-total").textContent = fa(totals.yellow_consumed);
  document.getElementById("white-balance").textContent = fa(number("#white-opening") + number("#white-received") - totals.white_consumed);
  document.getElementById("yellow-balance").textContent = fa(number("#yellow-opening") + number("#yellow-received") - totals.yellow_consumed);
}
function showDetails(report) {
  const lines = report.items.map((item, i) => `${i + 1}) ${item.address} ـ ${item.marking_type} ـ ${fa(item.length_m)} متر ـ مصرف سفید: ${fa(item.white_consumption)} ـ مصرف زرد: ${fa(item.yellow_consumption)}`).join("\\n");
  alert(`تاریخ: ${report.report_date}
منطقه: ${report.region}
اپراتور: ${report.operator}
کمک‌اپراتور: ${report.assistant_operator || "—"}

سفید (موجودی/دریافتی/مصرف/مانده): ${fa(report.white_opening)} / ${fa(report.white_received)} / ${fa(report.white_consumed)} / ${fa(report.white_balance)}
زرد (موجودی/دریافتی/مصرف/مانده): ${fa(report.yellow_opening)} / ${fa(report.yellow_received)} / ${fa(report.yellow_consumed)} / ${fa(report.yellow_balance)}

ردیف‌ها:
${lines}`);
}
function loadReports() {
  const target = document.getElementById("reports"), reports = readReports();
  target.replaceChildren();
  if (!reports.length) { target.innerHTML = '<p class="muted">هنوز گزارشی در این دستگاه ثبت نشده است.</p>'; return; }
  reports.sort((a, b) => b.report_date.localeCompare(a.report_date) || b.id - a.id).forEach(report => {
    const card = document.createElement("div"); card.className = "report-card";
    const info = document.createElement("div"), title = document.createElement("strong"), detail = document.createElement("p");
    title.textContent = `گزارش منطقه ${report.region} ـ ${report.report_date}`;
    detail.textContent = `اپراتور: ${report.operator} | ردیف‌ها: ${report.items.length} | مانده سفید: ${fa(report.white_balance)} | مانده زرد: ${fa(report.yellow_balance)}`;
    info.append(title, detail);
    const button = document.createElement("button"); button.textContent = "جزئیات"; button.addEventListener("click", () => showDetails(report));
    card.append(info, button); target.append(card);
  });
}
form.addEventListener("input", updateTotals);
document.getElementById("add-row").addEventListener("click", addRow);
document.getElementById("refresh").addEventListener("click", loadReports);
form.addEventListener("submit", event => {
  event.preventDefault();
  const items = collectRows();
  if (!items.length || items.some(item => !item.address || !item.marking_type)) { statusEl.textContent = "حداقل یک ردیف کامل وارد کنید."; return; }
  const totals = calculate(items), whiteOpening = number("#white-opening"), whiteReceived = number("#white-received");
  const yellowOpening = number("#yellow-opening"), yellowReceived = number("#yellow-received");
  const reports = readReports();
  const report = {
    id: Date.now(), report_date: document.getElementById("report-date").value,
    region: document.getElementById("region").value.trim(),
    operator: document.getElementById("operator").value.trim(),
    assistant_operator: document.getElementById("assistant").value.trim(),
    white_opening: whiteOpening, white_received: whiteReceived,
    white_consumed: totals.white_consumed, white_balance: whiteOpening + whiteReceived - totals.white_consumed,
    yellow_opening: yellowOpening, yellow_received: yellowReceived,
    yellow_consumed: totals.yellow_consumed, yellow_balance: yellowOpening + yellowReceived - totals.yellow_consumed,
    items: items.map(item => ({ ...item, white_consumption: item.length_m * item.white_rate_per_meter, yellow_consumption: item.length_m * item.yellow_rate_per_meter }))
  };
  try {
    reports.push(report); saveReports(reports);
    statusEl.textContent = `گزارش شماره ${fa(report.id)} در همین دستگاه ذخیره شد.`;
    form.reset(); document.getElementById("report-date").value = localDate();
    rows.replaceChildren(); addRow(); loadReports(); updateTotals();
  } catch {
    statusEl.textContent = "فضای ذخیره‌سازی دستگاه کافی نیست؛ از اطلاعات نسخه پشتیبان تهیه کنید.";
  }
});
document.getElementById("report-date").value = localDate();
addRow(); loadReports();
