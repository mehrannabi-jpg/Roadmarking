const API_BASE_URL = window.ROADMARKING_API_URL || "http://127.0.0.1:8000";
const form = document.getElementById("report-form");
const rows = document.getElementById("rows");
const template = document.getElementById("row-template");
const statusEl = document.getElementById("status");
const number = (selector, root = document) => Number(root.querySelector(selector)?.value || 0);
const fa = value => new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value);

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
function updateTotals() {
  const items = collectRows();
  const white = items.reduce((sum, item) => sum + item.length_m * item.white_rate_per_meter, 0);
  const yellow = items.reduce((sum, item) => sum + item.length_m * item.yellow_rate_per_meter, 0);
  document.getElementById("white-total").textContent = fa(white);
  document.getElementById("yellow-total").textContent = fa(yellow);
  document.getElementById("white-balance").textContent = fa(number("#white-opening") + number("#white-received") - white);
  document.getElementById("yellow-balance").textContent = fa(number("#yellow-opening") + number("#yellow-received") - yellow);
}
async function loadReports() {
  const target = document.getElementById("reports");
  try {
    const response = await fetch(`${API_BASE_URL}/api/reports`);
    if (!response.ok) throw new Error("دریافت گزارش‌ها ناموفق بود");
    const reports = await response.json(); target.replaceChildren();
    if (!reports.length) { target.innerHTML = '<p class="muted">هنوز گزارشی ثبت نشده است.</p>'; return; }
    reports.forEach(report => {
      const card = document.createElement("div"); card.className = "report-card";
      const info = document.createElement("div"); const title = document.createElement("strong");
      title.textContent = `گزارش منطقه ${report.region} ـ ${report.report_date}`;
      const detail = document.createElement("p");
      detail.textContent = `اپراتور: ${report.operator} | ردیف‌ها: ${report.items.length} | مانده سفید: ${fa(report.white_balance)} | مانده زرد: ${fa(report.yellow_balance)}`;
      info.append(title, detail); const button = document.createElement("button"); button.textContent = "جزئیات";
      button.addEventListener("click", () => showDetails(report)); card.append(info, button); target.append(card);
    });
  } catch { target.innerHTML = '<p class="muted">ارتباط با API برقرار نشد. ابتدا سرور backend را اجرا کنید.</p>'; }
}
function showDetails(report) {
  const lines = report.items.map((item, index) => `${index + 1}) ${item.address} ـ ${item.marking_type} ـ ${fa(item.length_m)} متر`).join("\\n");
  alert(`تاریخ: ${report.report_date}\\nمنطقه: ${report.region}\\nاپراتور: ${report.operator}\\nکمک‌اپراتور: ${report.assistant_operator || "—"}\\n\\nسفید (موجودی/دریافتی/مصرف/مانده): ${fa(report.white_opening)} / ${fa(report.white_received)} / ${fa(report.white_consumed)} / ${fa(report.white_balance)}\\nزرد (موجودی/دریافتی/مصرف/مانده): ${fa(report.yellow_opening)} / ${fa(report.yellow_received)} / ${fa(report.yellow_consumed)} / ${fa(report.yellow_balance)}\\n\\nردیف‌ها:\\n${lines}`);
}
form.addEventListener("input", updateTotals);
document.getElementById("add-row").addEventListener("click", addRow);
document.getElementById("refresh").addEventListener("click", loadReports);
form.addEventListener("submit", async event => {
  event.preventDefault(); statusEl.textContent = "در حال ثبت...";
  const payload = {
    report_date: document.getElementById("report-date").value,
    region: document.getElementById("region").value.trim(),
    operator: document.getElementById("operator").value.trim(),
    assistant_operator: document.getElementById("assistant").value.trim(),
    white_opening: number("#white-opening"), white_received: number("#white-received"),
    yellow_opening: number("#yellow-opening"), yellow_received: number("#yellow-received"),
    items: collectRows()
  };
  if (!payload.items.length || payload.items.some(item => !item.address || !item.marking_type)) { statusEl.textContent = "حداقل یک ردیف کامل وارد کنید."; return; }
  try {
    const response = await fetch(`${API_BASE_URL}/api/reports`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const result = await response.json(); if (!response.ok) throw new Error(result.detail || "ثبت گزارش انجام نشد");
    statusEl.textContent = `گزارش شماره ${fa(result.id)} ثبت شد.`; form.reset(); rows.replaceChildren(); addRow(); updateTotals(); await loadReports();
  } catch (error) { statusEl.textContent = error.message || "خطا در ارتباط با سرور"; }
});
document.getElementById("report-date").value = new Date().toISOString().slice(0, 10);
addRow(); loadReports();
