/* Manual crew prototype: independent local inventory and report ledger. */
const manualCrews=["پرویز عطاپور","محمد خزلی","مسعود دهقان","میثم بیات","مجید جعفری","حمید خزلی","رضا عبدالملکی","محمد باباخان"];
const manualMaterials=["رنگ دوجزیی سفید","رنگ دوجزیی زرد","رنگ دوجزیی مسی","رنگ سرد سفید","رنگ سرد مسی","رنگ سرد زرد","رنگ سرد فیروزه‌ای","پودر هاردنر","شتاب‌دهنده","گلاسبید","چسب پهن","مخروطی","غلطک کوچک","غلطک بزرگ","لاک","پودر لاک","رنگ سرد مشکی","دستکش","ماسک"];
const manualPatterns=["سرعت‌کاه","بلوک عابر پیاده","کانال","بستر سرد","بستر دوجزیی","دوجزیی ضد سرخوردگی","ایستگاه اتوبوس و تاکسی","کلمه","کلمه ضد سرخوردگی","فلش","هاشور سرد و دوجزیی","سرجزیره","خط پارک"];
const manualSpeed=["فلش هشتی","قاب","محوری","مثلث توپر","کاهنده","کلمه","فلش جهت نما"];
const manualCountComponents=["کلمه","کلمه ضد سرخوردگی","فلش","فلش جهت نما"];
const manualLayoutKey="roadmarking.manual.layouts";
function customManualLayouts(){
 try{return JSON.parse(localStorage.getItem(manualLayoutKey)||"[]");}catch{return [];}
}
async function loadManualLayouts(){
 if(LOCAL_DEMO||!currentUser()||!API_BASE||!navigator.onLine||
  !accountWorkspaces(currentUser()).some(mode=>["manual","technical"].includes(mode)))return;
 try{localStorage.setItem(manualLayoutKey,JSON.stringify(await warehouseRequest("manual-layouts")));}catch{ /* Use the last synchronized layout while offline. */ }
}
function manualPatternOptions(){
 return [...new Set([...manualPatterns,...customManualLayouts().map(row=>row.pattern)])];
}
function builtInManualSubpatterns(pattern){
 if(pattern==="هاشور سرد و دوجزیی")return ["هاشور سرد","هاشور دوجزیی"];
 if(pattern==="سرعت‌کاه")return manualSpeed;
 if(pattern==="ایستگاه اتوبوس و تاکسی")return ["محوری","کلمه"];
 if(pattern==="سرجزیره")return ["هاشور مثلث"];
 return manualPatterns.includes(pattern)?[pattern]:[];
}
function manualSubpatterns(pattern){
 if(!pattern)return [];
 const custom=customManualLayouts().filter(row=>row.pattern===pattern&&row.subpattern).map(row=>row.subpattern);
 const names=[...new Set([...builtInManualSubpatterns(pattern),...custom])];
 return names.length?names:[pattern];
}

const crewMode=()=>{const v=sessionStorage.getItem("roadmarking.crew.mode");return ["manual","technical","warehouse"].includes(v)?v:"axial";};
const mEl=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
const mSelect=(values,placeholder)=>{const e=mEl("select");if(placeholder)e.add(new Option(placeholder,""));values.forEach(v=>e.add(new Option(v,v)));e.required=true;return e;};
const mInput=(value,min=0,step="any")=>{const e=mEl("input");e.type="number";e.min=String(min);e.step=step;e.value=value===0?"":String(value);e.required=false;return e;};
const mLabel=(text,e)=>{const l=mEl("label",null,text);l.append(e);return l;};
const mButton=(text,fn)=>{const b=mEl("button","button secondary",text);b.type="button";b.onclick=fn;return b;};
const mRound=n=>Math.round((n+Number.EPSILON)*1e6)/1e6;
const mNum=e=>Number(e.value);
function manualKey(){return "roadmarking.manual."+(LOCAL_DEMO?"demo":"local")+"."+currentUser().id+".v1";}
function manualRead(){const key=manualKey(),v=JSON.parse(localStorage.getItem(key)||"[]");if(!Array.isArray(v))throw Error("اطلاعات محلی معتبر نیست");let changed=false;for(const r of v)if(!r.report_no){r.report_no=nextReportNumber();changed=true;}if(changed)localStorage.setItem(key,JSON.stringify(v));return v;}
function manualBalance(reports,crew){const result=Object.fromEntries(manualMaterials.map(k=>[k,0]));for(const r of reports){if(r.crew!==crew)continue;for(const k of manualMaterials)result[k]=mRound(result[k]+(r.received?.[k]||0)-(r.consumed?.[k]||0)-(r.returned?.[k]||0));}return result;}
function manualRebuild(reports){
 const ledgers=new Map();
 return reports.map(r=>{const a=ledgers.get(r.crew)||Object.fromEntries(manualMaterials.map(k=>[k,0])),balance={};for(const k of manualMaterials){balance[k]=mRound(a[k]+(r.received?.[k]||0)-(r.consumed?.[k]||0)-(r.returned?.[k]||0));if(balance[k]<0)throw Error("موجودی منفی در گزارش "+r.date+" — "+r.crew+" — "+k);}ledgers.set(r.crew,balance);return {...r,opening:{...a},balance};});
}
function manualTable(headers,data){
 const table=mEl("table","manual-report-table"),head=mEl("thead"),tr=mEl("tr");headers.forEach(h=>tr.append(mEl("th",null,h)));head.append(tr);table.append(head);const body=mEl("tbody");for(const values of data){const row=mEl("tr");values.forEach((v,i)=>{const cell=mEl("td",null,typeof v==="number"?fa(v):String(v??"—"));cell.dataset.label=headers[i];row.append(cell);});body.append(row);}table.append(body);return table;
}
function hatchMeasure(length,widths,strips){
 if(![length,...widths,...strips].every(Number.isFinite)||length<=0||!widths.length||widths.some(w=>w<=0)||strips.some(w=>w<=0)||strips.length*.5>length)throw Error("ابعاد هاشور معتبر نیست؛ مجموع نوارهای نیم‌متری نباید از طول کلی بیشتر باشد.");
 const width=widths.reduce((a,b)=>a+b,0)/widths.length,dualLength=strips.reduce((a,b)=>a+b,0),dualArea=dualLength*.5,coldArea=length*width-dualArea;
 if(coldArea<0)throw Error("مساحت دوجزیی بیشتر از مساحت کل است.");
 return {width:mRound(width),coldLength:mRound(length-strips.length*.5),dualLength:mRound(dualLength),coldArea:mRound(coldArea),dualArea:mRound(dualArea)};
}
function initManual(){
 const root=document.getElementById("manual-panels");if(root.childElementCount)return;
 const user=currentUser();if(!user)return;
 const canWrite=["admin","operator","manager"].includes(user.role);
 const banner=mEl("div","workspace-banner manual-banner");const title=mEl("div");title.append(mEl("span","eyebrow","اکیپ دستی"),mEl("h2",null,"عملیات خط‌کشی دستی"),mEl("p",null,"مدیریت اقلام و محاسبه سطح عملیات"));const icon=mEl("div","crosswalk-symbol");icon.setAttribute("aria-hidden","true");banner.append(title,icon);root.append(banner);const panel=mEl("section","panel manual-entry-panel");panel.append(mEl("h2",null,"ثبت گزارش اکیپ دستی"),mEl("p","hint","نسخه آزمایشی: انبار هر اکیپ مستقل است؛ داده‌های دستی فقط در این دستگاه و حساب ذخیره می‌شوند."));
 const f=mEl("form");const header=mEl("div","manual-grid");const crew=mSelect([...new Set([...manualCrews,...(payRead().extraCrews||[])])],"انتخاب اکیپ"),region=mSelect(Array.from(document.getElementById("region").options).map(o=>o.value).filter(Boolean),"انتخاب منطقه"),supervisor=mSelect(Array.from(document.getElementById("supervisor").options).map(o=>o.value).filter(Boolean),"انتخاب ناظر");
 const supervisors=peopleDirectory.filter(person=>person.role==="supervisor");
 if(supervisors.length||user.role==="manager"){
  supervisor.replaceChildren(new Option("انتخاب ناظر",""),...supervisors.map(person=>new Option(person.name,String(person.id))));
 }
 const officeSupervisor=()=>supervisors.find(person=>String(person.id)===supervisor.value);
 const lockCrew=()=>{
  if(user.role!=="manager")return;
  crew.replaceChildren(new Option(user.display_name,user.display_name));
  crew.disabled=true;
 };
 lockCrew();
 const date=mEl("input");date.value=jalaliToday();date.required=true;date.placeholder="۱۴۰۵/۰۹/۱۴";
 const workers=mSelect(["1","2","3","4","5"],"تعداد کارگر"),car=mEl("input");car.type="checkbox";car.className="lacquer-check";panel.append(mButton("دریافتی و مانده انبار اکیپ",()=>showWorkspaceTab("warehouse",{crew_type:"manual",destination:crew.value,region:region.value})));
 header.append(mLabel("تاریخ شمسی",attachManualCalendar(date)),mLabel("نام اکیپ",crew),mLabel("تعداد کارگر",workers),mLabel("سواری",car),mLabel("منطقه",region),mLabel("نام ناظر",supervisor));f.append(header);
 const centralStock=mEl("div");f.append(centralStock);
 const status=mEl("p","manual-alert");status.setAttribute("role","status");
 const ops=mEl("div","manual-block"),operationRows=mEl("div");
 root.refreshLayouts=()=>{
  for(const select of operationRows.querySelectorAll(".manual-pattern")){
   const chosen=select.value;
   select.replaceChildren(new Option("انتخاب الگو",""),...manualPatternOptions().map(name=>new Option(name,name)));
   select.value=chosen;
  }
 };
 let editingId=null,warehouseStock=null;
 const refreshWarehouseStock=mountWarehouseStock(centralStock,"manual",crew,data=>{warehouseStock=data;refresh();});
 function refresh(){
  const colors=availablePaint(warehouseStock);
  for(const select of operationRows.querySelectorAll(".manual-color")){
   const previous=select.value||select.dataset.savedColor;
   const required=select.dataset.hatchKind||select.dataset.family;
   const family={"سرد":"cold","دوجزیی":"dual"}[required];
   const options=colors.filter(item=>!family||warehouseGroup(item)===family).map(item=>item.name);

   select.replaceChildren(new Option("انتخاب رنگ مصرفی",""),...options.map(name=>new Option(name,name)));
   if(options.includes(previous))select.value=previous;
   else if(options.length===1)select.value=options[0];
   showMaterialBalance(select,warehouseStock);
   select.oninput=()=>showMaterialBalance(select,warehouseStock);
   select.dispatchEvent(new Event("warehouse-color-options"));
  }
 }
 const sum=mEl("strong","manual-grand-total","جمع: ۰ متر مربع");
 function total(){let n=0;for(const row of operationRows.querySelectorAll(".manual-detail"))n+=Number(row.dataset.area||0);sum.textContent="جمع کل سطح خط‌کشی: "+fa(mRound(n))+" متر مربع";}
 function detail(container,pattern,name,saved){
 const row=mEl("div","manual-line manual-detail"),grid=mEl("div","manual-grid");
 const custom=customManualLayouts().find(row=>row.pattern===pattern&&row.subpattern===(name===pattern?"":name));
 const isCount=saved?saved.unit==="عدد":custom?custom.unit==="عدد":manualCountComponents.includes(name),isBlock=name==="بلوک عابر پیاده",isChannel=name==="کانال",isAxial=name==="محوری";
 const triangle=name==="هاشور مثلث";const l=mInput(0),count=mInput(isCount?0:1,1,"1"),coef=mInput(triangle?.5:1),paint=mSelect([],"انتخاب رنگ مصرفی"),lacquer=mEl("input"),glass=mEl("input");
 let w=mInput(0);if(triangle){coef.readOnly=true;}if(isBlock){w=mInput(.5);w.readOnly=true;}else if(isChannel||isAxial){w=mSelect(Array.from({length:isChannel?21:41},(_,i)=>String((i+(isChannel?30:10))/100)),"عرض");for(const o of w.options)if(o.value)o.textContent=fa(Number(o.value)*100)+" سانتی‌متر";w.required=false;}
 paint.className="manual-color";paint.required=false;paint.dataset.family=isDualCoating(pattern+" "+name)?"دوجزیی":(pattern+" "+name).includes("سرد")?"سرد":"";lacquer.type="checkbox";lacquer.className="lacquer-check";glass.type="checkbox";glass.className="lacquer-check";
 const linear=mEl("output"),area=mEl("output"),unitArea=mInput(saved?.unit_area_m2??0);
 const unitAreaLabel=mLabel("مساحت هر عدد (مترمربع)",unitArea);row.dataset.name=name;row.append(mEl("strong","component-title",name));
 if(isCount){grid.append(mLabel("تعداد (عدد)",count),unitAreaLabel,mLabel("جمع متر مربع",area));}else{grid.append(mLabel(triangle?"طول قاعده (متر)":"طول هر خط (متر)",l),mLabel(triangle?"تعداد مثلث":"تعداد خط",count),mLabel(triangle?"ارتفاع (متر)":"عرض (متر)",w));if(!isBlock)grid.append(mLabel("ضریب",coef));grid.append(mLabel("جمع متر طول",linear),mLabel("جمع متر مربع",area));}
 const lacquerLabel=mLabel("اجرای لاک",lacquer);
 const countedDual=()=>isCount&&isDualManual({pattern},{color:paint.value,component:name});
 const updateCoating=()=>{
  lacquerLabel.hidden=!isDualManual({pattern},{color:paint.value,component:name})&&!lacquer.checked;
  unitArea.required=isCount&&(countedDual()||!manualWord(name));
  calc();
 };
 paint.onchange=updateCoating;paint.addEventListener("warehouse-color-options",updateCoating);
 grid.append(mLabel("نوع رنگ مصرفی",paint),lacquerLabel,mLabel("گلاسبید",glass));row.append(grid);container.append(row);
 const calc=()=>{const q=isCount?0:mRound(mNum(l)*mNum(count)),a=isCount?mRound(mNum(count)*mNum(unitArea)):mRound(q*mNum(w)*(isBlock?1:mNum(coef)));linear.value=q?fa(q):"—";area.value=a?fa(a):"—";row.dataset.area=String(a);total();};[l,count,w,coef,unitArea].forEach(el=>{el.oninput=calc;el.onchange=calc;});
 row.collect=()=>({component:name,unit:isCount?"عدد":triangle?"متر مربع":custom?.unit||saved?.unit||"متر طول",length_m:isCount?0:mNum(l),count:mNum(count),width_m:isCount?0:mNum(w),factor:isCount||isBlock?1:mNum(coef),total_m:isCount?0:mRound(mNum(l)*mNum(count)),...(isCount&&mNum(unitArea)>0?{unit_area_m2:mNum(unitArea)}:{}),area_m2:Number(row.dataset.area||0),paint_family:warehouseGroup(warehouseStock?.materials?.find(item=>item.name===paint.value)),lacquer:lacquer.checked,glass_beads:glass.checked,color:paint.value});
 refresh();if(saved){l.value=saved.length_m||"";count.value=saved.count||"";if(!isBlock){w.value=saved.width_m||"";if(w.tagName==="SELECT"&&!w.value&&saved.width_m){w.add(new Option(fa(saved.width_m*100)+" سانتی‌متر (قبلی)",String(saved.width_m)));w.value=String(saved.width_m);}}coef.value=triangle?.5:saved.factor||1;paint.dataset.savedColor=saved.color;refresh();paint.value=saved.color;lacquer.checked=!!saved.lacquer;glass.checked=!!saved.glass_beads;}updateCoating();
 }
 function hatch(container,saved){
 const box=mEl("div","manual-line manual-detail"),grid=mEl("div","manual-grid"),length=mInput(0),widths=mEl("div"),strips=mEl("div"),colors=mEl("div"),out=mEl("output");box.append(mEl("strong","component-title","بستر سرد و نوار دوجزیی ۵۰ سانتی"),grid,widths,strips,colors,out);grid.append(mLabel("طول کلی بستر (متر)",length));container.append(box);
 const coldGlass=mEl("input"),dualGlass=mEl("input"),dualLacquer=mEl("input");
 for(const input of [coldGlass,dualGlass,dualLacquer]){input.type="checkbox";input.className="lacquer-check";}
 coldGlass.checked=!!saved?.cold_glass;
 dualGlass.checked=!!saved?.dual_glass;
 dualLacquer.checked=!!saved?.dual_lacquer;
 grid.append(mLabel("گلاسبید بخش سرد",coldGlass),mLabel("گلاسبید بخش دوجزیی",dualGlass),mLabel("لاک بخش دوجزیی",dualLacquer));
 function addWidth(v=0){const r=mEl("div","manual-grid"),w=mInput(v);r.append(mLabel("عرض نمونه بستر سرد (متر)",w),mButton("حذف عرض",()=>{r.remove();calc();}));widths.append(r);w.oninput=calc;}
 function addStrip(v=0){const r=mEl("div","manual-grid"),w=mInput(v);r.append(mLabel("طول نوار دوجزیی (متر)",w),mEl("span",null,"عرض ثابت: ۵۰ سانتی‌متر"),mButton("حذف نوار",()=>{r.remove();calc();}));strips.append(r);w.oninput=calc;calc();}
 function addColor(kind,value="",used=0){const r=mEl("div","manual-grid"),p=mSelect([],"انتخاب رنگ "+kind);p.className="manual-color";p.dataset.hatchKind=kind;p.required=false;r.append(mLabel("رنگ "+kind,p),mButton("حذف رنگ",()=>r.remove()));colors.append(r);if(value)p.dataset.savedColor=value;refresh();if(value)p.value=value;}
 box.append(mButton("＋ افزودن عرض نمونه",()=>addWidth()),mButton("＋ افزودن نوار دوجزیی",()=>addStrip()),mButton("＋ رنگ سرد",()=>addColor("سرد")),mButton("＋ رنگ دوجزیی",()=>addColor("دوجزیی")));
 function measure(){return hatchMeasure(mNum(length),Array.from(widths.querySelectorAll("input")).map(mNum),Array.from(strips.querySelectorAll("input")).map(mNum));}
 function calc(){try{const h=measure();box.dataset.area=String(mRound(h.coldArea+h.dualArea));out.value="میانگین عرض: "+fa(h.width)+" متر | مساحت خالص سرد: "+fa(h.coldArea)+" مترمربع | دوجزیی: "+fa(h.dualLength)+" متر طول / "+fa(h.dualArea)+" مترمربع";}catch(e){box.dataset.area="0";out.value=e.message;}total();}
 box.collect=()=>{const h=measure(),paints=Array.from(colors.children).map(r=>({kind:r.querySelector("select").dataset.hatchKind,color:r.querySelector("select").value})).filter(p=>p.color);return {hatch:{length:mNum(length),widths:Array.from(widths.querySelectorAll("input")).map(mNum),strips:Array.from(strips.querySelectorAll("input")).map(mNum),paints,cold_glass:coldGlass.checked,dual_glass:dualGlass.checked,dual_lacquer:dualLacquer.checked},details:[{component:"هاشور سرد",unit:"متر مربع",length_m:h.coldLength,count:1,width_m:h.width,factor:1,total_m:h.coldLength,area_m2:h.coldArea,color:paints.filter(p=>p.kind==="سرد").map(p=>p.color).join("، "),lacquer:false,glass_beads:coldGlass.checked},{component:"هاشور دوجزیی",unit:"متر طول",length_m:h.dualLength,count:1,width_m:.5,factor:1,total_m:h.dualLength,area_m2:h.dualArea,color:paints.filter(p=>p.kind==="دوجزیی").map(p=>p.color).join("، "),lacquer:dualLacquer.checked,glass_beads:dualGlass.checked}].filter(d=>d.area_m2>0)};};
 length.oninput=calc;if(saved){length.value=saved.length;saved.widths.forEach(addWidth);(saved.strips||[]).forEach(addStrip);if(!saved.strips){addStrip();out.value="گزارش قدیمی: طول نوارها را دوباره وارد کنید.";}saved.paints.forEach(p=>addColor(p.kind,p.color,p.quantity));}else{addWidth();addColor("سرد");addColor("دوجزیی");}calc();
 }
 function operation(saved){const block=mEl("div","manual-block manual-operation"),g=mEl("div","manual-grid"),address=mEl("input"),pattern=mSelect(manualPatternOptions(),"انتخاب الگو"),parts=mEl("div");address.required=true;g.append(mLabel("آدرس",address),mLabel("الگوی خط‌کشی",pattern));block.append(g,parts,mButton("حذف عملیات",()=>{block.remove();total();}));operationRows.append(block);
 function build(old){parts.replaceChildren();if(pattern.value==="هاشور سرد و دوجزیی"){hatch(parts,old?.hatch);return;}for(const name of new Set([...manualSubpatterns(pattern.value),...(old?.details||[]).map(d=>d.component)]))detail(parts,pattern.value,name,old?.details.find(d=>d.component===name));total();}
 pattern.className="manual-pattern";pattern.onchange=()=>build();block.collect=()=>{const base={address:address.value.trim(),pattern:pattern.value};if(pattern.value==="هاشور سرد و دوجزیی")return {...base,...parts.firstElementChild.collect()};return {...base,details:Array.from(parts.children).map(e=>e.collect()).filter(d=>parts.children.length===1||d.color||(d.unit==="عدد"?d.count>0:d.length_m>0||d.width_m>0))};};if(saved){address.value=saved.address;pattern.value=saved.pattern;build(saved);}
 }
 ops.append(mEl("h3",null,"ردیف‌های عملیاتی"),operationRows,mButton("＋ افزودن عملیات",operation),sum);f.append(ops,status);const save=mEl("button","button primary save-report","✓ ثبت گزارش دستی");save.type="submit";const cancel=mButton("انصراف از ویرایش",()=>resetEdit());cancel.hidden=true;f.append(save,cancel);panel.append(f);root.append(panel);
 const reportsPanel=mEl("section","panel manual-reports-panel"),cards=mEl("div");
 const filter=mSelect(["همه اکیپ‌ها",...new Set([...manualCrews,...(payRead().extraCrews||[])])]);filter.value="همه اکیپ‌ها";filter.onchange=()=>render();const search=mEl("input");search.type="search";search.placeholder="نام اکیپ، تاریخ یا شماره گزارش";search.oninput=()=>render();
 const project=projectFilter(()=>render());const sort=reportSortSelect();sort.onchange=()=>render();const filtered=()=>[...new Map([...manualRead(),...centralWorkReports.filter(work=>work.crew_type==="manual").map(work=>work.report)].map(report=>[report.work_flow||report.id,report])).values()].filter(r=>matchesProject(r,project.value)&&(filter.value==="همه اکیپ‌ها"||r.crew===filter.value)&&reportSearch([r.crew,r.date,r.report_no,r.region],search.value));
 reportsPanel.append(mEl("h2",null,"گزارش‌های اکیپ دستی"),mLabel("فیلتر گزارش‌ها",filter),mLabel("کد پروژه",project),mLabel("جستجو",search),mLabel("مرتب‌سازی",sort),mButton("خروجی اکسل",()=>exportManual(filtered())),cards);root.append(reportsPanel);
 async function exportManual(data){try{if(!data.length)throw Error("گزارشی برای خروجی وجود ندارد.");const rows=[["شماره گزارش","تاریخ","اکیپ","منطقه","کد پروژه","ناظر","تعداد کارگر","سواری","بخش","قلم / آدرس","الگو / زیرردیف","قبلی","دریافتی","مصرف","برگشتی","مانده","متراژ","تعداد","عرض متر","ضریب","طول مفید (متر)","متر مربع","رنگ","لاک","واحد","نوع رنگ هاشور","گلاسبید"]];for(const r of data){const meta=[r.report_no,r.date,r.crew,r.region,projectCode(r),r.supervisor,r.workers??"",r.car?"بله":"خیر"];for(const k of manualMaterials)if(r.opening?.[k]||r.received?.[k]||r.consumed?.[k]||r.returned?.[k]||r.balance?.[k])rows.push([...meta,"انبار",k,"",r.opening?.[k]||0,r.received?.[k]||0,r.consumed?.[k]||0,r.returned?.[k]||0,r.balance?.[k]||0]);for(const [i,o] of r.operations.entries())for(const d of o.details)rows.push([...meta,"عملیات "+(i+1),o.address,o.pattern+" / "+d.component,"","","","","",d.length_m,d.count,d.width_m,d.factor,d.total_m,d.area_m2,d.color,d.lacquer?"بله":"خیر",d.unit||"متر طول",o.hatch?.paints.map(p=>p.color).join(" | ")||"",yesNo(d.glass_beads)]);}const [header,...details]=rows;await saveXlsxFile([{name:"عملیات",rows:[header,...details.filter(r=>r[8]!=="انبار")],totals:[20,21]},{name:"انبار",rows:[header.slice(0,16),...details.filter(r=>r[8]==="انبار")]},paintRatesSheet(data,"manual")],"manual-roadmarking.xlsx",reportsPanel);}catch(e){alert(e.message);}}
 function resetEdit(){editingId=null;f.reset();lockCrew();date.value=jalaliToday();operationRows.replaceChildren();operation();save.textContent="✓ ثبت گزارش دستی";cancel.hidden=true;refresh();refreshWarehouseStock();render();}
 function edit(r){editingId=r.id;crew.value=r.crew;region.value=r.region;supervisor.value=r.supervisor_id?String(r.supervisor_id):r.supervisor;date.value=r.date;workers.value=r.workers?String(r.workers):"";car.checked=!!r.car;operationRows.replaceChildren();for(const o of r.operations)operation(o);refresh();refreshWarehouseStock();save.textContent="✓ ذخیره تغییرات گزارش";cancel.hidden=false;showWorkspaceTab("entry");panel.scrollIntoView({behavior:"smooth"});}
 function render(){cards.replaceChildren();for(const r of sortEntries(filtered(),sort.value)){const card=mEl("article","report-card manual-report");card.append(mEl("h3",null,"گزارش "+fa(r.report_no)+" | "+r.date+" | "+r.crew+" | کد پروژه: "+projectCode(r)),manualTable(["منطقه","ناظر","تعداد کارگر","سواری"],[[r.region,r.supervisor,r.workers??"ثبت نشده",r.car?"بله":"خیر"]]),mEl("h4",null,"گردش انبار"));const stockData=manualMaterials.filter(k=>r.opening?.[k]||r.received?.[k]||r.consumed?.[k]||r.returned?.[k]||r.balance?.[k]).map(k=>[k,r.opening?.[k]||0,r.received?.[k]||0,r.consumed?.[k]||0,r.returned?.[k]||0,r.balance?.[k]||0]);card.append(manualTable(["قلم","قبلی","دریافتی","مصرفی","برگشتی","مانده"],stockData));for(const [i,o] of r.operations.entries()){card.append(manualTable(["ردیف","آدرس","الگو","زیرردیف","رنگ","واحد","متراژ","تعداد","عرض","ضریب","طول مفید (متر)","مترمربع","لاک","گلاسبید"],o.details.map(d=>[i+1,o.address,o.pattern,d.component,d.color,d.unit||"متر طول",d.unit==="عدد"?"—":d.length_m,d.count,d.unit==="عدد"?"—":d.width_m,d.unit==="عدد"?"—":d.factor,d.unit==="عدد"?"—":d.total_m,d.area_m2||"—",d.lacquer?"بله":"خیر",yesNo(d.glass_beads)])));if(o.hatch)card.append(mEl("p",null,"نوع رنگ: "+o.hatch.paints.map(p=>p.color).join(" | ")));}card.append(mEl("p",null,"جمع طول مفید خط‌کشی: "+fa(r.operations.flatMap(o=>o.details).reduce((sum,d)=>sum+Number(d.total_m||0),0))+" متر"));card.append(mEl("strong","manual-grand-total","جمع کل: "+fa(r.area)+" متر مربع"));card.append(mEl("h4",null,"میانگین مصرف رنگ"),reportPaintRatesTable("manual",r),reportSignatureTable(r));const line=reportSummary([r.date,r.crew,fa(r.report_no),r.region+" | "+projectCode(r)],[["نمایش",()=>previewManualReport(card)],["چاپ / PDF",()=>previewManualReport(card,true)],["اکسل",()=>exportManual([r])],...(canWrite&&!r.work_flow?[["ویرایش",()=>edit(r)]]:[])]);cards.append(line);}if(!cards.children.length)cards.append(mEl("p","muted","گزارشی ثبت نشده است."));}
 crew.onchange=()=>{refresh();refreshWarehouseStock();};
 f.onsubmit=async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;try{if(!canWrite||!currentUser())throw Error("اجازه ثبت ندارید");jalaliToISO(date.value);const reports=manualRead(),prior=reports.find(r=>r.id===editingId);const operations=Array.from(operationRows.children).map(o=>o.collect());validateOperationReport("manual",{crew:crew.value,region:region.value,supervisor:officeSupervisor()?.name||supervisor.value,date:date.value,workers:workers.value,operations});
 const area=mRound(operations.flatMap(o=>o.details).reduce((s,d)=>s+d.area_m2,0));const record={id:editingId??Date.now(),report_no:reports.find(x=>x.id===editingId)?.report_no??nextReportNumber(),date:date.value,project_code:(reports.find(x=>x.id===editingId&&x.region===region.value)?.project_code||projectCode({region:region.value}).replace(/^—$/,"")),crew:crew.value,region:region.value,supervisor:officeSupervisor()?.name||supervisor.value,supervisor_id:officeSupervisor()?.id,workers:Number(workers.value),car:car.checked,received:prior?.received||{},consumed:prior?.consumed||{},returned:prior?.returned||{},operations,area};if(!prior)await saveOperationWork("manual",record);const index=reports.findIndex(x=>x.id===editingId);if(index>=0)reports[index]=record;else reports.push(record);const rebuilt=manualRebuild(reports);localStorage.setItem(manualKey(),JSON.stringify(rebuilt));if(prior)queueTechnical("manual",rebuilt.find(x=>x.id===record.id));const edited=editingId!==null;resetEdit();showWorkspaceTab(edited?"reports":"warehouse",{crew_type:"manual",destination:record.crew});showSaveFeedback(edited?"تغییرات گزارش دستی ذخیره شد.":"گزارش دستی ثبت شد."); }catch(err){status.textContent=err.message;showSaveFeedback(err.message,true);}finally{save.disabled=false;}};
 if(!canWrite){f.querySelectorAll("input,select,button").forEach(e=>e.disabled=true);f.hidden=true;}else{operation();}root.refreshReports=render;refresh();render();
}
