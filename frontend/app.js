const STORAGE_KEY = (window.Capacitor?.isNativePlatform?.() && !window.ROADMARKING_API_URL) ? "roadmarking.demo.reports.v1" : "roadmarking.reports.v1";
const TOKEN_KEY = "roadmarking.session.token";
const USER_KEY = "roadmarking.session.user";
const form = document.getElementById("report-form");
const rows = document.getElementById("rows");
const template = document.getElementById("row-template");
const statusEl = document.getElementById("status");
const nativeApp = !!window.Capacitor?.isNativePlatform?.();
const API_BASE = (window.ROADMARKING_API_URL || (!nativeApp && (location.protocol === "https:" || location.protocol === "http:") ? location.origin : "")).replace(/\/$/, "");
const LOCAL_DEMO = nativeApp && !API_BASE;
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
const readReports = () => { try { const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); const u=currentUser(); return Array.isArray(data)&&u ? data.filter(r=>r.owner_user_id===u.id || (u.role==="admin" && r.owner_user_id==null)) : []; } catch { return []; } };
const saveReports = reports => { const u=currentUser(); if(!u) throw Error("Login required"); const old=JSON.parse(localStorage.getItem(STORAGE_KEY)||"[]"); localStorage.setItem(STORAGE_KEY,JSON.stringify([...old.filter(r=>r.owner_user_id!==u.id && !(u.role==="admin"&&r.owner_user_id==null)),...reports.map(r=>({...r,owner_user_id:r.owner_user_id??u.id}))])); };
const token = () => sessionStorage.getItem(TOKEN_KEY) || "";
const currentUser = () => { try { return JSON.parse(sessionStorage.getItem(USER_KEY) || "null"); } catch { return null; } };
const authHeaders = extra => ({ ...(extra || {}), ...(token() ? { Authorization: "Bearer " + token() } : {}) });

function mountRegistration(){
 if(LOCAL_DEMO||!API_BASE)return;
 const template=document.createElement("template");
 template.innerHTML=`<details id="registration-panel" hidden>
    <summary>ثبت‌نام کاربر</summary>
    <form id="register-form" class="grid login-grid">
      <label>نام<input name="given_name" autocomplete="given-name" maxlength="40" required></label>
      <label>نام خانوادگی به فارسی<input name="surname" autocomplete="family-name" maxlength="80" required></label>
      <label>نقش<select name="role"><option value="supervisor">ناظر</option><option value="manager">سراکیپ</option><option value="technical">دفتر فنی</option><option value="warehouse">انبار</option></select></label>
      <label>رمز عبور (اختیاری، حداقل ۱۰ نویسه)<input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200"></label>
      <p class="hint">نام خانوادگی، نام کاربری شماست. اگر رمز وارد نکنی، سامانه یک کد ورود اختصاصی می‌دهد. حساب پس از تأیید مدیر فعال می‌شود.</p>
      <button class="button primary" type="submit">ارسال درخواست ثبت‌نام</button>
    </form>
    <p id="registration-message" role="status"></p>
    <p id="registration-code" hidden>کد ورود را برای دفعات بعد نگه دار. این کد فقط همین‌جا نمایش داده می‌شود. <code dir="ltr"></code></p>
  </details>`;
 document.getElementById("login-panel").append(template.content);
 document.getElementById("register-form").addEventListener("submit",registerAccount);
}

let peopleDirectory=[];
const technicalRole=role=>["technical","technical_lead"].includes(role);
async function loadReportPeople(){
 peopleDirectory=[];
 if(!currentUser()||LOCAL_DEMO||!API_BASE)return;
 const response=await fetch(API_BASE+"/api/auth/report-people",{headers:authHeaders()});
 if(response.ok)peopleDirectory=await response.json();
}
function assignAxialSupervisor(){
 const input=document.getElementById("supervisor"),user=currentUser();
 if(!input.dataset.originalOptions)input.dataset.originalOptions=input.innerHTML;
 input.innerHTML=input.dataset.originalOptions;
 input.disabled=false;
 if(user?.role==="supervisor"){
  input.replaceChildren(new Option(user.display_name,user.display_name));
  input.disabled=true;
 }else if(user?.role==="admin"&&peopleDirectory.some(person=>person.role==="supervisor")){
  input.replaceChildren(new Option("انتخاب ناظر",""),...peopleDirectory.filter(person=>person.role==="supervisor").map(person=>new Option(person.name,person.name)));
 }
}
function mountAccountSettings(){
 const panel=mEl("section","panel");panel.id="account-panel";panel.hidden=true;
 const form=mEl("form","grid"),current=mEl("input"),next=mEl("input"),confirm=mEl("input");
 for(const input of [current,next,confirm]){input.type="password";input.required=true;input.maxLength=200;}
 current.autocomplete="current-password";
 next.autocomplete=confirm.autocomplete="new-password";next.minLength=confirm.minLength=10;
 const save=mEl("button","button primary","ذخیره رمز جدید"),message=mEl("p");message.setAttribute("role","status");
 form.append(mLabel("رمز فعلی یا کد ورود",current),mLabel("رمز جدید",next),mLabel("تکرار رمز جدید",confirm),save,message);
 panel.append(mEl("h2",null,"تغییر رمز عبور"),form);
 document.getElementById("session-panel").after(panel);
 form.onsubmit=async event=>{
  event.preventDefault();
  if(next.value!==confirm.value){message.textContent="دو رمز جدید یکسان نیستند.";return;}
  if(save.disabled)return;
  save.disabled=true;
  try{
   const response=await fetch(API_BASE+"/api/auth/password",{method:"POST",headers:authHeaders({"Content-Type":"application/json"}),body:JSON.stringify({current_password:current.value,new_password:next.value})});
   if(!response.ok)throw Error(apiSaveError(await response.json()));
   form.reset();message.textContent="رمز جدید ذخیره شد.";showSaveFeedback(message.textContent);
  }catch(error){message.textContent=error.message;}finally{save.disabled=false;}
 };
}

function updateAuthView() {
  const user = currentUser();
  document.getElementById("login-panel").hidden = !!user;
  const registration = document.getElementById("registration-panel");
  if(registration){
    registration.hidden = LOCAL_DEMO || !API_BASE;
    if(user){
      registration.open=false;
      document.getElementById("registration-message").textContent="";
      const code=document.getElementById("registration-code");
      code.querySelector("code").textContent="";
      code.hidden=true;
    }
  }
  document.getElementById("session-panel").hidden = !user;
  document.getElementById("app-panels").hidden = !user || crewMode()==="manual";
  document.getElementById("manual-panels").hidden = !user || crewMode()!=="manual";
  if(user && crewMode()==="manual") initManual();
  document.getElementById("session-name").textContent = user ? user.display_name + " (" + (roleNames[user.role]||user.role) + ")" : ""; form.closest("section").hidden=!!user&&!["admin","operator","manager","supervisor"].includes(user.role);
  document.getElementById("admin-panel").hidden = true;
  assignAxialSupervisor();
  if(LOCAL_DEMO) document.getElementById("login-panel").querySelector(".hint").textContent="نسخه آزمایشی بدون سرور. حساب‌ها: admin، warehouse، crew و technical. رمز هر حساب همان نام کاربری است. اطلاعات آزمایشی جداگانه ذخیره می‌شوند. مدیریت واقعی کاربران پس از اتصال سرور فعال است.";
  const selectedMode=sessionStorage.getItem("roadmarking.crew.mode")||crewMode();
  const mode=accountWorkspaces(user).includes(selectedMode)?selectedMode:accountWorkspaces(user)[0];
  const start=user?.role==="admin"?({admin:"admin",technical:"technical",manual:"manual-entry",warehouse:"warehouse"})[mode]||"entry":({technical:"technical",warehouse:"warehouse"})[mode]||"entry";
  showWorkspaceTab(start); updateSyncStatus(); if(user?.role!=="admin")document.getElementById("user-list").replaceChildren();
}
async function login(event) {
  event.preventDefault();
  sessionStorage.setItem("roadmarking.crew.mode",document.getElementById("crew-mode").value);
  if (LOCAL_DEMO) {
    const message=document.getElementById("login-message");
    const username=document.getElementById("login-username").value.trim();
    const accounts={admin:{id:-1,role:"admin"},warehouse:{id:-2,role:"warehouse"},crew:{id:-3,role:"operator"},technical:{id:-4,role:"technical"}};
    const account=accounts[username];
    if(!account||document.getElementById("login-password").value!==username){message.textContent="نام کاربری یا رمز عبور آزمایشی اشتباه است.";return;}
    sessionStorage.setItem(TOKEN_KEY,"local-demo-only");
    sessionStorage.setItem(USER_KEY,JSON.stringify({...account,username,display_name:roleNames[account.role]+" آزمایشی"}));
    document.getElementById("login-form").reset();message.textContent="";updateAuthView();await loadReports();return;
  }
  if (!API_BASE) { document.getElementById("login-message").textContent = "نشانی سرور هنوز تنظیم نشده است."; return; }
  const message = document.getElementById("login-message");
  message.textContent = "در حال بررسی...";
  try {
    const response = await fetch(API_BASE + "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: document.getElementById("login-username").value.trim(), password: document.getElementById("login-password").value, workspace: document.getElementById("crew-mode").value })
    });
    if (!(response.headers.get("content-type")||"").includes("application/json")) throw new Error("نشانی API صحیح نیست یا سرور راه‌اندازی نشده است.");
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "ورود انجام نشد");
    sessionStorage.setItem(TOKEN_KEY, data.access_token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(data.user));
    document.getElementById("login-form").reset();
    message.textContent = "";
    await Promise.all([loadRegionProjects(),loadDualWageRates(),loadManualPaintRates(),loadManualLayouts(),loadReportPeople().catch(()=>{})]);
    updateAuthView();
    await loadReports();
  } catch (error) { message.textContent = error.message || "ارتباط با سرور برقرار نشد."; }
}
async function registerAccount(event){
 event.preventDefault();
 const form=event.currentTarget,button=form.querySelector("button"),message=document.getElementById("registration-message");
 const code=document.getElementById("registration-code");
 if(button.disabled)return;
 button.disabled=true;
 message.textContent="در حال ارسال درخواست…";
 code.querySelector("code").textContent="";
 code.hidden=true;
 try{
  const payload=Object.fromEntries(new FormData(form));
  const result=await fetch(API_BASE+"/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
  const data=await result.json();
  if(!result.ok)throw Error(apiSaveError(data));
  form.reset();
  document.getElementById("login-username").value=data.username;
  message.textContent="ثبت‌نام با نام کاربری «"+data.username+"» انجام شد. پس از تأیید مدیر، وارد شو.";
  if(data.sign_in_code){
   code.querySelector("code").textContent=data.sign_in_code;
   code.hidden=false;
  }
 }catch(error){message.textContent=error.message||"ارسال درخواست ثبت‌نام انجام نشد.";}
 finally{button.disabled=false;}
}

function logout() {
  peopleDirectory=[];
  document.getElementById("account-panel")?.querySelector("form").reset();
  axialWarehouseStock=null;
  centralWorkReports=[];
  for(const key of Object.keys(workDrafts))delete workDrafts[key];
  sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(USER_KEY); document.getElementById("manual-panels").replaceChildren();document.getElementById("technical-panels").replaceChildren();
  remoteReportsCache=[]; remoteInventoryCache=null; form.reset(); rows.replaceChildren(); addRow(); document.getElementById("report-date").value=jalaliToday(); updateAuthView(); renderReports([]); document.getElementById("login-message").textContent="از حساب خارج شدید.";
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
        password: document.getElementById("new-password").value, role:document.getElementById("new-role").value
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(apiSaveError(data));
    message.textContent = "حساب کاربری ساخته شد: " + data.display_name;
    showSaveFeedback(message.textContent);
    document.getElementById("operator-form").reset(); await loadUsers();
  } catch (error) { message.textContent = error.message || "خطا در ساخت حساب";showSaveFeedback(message.textContent,true); }
}
function addRow() {
  const fragment = template.content.cloneNode(true);
  fragment.querySelector(".remove-row").addEventListener("click", event => { event.currentTarget.closest(".operation-row").remove(); updateTotals(); });
  fragment.querySelectorAll(".gps-button").forEach(button=>button.addEventListener("click",()=>chooseMapPoint(button.closest(".operation-row"),button.dataset.gps)));
  const operation = fragment.querySelector(".operation-row");
  configureAxialMaterials(operation);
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
      material: row.querySelector(".line-material").value,
      primer: row.querySelector(".line-primer").checked,
      lacquer: row.querySelector(".line-lacquer").checked,
      glass_beads: row.querySelector(".line-glass-beads").checked,
      marking_type: row.querySelector(".marking-type").value, pay_method: row.querySelector(".pay-method").value,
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
    document.getElementById("white-opening").value = (Number(remoteInventoryCache.white_balance || 0))||"";
    document.getElementById("yellow-opening").value = (Number(remoteInventoryCache.yellow_balance || 0))||"";
    document.getElementById("thinner-opening").value = (Number(remoteInventoryCache.thinner_balance || 0))||"";
    return;
  }
  const reports = [...readReports(), ...remoteReportsCache].filter(report => (report.device_name || "").trim() === selectedDevice);
  reports.sort((a, b) => (Date.parse(b.created_at || "") || Number(b.id || b.server_id || 0)) - (Date.parse(a.created_at || "") || Number(a.id || a.server_id || 0)));
  const latest = reports[0];
  document.getElementById("white-opening").value = (latest ? Number(latest.white_balance || 0) : 0)||"";
  document.getElementById("yellow-opening").value = (latest ? Number(latest.yellow_balance || 0) : 0)||"";
  document.getElementById("thinner-opening").value = (latest ? Number(latest.thinner_balance || 0) : 0)||"";
}
function averageConsumption(consumedKg, effectiveMeters) { return effectiveMeters > 0 ? (Number(consumedKg || 0) * 1000) / effectiveMeters : null; }
function colorEffectiveLengths(items) { return { white: (items || []).filter(x => x.color === "سفید").reduce((s,x)=>s+axialMarkingMeasure(x).useful,0), yellow: (items || []).filter(x => x.color === "زرد").reduce((s,x)=>s+axialMarkingMeasure(x).useful,0) }; }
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
function axialMarkingMeasure(item){
 const total=Number(item.length_m)*Number(item.line_count||1);
 const filled=Number(item.filled_parts??1),empty=Number(item.empty_parts??0);
 if(item.marking_type==="ممتد")return {total,filled:1,empty:0,useful:total};
 const parts=filled+empty;
 const useful=(item.filled_parts!=null||item.empty_parts!=null)?
  (parts>0?total*filled/parts:0):Number(item.effective_length_m??total*Number(item.fill_ratio??1));
 return {total,filled,empty,useful};
}
function effectiveTotal(items){return(items||[]).reduce((sum,item)=>sum+axialMarkingMeasure(item).useful,0);}
function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function printReport(report,autoPrint){
 const colorLengths=colorEffectiveLengths(report.items),whiteAvg=averageConsumption(report.white_consumed,colorLengths.white),yellowAvg=averageConsumption(report.yellow_consumed,colorLengths.yellow);
 const gps=(lat,lon)=>lat!=null&&lon!=null?Number(lat).toFixed(6)+', '+Number(lon).toFixed(6):'—';
 const rowsHtml=(report.items||[]).map((item,i)=>{const {total,filled,empty,useful}=axialMarkingMeasure(item);return '<tr><td>'+fa(i+1)+'</td><td>'+escapeHtml(item.address)+'</td><td>'+fa(item.width_cm??15)+'</td><td>'+escapeHtml(item.color||'—')+'</td><td>'+escapeHtml(item.marking_type)+'</td><td>'+fa(item.line_count||1)+'</td><td>'+fa(item.length_m)+'</td><td>'+fa(total)+'</td><td>'+fa(filled)+'</td><td>'+fa(empty)+'</td><td>'+fa(useful)+'</td><td>'+gps(item.start_lat,item.start_lon)+'</td><td>'+gps(item.end_lat,item.end_lon)+'</td><td>'+escapeHtml(item.material||'—')+'</td><td>'+[item.primer?'پرایمر':'',item.lacquer?'لاک':'',item.glass_beads?'گلاسبید':''].filter(Boolean).join('، ')+'</td></tr>';}).join('');
 const doc='<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش خط‌کشی</title><style>@page{size:A4 landscape;margin:8mm}*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;color:#17251e;font-size:10px;direction:rtl}h1{text-align:center;font-size:17px;margin:0 0 12px}.meta,.stock{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0}.meta div,.stock div{border:1px solid #bbb;padding:6px}.stock{grid-template-columns:repeat(4,1fr)}table{width:100%;border-collapse:collapse;margin:10px 0}th,td{border:1px solid #888;padding:4px 3px;text-align:center;font-size:9px}th{background:#e8eee9}.sum{font-weight:bold;border:1px solid #888;padding:7px;margin-top:7px}</style></head><body><h1>گزارش روزانه عملیات خط‌کشی معابر</h1>'+
 '<div class="meta"><div>تاریخ: '+isoToJalali(report.report_date)+'</div><div>دستگاه: '+escapeHtml(report.device_name||'—')+'</div><div>منطقه: '+escapeHtml(report.region||'—')+'</div><div>کد پروژه: '+escapeHtml(projectCode(report))+'</div><div>اپراتور: '+escapeHtml(report.operator||'—')+'</div><div>کمک‌اپراتور: '+escapeHtml(report.assistant_operator||'—')+'</div><div>ناظر: '+escapeHtml(report.supervisor_name||'—')+'</div><div>اکیپ خط‌نگهدار: '+escapeHtml(report.line_maintenance_team||'—')+'</div><div>تعداد نفرات: '+fa(report.line_maintenance_count||0)+'</div><div>خودرو: '+(report.vehicle_passenger?'سواری ':'')+(report.vehicle_nissan?'نیسان':'')+'</div></div>'+
 '<div class="stock"><div>سفید؛ قبلی: '+fa(report.white_opening)+'</div><div>سفید؛ دریافتی: '+fa(report.white_received)+'</div><div>سفید؛ مصرف: '+fa(report.white_consumed)+'</div><div>سفید؛ مانده: '+fa(report.white_balance)+'</div><div>زرد؛ قبلی: '+fa(report.yellow_opening)+'</div><div>زرد؛ دریافتی: '+fa(report.yellow_received)+'</div><div>زرد؛ مصرف: '+fa(report.yellow_consumed)+'</div><div>زرد؛ مانده: '+fa(report.yellow_balance)+'</div><div>تینر؛ قبلی: '+fa(report.thinner_opening)+'</div><div>تینر؛ دریافتی: '+fa(report.thinner_received)+'</div><div>تینر؛ مصرف: '+fa(report.thinner_consumed)+'</div><div>تینر؛ مانده: '+fa(report.thinner_balance)+'</div></div>'+
 '<table><thead><tr><th>ردیف</th><th>آدرس</th><th>عرض</th><th>رنگ</th><th>نوع</th><th>تعداد</th><th>هر خط</th><th>مجموع</th><th>پر</th><th>خالی</th><th>مفید</th><th>GPS شروع</th><th>GPS پایان</th><th>قلم مصرفی</th><th>افزودنی‌ها</th></tr></thead><tbody>'+rowsHtml+'</tbody></table><div class="sum">جمع کل طول مفید: '+fa(effectiveTotal(report.items))+' متر</div><div class="sum">میانگین مصرف سفید: '+(whiteAvg===null?'—':fa(whiteAvg)+' گرم/متر')+' | میانگین مصرف زرد: '+(yellowAvg===null?'—':fa(yellowAvg)+' گرم/متر')+'</div>'+'<h2>میانگین مصرف رنگ</h2>'+reportPaintRatesTable('axial',report).outerHTML+reportSignatureTable(report).outerHTML+'</body></html>';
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
function filteredAxialReports(reports,remoteReports){
 const all=new Map(),key=r=>r.work_flow||r.client_id||(r.server_id?"s"+r.server_id:remoteReports.includes(r)?"s"+r.id:"l"+r.id);
 for(const r of [...reports,...remoteReports,...centralWorkReports.filter(work=>work.crew_type==="axial").map(work=>work.report)])all.set(key(r),r);
 const search=document.getElementById("axial-search").value;
 const project=document.getElementById("axial-project").value;
 return sortEntries([...all.values()].filter(r=>matchesProject(r,project)&&reportSearch([isoToJalali(r.report_date),r.operator,r.device_name,r.report_no||r.id,r.region],search)),document.getElementById("axial-sort").value);
}
function renderReports(reports,remoteReports=[]){
 const target=document.getElementById("reports");target.replaceChildren();
 for(const r of filteredAxialReports(reports,remoteReports)){const no=r.report_no||r.id;const date=isoToJalali(r.report_date);target.append(reportSummary([date,r.operator||r.device_name,fa(no),r.region+" | "+projectCode(r)],[["نمایش",()=>printReport(r,false)],["چاپ / PDF",()=>printReport(r,true)],["اکسل",()=>exportReportsExcel([r])]]));}
 if(!target.children.length)target.textContent="گزارشی یافت نشد.";
}
async function exportReportsExcel(selected){
 const all=Array.isArray(selected)?selected:filteredAxialReports(readReports(),remoteReportsCache);if(!all.length){statusEl.textContent="گزارشی برای خروجی گرفتن وجود ندارد.";return;}
 const headers=["شماره گزارش","تاریخ شمسی","دستگاه","منطقه","کد پروژه","اپراتور","کمک اپراتور","ناظر","اکیپ خط‌نگهدار","تعداد نفرات","سواری","نیسان","موجودی قبلی سفید","دریافتی سفید","مصرف سفید","مانده سفید","موجودی قبلی زرد","دریافتی زرد","مصرف زرد","مانده زرد","موجودی قبلی تینر","دریافتی تینر","مصرف تینر","مانده تینر","آدرس","عرض سانتی‌متر","رنگ","نوع خط‌کشی","تعداد خط","متراژ هر خط","مجموع متراژ","قسمت پر","قسمت خالی","طول مفید","GPS ابتدای کار","GPS انتهای کار","قلم مصرفی","پرایمر","لاک","گلاسبید"];
 const lines=[headers];
 all.forEach(report=>(report.items||[]).forEach(item=>{const m=axialMarkingMeasure(item);lines.push([report.report_no||report.id,isoToJalali(report.report_date),report.device_name,report.region,projectCode(report),report.operator,report.assistant_operator,report.supervisor_name,report.line_maintenance_team,report.line_maintenance_count,report.vehicle_passenger?"بله":"خیر",report.vehicle_nissan?"بله":"خیر",report.white_opening,report.white_received,report.white_consumed,report.white_balance,report.yellow_opening,report.yellow_received,report.yellow_consumed,report.yellow_balance,report.thinner_opening,report.thinner_received,report.thinner_consumed,report.thinner_balance,item.address,item.width_cm,item.color,item.marking_type,item.line_count,item.length_m,m.total,m.filled,m.empty,m.useful,item.start_lat!=null&&item.start_lon!=null?item.start_lat+", "+item.start_lon:"",item.end_lat!=null&&item.end_lon!=null?item.end_lat+", "+item.end_lon:"",item.material,yesNo(item.primer),yesNo(item.lacquer),yesNo(item.glass_beads)]);}));
 const inventory=all.map(r=>[r.report_no||r.id,isoToJalali(r.report_date),r.device_name,r.region,projectCode(r), ...["white","yellow","thinner"].flatMap(material=>["opening","received","consumed","balance"].map(field=>r[material+"_"+field]))]);
 try{await saveXlsxFile([{name:"عملیات",rows:lines.map(row=>[...row.slice(0,12),...row.slice(24)]),totals:[18,21]},{name:"موجودی گزارش",rows:[[...headers.slice(0,5),...headers.slice(12,24)],...inventory],totals:[6,7,10,11,14,15]},paintRatesSheet(all,"axial")],"roadmarking-"+jalaliToday().replaceAll("/","-")+".xlsx",document.getElementById("reports"));}catch(e){alert(e.message);}
}
async function loadReports(){
 const user=currentUser(),modes=accountWorkspaces(user);
 const local=readReports();let remote=[];if(!user||!modes.some(mode=>["manual","axial","technical"].includes(mode)))return;
 try{centralWorkReports=await loadWorkReports();if(crewMode()==="technical"||technicalRole(currentUser().role))renderTechnical();
 if(document.querySelector('[data-tab="assigned"].active'))renderAssignedReports();}catch(error){if(crewMode()==="technical")showSaveFeedback(error.message,true);}
 if(API_BASE&&navigator.onLine&&token()&&modes.some(mode=>["axial","technical"].includes(mode))){try{const response=await fetch(API_BASE+"/api/reports",{headers:authHeaders()});if(response.status===401){logout();throw new Error("نشست پایان یافته؛ دوباره وارد شوید.");}if(!response.ok)throw new Error("دریافت گزارش‌ها ناموفق بود");remote=await response.json();remoteReportsCache=remote;if(crewMode()==="technical")renderTechnical();await loadInventoryForDevice();updateOpeningBalances();}catch(error){statusEl.textContent=error.message||"گزارش‌های سرور دریافت نشدند.";}}
 renderReports(local,remote);updateSyncStatus();
}
async function loadInventoryForDevice(){
 const device=document.getElementById("device-name").value.trim();remoteInventoryCache=null;updateOpeningBalances();
 if(!API_BASE||!navigator.onLine||!token()||!device)return;
 try{const response=await fetch(API_BASE+"/api/inventory/current?device_name="+encodeURIComponent(device),{headers:authHeaders()});if(!response.ok)return;const inventory=await response.json();if(document.getElementById("device-name").value.trim()===device){remoteInventoryCache=inventory;updateTotals();}}catch{}
}
function updateSyncStatus(){
 const pending=readReports().filter(r=>!r.synced).length,syncButton=document.getElementById("sync");if(syncButton)syncButton.disabled=!API_BASE||!navigator.onLine||!token()||pending===0;
 if(!API_BASE)statusEl.textContent=LOCAL_DEMO?"نسخه آزمایشی؛ اطلاعات جدا از گزارش‌های اصلی و فقط روی گوشی ذخیره می‌شوند.":"حالت آفلاین: گزارش‌ها فقط روی همین گوشی ذخیره می‌شوند.";else if(!token())statusEl.textContent="برای همگام‌سازی و دیدن گزارش‌های مرکزی وارد حساب شوید؛ ثبت آفلاین فعال است.";else if(pending)statusEl.textContent=fa(pending)+" گزارش در انتظار همگام‌سازی است.";
}
async function syncReports(){
 if(!API_BASE||!token()){statusEl.textContent="برای همگام‌سازی ابتدا وارد حساب شوید.";return;}if(!navigator.onLine){statusEl.textContent="برای همگام‌سازی، اینترنت گوشی را وصل کنید.";return;}
 const reports=readReports();let synced=0;
 for(const report of reports){if(report.synced)continue;const clientId=report.client_id||("local-"+report.id),payload={client_id:clientId,report_date:report.report_date,region:report.region,project_code:report.project_code,device_name:report.device_name||"ثبت نشده",operator:report.operator,assistant_operator:report.assistant_operator||"",supervisor_name:report.supervisor_name||"",white_received:report.white_received,yellow_received:report.yellow_received,white_consumed:report.white_consumed,yellow_consumed:report.yellow_consumed,thinner_received:report.thinner_received,thinner_consumed:report.thinner_consumed,line_maintenance_team:report.line_maintenance_team,line_maintenance_count:report.line_maintenance_count,vehicle_passenger:report.vehicle_passenger,vehicle_nissan:report.vehicle_nissan,items:report.items.map(({address,start_lat,start_lon,end_lat,end_lon,width_cm,color,marking_type,pay_method,material,primer,lacquer,glass_beads,length_m,line_count,filled_parts,empty_parts})=>({address,start_lat,start_lon,end_lat,end_lon,width_cm:width_cm||15,color:color||"سفید",marking_type,pay_method,material,primer,lacquer,glass_beads,length_m,line_count:line_count||1,filled_parts,empty_parts}))};
  try{const response=await fetch(API_BASE+"/api/reports",{method:"POST",headers:authHeaders({"Content-Type":"application/json"}),body:JSON.stringify(payload)});if(response.status===401){logout();throw new Error("نشست پایان یافته؛ دوباره وارد شوید.");}const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.detail||"ثبت در سرور ناموفق بود");report.synced=true;report.server_id=data.id;report.client_id=clientId;synced++;saveReports(reports);}catch(error){statusEl.textContent=error.message||"همگام‌سازی کامل نشد؛ اطلاعات روی گوشی محفوظ است.";break;}
 }
 if(synced)statusEl.textContent=fa(synced)+" گزارش با موفقیت به سرور ارسال شد.";updateSyncStatus();await loadReports();
}
document.getElementById("login-form").addEventListener("submit",login);
mountRegistration();
document.getElementById("open-axial-warehouse").onclick=()=>showWorkspaceTab("warehouse",{
 crew_type:"axial",destination:document.getElementById("device-name").value,
 region:document.getElementById("region").value
});
const refreshAxialWarehouse=mountWarehouseStock(document.getElementById("axial-warehouse-stock"),"axial",document.getElementById("device-name"),data=>{
 axialWarehouseStock=data;
 for(const row of rows.querySelectorAll(".operation-row"))row.dispatchEvent(new Event("warehouse-stock"));
});
document.getElementById("logout").addEventListener("click",logout);
document.getElementById("operator-form").addEventListener("submit",createOperator);
form.addEventListener("input",updateTotals);
["white-received","yellow-received","white-consumed","yellow-consumed"].forEach(id=>document.getElementById(id).addEventListener("input",updateTotals));
document.getElementById("add-row").addEventListener("click",addRow);
document.getElementById("refresh").addEventListener("click",loadReports);
document.getElementById("axial-project").addEventListener("input",()=>renderReports(readReports(),remoteReportsCache));
document.getElementById("export-excel").addEventListener("click",exportReportsExcel);
document.getElementById("go-home").addEventListener("click",()=>{showWorkspaceTab("entry");document.getElementById("report-form").scrollIntoView({behavior:"smooth",block:"start"});});
document.getElementById("sync").addEventListener("click",syncReports);
document.getElementById("device-name").addEventListener("change",loadInventoryForDevice);
window.addEventListener("online",updateSyncStatus);window.addEventListener("offline",updateSyncStatus);
form.addEventListener("submit",async event=>{
 event.preventDefault();if(!currentUser()||!token()){logout();showSaveFeedback("برای ثبت گزارش دوباره وارد شوید.",true);return;}if(!["admin","operator","manager","supervisor"].includes(currentUser().role)){showSaveFeedback("دسترسی ثبت گزارش ندارید.",true);return;}let items;try{items=collectRows();jalaliToISO(document.getElementById("report-date").value);}catch(error){statusEl.textContent=error.message||"تاریخ شمسی معتبر نیست.";showSaveFeedback(statusEl.textContent,true);return;}
 const colorInputs=["white-received","white-consumed","yellow-received","yellow-consumed","thinner-received","thinner-consumed"].map(id=>number("#"+id));
 if(colorInputs.some(value=>!Number.isFinite(value)||value<0)){statusEl.textContent="مقدار رنگ (دریافتی و مصرف) نمی‌تواند منفی باشد.";showSaveFeedback(statusEl.textContent,true);return;}
 updateOpeningBalances();
 if(number("#white-opening")+number("#white-received")-number("#white-consumed")<0||number("#yellow-opening")+number("#yellow-received")-number("#yellow-consumed")<0||number("#thinner-opening")+number("#thinner-received")-number("#thinner-consumed")<0){statusEl.textContent="موجودی رنگ یا تینر کافی نیست؛ مصرف نباید از موجودی قبلی به‌علاوه دریافتی بیشتر باشد.";showSaveFeedback(statusEl.textContent,true);return;}

 const totals=calculate(),whiteOpening=number("#white-opening"),whiteReceived=number("#white-received"),yellowOpening=number("#yellow-opening"),yellowReceived=number("#yellow-received"),thinnerOpening=number("#thinner-opening"),thinnerReceived=number("#thinner-received"),thinnerConsumed=number("#thinner-consumed"),reports=readReports(),id=Date.now(),user=currentUser();
 const report={id,report_no:nextReportNumber(),owner_user_id:user.id,client_id:crypto.randomUUID?.()||("local-"+id+"-"+Math.random().toString(36).slice(2)),synced:false,report_date:jalaliToISO(document.getElementById("report-date").value),device_name:document.getElementById("device-name").value,region:document.getElementById("region").value.trim(),project_code:projectCode({region:document.getElementById("region").value}).replace(/^—$/,""),operator:document.getElementById("operator").value,assistant_operator:document.getElementById("assistant").value,supervisor_name:document.getElementById("supervisor").value,line_maintenance_team:document.getElementById("line-maintenance-team").value,line_maintenance_count:Number(document.getElementById("line-maintenance-count").value),vehicle_passenger:document.getElementById("vehicle-passenger").checked,vehicle_nissan:document.getElementById("vehicle-nissan").checked,thinner_opening:thinnerOpening,thinner_received:thinnerReceived,thinner_consumed:thinnerConsumed,thinner_balance:thinnerOpening+thinnerReceived-thinnerConsumed,white_opening:whiteOpening,white_received:whiteReceived,white_consumed:totals.white_consumed,white_balance:whiteOpening+whiteReceived-totals.white_consumed,yellow_opening:yellowOpening,yellow_received:yellowReceived,yellow_consumed:totals.yellow_consumed,yellow_balance:yellowOpening+yellowReceived-totals.yellow_consumed,created_at:new Date().toISOString(),items:items.map(item=>({...item,white_rate_per_meter:0,yellow_rate_per_meter:0,white_consumption:0,yellow_consumption:0}))};
 const submit=form.querySelector("[type=submit]");
 if(submit.disabled)return;
 submit.disabled=true;
 try{
  validateOperationReport("axial",report);
  await saveOperationWork("axial",report);
  report.synced=true;
  reports.push(report);saveReports(reports);
  form.reset();
  assignAxialSupervisor();
  document.getElementById("report-date").value=jalaliToday();
  document.getElementById("device-name").value=report.device_name;
  rows.replaceChildren();addRow();
  document.getElementById("jalali-calendar").hidden=true;
  updateTotals();renderReports(readReports(),remoteReportsCache);
  showWorkspaceTab("warehouse",{crew_type:"axial",destination:report.device_name});
  showSaveFeedback("گزارش محوری ثبت شد.");
 }catch(error){statusEl.textContent=error.message||"ثبت گزارش کامل نشد.";showSaveFeedback(statusEl.textContent,true);}
 finally{submit.disabled=false;}
});
document.getElementById("report-date").value=jalaliToday();
async function refreshSessionAccount(){
 if(LOCAL_DEMO||!currentUser()||!API_BASE||!navigator.onLine)return;
 try{
  const response=await fetch(API_BASE+"/api/auth/me",{headers:authHeaders()});
  if(response.ok)sessionStorage.setItem(USER_KEY,JSON.stringify(await response.json()));
  else if(response.status===401)logout();
 }catch{ /* Existing offline session may still be used. */ }
}
mountWorkspaceChoice();mountAccountSettings();addRow();refreshSessionAccount().then(()=>Promise.all([loadRegionProjects(),loadDualWageRates(),loadManualPaintRates(),loadManualLayouts(),loadReportPeople().catch(()=>{})])).then(()=>{updateAuthView();loadReports();});updateOpeningBalances();updateTotals();

const passwordToggle=document.getElementById("toggle-password");if(passwordToggle){passwordToggle.onclick=()=>{const p=document.getElementById("login-password"),show=p.type==="password";p.type=show?"text":"password";passwordToggle.textContent=show?"پنهان":"نمایش";passwordToggle.setAttribute("aria-pressed",String(show));};}

document.getElementById("axial-search")?.addEventListener("input",()=>renderReports(readReports(),remoteReportsCache));

document.getElementById("axial-sort")?.addEventListener("change",()=>renderReports(readReports(),remoteReportsCache));
