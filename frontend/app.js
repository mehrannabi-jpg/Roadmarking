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
  const m = digits.trim().match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/);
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
  const supervisorInput = document.getElementById("supervisor");
  supervisorInput.readOnly = false;
  supervisorInput.placeholder = "";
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
  fragment.querySelectorAll(".gps-button").forEach(button=>button.addEventListener("click",()=>{const row=button.closest(".operation-row"),kind=button.dataset.gps,input=row.querySelector(kind==="start"?".gps-start":".gps-end");if(!navigator.geolocation){statusEl.textContent="مرورگر گوشی از GPS پشتیبانی نمی‌کند.";return;}button.disabled=true;button.textContent="در حال دریافت";navigator.geolocation.getCurrentPosition(position=>{const lat=position.coords.latitude,lon=position.coords.longitude;input.value=lat.toFixed(6)+", "+lon.toFixed(6);row.dataset[kind+"Lat"]=String(lat);row.dataset[kind+"Lon"]=String(lon);let mapLink=row.querySelector(".gps-map-"+kind);if(!mapLink){mapLink=document.createElement("a");mapLink.className="gps-map-link gps-map-"+kind;mapLink.target="_blank";mapLink.rel="noopener";input.parentElement.insertAdjacentElement("afterend",mapLink);}mapLink.href="https://www.google.com/maps?q="+encodeURIComponent(lat+","+lon);mapLink.textContent="نمایش موقعیت در گوگل‌مپ";button.disabled=false;button.textContent="ثبت GPS";statusEl.textContent="مختصات GPS گوشی ثبت شد؛ برای مشاهده روی نقشه، لینک گوگل‌مپ را بزنید.";},error=>{button.disabled=false;button.textContent="ثبت GPS";statusEl.textContent=error.code===1?"دسترسی موقعیت مکانی را از تنظیمات مرورگر مجاز کنید.":"دریافت GPS ناموفق بود؛ GPS گوشی را بررسی کنید.";},{enableHighAccuracy:true,timeout:20000,maximumAge:0});}));
  const type = fragment.querySelector(".marking-type");
  const filled = fragment.querySelector(".filled-parts"), empty = fragment.querySelector(".empty-parts");
  const toggleParts = () => {
    const continuous = type.value === "ممتد";
    [filled, empty].forEach(input => { input.disabled = continuous; if (continuous) input.value = input === filled ? "1" : "0"; });
    updateTotals();
  };
  type.addEventListener("change", toggleParts);
  fragment.querySelectorAll("input").forEach(input => input.addEventListener("input", updateTotals));
  fragment.querySelectorAll("select").forEach(select => select.addEventListener("change", updateTotals));
  toggleParts();
  rows.appendChild(fragment); updateTotals();
}
function collectRows() {
  return [...rows.querySelectorAll(".operation-row")].map(row => {
    const continuous = row.querySelector(".marking-type").value === "ممتد";
    const filled = continuous ? 1 : number(".filled-parts", row);
    const empty = continuous ? 0 : number(".empty-parts", row);
    const ratio = filled + empty > 0 ? filled / (filled + empty) : 0;
    return {
      address: row.querySelector(".address").value.trim(),
      start_lat: row.dataset.startLat?Number(row.dataset.startLat):null, start_lon: row.dataset.startLon?Number(row.dataset.startLon):null,
      end_lat: row.dataset.endLat?Number(row.dataset.endLat):null, end_lon: row.dataset.endLon?Number(row.dataset.endLon):null,
      width_cm: Number(row.querySelector(".width-cm").value),
      color: row.querySelector(".line-color").value,
      marking_type: row.querySelector(".marking-type").value,
      length_m: number(".length", row),
      line_count: Math.max(1, Math.floor(number(".line-count", row))),
      total_length_m: number(".length", row) * Math.max(1, Math.floor(number(".line-count", row))),
      filled_parts: filled, empty_parts: empty,
      fill_ratio: ratio, effective_length_m: number(".length", row) * Math.max(1, Math.floor(number(".line-count", row))) * ratio
    };
  });
}
function calculate() {
  return {
    white_consumed: number("#white-consumed"),
    yellow_consumed: number("#yellow-consumed")
  };
}
function updateOpeningBalances() {
  const selectedDevice = document.getElementById("device-name").value.trim();
  const localPending = readReports().filter(report => !report.synced && (report.device_name || "").trim() === selectedDevice);
  localPending.sort((a, b) => (Date.parse(b.created_at || "") || Number(b.id || 0)) - (Date.parse(a.created_at || "") || Number(a.id || 0)));
  const localLatest = localPending[0];
  const serverTime = Date.parse(remoteInventoryCache?.created_at || "") || 0;
  const localTime = localLatest ? (Date.parse(localLatest.created_at || "") || Number(localLatest.id || 0)) : 0;
  if (remoteInventoryCache && (!localLatest || serverTime >= localTime)) {
    document.getElementById("white-opening").value = Number(remoteInventoryCache.white_balance || 0);
    document.getElementById("yellow-opening").value = Number(remoteInventoryCache.yellow_balance || 0);
    document.getElementById("thinner-opening").value = Number(remoteInventoryCache.thinner_balance || 0);
    return;
  }
  const reports = [...readReports(), ...remoteReportsCache].filter(report => (report.device_name || "").trim() === selectedDevice);
  reports.sort((a, b) => (Date.parse(b.created_at || "") || Number(b.id || b.server_id || 0)) - (Date.parse(a.created_at || "") || Number(a.id || a.server_id || 0)));
  const latest = reports[0];
  document.getElementById("white-opening").value = latest ? Number(latest.white_balance || 0) : 0;
  document.getElementById("yellow-opening").value = latest ? Number(latest.yellow_balance || 0) : 0;
  document.getElementById("thinner-opening").value = latest ? Number(latest.thinner_balance || 0) : 0;
}
function averageConsumption(consumedKg, effectiveMeters) { return effectiveMeters > 0 ? (Number(consumedKg || 0) * 1000) / effectiveMeters : null; }
function colorEffectiveLengths(items) { return { white: (items || []).filter(x => x.color === "سفید").reduce((s,x)=>s+Number(x.effective_length_m || 0),0), yellow: (items || []).filter(x => x.color === "زرد").reduce((s,x)=>s+Number(x.effective_length_m || 0),0) }; }
function updateTotals() {
  updateOpeningBalances();
  const currentItems = collectRows();
  const effective = currentItems.reduce((sum,item)=>sum+item.effective_length_m,0);
  const colorLengths = colorEffectiveLengths(currentItems), consumption = calculate();
  document.getElementById("effective-total").textContent = fa(effective) + " متر";
  const whiteAverage=averageConsumption(consumption.white_consumed,colorLengths.white), yellowAverage=averageConsumption(consumption.yellow_consumed,colorLengths.yellow);
  document.getElementById("white-average").textContent = whiteAverage === null ? "— گرم/متر" : fa(whiteAverage) + " گرم/متر";
  document.getElementById("yellow-average").textContent = yellowAverage === null ? "— گرم/متر" : fa(yellowAverage) + " گرم/متر";
  const totals = calculate();
  document.getElementById("white-total").textContent = fa(totals.white_consumed);
  document.getElementById("yellow-total").textContent = fa(totals.yellow_consumed);
  document.getElementById("white-balance").textContent = fa(number("#white-opening") + number("#white-received") - totals.white_consumed);
  document.getElementById("yellow-balance").textContent = fa(number("#yellow-opening") + number("#yellow-received") - totals.yellow_consumed);
  const thinnerBalance = number("#thinner-opening") + number("#thinner-received") - number("#thinner-consumed");
  const thinnerBalanceEl = document.getElementById("thinner-balance");
  if (thinnerBalanceEl) thinnerBalanceEl.textContent = fa(thinnerBalance);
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
  all.sort((a,b) => String(b.created_at || b.report_date).localeCompare(String(a.created_at || a.report_date))).forEach(report => {
    const card = document.createElement("article"); card.className = "report-card";
    const title = document.createElement("h3");
    title.textContent = "دستگاه: " + (report.device_name || "—") + " | منطقه " + report.region + " | " + isoToJalali(report.report_date);
    card.append(title);
    const meta = document.createElement("p");
    meta.textContent = "اپراتور: " + report.operator + " | کمک‌اپراتور: " + (report.assistant_operator || "—") + " | ناظر: " + (report.supervisor_name || "—") + " | اکیپ خط‌نگهدار: " + (report.line_maintenance_team || "—") + " | تعداد نفرات: " + (report.line_maintenance_count || "—") + " | خودرو: " + [report.vehicle_passenger?"سواری":"",report.vehicle_nissan?"نیسان":""].filter(Boolean).join("، ");
    card.append(meta);
    const stock = document.createElement("p");
    stock.textContent = "سفید ـ قبلی: " + fa(report.white_opening) + "، دریافتی: " + fa(report.white_received) + "، مصرف: " + fa(report.white_consumed) + "، مانده: " + fa(report.white_balance) + " | زرد ـ قبلی: " + fa(report.yellow_opening) + "، دریافتی: " + fa(report.yellow_received) + "، مصرف: " + fa(report.yellow_consumed) + "، مانده: " + fa(report.yellow_balance) + " | تینر ـ قبلی: " + fa(report.thinner_opening) + "، دریافتی: " + fa(report.thinner_received) + "، مصرف: " + fa(report.thinner_consumed) + "، مانده: " + fa(report.thinner_balance);
    card.append(stock);
    const table = document.createElement("table"); table.className = "report-table";
    table.innerHTML = "<thead><tr><th>ردیف</th><th>آدرس</th><th>نوع خط‌کشی</th><th>تعداد خط</th><th>متراژ هر خط</th><th>مجموع متراژ</th><th>پر</th><th>خالی</th><th>طول مفید</th><th>GPS ابتدا</th><th>GPS انتها</th></tr></thead>";
    const tbody = document.createElement("tbody");
    (report.items || []).forEach((item,i) => {
      const tr = document.createElement("tr");
      [fa(i+1),item.address,item.marking_type,fa(item.line_count ?? 1),fa(item.length_m),fa(item.total_length_m ?? item.length_m * (item.line_count ?? 1)),item.marking_type==="ممتد"?"—":fa(item.filled_parts),item.marking_type==="ممتد"?"—":fa(item.empty_parts),fa(item.effective_length_m ?? (item.total_length_m ?? item.length_m * (item.line_count ?? 1)))].forEach(value => { const td=document.createElement("td"); td.textContent=value; tr.append(td); });
      tbody.append(tr);
    });
    table.append(tbody); card.append(table); target.append(card);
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
      await loadInventoryForDevice();
      updateOpeningBalances();
    } catch (error) { statusEl.textContent = error.message || "گزارش‌های سرور دریافت نشدند."; }
  }
  renderReports(local, remote); updateSyncStatus();
}
async function loadInventoryForDevice() {
  const device = document.getElementById("device-name").value.trim();
  remoteInventoryCache = null;
  updateOpeningBalances();
  if (!API_BASE || !navigator.onLine || !token() || !device) return;
  try {
    const response = await fetch(API_BASE + "/api/inventory/current?device_name=" + encodeURIComponent(device), { headers: authHeaders() });
    if (!response.ok) return;
    const inventory = await response.json();
    if (document.getElementById("device-name").value.trim() === device) {
      remoteInventoryCache = inventory;
      updateTotals();
    }
  } catch { /* local inventory remains available offline */ }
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
      supervisor_name: report.supervisor_name || "",
      client_id: clientId, report_date: report.report_date, region: report.region, device_name: report.device_name || "ثبت نشده", operator: report.operator,
      assistant_operator: report.assistant_operator || "", white_received: report.white_received,
      yellow_received: report.yellow_received, white_consumed: report.white_consumed, yellow_consumed: report.yellow_consumed,
      thinner_received: report.thinner_received || 0, thinner_consumed: report.thinner_consumed || 0,
      line_maintenance_team: report.line_maintenance_team || "", line_maintenance_count: report.line_maintenance_count || 0,
      vehicle_passenger: !!report.vehicle_passenger, vehicle_nissan: !!report.vehicle_nissan,
      items: report.items.map(({ address, start_lat, start_lon, end_lat, end_lon, width_cm, color, marking_type, length_m, line_count, filled_parts, empty_parts }) => ({ address, start_lat, start_lon, end_lat, end_lon, width_cm:width_cm||15, color:color||"سفید", marking_type, length_m, line_count: line_count || 1, filled_parts, empty_parts }))
    };
    try {
      const response = await fetch(API_BASE + "/api/reports", {
        method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify(payload)
      });
      if (response.status === 401) { logout(); throw new Error("نشست پایان یافته؛ دوباره وارد شوید."); }
      const responseData = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(responseData.detail || `ثبت در سرور ناموفق بود (${response.status})`);
      const saved = responseData;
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
["thinner-received","thinner-consumed"].forEach(id=>document.getElementById(id).addEventListener("input",updateTotals));
document.getElementById("add-row").addEventListener("click", addRow);
document.getElementById("refresh").addEventListener("click", loadReports);
document.getElementById("sync").addEventListener("click", syncReports);
document.getElementById("device-name").addEventListener("change", loadInventoryForDevice);
document.getElementById("device-name").addEventListener("blur", loadInventoryForDevice);
window.addEventListener("online", updateSyncStatus);
window.addEventListener("offline", updateSyncStatus);

let calendarMonth = null;
function renderJalaliCalendar() {
 const box=document.getElementById("jalali-calendar"), names=["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"], weekdays=["ش","ی","د","س","چ","پ","ج"];
 const year=calendarMonth.year,month=calendarMonth.month,days=[];
 for(let day=1;day<=31;day++){try{days.push({day,iso:jalaliToISO(year+"/"+month+"/"+day)});}catch{break;}}
 if(!days.length)return;
 const offset=(new Date(days[0].iso+"T12:00:00").getDay()+1)%7,selected=document.getElementById("report-date").value.replace(/[۰-۹]/g,d=>"۰۱۲۳۴۵۶۷۸۹".indexOf(d)).split(/[\/-]/).map(Number);
 let content='<div class="calendar-head"><button type="button" data-cal="prev">‹</button><strong>'+names[month-1]+" "+fa(year)+'</strong><button type="button" data-cal="next">›</button></div><div class="calendar-grid">';
 content+=weekdays.map(x=>'<span class="weekday">'+x+'</span>').join("");
 content+=Array.from({length:offset},()=>"<span></span>").join("");
 content+=days.map(x=>'<button type="button" class="calendar-day '+(selected[0]===year&&selected[1]===month&&selected[2]===x.day?"selected":"")+'" data-day="'+x.day+'">'+fa(x.day)+'</button>').join("");
 box.innerHTML=content+"</div>";
}
document.getElementById("calendar-toggle").addEventListener("click",()=>{
 const box=document.getElementById("jalali-calendar"),selected=document.getElementById("report-date").value.replace(/[۰-۹]/g,d=>"۰۱۲۳۴۵۶۷۸۹".indexOf(d)).split(/[\/-]/).map(Number),today=jalaliToday().split("/").map(Number),parts=selected.length===3&&selected[0]?selected:today;
 calendarMonth={year:parts[0],month:parts[1]};box.hidden=!box.hidden;if(!box.hidden)renderJalaliCalendar();
});
document.getElementById("jalali-calendar").addEventListener("click",event=>{
 const action=event.target.dataset.cal;
 if(action){calendarMonth.month+=action==="next"?1:-1;if(calendarMonth.month>12){calendarMonth.month=1;calendarMonth.year++;}if(calendarMonth.month<1){calendarMonth.month=12;calendarMonth.year--;}renderJalaliCalendar();return;}
 const day=Number(event.target.dataset.day);
 if(day){document.getElementById("report-date").value=calendarMonth.year+"/"+String(calendarMonth.month).padStart(2,"0")+"/"+String(day).padStart(2,"0");document.getElementById("jalali-calendar").hidden=true;}
});
function effectiveTotal(items){return(items||[]).reduce((sum,item)=>sum+Number(item.effective_length_m??((item.total_length_m??item.length_m*(item.line_count||1))*Number(item.fill_ratio??1))),0);}
function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function printReport(report,autoPrint){
 const colorLengths=colorEffectiveLengths(report.items),whiteAvg=averageConsumption(report.white_consumed,colorLengths.white),yellowAvg=averageConsumption(report.yellow_consumed,colorLengths.yellow);
 const gps=(lat,lon)=>lat!=null&&lon!=null?Number(lat).toFixed(6)+', '+Number(lon).toFixed(6):'—';
 const rowsHtml=(report.items||[]).map((item,i)=>{const total=Number(item.total_length_m??item.length_m*(item.line_count||1)),useful=Number(item.effective_length_m??total*Number(item.fill_ratio??1));return '<tr><td>'+fa(i+1)+'</td><td>'+escapeHtml(item.address)+'</td><td>'+fa(item.width_cm??15)+'</td><td>'+escapeHtml(item.color||'—')+'</td><td>'+escapeHtml(item.marking_type)+'</td><td>'+fa(item.line_count||1)+'</td><td>'+fa(item.length_m)+'</td><td>'+fa(total)+'</td><td>'+fa(item.filled_parts??1)+'</td><td>'+fa(item.empty_parts??0)+'</td><td>'+fa(useful)+'</td><td>'+gps(item.start_lat,item.start_lon)+'</td><td>'+gps(item.end_lat,item.end_lon)+'</td></tr>';}).join('');
 const doc='<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش خط‌کشی</title><style>@page{size:A4 landscape;margin:8mm}*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;color:#17251e;font-size:10px;direction:rtl}h1{text-align:center;font-size:17px;margin:0 0 12px}.meta,.stock{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0}.meta div,.stock div{border:1px solid #bbb;padding:6px}.stock{grid-template-columns:repeat(4,1fr)}table{width:100%;border-collapse:collapse;margin:10px 0}th,td{border:1px solid #888;padding:4px 3px;text-align:center;font-size:9px}th{background:#e8eee9}.sum{font-weight:bold;border:1px solid #888;padding:7px;margin-top:7px}</style></head><body><h1>گزارش روزانه عملیات خط‌کشی معابر</h1>'+
 '<div class="meta"><div>تاریخ: '+isoToJalali(report.report_date)+'</div><div>دستگاه: '+escapeHtml(report.device_name||'—')+'</div><div>منطقه: '+escapeHtml(report.region||'—')+'</div><div>اپراتور: '+escapeHtml(report.operator||'—')+'</div><div>کمک‌اپراتور: '+escapeHtml(report.assistant_operator||'—')+'</div><div>ناظر: '+escapeHtml(report.supervisor_name||'—')+'</div><div>اکیپ خط‌نگهدار: '+escapeHtml(report.line_maintenance_team||'—')+'</div><div>تعداد نفرات: '+fa(report.line_maintenance_count||0)+'</div><div>خودرو: '+(report.vehicle_passenger?'سواری ':'')+(report.vehicle_nissan?'نیسان':'')+'</div></div>'+
 '<div class="stock"><div>سفید؛ قبلی: '+fa(report.white_opening)+'</div><div>سفید؛ دریافتی: '+fa(report.white_received)+'</div><div>سفید؛ مصرف: '+fa(report.white_consumed)+'</div><div>سفید؛ مانده: '+fa(report.white_balance)+'</div><div>زرد؛ قبلی: '+fa(report.yellow_opening)+'</div><div>زرد؛ دریافتی: '+fa(report.yellow_received)+'</div><div>زرد؛ مصرف: '+fa(report.yellow_consumed)+'</div><div>زرد؛ مانده: '+fa(report.yellow_balance)+'</div><div>تینر؛ قبلی: '+fa(report.thinner_opening)+'</div><div>تینر؛ دریافتی: '+fa(report.thinner_received)+'</div><div>تینر؛ مصرف: '+fa(report.thinner_consumed)+'</div><div>تینر؛ مانده: '+fa(report.thinner_balance)+'</div></div>'+
 '<table><thead><tr><th>ردیف</th><th>آدرس</th><th>عرض</th><th>رنگ</th><th>نوع</th><th>تعداد</th><th>هر خط</th><th>مجموع</th><th>پر</th><th>خالی</th><th>مفید</th><th>GPS شروع</th><th>GPS پایان</th></tr></thead><tbody>'+rowsHtml+'</tbody></table><div class="sum">جمع کل طول مفید: '+fa(effectiveTotal(report.items))+' متر</div><div class="sum">میانگین مصرف سفید: '+(whiteAvg===null?'—':fa(whiteAvg)+' گرم/متر')+' | میانگین مصرف زرد: '+(yellowAvg===null?'—':fa(yellowAvg)+' گرم/متر')+'</div></body></html>';
 const overlay=document.createElement('div');overlay.className='print-overlay';
 const toolbar=document.createElement('div');toolbar.className='print-toolbar';
 const label=document.createElement('strong');label.textContent='پیش‌نمایش گزارش';
 const printBtn=document.createElement('button');printBtn.type='button';printBtn.textContent='چاپ / ذخیره PDF';
 const closeBtn=document.createElement('button');closeBtn.type='button';closeBtn.textContent='بازگشت به سامانه';
 toolbar.append(label,printBtn,closeBtn);const frame=document.createElement('iframe');frame.className='print-frame';frame.title='پیش‌نمایش چاپ گزارش';overlay.append(toolbar,frame);document.body.append(overlay);
 frame.srcdoc=doc;printBtn.addEventListener('click',()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch(error){statusEl.textContent='چاپ در این مرورگر پشتیبانی نشد؛ از منوی مرورگر گزینه چاپ را انتخاب کنید.';}});
 closeBtn.addEventListener('click',()=>overlay.remove());
 if(autoPrint)frame.addEventListener('load',()=>setTimeout(()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch(error){}},600),{once:true});
}
function renderReports(reports,remoteReports=[]){
 const target=document.getElementById("reports");target.replaceChildren();const all=[...remoteReports,...reports];
 if(!all.length){target.innerHTML='<p class="muted">هنوز گزارشی ثبت نشده است.</p>';return;}
 all.sort((a,b)=>String(b.created_at||b.report_date).localeCompare(String(a.created_at||a.report_date))).forEach(report=>{
  const card=document.createElement("article");card.className="report-card";const title=document.createElement("h3");title.textContent="دستگاه: "+(report.device_name||"—")+" | منطقه "+report.region+" | "+isoToJalali(report.report_date);card.append(title);
  const meta=document.createElement("p");meta.textContent="اپراتور: "+(report.operator||"—")+" | کمک‌اپراتور: "+(report.assistant_operator||"—")+" | ناظر: "+(report.supervisor_name||"—");card.append(meta);
  const stock=document.createElement("table");stock.className="report-table stock-table";stock.innerHTML="<thead><tr><th>رنگ</th><th>موجودی قبلی</th><th>دریافتی</th><th>مصرف</th><th>مانده</th></tr></thead>";
  const sb=document.createElement("tbody");[["سفید",report.white_opening,report.white_received,report.white_consumed,report.white_balance],["زرد",report.yellow_opening,report.yellow_received,report.yellow_consumed,report.yellow_balance]].forEach(vals=>{const tr=document.createElement("tr");vals.forEach((v,i)=>{const td=document.createElement("td");td.textContent=i?fa(v):v;tr.append(td);});sb.append(tr);});stock.append(sb);card.append(stock);
  const colorLengths=colorEffectiveLengths(report.items),whiteAvg=averageConsumption(report.white_consumed,colorLengths.white),yellowAvg=averageConsumption(report.yellow_consumed,colorLengths.yellow);const avg=document.createElement("p");avg.textContent="میانگین مصرف سفید: "+(whiteAvg===null?"—":fa(whiteAvg)+" گرم/متر")+" | میانگین مصرف زرد: "+(yellowAvg===null?"—":fa(yellowAvg)+" گرم/متر");card.append(avg);
  const table=document.createElement("table");table.className="report-table";table.innerHTML="<thead><tr><th>ردیف</th><th>آدرس</th><th>عرض (cm)</th><th>فام رنگ</th><th>نوع خط‌کشی</th><th>تعداد خط</th><th>متراژ هر خط</th><th>مجموع متراژ</th><th>پر</th><th>خالی</th><th>طول مفید</th></tr></thead>";
  const tb=document.createElement("tbody");(report.items||[]).forEach((item,i)=>{const tr=document.createElement("tr");[fa(i+1),item.address,fa(item.width_cm??15),item.color||"—",item.marking_type,fa(item.line_count??1),fa(item.length_m),fa(item.total_length_m??item.length_m*(item.line_count??1)),item.marking_type==="ممتد"?"—":fa(item.filled_parts),item.marking_type==="ممتد"?"—":fa(item.empty_parts),fa(item.effective_length_m??(item.total_length_m??item.length_m*(item.line_count??1))),item.start_lat!=null&&item.start_lon!=null?item.start_lat+", "+item.start_lon:"—",item.end_lat!=null&&item.end_lon!=null?item.end_lat+", "+item.end_lon:"—"].forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.append(td);});tb.append(tr);});
  const tr=document.createElement("tr");tr.className="total-row";const label=document.createElement("td");label.colSpan=12;label.textContent="جمع کل مفید خط‌کشی";const value=document.createElement("td");value.textContent=fa(effectiveTotal(report.items))+" متر";tr.append(label,value);tb.append(tr);table.append(tb);card.append(table);
  const actions=document.createElement("div");actions.className="report-actions";const preview=document.createElement("button");preview.type="button";preview.textContent="پیش‌نمایش چاپ";preview.addEventListener("click",()=>printReport(report,false));const pdf=document.createElement("button");pdf.type="button";pdf.textContent="خروجی PDF (A4)";pdf.addEventListener("click",()=>printReport(report,true));actions.append(preview,pdf);card.append(actions);target.append(card);
 });
}
function exportReportsExcel(){
 const byId=new Map();
 [...remoteReportsCache,...readReports()].forEach(report=>{const key=report.server_id?"server-"+report.server_id:report.id?"local-"+report.id:report.client_id||JSON.stringify(report);byId.set(key,report);});
 const all=[...byId.values()];if(!all.length){statusEl.textContent="گزارشی برای خروجی گرفتن وجود ندارد.";return;}
 const headers=["تاریخ شمسی","دستگاه","منطقه","اپراتور","کمک اپراتور","ناظر","اکیپ خط‌نگهدار","تعداد نفرات","سواری","نیسان","موجودی قبلی سفید","دریافتی سفید","مصرف سفید","مانده سفید","موجودی قبلی زرد","دریافتی زرد","مصرف زرد","مانده زرد","موجودی قبلی تینر","دریافتی تینر","مصرف تینر","مانده تینر","آدرس","عرض سانتی‌متر","رنگ","نوع خط‌کشی","تعداد خط","متراژ هر خط","مجموع متراژ","قسمت پر","قسمت خالی","طول مفید","GPS ابتدای کار","GPS انتهای کار"];
 const q=v=>'"'+String(v??"").replace(/"/g,'""')+'"';const lines=[headers.map(q).join(",")];
 all.forEach(report=>(report.items||[]).forEach(item=>lines.push([isoToJalali(report.report_date),report.device_name,report.region,report.operator,report.assistant_operator,report.supervisor_name,report.line_maintenance_team,report.line_maintenance_count,report.vehicle_passenger?"بله":"خیر",report.vehicle_nissan?"بله":"خیر",report.white_opening,report.white_received,report.white_consumed,report.white_balance,report.yellow_opening,report.yellow_received,report.yellow_consumed,report.yellow_balance,report.thinner_opening,report.thinner_received,report.thinner_consumed,report.thinner_balance,item.address,item.width_cm,item.color,item.marking_type,item.line_count,item.length_m,item.total_length_m??item.length_m*(item.line_count||1),item.filled_parts,item.empty_parts,item.effective_length_m,item.start_lat!=null&&item.start_lon!=null?item.start_lat+", "+item.start_lon:"",item.end_lat!=null&&item.end_lon!=null?item.end_lat+", "+item.end_lon:""].map(q).join(","))));
 const blob=new Blob(["\uFEFF"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),name="گزارش-خط-کشی-"+jalaliToday().replaceAll("/","-")+".csv";
 let box=document.getElementById("excel-download-wrap");if(!box){box=document.createElement("div");box.id="excel-download-wrap";box.className="excel-download-wrap";document.getElementById("reports").prepend(box);}
 box.replaceChildren();const link=document.createElement("a");link.href=url;link.download=name;link.textContent="دانلود فایل اکسل (CSV)";link.setAttribute("role","button");box.append(link);
 const note=document.createElement("p");note.textContent="برای شروع دانلود، روی دکمه سبز بالا بزنید. فایل با Excel باز می‌شود.";box.append(note);statusEl.textContent="فایل آماده است؛ برای دانلود روی پیوند سبز بزنید.";
}
async function loadReports(){
 const local=readReports();let remote=[];
 if(API_BASE&&navigator.onLine&&token()){try{const response=await fetch(API_BASE+"/api/reports",{headers:authHeaders()});if(response.status===401){logout();throw new Error("نشست پایان یافته؛ دوباره وارد شوید.");}if(!response.ok)throw new Error("دریافت گزارش‌ها ناموفق بود");remote=await response.json();remoteReportsCache=remote;await loadInventoryForDevice();updateOpeningBalances();}catch(error){statusEl.textContent=error.message||"گزارش‌های سرور دریافت نشدند.";}}
 renderReports(local,remote);updateSyncStatus();
}
async function loadInventoryForDevice(){
 const device=document.getElementById("device-name").value.trim();remoteInventoryCache=null;updateOpeningBalances();
 if(!API_BASE||!navigator.onLine||!token()||!device)return;
 try{const response=await fetch(API_BASE+"/api/inventory/current?device_name="+encodeURIComponent(device),{headers:authHeaders()});if(!response.ok)return;const inventory=await response.json();if(document.getElementById("device-name").value.trim()===device){remoteInventoryCache=inventory;updateTotals();}}catch{}
}
function updateSyncStatus(){
 const pending=readReports().filter(r=>!r.synced).length,syncButton=document.getElementById("sync");if(syncButton)syncButton.disabled=!API_BASE||!navigator.onLine||!token()||pending===0;
 if(!API_BASE)statusEl.textContent="حالت آفلاین: گزارش‌ها فقط روی همین گوشی ذخیره می‌شوند.";else if(!token())statusEl.textContent="برای همگام‌سازی و دیدن گزارش‌های مرکزی وارد حساب شوید؛ ثبت آفلاین فعال است.";else if(pending)statusEl.textContent=fa(pending)+" گزارش در انتظار همگام‌سازی است.";
}
async function syncReports(){
 if(!API_BASE||!token()){statusEl.textContent="برای همگام‌سازی ابتدا وارد حساب شوید.";return;}if(!navigator.onLine){statusEl.textContent="برای همگام‌سازی، اینترنت گوشی را وصل کنید.";return;}
 const reports=readReports();let synced=0;
 for(const report of reports){if(report.synced)continue;const clientId=report.client_id||("local-"+report.id),payload={client_id:clientId,report_date:report.report_date,region:report.region,device_name:report.device_name||"ثبت نشده",operator:report.operator,assistant_operator:report.assistant_operator||"",white_received:report.white_received,yellow_received:report.yellow_received,white_consumed:report.white_consumed,yellow_consumed:report.yellow_consumed,thinner_received:report.thinner_received,thinner_consumed:report.thinner_consumed,line_maintenance_team:report.line_maintenance_team,line_maintenance_count:report.line_maintenance_count,vehicle_passenger:report.vehicle_passenger,vehicle_nissan:report.vehicle_nissan,items:report.items.map(({address,start_lat,start_lon,end_lat,end_lon,width_cm,color,marking_type,length_m,line_count,filled_parts,empty_parts})=>({address,start_lat,start_lon,end_lat,end_lon,width_cm:width_cm||15,color:color||"سفید",marking_type,length_m,line_count:line_count||1,filled_parts,empty_parts}))};
  try{const response=await fetch(API_BASE+"/api/reports",{method:"POST",headers:authHeaders({"Content-Type":"application/json"}),body:JSON.stringify(payload)});if(response.status===401){logout();throw new Error("نشست پایان یافته؛ دوباره وارد شوید.");}const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.detail||"ثبت در سرور ناموفق بود");report.synced=true;report.server_id=data.id;report.client_id=clientId;synced++;saveReports(reports);}catch(error){statusEl.textContent=error.message||"همگام‌سازی کامل نشد؛ اطلاعات روی گوشی محفوظ است.";break;}
 }
 if(synced)statusEl.textContent=fa(synced)+" گزارش با موفقیت به سرور ارسال شد.";updateSyncStatus();await loadReports();
}
document.getElementById("login-form").addEventListener("submit",login);
document.getElementById("logout").addEventListener("click",logout);
document.getElementById("operator-form").addEventListener("submit",createOperator);
form.addEventListener("input",updateTotals);
["white-received","yellow-received","white-consumed","yellow-consumed"].forEach(id=>document.getElementById(id).addEventListener("input",updateTotals));
document.getElementById("add-row").addEventListener("click",addRow);
document.getElementById("refresh").addEventListener("click",loadReports);
document.getElementById("export-excel").addEventListener("click",exportReportsExcel);
document.getElementById("go-home").addEventListener("click",()=>{document.getElementById("report-form").scrollIntoView({behavior:"smooth",block:"start"});});
document.getElementById("sync").addEventListener("click",syncReports);
document.getElementById("device-name").addEventListener("change",loadInventoryForDevice);
window.addEventListener("online",updateSyncStatus);window.addEventListener("offline",updateSyncStatus);
form.addEventListener("submit",async event=>{
 event.preventDefault();let items;try{items=collectRows();jalaliToISO(document.getElementById("report-date").value);}catch(error){statusEl.textContent=error.message||"تاریخ شمسی معتبر نیست.";return;}
 const colorInputs=["white-received","white-consumed","yellow-received","yellow-consumed","thinner-received","thinner-consumed"].map(id=>number("#"+id));
 if(colorInputs.some(value=>!Number.isFinite(value)||value<0)){statusEl.textContent="مقدار رنگ (دریافتی و مصرف) نمی‌تواند منفی باشد.";return;}
 if(number("#white-opening")+number("#white-received")-number("#white-consumed")<0||number("#yellow-opening")+number("#yellow-received")-number("#yellow-consumed")<0||number("#thinner-opening")+number("#thinner-received")-number("#thinner-consumed")<0){statusEl.textContent="موجودی رنگ یا تینر کافی نیست؛ مصرف نباید از موجودی قبلی به‌علاوه دریافتی بیشتر باشد.";return;}
 if(!items.length||!document.getElementById("device-name").value||!document.getElementById("operator").value||!document.getElementById("supervisor").value||items.some(item=>!item.address||!item.marking_type||![15,20].includes(item.width_cm)||!["سفید","زرد"].includes(item.color)||(item.marking_type!=="ممتد"&&item.filled_parts+item.empty_parts<=0))){statusEl.textContent="حداقل یک ردیف کامل و اطلاعات اصلی گزارش را وارد کنید.";return;}
 const totals=calculate(),whiteOpening=number("#white-opening"),whiteReceived=number("#white-received"),yellowOpening=number("#yellow-opening"),yellowReceived=number("#yellow-received"),thinnerOpening=number("#thinner-opening"),thinnerReceived=number("#thinner-received"),thinnerConsumed=number("#thinner-consumed"),reports=readReports(),id=Date.now(),user=currentUser();
 const report={id,client_id:"local-"+id,synced:false,report_date:jalaliToISO(document.getElementById("report-date").value),device_name:document.getElementById("device-name").value,region:document.getElementById("region").value.trim(),operator:document.getElementById("operator").value,assistant_operator:document.getElementById("assistant").value,supervisor_name:document.getElementById("supervisor").value,line_maintenance_team:document.getElementById("line-maintenance-team").value,line_maintenance_count:Number(document.getElementById("line-maintenance-count").value),vehicle_passenger:document.getElementById("vehicle-passenger").checked,vehicle_nissan:document.getElementById("vehicle-nissan").checked,thinner_opening:thinnerOpening,thinner_received:thinnerReceived,thinner_consumed:thinnerConsumed,thinner_balance:thinnerOpening+thinnerReceived-thinnerConsumed,white_opening:whiteOpening,white_received:whiteReceived,white_consumed:totals.white_consumed,white_balance:whiteOpening+whiteReceived-totals.white_consumed,yellow_opening:yellowOpening,yellow_received:yellowReceived,yellow_consumed:totals.yellow_consumed,yellow_balance:yellowOpening+yellowReceived-totals.yellow_consumed,created_at:new Date().toISOString(),items:items.map(item=>({...item,white_rate_per_meter:0,yellow_rate_per_meter:0,white_consumption:0,yellow_consumption:0}))};
 try{reports.push(report);saveReports(reports);statusEl.textContent="گزارش روی گوشی ذخیره شد.";if(API_BASE&&navigator.onLine&&token())await syncReports();else if(API_BASE&&!token())statusEl.textContent="گزارش روی گوشی ذخیره شد؛ برای ثبت در پایگاه مرکزی وارد حساب شوید.";form.reset();document.getElementById("report-date").value=jalaliToday();document.getElementById("device-name").value=report.device_name;rows.replaceChildren();addRow();document.getElementById("jalali-calendar").hidden=true;updateTotals();renderReports(readReports(),remoteReportsCache);}catch{statusEl.textContent="فضای ذخیره‌سازی دستگاه کافی نیست؛ از اطلاعات نسخه پشتیبان تهیه کنید.";}
});
document.getElementById("report-date").value=jalaliToday();
addRow();updateAuthView();loadReports();updateOpeningBalances();updateTotals();
