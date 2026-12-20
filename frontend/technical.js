const axialMarkingTypes=["ممتد","منقطع","کرکره‌ای"];
const payTypes=["رنگ سرد محوری","رنگ گرم محوری","اکستروژن عرضی","اکستروژن طولی","اسکرید گرم","اسکرید دوجزیی","اسپری گرم","اسپری دوجزیی","دوجزیی ضد سرخوردگی"];
function isDualCoating(label){return /دو[\s‌]*جز[یيئ][یي]|ضد[\s‌]*سر[\s‌]*خوردگی/.test(label);}
const manualPaintLabels={dual:"دوجزئی",anti_slip:"دوجزئی ضد سرخوردگی",cold:"سرد",hot:"گرم",other:"سایر رنگ‌ها"};
const manualPayUnits=["مترمربع","متر طول","عدد"];
const manualPaintRateKey="roadmarking.technical.manual-paint-rates";
function manualPaintRates(){try{return JSON.parse(localStorage.getItem(manualPaintRateKey)||"[]");}catch{return [];}}
function manualWord(label){return String(label||"").includes("کلمه");}
function manualPaintType(operation,detail,stock=[]){
 const material=stock.find(item=>item.material===detail.color);
 const title=[detail.color,detail.component,operation.hatch?"":operation.pattern].join(" ");
 if(/ضد[\s‌]*سر[\s‌]*خوردگی/.test(title))return "anti_slip";
 const named=warehouseGroup({name:detail.color,category:material?.category||detail.paint_family});
 if(["dual","cold","hot"].includes(named))return named;
 if(isDualCoating(title))return "dual";
 if(title.includes("سرد"))return "cold";
 if(title.includes("گرم"))return "hot";
 return "other";
}
function isDualManual(operation,detail){
 return ["dual","anti_slip"].includes(manualPaintType(operation,detail));
}
async function loadManualPaintRates(){
 if(LOCAL_DEMO||!currentUser()||!accountCan(currentUser(),"view_wages")||!API_BASE||!navigator.onLine)return;
 try{localStorage.setItem(manualPaintRateKey,JSON.stringify(await warehouseRequest("manual-paint-rates")));}catch{ /* Use the last synchronized rates while offline. */ }
}
const dualWageKey="roadmarking.technical.dual-wage-rates";
function dualWageRates(){try{return JSON.parse(localStorage.getItem(dualWageKey)||"[]");}catch{return [];}}
async function loadDualWageRates(){
 if(LOCAL_DEMO||!["admin","technical","technical_lead"].includes(currentUser()?.role)||!accountCan(currentUser(),"view_wages")||!API_BASE||!navigator.onLine)return;
 try{localStorage.setItem(dualWageKey,JSON.stringify(await warehouseRequest("operation-wage-rates")));}catch{ /* Keep the last synchronized rates for offline calculations. */ }
}
function operationWageRule(workspace,operation,subpattern="",rates=dualWageRates()){
 return rates.find(row=>row.workspace===workspace&&row.operation===operation&&(row.subpattern||"")===subpattern);
}
function wageQuantity(unit,{area,length,count},label){
 const value=Number({"مترمربع":area,"متر طول":length,"عدد":count}[unit]);
 if(!Number.isFinite(value)||value<=0)throw Error("کارکرد به واحد "+unit+" را در گزارش تکمیل کنید: "+label);
 return value;
}
const payKey="roadmarking.technical.settings.v1";
function payRead(){try{const s=JSON.parse(localStorage.getItem(payKey)||"{}");if(s.currency!=="IRR"){for(const k of ["rates","manualBasis","maintenanceBasis","manualRates","maintenanceRates"])for(const n in (s[k]||{}))if(Number.isFinite(s[k][n]))s[k][n]*=10;for(const p of Object.values(s.supervisors||{}))for(const k of ["axialRate","manualRate"])if(Number.isFinite(p[k]))p[k]*=10;s.currency="IRR";localStorage.setItem(payKey,JSON.stringify(s));}return s;}catch{return {};}}
function axialPayLines(report,settings){
 const lines=[],rates=dualWageRates();
 for(const item of report.items||[]){
  const method=item.pay_method||settings.overrides?.[report.client_id||report.id];
  const dual=isDualCoating(method||"")||isDualCoating(item.material||"");
  const rule=operationWageRule("axial",method,item.marking_type,rates);
  const transverse=method==="اکستروژن عرضی";
  const unit=transverse?"مترمربع":rule?.unit||(dual?"مترمربع":"متر طول");
  const measured=axialMarkingMeasure(item);
  const quantity=rule||dual||transverse?wageQuantity(unit,{
   area:mRound(measured.useful*Number(item.width_cm)/100),length:measured.useful,count:item.line_count??1
  },method):measured.total;
  const rate=(transverse&&rule?.unit!=="مترمربع"?null:rule?.rate)??(dual?operationWageRule("axial",method,"",rates)?.rate:settings.rates?.[method]);
  if(!payTypes.includes(method)||!Number.isFinite(rate)||rate<0||!Number.isFinite(quantity)||quantity<0)
   throw Error("روش اجرا یا نرخ کارانه تعیین نشده: "+(method||"ردیف محوری"));
  lines.push({method:rule?method+" / "+item.marking_type:method,quantity,unit,rate,amount:quantity*rate});
 }
 if(!lines.length)throw Error("ردیف عملیات محوری ثبت نشده است.");
 return lines;
}
function payCalculate(report,settings,selected="همه",selectedRole=""){
 let lines;
 try{lines=axialPayLines(report,settings);}catch(error){return {error:error.message};}
 const base=lines.reduce((sum,line)=>sum+line.amount,0);
 const people=[];for(const [role,name] of [["اپراتور",report.operator],["کمک اپراتور",report.assistant_operator]]){if(!name||(selectedRole&&role!==selectedRole)||(selected!=="همه"&&selected!==name))continue;const p=settings.people?.[role+"|"+name];if(!p||![p.percent,p.skill,p.county].every(Number.isFinite))return {error:"تعرفه یا ضریب شخص تعیین نشده: "+name};const county=isCounty(report.region)?p.county:0;people.push({role,name,percent:p.percent,skill:p.skill,county,amount:bonusPay(base,p.percent,p.skill,county)});}
 return {base,lines,people,total:people.reduce((s,p)=>s+p.amount,0)};
}
function technicalReports(){const all=new Map();for(const r of remoteReportsCache)all.set(r.client_id||"s"+r.id,r);for(const r of readReports())all.set(r.client_id|| (r.server_id?"s"+r.server_id:"l"+r.id),r);return [...all.values()];}
function renderPayLegacy(){
 const root=document.getElementById("technical-panels"),u=currentUser();if(!u||!["admin","technical","technical_lead"].includes(u.role))return;root.replaceChildren();const settings=payRead();settings.rates??={};settings.people??={};settings.overrides??={};const admin=u.role==="admin";const panel=mEl("section","panel");panel.append(mEl("h2",null,technicalTab==="settings"?"کارانه | تعرفه روش اجرا و سهم افراد":"کارانه اپراتور و کمک‌اپراتور"),mEl("p","hint","کارکرد هر زیرالگو با واحد تعرفه همان زیرالگو محاسبه می‌شود. مبالغ به ریال هستند."));root.append(panel);
 const reports=reviewEntries().filter(x=>x.kind==="axial"&&x.status==="approved").map(x=>x.report);const names=new Map();for(const [role,id] of [["اپراتور","operator"],["کمک اپراتور","assistant"]])for(const o of document.getElementById(id).options)if(o.value)names.set(role+"|"+o.value,[role,o.value]);for(const r of reports)for(const [role,name] of [["اپراتور",r.operator],["کمک اپراتور",r.assistant_operator]])if(name)names.set(role+"|"+name,[role,name]);
 if(admin&&technicalTab==="settings"){const cfg=mEl("details","manual-block");cfg.append(mEl("summary",null,"تعرفه‌ها و ضرایب افراد (فقط مدیر)"));const form=mEl("form"),grid=mEl("div","manual-grid"),rateFields=new Map(),peopleFields=new Map();for(const method of payTypes.filter(method=>!isDualCoating(method))){const x=mInput(settings.rates[method]??0);x.value=settings.rates[method]??"";rateFields.set(method,x);grid.append(mLabel(method+" — ریال/متر",x));}const fixed=mInput(0);fixed.value=settings.supervisorManualRate??"";grid.append(mLabel("مبلغ ثابت ناظر دستی (ریال/اکیپ در هر گزارش)",fixed));const manualRateFields=new Map();for(const [key,label] of manualWageFields){const x=mInput(0);x.value=settings.manualBasis?.[key]??"";manualRateFields.set(key,x);grid.append(mLabel(label,x));}form.append(grid,mEl("h3",null,"درصد کارانه و ضرایب اختصاصی افراد"));for(const [key,[role,name]] of names){const p=settings.people[key]||{},row=mEl("div","manual-grid manual-line"),pct=mInput(p.percent??0),skill=mInput(p.skill??0),county=mInput(p.county??0);pct.value=p.percent??"";pct.max="100";row.append(mEl("strong",null,role+" — "+name),mLabel("درصد سهم از کارانه اکیپ",pct),mLabel("افزایش مهارت (%)",skill),mLabel("افزایش شهرستان (%)",county));peopleFields.set(key,[pct,skill,county]);form.append(row);}
 const save=mEl("button","button primary","ذخیره تعرفه‌ها");save.type="submit";form.append(save);form.onsubmit=e=>{e.preventDefault();const rates={},people={};for(const [k,x] of rateFields)if(x.value!=="")rates[k]=Number(x.value);for(const [k,fields] of peopleFields)if(fields.some(x=>x.value!=="")&&!fields.every(x=>x.value!=="")){showSaveFeedback("درصد سهم و هر دو ضریب "+k.split("|")[1]+" را وارد کنید.",true);return;}else if(fields.every(x=>x.value!=="")){const [percent,skill,county]=fields.map(x=>Number(x.value));if(percent<0||percent>100||skill<0||county<0){alert("ضرایب یا درصد نامعتبر");return;}people[k]={percent,skill,county};}const manualBasis={...settings.manualBasis};for(const [k,x] of manualRateFields){if(x.value==="")delete manualBasis[k];else manualBasis[k]=Number(x.value);}saveSettings({...settings,rates,people,manualBasis,supervisorManualRate:fixed.value===""?undefined:Number(fixed.value)},"تعرفه‌ها ذخیره شد.");};cfg.append(form);panel.append(cfg);}
 if(technicalTab==="settings")return;
 const person=mSelect(["همه",...new Set(reports.flatMap(r=>[r.operator,r.assistant_operator]).filter(Boolean))]);person.value="همه";const project=projectFilter(()=>draw());const sort=wageSort();const filter=mEl("input");filter.type="search";filter.placeholder="نام، منطقه، تاریخ یا شماره گزارش";const start=mEl("input"),end=mEl("input");start.placeholder="از تاریخ شمسی (اختیاری)";end.placeholder="تا تاریخ شمسی (اختیاری)";const grid=mEl("div","manual-grid");grid.append(mLabel("نام اپراتور یا کمک‌اپراتور",person),mLabel("کد پروژه",project),mLabel("گروه‌بندی و ترتیب",sort),mLabel("جستجو",filter),mLabel("از تاریخ",start),mLabel("تا تاریخ",end));panel.append(grid);const results=mEl("div");panel.append(results);let exportRows=[];
 function draw(){results.replaceChildren();exportRows=[["شماره گزارش","تاریخ","منطقه","کد پروژه","نقش","نام","کارکرد و واحد","مبلغ پایه اکیپ","درصد","ضریب مهارت","ضریب شهرستان","کارانه ریال"]];const totals=new Map();let total=0,baseTotal=0;let from="",to="";try{if(start.value)from=jalaliToISO(start.value);if(end.value)to=jalaliToISO(end.value);}catch(e){results.textContent=e.message;return;}
 for(const r of sortEntries(reports.filter(r=>matchesProject(r,project.value)&&(person.value==="همه"||[r.operator,r.assistant_operator].includes(person.value))&&reportSearch([r.operator,r.assistant_operator,r.supervisor_name,r.region,r.report_no,isoToJalali(r.report_date)],filter.value)&&(!from||r.report_date>=from)&&(!to||r.report_date<=to)),sort.value)){const card=mEl("div","wage-detail");card.append(mEl("h3",null,isoToJalali(r.report_date)+" | "+r.region+" | "+r.operator+" | "+(r.report_no||r.id)),mEl("p",null,"کد پروژه: "+projectCode(r)));if(admin&&(r.items||[]).some(i=>!i.pay_method)){const select=mSelect(payTypes,"روش اجرای گزارش قدیمی");select.value=settings.overrides[r.client_id||r.id]||"";select.onchange=()=>{settings.overrides[r.client_id||r.id]=select.value;localStorage.setItem(payKey,JSON.stringify(settings));draw();};card.append(mLabel("روش اجرا برای ردیف‌های قدیمی فاقد روش",select));}
 const calc=payCalculate(r,settings,person.value);if(calc.error){card.append(mEl("p","manual-alert",calc.error));results.append(wageSummaryRow([["تاریخ",isoToJalali(r.report_date)],["نام",r.operator],["شماره",fa(r.report_no||r.id)],["منطقه",r.region],["کد پروژه",projectCode(r)],["دستمزد","نیازمند بررسی"]],card,[],wageGroupKey(r,sort.value,person.value==="همه"?r.operator:person.value)));continue;}const work=["متر طول","مترمربع"].map(unit=>[unit,calc.lines.filter(line=>line.unit===unit).reduce((sum,line)=>sum+line.quantity,0)]).filter(([,qty])=>qty).map(([unit,qty])=>fa(qty)+" "+unit).join("، ");baseTotal+=calc.base;total+=calc.people.filter(p=>technicalTab==="supervisors"?p.role==="ناظر":p.role!=="ناظر").reduce((s,p)=>s+p.amount,0);card.append(manualTable(["روش","کارکرد","واحد","نرخ","مبلغ"],calc.lines.map(x=>[x.method,x.quantity,x.unit,x.rate,x.amount])),manualTable(["نقش","نام","درصد","مهارت","شهرستان","کارانه ریال"],calc.people.filter(p=>technicalTab==="supervisors"?p.role==="ناظر":p.role!=="ناظر").map(p=>[p.role,p.name,p.percent,p.skill,p.county,p.amount])));for(const p of calc.people.filter(p=>technicalTab==="supervisors"?p.role==="ناظر":p.role!=="ناظر")){const k=p.role+" | "+p.name;totals.set(k,(totals.get(k)||0)+p.amount);exportRows.push([r.report_no||r.id,isoToJalali(r.report_date),r.region,projectCode(r),p.role,p.name,work,calc.base,p.percent,p.skill,p.county,p.amount]);}results.append(wageSummaryRow([["تاریخ",isoToJalali(r.report_date)],["نام",r.operator],["شماره",fa(r.report_no||r.id)],["منطقه",r.region],["کد پروژه",projectCode(r)],["دستمزد",fa(calc.people.reduce((a,p)=>a+p.amount,0))+" ریال"]],card,[],wageGroupKey(r,sort.value,person.value==="همه"?r.operator:person.value)));}
 const summary=mEl("div","manual-block");summary.append(mEl("h3",null,"جمع دوره"),mEl("p",null,"مبلغ پایه اکیپ‌ها: "+fa(baseTotal)+" ریال | جمع سهم افراد: "+fa(total)+" ریال"),manualTable(["نفر","جمع کارانه ریال"],[...totals]));results.prepend(summary);groupWages(results,sort);
 }
 [filter,start,end,person,sort].forEach(x=>x.onchange=draw);filter.oninput=draw;panel.append(mButton("چاپ جمع کارانه / PDF",()=>printWageRows(exportRows,"صورت کارانه",person.value)),mButton("خروجی اکسل کارانه",()=>saveXlsxFile(wageWorkbook(exportRows),"technical-pay.xlsx",panel).catch(e=>alert(e.message))));draw();
}

let technicalTab="pending";
const reviewKey="roadmarking.technical.review.v15";
function reviewRead(){try{return JSON.parse(localStorage.getItem(reviewKey)||"{}");}catch{return {};}}
function reviewId(kind,r){return kind+":"+(kind==="axial"?(r.client_id||r.server_id||r.id):r.id);}
function queueTechnical(kind,report){const all=reviewRead(),key=reviewId(kind,report);all[key]={kind,report:JSON.parse(JSON.stringify(report)),status:"pending",updated:new Date().toISOString()};localStorage.setItem(reviewKey,JSON.stringify(all));}
function reviewEntries(){
 const all=reviewRead();for(const r of technicalReports()){const k=reviewId("axial",r);if(!r.work_flow&&!all[k])all[k]={kind:"axial",report:r,status:"pending"};}
 try{for(const r of manualRead()){const k=reviewId("manual",r);if(!r.work_flow&&!all[k])all[k]={kind:"manual",report:r,status:"pending"};}}catch{}
 localStorage.setItem(reviewKey,JSON.stringify(all));
 const finalized=centralWorkReports.filter(work=>["technical_pending","return_pending","approved"].includes(work.status)).map(work=>({key:work.request_id,kind:work.crew_type,report:work.report,status:work.status==="approved"?"approved":"pending",workflow:true,work,edited:!!work.report.technical_edited_at}));
 return [...Object.entries(all).map(([key,v])=>({key,...v})),...finalized];
}
function reportSignatureTable(report){
 const names=report.signatories||{};
 const directory=role=>peopleDirectory.find(person=>person.role===role)?.name;
 return namedReportTable("امضاها",["ناظر","کارشناس دفتر فنی","سرپرست دفتر فنی","مدیر اجرا"],[
  [names.supervisor||report.supervisor||report.supervisor_name||"—",names.technical||directory("technical")||"—",
   names.technical_lead||directory("technical_lead")||"—",names.admin||directory("admin")||"—"],
  ["امضا: ................","امضا: ................","امضا: ................","امضا: ................"]
 ]);
}
function operationReportData(kind,report){
 if(kind==="manual")return {
  headers:["ردیف","آدرس","الگو","زیرالگو","رنگ","واحد","تعداد","طول هر خط","عرض","ضریب","طول مفید (متر)","سطح (مترمربع)","لاک","گلاسبید","رنگ‌های هاشور","وضعیت آدرس"],
  rows:(report.operations||[]).flatMap((op,index)=>(op.details||[]).map((d,subindex)=>[
   op.details.length>1?(index+1)+"."+(subindex+1):index+1,op.address,op.pattern,d.component,d.color,d.unit,d.count,d.length_m,d.width_m,d.factor,d.total_m,d.area_m2,yesNo(d.lacquer),yesNo(d.glass_beads),(op.hatch?.paints||[]).map(p=>p.color).filter(Boolean).join("، ")||"—",(op.completion??report.completion)||"—"
  ])),
  totals:[10,11]
 };
 return {
  headers:["ردیف","آدرس","روش اجرا","نوع خط","عرض (سانتی‌متر)","فام","طول هر خط","تعداد","طول کل (متر)","قسمت پر","قسمت خالی","طول مفید (متر)","سطح مفید اکستروژن (مترمربع)","قلم مصرفی","پرایمر","لاک","گلاسبید","مختصات ابتدا","مختصات انتها","وضعیت آدرس"],
  rows:(report.items||[]).map((item,index)=>{
   const m=axialMarkingMeasure(item);
   return [index+1,item.address,item.pay_method,item.marking_type,item.width_cm,item.color,item.length_m,item.line_count,m.total,m.filled,m.empty,isTransverseExtrusion(item)?"—":m.useful,isTransverseExtrusion(item)?transverseUsefulArea(item):"—",item.material,yesNo(item.primer),yesNo(item.lacquer),yesNo(item.glass_beads),
    ...["start","end"].map(key=>item[key+"_lat"]!=null&&item[key+"_lon"]!=null?item[key+"_lat"]+", "+item[key+"_lon"]:"—"),(item.completion??report.completion)||"—"];
  }),
  totals:[8,11,12]
 };
}
function namedReportTable(name,headers,rows,totals=[]){
 const table=manualTable(headers,rows);
 table.dataset.sheetName=name;
 table.dataset.excelRows=JSON.stringify([headers,...rows]);
 if(totals.length)table.dataset.excelTotals=JSON.stringify(totals);
 return table;
}
function manualSpans(reports,column){
 const spans=[];
 const statusColumn=column-1+operationReportData("manual",{}).headers.indexOf("وضعیت آدرس");
 let start=0;
 for(const report of reports)for(const op of report.operations||[]){
  const count=op.details?.length||0;
  if(count>1)spans.push([start,column,count],[start,column+1,count],[start,statusColumn,count]);
  start+=count;
 }
 return spans;
}
function operationReportTable(kind,report){
 const data=operationReportData(kind,report);
 const table=namedReportTable("عملیات",data.headers,data.rows,data.totals);
 if(kind==="manual"){
  const spans=manualSpans([report],1);
  table.dataset.spans=JSON.stringify(spans);
  const rows=table.tBodies[0].rows;
  for(const [start,column,count] of spans.reverse()){
   rows[start].cells[column].rowSpan=count;
   for(let i=1;i<count;i++)rows[start+i].deleteCell(column);
  }
 }
 return table;
}
function operationExportSheet(kind,reports,name="عملیات"){
 const metadata=["شماره گزارش","تاریخ","اکیپ یا دستگاه","منطقه","کد پروژه","شماره قرارداد"];
 const {headers,totals}=operationReportData(kind,{});
 const rows=reports.flatMap(r=>operationReportData(kind,r).rows.map(row=>[
  r.report_no||r.id,r.date||isoToJalali(r.report_date),r.crew||r.device_name,r.region,projectCode(r),contractNumber(r),...row
 ]));
 return {name,spans:kind==="manual"?manualSpans(reports,metadata.length+1):[],rows:[[...metadata,...headers],...rows],totals:totals.map(index=>index+metadata.length)};
}
function reviewCard(entry){
 const r=entry.report,card=mEl("article","report-card technical-report-card");card.append(mEl("small",null,"کد پروژه: "+projectCode(r)+(entry.edited?" | ویرایش شده":"")));card.append(mEl("h3",null,"گزارش "+(r.report_no||r.id)),mEl("p",null,(r.date||isoToJalali(r.report_date))+" | "+(r.crew||r.operator)+" | "+r.region));
 const manual=entry.kind==="manual";
 const basic=manual?[
  ["اکیپ",r.crew],["ناظر",r.supervisor],["تعداد کارگر",r.workers],["سواری",yesNo(r.car)]
 ]:[
  ["دستگاه",r.device_name],["اپراتور",r.operator],["کمک‌اپراتور",r.assistant_operator],
  ["ناظر",r.supervisor_name],["خط‌نگهدار",r.line_maintenance_team],["تعداد نیرو",r.line_maintenance_count],
  ["سواری",yesNo(r.vehicle_passenger)],["نیسان",yesNo(r.vehicle_nissan)]
 ];
 card.append(namedReportTable("مشخصات گزارش",["مشخصات گزارش","مقدار"],[
  ["شماره گزارش",r.report_no||r.id],["تاریخ",r.date||isoToJalali(r.report_date)],["منطقه",r.region],["کد پروژه",projectCode(r)],["شماره قرارداد",contractNumber(r)||"—"],...basic,["وضعیت آدرس‌ها",completionSummary(r)||"—"],["توضیحات",r.crew_notes||"—"]
 ]));
 const stockHeaders=["قلم","موجودی قبلی","دریافتی","مصرف","برگشتی","مانده"];
 if(!entry.deferSignatures){
  const fields=["opening","received","consumed","returned","balance"];
  const names=manual?[...new Set(fields.flatMap(field=>Object.keys(r[field]||{})))]:["white","yellow","thinner"];
  const labels={white:"رنگ سفید",yellow:"رنگ زرد",thinner:"تینر"};
  const read=(name,field)=>manual?r[field]?.[name]:r[name+"_"+field];
  const rows=names.filter(name=>!manual||fields.some(field=>read(name,field)))
   .map(name=>[manual?name:labels[name],...fields.map(field=>read(name,field)??"—")]);
  card.append(namedReportTable("گردش ثبت‌شده",stockHeaders,rows));
 }
 card.append(mEl("h4",null,"جدول عملیات"),operationReportTable(entry.kind,r));
 const useful=entry.kind==="manual"?(r.operations||[]).flatMap(operation=>operation.details||[]).reduce((sum,item)=>sum+Number(item.total_m||0),0):effectiveTotal(r.items);
 card.append(mEl("strong",null,"جمع طول مفید خط‌کشی: "+fa(useful)+" متر"));
 if(entry.kind==="axial"&&(r.items||[]).some(isTransverseExtrusion)){
  const area=r.items.reduce((sum,item)=>sum+transverseUsefulArea(item),0);
  card.append(mEl("p",null,"جمع سطح مفید اکستروژن عرضی: "+fa(area)+" مترمربع"));
 }
 if(!entry.deferSignatures)card.append(mEl("h4",null,"میانگین مصرف رنگ"),reportPaintRatesTable(entry.kind,r,entry.work?.stock),reportSignatureTable(r));
 return card;
}
async function technicalReportContent(entry){
 const card=entry.work?workReportCard(entry.work):reviewCard(entry);
 if(entry.work)await appendTechnicalReceipts(card,entry.work);
 return card;
}
async function openTechnicalReport(entry){
 try{previewManualReport(await technicalReportContent(entry));}
 catch(error){showSaveFeedback(error.message,true);}
}
async function exportFullTechnicalReport(entry,target){
 try{
  const card=await technicalReportContent(entry);
  const tables=[...card.querySelectorAll("table")];
  const sheets=tables.map((table,index)=>({
   name:table.dataset.sheetName||"جزئیات "+(index+1),
   rows:reportTableRows(table),spans:JSON.parse(table.dataset.spans||"[]"),totals:JSON.parse(table.dataset.excelTotals||"[]")
  })).filter(sheet=>sheet.rows.length);
  await saveXlsxFile(sheets,"operation-"+(entry.report.report_no||entry.report.id)+".xlsx",target);
 }catch(error){showSaveFeedback(error.message,true);}
}
function reportDayGroup(date,count){
 const group=mEl("details","report-day");
 const summary=mEl("summary");
 summary.append(mEl("strong",null,date||"تاریخ ثبت نشده"),mEl("span",null,fa(count)+" گزارش"));
 group.append(summary);
 return group;
}
function renderTechnical(){
 const root=document.getElementById("technical-panels"),u=currentUser();if(!u||!["admin","technical","technical_lead"].includes(u.role))return;
 const tabs=[["pending","تایید نشده"],["approved","تایید شده"],["receipts","برگشتی‌های مستقل و بایگانی"],["workflow","گزارش عملیات و انبار"],["manualpay","دستمزد دستی"],["supervisors","کارانه ناظرین"],["operators","کارانه اپراتورها و کمک‌اپراتورها"],["maintenance","دستمزد خط‌نگهداری"],["accounting","خروجی دستمزد برای حسابداری"],["settings","مبانی محاسبه"],["projects","کد پروژه مناطق"]].filter(([key])=>key==="receipts"?accountCan(u,"review_returns"):
  ["manualpay","supervisors","operators","maintenance","accounting"].includes(key)?accountCan(u,"view_wages"):key!=="settings"||u.role==="admin");
 if(!tabs.some(([key])=>key===technicalTab))technicalTab="pending";
 if(["operators","settings"].includes(technicalTab))renderPayLegacy();else root.replaceChildren();
 const nav=mEl("nav","technical-tabs");for(const [key,label] of tabs){const b=mButton(label,()=>{technicalTab=key;renderTechnical();});b.classList.toggle("active",technicalTab===key);if(technicalTab===key)b.setAttribute("aria-current","page");nav.append(b);}root.prepend(nav);
 const entries=reviewEntries(),approved=entries.filter(x=>x.status==="approved");if(technicalTab==="operators")return;
 if(technicalTab==="settings"&&u.role!=="admin"){root.append(mEl("p","hint","تنظیم مبانی فقط در اختیار مدیر است."));return;}
 const panel=mEl("section","panel");root.append(panel);
 if(technicalTab==="workflow"){renderOperationReview(panel);return;}
 if(technicalTab==="receipts"){renderReceiptReview(panel);return;}
 if(technicalTab==="projects"){renderProjects(panel,u);return;}
 if(["pending","approved"].includes(technicalTab)){panel.append(mEl("h2",null,technicalTab==="pending"?"گزارش‌های تایید نشده":"گزارش‌های تایید شده"));const search=mEl("input");search.type="search";search.placeholder="جستجوی نام، تاریخ، شماره و منطقه";const project=projectFilter(()=>draw());const sort=reportSortSelect();panel.append(search,mLabel("کد پروژه",project),mLabel("گروه‌بندی و ترتیب",sort));const list=mEl("div");panel.append(list);
 const filtered=()=>sortEntries(entries.filter(x=>x.status===technicalTab&&matchesProject(x.report,project.value)&&reportSearch([x.report.crew,x.report.operator,x.report.region,x.report.date||isoToJalali(x.report.report_date),x.report.report_no],search.value)),sort.value);
 panel.insertBefore(mButton("خروجی اکسل دفتر فنی",()=>exportTechnicalReports(filtered(),panel)),list);
 function draw(){
 list.replaceChildren();
 const days=new Map();
 for(const entry of filtered()){
  const date=wageGroupKey(entry.report,sort.value,entry.report.operator);
  if(!days.has(date))days.set(date,[]);
  days.get(date).push(entry);
 }
 for(const [date,reports] of days){
 const day=reportDayGroup(date,reports.length);
 for(const e of reports){const r=e.report;const actions=[["نمایش / چاپ",()=>openTechnicalReport(e)],["اکسل همین گزارش",()=>exportFullTechnicalReport(e,panel)]];
 if(accountCan(u,"edit_reports"))actions.push(["ویرایش گزارش",()=>editReviewFull(e,list)]);
 if(e.workflow&&e.status==="pending")actions.push(["بررسی و تأیید نهایی",()=>{technicalTab="workflow";renderTechnical();}]);
 if(!e.workflow&&accountCan(u,"approve_reports")){
 actions.push([e.status==="approved"?"بازگشت به بررسی":"تأیید",()=>{
  try{
   if(e.status!=="approved")validateOperationReport(e.kind,structuredClone(e.report),{legacy:true});
   const all=reviewRead();all[e.key]={...e,status:e.status==="approved"?"pending":"approved",reviewedBy:u.display_name,reviewedAt:new Date().toISOString()};
   localStorage.setItem(reviewKey,JSON.stringify(all));renderTechnical();showSaveFeedback(e.status==="approved"?"گزارش به بررسی برگشت.":"گزارش تأیید شد.");
  }catch(error){showSaveFeedback(error.message,true);}
 }]);
 }
 day.append(reportSummary([r.date||isoToJalali(r.report_date),r.crew||r.operator,fa(r.report_no||r.id)+reportMark(r)+(e.edited?" • ویرایش شده":""),r.region+" | "+projectCode(r)],actions));}list.append(day);}if(!list.children.length)list.textContent="گزارشی موجود نیست.";}search.oninput=draw;sort.onchange=draw;draw();return;}
 if(technicalTab==="settings"){renderWageSettings(panel,entries);return;}
 if(technicalTab==="accounting"){renderAccountingWages(panel,approved,u);return;}
 renderWageReport(panel,approved,technicalTab);
}

function bonusPay(base,percent,skill,county){return base*percent/100*(1+(skill+county)/100);}
const manualWageFields=[["worker","روز مزد کارگر (ریال/نفر)"],["car","سواری (ریال/دستگاه)"],["leader","سراکیپ (ریال/گزارش)"]];
const maintenanceFields=[["leader","هزینه سراکیپ"],["worker","روز مزد هر کارگر"],["car","هزینه سواری"],["nissan","هزینه نیسان"],["equipment","پرت تجهیزات (ریال/گزارش)"]];
const manualSupplementFields=[
 ["lacquer_area",25,"لاک اجرای سطحی (%)"],
 ["lacquer_count",10,"لاک اجرای عددی (%)"],
 ["glass",10,"گلاسبید (%)"]
];
const manualSupplementDefaults=Object.fromEntries(manualSupplementFields.map(([key,value])=>[key,value]));
const manualSupplementKey="roadmarking.technical.manual-supplements";
function manualSupplements(){
 try{return {...manualSupplementDefaults,...JSON.parse(localStorage.getItem(manualSupplementKey)||"{}")};}
 catch{return {...manualSupplementDefaults};}
}
async function loadManualSupplements(){
 if(LOCAL_DEMO||!currentUser()||!accountCan(currentUser(),"view_wages")||!API_BASE||!navigator.onLine)return;
 try{localStorage.setItem(manualSupplementKey,JSON.stringify(await warehouseRequest("manual-wage-supplements")));}
 catch{ /* Use the last synchronized percentages while offline. */ }
}
function renderManualSupplements(panel){
 const form=mEl("form","manual-block"),grid=mEl("div","manual-grid"),settings=manualSupplements();
 const fields=manualSupplementFields.map(([key,,label])=>{
  const input=mInput(0);
  input.value=settings[key];input.max="100";input.required=true;
  grid.append(mLabel(label,input));
  return [key,input];
 });
 const save=mEl("button","button primary","ذخیره درصد لاک و گلاسبید");save.type="submit";
 form.onsubmit=async event=>{
  event.preventDefault();
  save.disabled=true;
  try{
   const values=Object.fromEntries(fields.map(([key,input])=>[key,Number(input.value)]));
   const stored=LOCAL_DEMO?values:await warehouseRequest("manual-wage-supplements",null,values);
   localStorage.setItem(manualSupplementKey,JSON.stringify(stored));
   showSaveFeedback("درصد لاک و گلاسبید ذخیره شد.");
  }catch(error){showSaveFeedback(error.message||"ذخیره درصدها انجام نشد.",true);}
  finally{save.disabled=false;}
 };
 form.append(mEl("h3",null,"دستمزد دستی | درصد خدمات تکمیلی"),grid,save);
 panel.append(form);
}
function wageSettings(){const s=payRead();s.supervisors??={};s.manualBasis??={};s.manualSupplements=manualSupplements();s.maintenanceBasis??={};s.manualModes??={};return s;}
function renderWageSettings(panel,entries){
 const s=wageSettings(),form=mEl("form"),fields=[],supFields=[];panel.append(mEl("h2",null,"مبانی مشترک دستمزد"),mEl("p","hint","درصد مهارت و شهرستان روی سهم پایه به صورت افزایش جمعی اعمال می‌شوند؛ ۱۰ و ۱۰ یعنی ۲۰٪ افزایش در شهرستان. تعرفه‌ها به ریال هستند."));
 function inputSet(title,group,defs){
  const section=mEl("section","manual-block"),grid=mEl("div","manual-grid");
  for(const [key,label] of defs){
   const input=mInput(0);
   input.value=s[group][key]??"";
   fields.push([group,key,input]);grid.append(mLabel(label,input));
  }
  section.append(mEl("h3",null,title),grid);
  form.append(section);
 }
 inputSet("تعرفه خط‌نگهداری","maintenanceBasis",maintenanceFields);
 const crewBox=mEl("section","manual-block"),list=mEl("div");
 function drawCrews(){
  list.replaceChildren();
  const accounts=peopleDirectory.filter(person=>["manager","supervisor"].includes(person.role));
  if(!accounts.length)list.append(mEl("p","hint","اکیپ یا ناظر فعالی ثبت نشده است."));
  for(const person of accounts){
   const row=mEl("div","catalog-action-row");
   const label=person.role==="manager"?"اکیپ":"ناظر";
   row.append(mEl("span",null,label+" · "+person.name),mButton("حذف "+label,async event=>{
    if(!confirm("حساب «"+person.name+"» از دسترسی خارج شود؟ سوابق گزارش‌ها حفظ می‌شوند."))return;
    const button=event.currentTarget;button.disabled=true;
    try{
     await archiveReportAccount(person.id);
     drawCrews();showSaveFeedback(label+" از فهرست حذف شد.");
    }catch(error){showSaveFeedback(error.message,true);button.disabled=false;}
   }));list.append(row);
  }
 }
 drawCrews();crewBox.append(mEl("h3",null,"اکیپ‌ها و ناظرهای ثبت‌شده"),list);panel.append(crewBox);
 form.append(mEl("h3",null,"کارانه ناظر محوری | سهم و ضرایب"));
 const names=new Set(registeredPeople("supervisor").map(person=>person.name));
 for(const entry of entries){
  const name=entry.report.supervisor||entry.report.supervisor_name;
  if(name)names.add(name);
 }
 for(const name of names){
  const p=s.supervisors[name]||{},row=mEl("div","manual-grid manual-line"),percent=mInput(0),skill=mInput(0),county=mInput(0);
  percent.value=p.percent??"";
  percent.max="100";
  skill.value=p.skill??"";
  county.value=p.county??"";
  row.append(mEl("strong",null,name),mLabel("درصد سهم از کارانه",percent),mLabel("ضریب مهارت (%)",skill),mLabel("ضریب شهرستان (%)",county));
  supFields.push([name,percent,skill,county]);
  form.append(row);
 }
 const save=mEl("button","button primary","ذخیره مبانی مشترک و ناظرین");
 save.type="submit";
 form.append(save);
 form.onsubmit=event=>{
  event.preventDefault();
  const latest=wageSettings();
  for(const [group,key,input] of fields){
   if(input.value==="")delete latest[group][key];
   else latest[group][key]=Number(input.value);
  }
  for(const [name,percent,skill,county] of supFields){
   const values={};
   for(const [key,input] of Object.entries({percent,skill,county})){
    if(input.value!=="")values[key]=Number(input.value);
   }
   latest.supervisors[name]=values;
  }
  saveSettings(latest,"مبانی محاسبه و ضرایب ناظرین ذخیره شد.");
 };
 panel.append(form);
 renderManualPaintRates(panel);
 renderManualSupplements(panel);
 renderManualLayouts(panel);
 renderAxialWageRates(panel);
}
function manualPaintTariff(paint,unit,settings,rates=manualPaintRates()){
 const saved=rates.find(row=>row.paint===paint&&row.unit===unit);
 if(saved)return saved.rate;
 const legacyFields={
  dual:{"مترمربع":"dual","عدد":"dualWord"},
  anti_slip:{"مترمربع":"antiSlip","عدد":"antiSlipWord"},
  cold:{"مترمربع":"cold","عدد":"coldWord"}
 };
 const legacy=settings.manualBasis?.[legacyFields[paint]?.[unit]];
 if(paint==="anti_slip")return legacy??manualPaintTariff("dual",unit,settings,rates);
 if(paint==="dual")return legacy??rates.find(row=>row.paint==="anti_slip"&&row.unit===unit)?.rate
  ??settings.manualBasis?.[legacyFields.anti_slip[unit]];
 return legacy;
}
function renderManualPaintRates(panel){
 const form=mEl("form","manual-block"),grid=mEl("div","manual-grid"),list=mEl("div");
 const types=manualPaintLabels;
 const paint=mEl("select"),unit=mSelect(manualPayUnits),rate=mInput(0,0,"0.01");
 for(const [key,name] of Object.entries(types))paint.add(new Option(name,key));
 const save=mEl("button","button primary","ذخیره تعرفه");save.type="submit";rate.required=true;
 function showRate(){
  rate.value=manualPaintTariff(paint.value,unit.value,wageSettings())??"";
 }
 async function update(row,remove=false){
  save.disabled=true;
  try{
   const saved=LOCAL_DEMO?row:await warehouseRequest("manual-paint-rates"+(remove?"/remove":""),null,row);
   const rates=manualPaintRates().filter(item=>item.paint!==saved.paint||item.unit!==saved.unit);
   localStorage.setItem(manualPaintRateKey,JSON.stringify([...rates,saved]));
   showRate();draw();showSaveFeedback(remove?"تعرفه حذف شد.":"تعرفه ذخیره شد.");
  }catch(error){showSaveFeedback(error.message||"عملیات انجام نشد.",true);}
  finally{save.disabled=false;}
 }
 function draw(){
  const s=wageSettings(),rates=manualPaintRates();
  const rows=Object.entries(types).flatMap(([key,label])=>manualPayUnits.flatMap(basis=>{
   const value=manualPaintTariff(key,basis,s,rates);
   return value==null?[]:[{key,label,basis,value}];
  }));
  const table=manualTable(["نوع رنگ","الگوی محاسبه","نرخ (ریال)","اقدام"],rows.map(r=>[r.label,r.basis,r.value,""]));
  rows.forEach((row,index)=>{
   const remove=mButton("حذف "+row.label+" / "+row.basis,async()=>{
    remove.disabled=true;
    await update({paint:row.key,unit:row.basis,rate:null},true);
    remove.disabled=false;
   });
   table.tBodies[0].rows[index].lastElementChild.append(remove);
  });
  list.replaceChildren(rows.length?table:mEl("p","hint","تعرفه‌ای ثبت نشده است."));
 }
 paint.onchange=unit.onchange=showRate;
 form.onsubmit=event=>{event.preventDefault();update({paint:paint.value,unit:unit.value,rate:Number(rate.value)});};
 grid.append(mLabel("نوع رنگ",paint),mLabel("الگوی محاسبه",unit),mLabel("نرخ به‌ازای واحد (ریال)",rate));
 form.append(mEl("h3",null,"دستمزد اکیپ دستی | نرخ اجرای رنگ"),
  mEl("p","hint","برای هر نوع رنگ، نرخ مترمربع و نرخ هر عدد را وارد کنید. نرخ دوجزئی تا زمان تعیین تعرفه مستقل، برای ضدسرخوردگی هم استفاده می‌شود."),
  grid,save,list);
 showRate();draw();panel.append(form);
}
function renderManualLayouts(panel){
 const section=mEl("section","manual-block"),patternForm=mEl("form","manual-grid"),subForm=mEl("form","manual-grid");
 const name=mEl("input"),pattern=mSelect([],"انتخاب الگو"),sub=mEl("input"),unit=mSelect(["متر مربع","متر طول","عدد"]),list=mEl("div");
 for(const input of [name,sub]){input.required=true;input.maxLength=120;}
 function draw(){
  const selected=pattern.value;
  pattern.replaceChildren(new Option("انتخاب الگو",""),...manualPatternOptions().filter(name=>name!=="هاشور سرد و دوجزیی").map(name=>new Option(name,name)));
  if([...pattern.options].some(option=>option.value===selected))pattern.value=selected;
  const rows=customManualLayouts();
  const table=manualTable(["الگو","زیرالگو","واحد ثبت عملیات","اقدام"],rows.map(row=>[row.pattern,row.subpattern||"—",row.unit,""]));
  rows.forEach((row,index)=>table.tBodies[0].rows[index].lastElementChild.append(mButton("حذف",async event=>{
   if(!confirm(row.subpattern?"این زیرالگو حذف شود؟":"الگو و زیرالگوهای سفارشی آن حذف شوند؟"))return;
   const button=event.currentTarget;button.disabled=true;
   try{
    if(!LOCAL_DEMO)await warehouseRequest("manual-layouts/remove",null,row);
    const remaining=customManualLayouts().filter(item=>item.pattern!==row.pattern||Boolean(row.subpattern&&item.subpattern!==row.subpattern));
    localStorage.setItem(manualLayoutKey,JSON.stringify(remaining));
    draw();document.getElementById("manual-panels").refreshLayouts?.();
    showSaveFeedback("تعریف حذف شد.");
   }catch(error){showSaveFeedback(error.message,true);button.disabled=false;}
  })));
  list.replaceChildren(rows.length?table:mEl("p","hint","هنوز الگوی سفارشی تعریف نشده است."));
 }
 function bind(form,label,build){
  const button=mEl("button","button primary",label);button.type="submit";form.append(button);
  form.onsubmit=async event=>{
   event.preventDefault();button.disabled=true;
   try{
    const row=build();
    if(!row.pattern||(!row.subpattern&&form===subForm))throw Error("نام الگو و زیرالگو را کامل وارد کنید.");
    const exists=row.subpattern?manualSubpatterns(row.pattern).includes(row.subpattern):manualPatternOptions().includes(row.pattern);
    if(exists)throw Error("این نام قبلاً تعریف شده است.");
    const saved=LOCAL_DEMO?row:await warehouseRequest("manual-layouts",null,row);
    const rows=customManualLayouts().filter(item=>item.pattern!==saved.pattern||item.subpattern!==saved.subpattern);
    localStorage.setItem(manualLayoutKey,JSON.stringify([...rows,saved]));
    name.value=sub.value="";draw();pattern.value=saved.pattern;document.getElementById("manual-panels").refreshLayouts?.();showSaveFeedback("تعریف ذخیره شد و در ثبت عملیات دستی در دسترس است.");
   }catch(error){showSaveFeedback(error.message,true);}
   finally{button.disabled=false;}
  };
 }
 patternForm.append(mLabel("نام الگوی جدید",name));
 subForm.append(mLabel("الگوی والد",pattern),mLabel("نام زیرالگوی جدید",sub),mLabel("واحد ثبت عملیات",unit));
 bind(patternForm,"افزودن الگو",()=>({pattern:name.value.trim(),subpattern:"",unit:"متر مربع"}));
 bind(subForm,"افزودن زیرالگو",()=>({pattern:pattern.value,subpattern:sub.value.trim(),unit:unit.value}));
 section.append(mEl("h3",null,"تعریف الگو و زیرالگوی دستی"),patternForm,subForm,list);
 draw();panel.append(section);
}
function renderAxialWageRates(panel){
 const form=mEl("form","manual-block"),grid=mEl("div","manual-grid");
 const operation=mSelect(payTypes,"انتخاب روش اجرا");
 const subpattern=mSelect([],"انتخاب زیرالگو"),units=["مترمربع","متر طول","عدد"],unit=mSelect(units);
 const rate=mInput(0,0,"0.01"),save=mEl("button","button primary","افزودن یا به‌روزرسانی مبنا"),list=mEl("div");
 const scope=()=>"axial";
 function showRates(){
  const rates=dualWageRates().filter(row=>row.workspace==="axial");
  const table=manualTable(["اکیپ","الگو یا روش","زیرالگو","واحد محاسبه","نرخ (ریال)","اقدام"],
   rates.map(row=>["محوری",row.operation,row.subpattern||"پیش‌فرض دوجزئی",row.unit||"مترمربع",row.rate,""]));
  rates.forEach((row,index)=>{
   if(!row.subpattern)return;
   table.tBodies[0].rows[index].lastElementChild.append(mButton("حذف",async event=>{
    if(!confirm("تعرفه این زیرالگو حذف شود؟"))return;
    const button=event.currentTarget;button.disabled=true;
    try{
     if(!LOCAL_DEMO)await warehouseRequest("operation-wage-rates/remove",null,row);
     localStorage.setItem(dualWageKey,JSON.stringify(dualWageRates().filter(item=>
      item.workspace!==row.workspace||item.operation!==row.operation||item.subpattern!==row.subpattern)));
     showSubpatterns();showRates();showSaveFeedback("تعرفه حذف شد.");
    }catch(error){showSaveFeedback(error.message,true);button.disabled=false;}
   }));
  });
  list.replaceChildren(table);
 }
 function showRate(){
  const row=operationWageRule(scope(),operation.value,subpattern.value);
  const legacy=operationWageRule(scope(),operation.value);
  unit.value=row?.unit||(isDualCoating(operation.value)?"مترمربع":"متر طول");
  rate.value=row?.rate??(unit.value==="مترمربع"?legacy?.rate:undefined)??"";
 }
 function showSubpatterns(){
  const names=operation.value?axialMarkingTypes:[];
  subpattern.replaceChildren(new Option("انتخاب زیرالگو",""),...names.map(name=>new Option(name,name)));
  if(names.length===1)subpattern.value=names[0];
  subpattern.disabled=!names.length;
  showRate();
 }
 operation.onchange=showSubpatterns;subpattern.onchange=showRate;
 rate.required=operation.required=subpattern.required=unit.required=true;save.type="submit";
 grid.append(mLabel("الگو یا روش اجرا",operation),mLabel("زیرالگو",subpattern),mLabel("واحد محاسبه دستمزد",unit),mLabel("نرخ به‌ازای واحد (ریال)",rate));
 form.append(mEl("h3",null,"تعرفه روش اجرای محوری"),grid,save,list);
 form.onsubmit=async event=>{
  event.preventDefault();save.disabled=true;
  const row={workspace:scope(),operation:operation.value,subpattern:subpattern.value,unit:unit.value,rate:Number(rate.value)};
  try{
   const saved=LOCAL_DEMO?row:await warehouseRequest("operation-wage-rates",null,row);
   const rates=dualWageRates().filter(item=>item.workspace!==saved.workspace||item.operation!==saved.operation||item.subpattern!==saved.subpattern);
   localStorage.setItem(dualWageKey,JSON.stringify([...rates,saved]));
   showRates();showSaveFeedback("مبنای دستمزد زیرالگو ذخیره شد.");
  }catch(error){showSaveFeedback(error.message||"ذخیره مبنا انجام نشد.",true);}
  finally{save.disabled=false;}
 };
 showSubpatterns();showRates();
 const details=mEl("details","manual-block");details.append(mEl("summary",null,"تعرفه‌های محوری"),form);panel.append(details);
}
function saveSettings(settings,message){
 try{localStorage.setItem(payKey,JSON.stringify(settings));renderTechnical();showSaveFeedback(message);}
 catch(error){showSaveFeedback("ذخیره تنظیمات انجام نشد. "+error.message,true);}
}
function wagePart(parts,label,qty,rate){if(!Number.isFinite(qty)||qty<0)throw Error("مقدار نامعتبر: "+label);if(qty===0)return;if(rate==null||!Number.isFinite(rate)||rate<0)throw Error("تعرفه تعیین نشده: "+label);parts.push([label,qty,rate,qty*rate]);}
function manualWage(r,s,mode="متره"){
 const parts=[],basis=s.manualBasis||{};
 if(mode==="روزمزد"){
  if(r.workers==null)throw Error("تعداد کارگر ثبت نشده");
  wagePart(parts,"کارگر",Number(r.workers),basis.worker);
  wagePart(parts,"سواری",r.car?1:0,basis.car);
  wagePart(parts,"سراکیپ",1,basis.leader);
  return parts;
 }
 const rates=manualPaintRates(),stock=centralWorkReports.find(work=>work.request_id===r.work_flow)?.stock||[];
 for(const [index,operation] of (r.operations||[]).entries())for(const detail of operation.details||[]){
  const label=detail.component||operation.pattern;
  const paint=manualPaintType(operation,detail,stock);
  const measuredByCount=detail.unit==="عدد"||(!detail.unit&&
   (manualWord(label)||manualCountComponents.includes(label)));
  const legacyParking=!measuredByCount&&["dual","anti_slip"].includes(paint)&&
   /خط[\s‌]*پارک/.test(operation.pattern+" "+label)&&!(Number(detail.area_m2)>0);
  const unit=measuredByCount?"عدد":legacyParking?"متر طول":"مترمربع";
  const prefix="ردیف "+(index+1)+" | "+(operation.address||"")+" | "+label+" | ";
  const quantity=wageQuantity(unit,{area:detail.area_m2,length:detail.total_m,count:detail.count},label);
  const rate=manualPaintTariff(paint,unit,s,rates);
  wagePart(parts,prefix+manualPaintLabels[paint]+" ("+unit+")",quantity,rate);
  const percentages={...manualSupplementDefaults,...s.manualSupplements};
  const lacquerPercent=measuredByCount?percentages.lacquer_count:percentages.lacquer_area;
  for(const [applied,coating,percent] of [
   [detail.lacquer,"لاک",lacquerPercent],
   [detail.glass_beads,"گلاسبید",percentages.glass]
  ]){
   if(applied&&percent>0)wagePart(parts,prefix+"اجرای "+coating+" ("+fa(percent)+"٪)",quantity,rate*percent/100);
  }
 }
 return parts;
}
function supervisorWage(entry,settings){
 const report=entry.report,manual=entry.kind==="manual";
 const name=manual?report.supervisor:report.supervisor_name;
 if(manual){
  const rate=settings.supervisorManualRate;
  if(!Number.isFinite(rate)||rate<0)throw Error("نرخ ثابت ناظر اکیپ دستی تعیین نشده است.");
  const part={method:"نرخ ثابت اکیپ دستی",quantity:1,unit:"اکیپ",rate,amount:rate,wage:rate};
  return {name,percent:100,skill:0,county:0,parts:[part],amount:rate};
 }
 const p=settings.supervisors?.[name];
 if(!p||!Number.isFinite(p.percent)||p.percent<0||p.percent>100)throw Error("درصد سهم از کارانه ناظر مشخص نیست: "+name);
 const skill=p.skill??0,county=isCounty(report.region)?p.county??0:0;
 if(![skill,county].every(value=>Number.isFinite(value)&&value>=0))throw Error("ضریب ناظر نامعتبر است: "+name);
 const lines=axialPayLines(report,settings);
 const parts=lines.map(line=>({...line,wage:bonusPay(line.amount,p.percent,skill,county)}));
 return {name,percent:p.percent,skill,county,parts,amount:parts.reduce((sum,line)=>sum+line.wage,0)};
}
function maintenanceWage(r,s){const b=s.maintenanceBasis||{},p=[];if(!r.line_maintenance_team)throw Error("نام خط‌نگهدار ثبت نشده");if(r.line_maintenance_count==null)throw Error("تعداد کارگر ثبت نشده");wagePart(p,"سراکیپ",1,b.leader);wagePart(p,"کارگر",Number(r.line_maintenance_count),b.worker);wagePart(p,"سواری",r.vehicle_passenger?1:0,b.car);wagePart(p,"نیسان",r.vehicle_nissan?1:0,b.nissan);wagePart(p,"پرت تجهیزات",1,b.equipment);return p;}

function groupReportRows(container,reports,mode){
 if(reports.length<2)return;
 const groups=new Map();
 [...container.children].forEach((row,i)=>{
  const report=reports[i],key=wageGroupKey(report,mode,report.operator);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(row);
 });
 for(const [key,rows] of groups){
  const block=reportDayGroup(key,rows.length);
  block.append(...rows);container.append(block);
 }
}
function groupWages(results,sort){
 const groups=new Map();
 for(const row of results.querySelectorAll(".wage-summary-row")){
  const key=row.dataset.group||"—";
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(row);
 }
 const entries=[...groups];
 if(!sort.value.startsWith("تاریخ"))entries.sort(([a],[b])=>a.localeCompare(b,"fa",{numeric:true}));
 for(const [key,rows] of entries){
  const block=mEl("details","wage-group");
  block.append(mEl("summary",null,key+"  ·  "+fa(rows.length)+" گزارش"),...rows);
  results.append(block);
 }
}
function wageGroupKey(r,mode,name){
 if(mode==="منطقه")return r.region;
 if(mode==="نام اکیپ")return r.crew||r.device_name||name;
 if(mode==="نام شخص")return name;
 if(mode==="کد پروژه")return projectCode(r);
 try{return isoToJalali(r.report_date||jalaliToISO(r.date));}catch{return r.date||"—";}
}
function wageSort(){
 const select=reportSortSelect();
 for(const item of ["نام شخص","کد پروژه"])select.add(new Option(item,item));
 return select;
}
function wageSummaryRow(values,detail,controls,key){

 const row=mEl("article","wage-summary-row"),line=mEl("div","wage-summary-line"),trigger=mEl("button","wage-summary-meta");trigger.type="button";trigger.setAttribute("aria-expanded","false");
 row.dataset.group=key;
 for(const [label,value] of values){const cell=mEl("span","wage-summary-cell");cell.append(mEl("small",null,label),mEl("strong",null,String(value??"—")));trigger.append(cell);}
 const actions=mEl("div","wage-summary-actions"),toggle=mButton("جزئیات",()=>setOpen(detail.hidden));function setOpen(open){detail.hidden=!open;trigger.setAttribute("aria-expanded",String(open));toggle.textContent=open?"بستن جزئیات":"جزئیات";}
 trigger.onclick=()=>setOpen(detail.hidden);detail.hidden=true;for(const x of controls||[])actions.append(x);actions.append(toggle,mButton("نمایش",()=>previewManualReport(detail)),mButton("PDF",()=>previewManualReport(detail,true)));line.append(trigger,actions);row.append(line,detail);return row;
}
function renderWageReport(panel,entries,tab){
 const s=wageSettings(),manual=tab==="manualpay",supervisors=tab==="supervisors",person=mSelect(["همه",...new Set(entries.filter(e=>supervisors||e.kind===(manual?"manual":"axial")).map(e=>supervisors?(e.report.supervisor||e.report.supervisor_name):manual?e.report.crew:e.report.line_maintenance_team).filter(Boolean))]),sort=wageSort(),filter=mEl("input"),from=mEl("input"),to=mEl("input"),results=mEl("div");filter.type="search";filter.placeholder="نام یا شماره گزارش";from.placeholder="از تاریخ شمسی";to.placeholder="تا تاریخ شمسی";const project=projectFilter(()=>draw());const grid=mEl("div","manual-grid");person.value="همه";grid.append(mLabel("انتخاب نام",person),mLabel("کد پروژه",project),mLabel("گروه‌بندی و ترتیب",sort),mLabel("جستجو",filter),mLabel("از تاریخ",from),mLabel("تا تاریخ",to));panel.append(mEl("h2",null,supervisors?"کارانه ناظرین":manual?"دستمزد اکیپ دستی":"دستمزد خط‌نگهداری"),grid,results);if(manual)panel.append(mEl("p","hint","دستمزد متره بر اساس نوع رنگ و واحد کارکرد است. لاک و گلاسبیدِ ثبت‌شده در هر ردیف، جداگانه از دستمزد پایه همان ردیف محاسبه می‌شوند."));if(supervisors)panel.insertBefore(mEl("p","hint","محوری بر اساس کارکرد و تعرفه روش اجرا، دستی با مبلغ ثابت برای اکیپ درج‌شده در هر گزارش."),grid);let exportRows=[];
 function draw(){results.replaceChildren();let low="",high="";try{if(from.value)low=jalaliToISO(from.value);if(to.value)high=jalaliToISO(to.value);}catch(e){results.textContent=e.message;return;}const headers=supervisors?["شماره گزارش","تاریخ","کد پروژه","نوع اکیپ","نام ناظر","تعرفه","کارکرد","واحد","نرخ","مبلغ پایه","درصد سهم","مهارت٪","شهرستان٪","مبلغ (ریال)"]:["شماره گزارش","تاریخ","کد پروژه","اکیپ","شرح","تعداد / متراژ","نرخ","مبلغ"];exportRows=[headers];const totals=new Map();let incomplete=0;
 for(const e of sortEntries(entries.filter(e=>supervisors||e.kind===(manual?"manual":"axial")),sort.value)){const r=e.report,date=r.date||isoToJalali(r.report_date),name=supervisors?(r.supervisor||r.supervisor_name):manual?r.crew:r.line_maintenance_team;let iso;try{iso=r.report_date||jalaliToISO(date);}catch{continue;}if(!matchesProject(r,project.value)||(person.value!=="همه"&&name!==person.value)||(low&&iso<low)||(high&&iso>high)||!reportSearch([name,r.report_no,r.id,date,r.region],filter.value))continue;
 const detail=mEl("div","wage-detail");detail.append(mEl("h3",null,"ریز محاسبات | "+date+" | "+name+" | "+(r.report_no||r.id)),mEl("p",null,"منطقه: "+r.region+" | کد پروژه: "+projectCode(r)));const controls=[];let mode="متره";
 if(manual){const check=mEl("input");check.type="checkbox";check.checked=s.manualModes[e.key]==="روزمزد";mode=check.checked?"روزمزد":"متره";check.onchange=()=>{s.manualModes[e.key]=check.checked?"روزمزد":"متره";const latest=wageSettings();latest.manualModes=s.manualModes;localStorage.setItem(payKey,JSON.stringify(latest));draw();};const label=mLabel("روزمزد",check);label.className="wage-mode";controls.push(label);detail.append(mEl("p",null,"روش محاسبه: "+mode));}
 let amount=null;
 try{let rows;if(supervisors){const p=supervisorWage(e,s);rows=p.parts.map(line=>[r.report_no||r.id,date,projectCode(r),e.kind==="manual"?"دستی":"محوری",p.name,line.method,line.quantity,line.unit,line.rate,line.amount,p.percent,p.skill,p.county,line.wage]);amount=p.amount;}else{const parts=manual?manualWage(r,s,mode):maintenanceWage(r,s);rows=parts.map(p=>[r.report_no||r.id,date,projectCode(r),name,...p]);amount=parts.reduce((a,p)=>a+p[3],0);}totals.set(name,(totals.get(name)||0)+amount);exportRows.push(...rows);detail.append(manualTable(headers,rows),mEl("strong",null,"جمع: "+fa(amount)+" ریال"));}catch(err){incomplete++;detail.append(mEl("p","manual-alert",err.message));}
 results.append(wageSummaryRow([["تاریخ",date],["نام",name],["شماره",fa(r.report_no||r.id)],["منطقه",r.region],["کد پروژه",projectCode(r)],["دستمزد",amount==null?"نیازمند بررسی":fa(amount)+" ریال"]],detail,controls,wageGroupKey(r,sort.value,name)));}
 const summary=mEl("details","manual-block");summary.append(mEl("summary",null,"جمع دستمزدها | "+fa([...totals.values()].reduce((a,b)=>a+b,0))+" ریال"),manualTable(["نام","مبلغ ریال"],[...totals]),mEl("p","hint","گزارش ناقص یا فاقد نرخ: "+fa(incomplete)));results.prepend(summary);groupWages(results,sort);}
 [filter,from,to,person,sort].forEach(x=>x.onchange=draw);filter.oninput=draw;panel.append(mButton("چاپ جمع دستمزد / PDF",()=>printWageRows(exportRows,"صورت دستمزد",person.value)),mButton("اکسل دستمزد",()=>saveXlsxFile(wageWorkbook(exportRows),"wages-"+tab+".xlsx",panel).catch(e=>alert(e.message))));draw();
}

const accountingRoles={
 manual:"اکیپ دستی",operator:"اپراتور",assistant:"کمک اپراتور",
 supervisor:"ناظر",maintenance:"خط‌نگهدار"
};
function accountingRecipient(entry,role){
 const r=entry.report;
 if(role==="supervisor")return entry.kind==="manual"?r.supervisor:r.supervisor_name;
 if(role==="manual")return entry.kind==="manual"?r.crew:"";
 if(entry.kind!=="axial")return "";
 return r[{operator:"operator",assistant:"assistant_operator",maintenance:"line_maintenance_team"}[role]];
}
function accountingWages(entries,settings,role,name,low,high){
 const projects=new Map(),errors=[];
 let total=0;
 for(const entry of sortEntries(entries,"تاریخ قدیم به جدید")){
  if(entry.status!=="approved"||accountingRecipient(entry,role)!==name)continue;
  const r=entry.report,number=r.report_no||r.id||"—";
  try{
   const iso=r.report_date||jalaliToISO(r.date);
   if(iso<low||iso>high)continue;
   const code=projectCode(r);
   if(!code||code==="—")throw Error("کد پروژه ثبت نشده است.");
   let parts;
   if(role==="manual"){
    const mode=settings.manualModes[entry.key]==="روزمزد"?"روزمزد":"متره";
    parts=manualWage(r,settings,mode);
   }else if(role==="maintenance"){
    parts=maintenanceWage(r,settings);
   }else if(role==="supervisor"){
    const result=supervisorWage(entry,settings);
    parts=result.parts.map(part=>[part.method,part.quantity,part.rate,part.wage]);
   }else{
    const result=payCalculate(r,settings,name,accountingRoles[role]);
    if(result.error)throw Error(result.error);
    const person=result.people[0];
    const county=isCounty(r.region)?person.county:0;
    parts=result.lines.map(part=>[part.method,part.quantity,part.rate,bonusPay(part.amount,person.percent,person.skill,county)]);
   }
   if(!parts.length)throw Error("ریز دستمزد برای این گزارش موجود نیست.");
   const amounts=parts.map(part=>part[3]);
   if(!amounts.every(amount=>Number.isFinite(amount)&&amount>=0))throw Error("مبلغ دستمزد نامعتبر است.");
   const amount=amounts.reduce((sum,value)=>sum+value,0);
   if(!projects.has(code))projects.set(code,{days:new Map(),total:0});
   const project=projects.get(code);
   project.days.set(iso,(project.days.get(iso)||0)+amount);
   project.total+=amount;
   total+=amount;
  }catch(error){errors.push("گزارش "+fa(number)+" | "+error.message);}
 }
 const sortedProjects=[...projects].sort(([a],[b])=>String(a).localeCompare(String(b),"fa",{numeric:true}));
 const rows=sortedProjects.flatMap(([code,project])=>[...project.days].map(([iso,amount],index)=>
  [code,isoToJalali(iso),amount,index===0?project.total:""]));
 return {rows,errors,total};
}
function renderAccountingWages(panel,entries,user){
 const form=mEl("form"),grid=mEl("div","manual-grid"),results=mEl("div"),status=mEl("p","manual-alert");
 status.setAttribute("role","status");
 const role=mEl("select"),person=mSelect([],"انتخاب نام"),from=mEl("input"),to=mEl("input");
 for(const [key,label] of Object.entries(accountingRoles))role.add(new Option(label,key));
 for(const input of [from,to]){input.required=true;input.placeholder="۱۴۰۵/۰۹/۰۱";}
 function recipients(){
  const names=[...new Set(entries.map(entry=>accountingRecipient(entry,role.value)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"fa"));
  person.replaceChildren(new Option("انتخاب نام",""),...names.map(name=>new Option(name,name)));
 }
 grid.append(mLabel("نوع دریافت‌کننده",role),mLabel("نام",person),
  mLabel("از تاریخ شمسی",attachManualCalendar(from)),mLabel("تا تاریخ شمسی",attachManualCalendar(to)));
 const generate=mEl("button","button primary","محاسبه صورت دستمزد");generate.type="submit";
 form.append(grid,generate,status);
 panel.append(mEl("h2",null,"خروجی دستمزد برای حسابداری"),form,results);
 function reset(){results.replaceChildren();status.textContent="";}
 form.addEventListener("input",reset);
 form.addEventListener("change",reset);
 role.addEventListener("change",recipients);
 recipients();
 form.onsubmit=event=>{
  event.preventDefault();reset();
  try{
   const low=jalaliToISO(from.value),high=jalaliToISO(to.value);
   if(low>high)throw Error("تاریخ پایان باید برابر یا بعد از تاریخ شروع باشد.");
   const name=person.value,kind=accountingRoles[role.value];
   if(!name)throw Error("نام دریافت‌کننده را انتخاب کنید.");
   const data=accountingWages(entries,wageSettings(),role.value,name,low,high);
   const period=isoToJalali(low)+" تا "+isoToJalali(high);
   const subject=name+" ("+kind+")";
   const report=mEl("article","wage-detail");
   report.append(mEl("h3",null,"صورت دستمزد "+subject),mEl("p",null,"بازه کارکرد "+period+" | مبالغ به ریال"));
   const headers=["کد پروژه","تاریخ","جمع کارکرد روز (ریال)","جمع پروژه در بازه (ریال)"];
   const rows=[...data.rows,["جمع کل","","",data.total]];
   report.append(namedReportTable("خلاصه کارکرد",headers,rows));
   if(data.rows.length>1){
    const projects=new Map();
    for(const row of data.rows){
     if(!projects.has(row[0]))projects.set(row[0],[]);
     projects.get(row[0]).push(row);
    }
    const overview=mEl("section","wage-detail");
    overview.append(mEl("h3",null,"صورت دستمزد "+subject),mEl("p",null,period+" | جمع کل "+fa(data.total)+" ریال"));
    for(const [code,items] of projects){
     const group=mEl("details","wage-group");
     group.append(mEl("summary",null,"پروژه "+code+" · "+fa(items.length)+" روز · "+fa(items[0][3])+" ریال"),
      manualTable(headers.slice(1,3),items.map(row=>row.slice(1,3))));
     overview.append(group);
    }
    results.append(overview);
   }else results.append(report);
   if(data.errors.length){
    const warnings=mEl("ul","manual-alert");
    for(const error of data.errors)warnings.append(mEl("li",null,error));
    results.append(mEl("p",null,"برای تأیید صورت دستمزد، موارد زیر را اصلاح کنید."),warnings);
    return;
   }
   if(!data.rows.length){status.textContent="برای این نام و بازه، کارکرد تأییدشده‌ای پیدا نشد.";return;}
   const tools=mEl("div","wage-summary-actions");
   let letterRows=[];
   const workbook=()=>[
    {name:"مشخصات",rows:[["نام",name],["نوع",kind],["از تاریخ",isoToJalali(low)],["تا تاریخ",isoToJalali(high)]]},
    {name:"خلاصه کارکرد",rows:[headers,...rows]},
    ...(letterRows.length?[{name:"نامه حسابداری",rows:letterRows}]:[])
   ];
   tools.append(mButton("نمایش و چاپ صورت دستمزد",()=>showReportPreview(report)),
    mButton("اکسل دستمزد",()=>saveXlsxFile(workbook(),"accounting-wages.xlsx",panel).catch(error=>showSaveFeedback(error.message,true))));
   results.append(tools);
   if(!accountCan(user,"approve_reports")||data.total<1)return;
   const advance=mInput(Math.floor(data.total),1,"1"),approval=mEl("div","manual-block");
   advance.required=true;advance.max=String(Math.floor(data.total));
   approval.append(mLabel("مبلغ علی‌الحساب (ریال)",advance),mButton("تأیید و صدور نامه",()=>{
    if(!accountCan(currentUser(),"approve_reports"))return;
    if(!advance.checkValidity()){advance.reportValidity();return;}
    const amount=Number(advance.value);
    if(!Number.isSafeInteger(amount)||amount<1||amount>data.total){showSaveFeedback("مبلغ علی‌الحساب باید بین یک ریال و جمع کل دستمزد باشد.",true);return;}
    if(!confirm("صدور نامه علی‌الحساب به مبلغ "+fa(amount)+" ریال برای "+subject+" تأیید شود؟"))return;
    const signer=currentUser().display_name||currentUser().username||"دفتر فنی";
    const approvedOn=jalaliToday();
    const title="پرداخت علی‌الحساب کارکرد "+subject;
    const body="لطفاً مبلغ "+fa(amount)+" ریال بابت علی‌الحساب کارکرد "+subject+" در بازه "+period+" پرداخت فرمایید و مبلغ مذکور را در حساب بستانکاری "+name+" ثبت کنید. جدول جمع کارکرد روزانه و جمع مبالغ هر پروژه به پیوست است.";
    letterRows=[["تاریخ",approvedOn],["مخاطب","مدیریت محترم حسابداری"],["موضوع",title],["متن",body],["مبلغ (ریال)",amount],["تأییدکننده",signer]];
    const letter=mEl("article","wage-detail accounting-letter");
    letter.append(mEl("p",null,"تاریخ "+approvedOn),mEl("h3",null,"مدیریت محترم حسابداری"),
     mEl("p","subject","موضوع "+title),mEl("p",null,"با سلام و احترام"),mEl("p",null,body),
     mEl("p",null,"تأیید دفتر فنی | "+signer));
    approval.replaceChildren(letter,mButton("چاپ نامه و پیوست / PDF",()=>{
     const packet=mEl("article");
     packet.append(letter.cloneNode(true),report.cloneNode(true));
     showReportPreview(packet);
    }),mButton("دریافت نامه و پیوست Word",()=>{
     const blob=accountingWord(letter,report,headers,rows);
     saveOfficeFile(blob,"accounting-letter.docx",approval).catch(e=>showSaveFeedback(e.message,true));
    }));
   }));
   results.append(approval);
  }catch(error){status.textContent=error.message;}
 };
}

const defaultRegions = [...document.getElementById("region").options].map(o=>o.value).filter(Boolean);
let centralRegionProjects={}, projectDirectory=new Map();
const isCounty = region => /^شهرستان(?:\s|$)/.test(region);
function activeRegions(){
 return [...new Set([...defaultRegions,...projectDirectory.keys()])].filter(name=>!projectDirectory.get(name)?.inactive);
}
function projectCode(r){
 return r.project_code || (Object.hasOwn(r,"contract_number") ? "" : centralRegionProjects[r.region]) || "—";
}
function contractNumber(r){
 return Object.hasOwn(r,"contract_number") ? r.contract_number || "" : projectDirectory.get(r.region)?.contract_number || "";
}
function bindProject(select){
 if(select.dataset.projectBound)return;
 select.dataset.projectBound="true";
 const info=mEl("output","project-info");
 select.closest("label").after(info);
 select.updateProject=()=>{
  const region=select.value;
  info.hidden=!region;
  info.textContent="کد پروژه "+projectCode({region})+"  |  قرارداد "+(contractNumber({region})||"—");
 };
 select.addEventListener("change",select.updateProject);
 select.closest("form")?.addEventListener("reset",()=>queueMicrotask(select.updateProject));
 select.updateProject();
}
function applyProjects(records){
 projectDirectory=new Map(records.map(row=>[row.region,row]));
 centralRegionProjects=Object.fromEntries(activeRegions().map(name=>[name,projectDirectory.get(name)?.project_code||""]));
 bindProject(document.getElementById("region"));
 for(const select of document.querySelectorAll("select[data-project-bound]")){
  const value=select.value;
  select.replaceChildren(new Option("انتخاب منطقه یا شهرستان",""),...activeRegions().map(name=>new Option(name,name)));
  select.value=Object.hasOwn(centralRegionProjects,value)?value:"";
  select.updateProject();
 }
}
let directoryVersion=0;
async function loadRegionProjects(){
 if(!currentUser())return;
 const version=++directoryVersion;
 const cached=payRead();
 const records=cached.directory||Object.entries(cached.projects||{}).map(([region,project_code])=>({region,project_code}));
 applyProjects(records);
 if(LOCAL_DEMO||!API_BASE||!navigator.onLine)return;
 try{
  const fresh=await warehouseRequest("projects");
  if(version!==directoryVersion||!currentUser())return;
  applyProjects(fresh);
  localStorage.setItem(payKey,JSON.stringify({...payRead(),directory:fresh,projects:centralRegionProjects}));
 }catch{ /* Keep the last synchronized directory when offline. */ }
}
function renderProjects(panel,user){
 panel.append(mEl("h2",null,"منطقه، شهرستان و قرارداد"));
 const list=mEl("div","project-list"),form=mEl("form","manual-grid"),feedback=mEl("p","hint");
 const kind=mSelect(["منطقه","شهرستان"]),name=mEl("input"),code=mEl("input"),contract=mEl("input");
 const save=mEl("button","button primary","افزودن پروژه");
 const editable=accountCan(user,"edit_reports");
 let editing="",busy=false;
 for(const input of [name,code,contract]){input.required=true;input.maxLength=input===name?100:120;}
 function clear(){
  form.reset();editing="";kind.disabled=name.disabled=false;save.textContent="افزودن پروژه";
 }
 form.append(mLabel("نوع محدوده",kind),mLabel("نام محدوده",name),mLabel("کد پروژه",code),mLabel("شماره قرارداد",contract),save,mButton("انصراف",clear));
 if(editable)panel.append(form);
 panel.append(feedback,list);
 async function change(payload){
  if(busy)return;
  busy=save.disabled=true;
  try{
   const records=LOCAL_DEMO?[...projectDirectory.values()].filter(x=>x.region!==payload.region).concat({...payload,inactive:payload.action==="remove"}):await warehouseRequest("projects",null,payload);
   directoryVersion++;applyProjects(records);
   localStorage.setItem(payKey,JSON.stringify({...payRead(),directory:records,projects:centralRegionProjects}));
   clear();draw();feedback.textContent=payload.action==="remove"?"محدوده حذف شد. سوابق گزارش‌ها محفوظ است.":"مشخصات پروژه ذخیره شد.";
  }catch(e){feedback.textContent=e.message;}finally{busy=save.disabled=false;}
 }
 form.onsubmit=e=>{
  e.preventDefault();
  const raw=name.value.trim();
  const region=editing||(kind.value==="شهرستان"&&!isCounty(raw)?"شهرستان ":"")+raw;
  if(!raw||region.length>100||!code.value.trim()||!contract.value.trim()){feedback.textContent="نام، کد و قرارداد را کامل کنید. نام حداکثر ۱۰۰ حرف است.";return;}
  if(!editing&&activeRegions().includes(region)){feedback.textContent="این محدوده موجود است. ویرایش را انتخاب کنید.";return;}
  change({action:"save",region,project_code:code.value.trim(),contract_number:contract.value.trim()});
 };
 function draw(){
  list.replaceChildren();
  for(const region of activeRegions()){
   const row=mEl("div","project-line"),item=projectDirectory.get(region);
   row.append(mEl("strong",null,region),mEl("span",null,"پروژه "+projectCode({region})),mEl("span",null,"قرارداد "+(item?.contract_number||"—")));
   if(editable)row.append(mButton("ویرایش",()=>{
    editing=name.value=region;kind.value=isCounty(region)?"شهرستان":"منطقه";kind.disabled=name.disabled=true;
    code.value=item?.project_code||"";contract.value=item?.contract_number||"";save.textContent="ذخیره تغییرات";code.focus();
   }),mButton("حذف",()=>{
    if(confirm("«"+region+"» از انتخاب‌های جدید حذف شود؟ گزارش‌های قبلی باقی می‌مانند."))change({region,action:"remove"});
   }));
   list.append(row);
  }
 }
 draw();
}
function reportSortSelect(){const s=mSelect(["تاریخ جدید به قدیم","تاریخ قدیم به جدید","منطقه","نام اکیپ"]);s.required=false;return s;}
function sortEntries(items,mode){const get=x=>x.report||x;return [...items].sort((a,b)=>{const x=get(a),y=get(b);if(mode==="منطقه")return String(x.region).localeCompare(String(y.region),"fa",{numeric:true});if(mode==="نام اکیپ")return String(x.crew||x.operator||"").localeCompare(String(y.crew||y.operator||""),"fa");const date=r=>{try{return r.report_date||jalaliToISO(r.date);}catch{return "";}};return mode==="تاریخ قدیم به جدید"?date(x).localeCompare(date(y)):date(y).localeCompare(date(x));});}
function withWageTotal(rows){if(!rows.length)return rows;const total=rows.slice(1).reduce((a,r)=>a+(Number(r[r.length-1])||0),0),last=Array(rows[0].length).fill("");last[0]="جمع کل (ریال)";last[last.length-1]=total;return [...rows,last];}
function printWageRows(rows,title,name){const card=mEl("article");card.append(mEl("h2",null,title+" | "+name),mEl("p",null,"تمام مبالغ به ریال — فقط گزارش‌های قابل محاسبه"),manualTable(rows[0],withWageTotal(rows).slice(1)));previewManualReport(card,true);}
function attachManualCalendar(input){input.type="text";input.inputMode="numeric";input.autocomplete="off";const button=mButton("تقویم",()=>{box.hidden=!box.hidden;if(!box.hidden){let p=String(input.value||jalaliToday()).replace(/[۰-۹]/g,d=>"۰۱۲۳۴۵۶۷۸۹".indexOf(d)).split("/").map(Number);if(p.length!==3||!p[0]||p[1]<1||p[1]>12)p=jalaliToday().split("/").map(Number);year=p[0];month=p[1];draw();}}),box=mEl("div","manual-calendar");box.hidden=true;let year,month;function draw(){box.replaceChildren();const head=mEl("div","calendar-head"),shift=n=>{month+=n;if(month<1){month=12;year--;}if(month>12){month=1;year++;}draw();};head.append(mButton("‹",()=>shift(-1)),mEl("strong",null,fa(year)+" / "+fa(month)),mButton("›",()=>shift(1)));const grid=mEl("div","calendar-grid");for(let day=1;day<=31;day++){const value=year+"/"+String(month).padStart(2,"0")+"/"+String(day).padStart(2,"0");try{jalaliToISO(value);}catch{break;}grid.append(mButton(fa(day),()=>{input.value=value;box.hidden=true;input.dispatchEvent(new Event("input",{bubbles:true}));}));}box.append(head,grid);}const wrap=mEl("div","manual-date-wrap");wrap.append(input,button,box);return wrap;}
function editReviewFull(entry,list){
 const report=JSON.parse(JSON.stringify(entry.report)),manual=entry.kind==="manual",work=entry.work;
 const form=mEl("form","panel"),header=mEl("div","manual-grid"),operations=mEl("div"),status=mEl("p","manual-alert");
 const destination=manual?"crew":"device_name";
 const tiedToStock=!!(work?.stock?.length||work?.returns?.length);
 list.querySelector(".technical-editor")?.remove();
 form.classList.add("technical-editor");
 form.append(mEl("h3",null,"ویرایش گزارش "+(report.report_no||report.id)),header);
 function field(container,obj,key,label,type="text",options){
  const input=options?mSelect([...new Set([...options,obj[key]].filter(Boolean))],"انتخاب"):mEl("input");
  if(options)input.required=false;
  else input.type=type;
  if(type==="number")input.step="any";
  if(type==="checkbox")input.checked=!!obj[key];
  else input.value=obj[key]??"";
  input.oninput=()=>{obj[key]=type==="checkbox"?input.checked:type==="number"?(input.value===""?null:Number(input.value)):input.value.trim();};
  container.append(mLabel(label,input));
  return input;
 }
 function fields(container,obj,defs){for(const [key,label,type,options] of defs)field(container,obj,key,label,type,options);}
 const projectInput=field(header,report,"project_code","کد پروژه");
 field(header,report,manual?"date":"report_date",manual?"تاریخ شمسی":"تاریخ میلادی",manual?"text":"date");
 const regionInput=field(header,report,"region","منطقه یا شهرستان","text",activeRegions());
 const contract=mEl("output","project-info","قرارداد "+(contractNumber(report)||"—"));
 header.append(contract);
 regionInput.required=true;
 regionInput.onchange=()=>{
  const selected=regionInput.value===entry.report.region?entry.report:{region:regionInput.value};
  projectInput.value=report.project_code=projectCode(selected).replace(/^—$/,"");
  report.contract_number=contractNumber(selected);
  contract.textContent="قرارداد "+(report.contract_number||"—");
 };
 const destinationInput=field(header,report,destination,manual?"اکیپ":"دستگاه");
 destinationInput.readOnly=tiedToStock;
 if(tiedToStock)header.append(mEl("small","hint","مقصد این گزارش به گردش ثبت‌شده انبار متصل است."));
 if(manual)fields(header,report,[["supervisor","ناظر"],["workers","تعداد کارگر","number"],["car","سواری","checkbox"]]);
 else fields(header,report,[["operator","اپراتور"],["assistant_operator","کمک اپراتور"],["supervisor_name","ناظر"],["line_maintenance_team","خط‌نگهدار"],["line_maintenance_count","تعداد کارگر","number"],["vehicle_passenger","سواری","checkbox"],["vehicle_nissan","نیسان","checkbox"]]);
 if(!work&&manual){
  const inventory=mEl("details","manual-block");
  inventory.append(mEl("summary",null,"مقادیر انبار گزارش قدیمی"));
  for(const name of manualMaterials){
   const row=mEl("div","manual-grid");row.append(mEl("strong",null,name));
   for(const [key,label] of [["received","دریافتی"],["consumed","مصرف"],["returned","برگشتی"]])field(row,report[key]??={},name,label,"number");
   inventory.append(row);
  }
  form.append(inventory);
 }
 if(!work&&!manual)for(const [color,label] of [["white","سفید"],["yellow","زرد"],["thinner","تینر"]]){
  field(header,report,color+"_received",label+" دریافتی","number");
  field(header,report,color+"_consumed",label+" مصرف","number");
 }
 const items=manual?(report.operations??=[]):(report.items??=[]);
 function remove(array,item){array.splice(array.indexOf(item),1);draw();}
 function draw(){
  operations.replaceChildren();
  for(const [index,item] of items.entries()){
   const row=mEl("fieldset","manual-block");
   row.append(mEl("legend",null,"عملیات "+fa(index+1)));
   field(row,item,"address","آدرس");
   if(work||manual)row.append(addressMarks(item.completion??report.completion,value=>item.completion=value));
   if(manual){
    const pattern=field(row,item,"pattern","الگو","text",manualPatternOptions());
    pattern.onchange=()=>{
     if(["هاشور سرد و دوجزیی","سرجزیره"].includes(item.pattern))item.hatch??={length:null,widths:item.pattern==="سرجزیره"?[null]:[],strips:[],paints:[]};
     else if(item.hatch){delete item.hatch;item.details=[];}
     draw();
    };
    if(item.hatch){
     const hatch=item.hatch;
     const island=item.pattern==="سرجزیره";
     if(island){
      row.append(manualPatternGuide("هاشور مثلث"));
      const mode=field(row,hatch,"strips_only","فقط نوار دوجزیی","checkbox");
      mode.addEventListener("change",draw);
      if(!hatch.strips_only)field(row,hatch.widths,0,"طول قاعده (متر)","number");
     }
     if(!hatch.strips_only)field(row,hatch,"length",island?"ارتفاع از وسط قاعده تا نوک (متر)":"طول کلی بستر (متر)","number");
     for(const [key,label] of [["widths","عرض نمونه"],["strips","طول نوار دوجزئی"]]){
      if(island&&key==="widths")continue;
      for(const [i] of hatch[key].entries()){
       field(row,hatch[key],i,label+" "+fa(i+1),"number");
       row.append(mButton("حذف "+label,()=>{hatch[key].splice(i,1);draw();}));
      }
      row.append(mButton("افزودن "+label,()=>{hatch[key].push(null);draw();}));
     }
     for(const paint of hatch.paints){
      fields(row,paint,[["kind","بخش هاشور","text",["سرد","دوجزیی"]],["color","قلم رنگ"]]);
      row.append(mButton("حذف رنگ",()=>remove(hatch.paints,paint)));
     }
     row.append(mButton("افزودن رنگ هاشور",()=>{hatch.paints.push({kind:"سرد",color:""});draw();}));
     fields(row,hatch,[["cold_glass","گلاسبید سرد","checkbox"],["dual_glass","گلاسبید دوجزئی","checkbox"],["dual_lacquer","لاک دوجزئی","checkbox"]]);
    }else{
     for(const detail of item.details){
      const grid=mEl("div","manual-grid manual-line");
      fields(grid,detail,[["component","زیرردیف"],["color","رنگ"],["unit","واحد","text",["عدد","متر طول","متر مربع"]],["length_m","طول","number"],["count","تعداد","number"],...(detail.unit==="عدد"?[["unit_area_m2","مساحت هر عدد (مترمربع)","number"]]:[]),["width_m","عرض","number"],["factor","ضریب","number"],["lacquer","لاک","checkbox"],["glass_beads","گلاسبید","checkbox"]]);
      grid.append(mButton("حذف زیرردیف",()=>remove(item.details,detail)));row.append(grid);
     }
     row.append(mButton("افزودن زیرردیف",()=>{const word=(item.pattern||"").includes("کلمه");item.details.push({component:item.pattern,unit:word?"عدد":"متر طول",count:1,factor:1});draw();}));
    }
   }else{
    const grid=mEl("div","manual-grid");
    fields(grid,item,[["pay_method","روش اجرا","text",payTypes],["marking_type","نوع خط","text",axialMarkingTypes],["color","رنگ","text",["سفید","زرد"]],["material","قلم مصرفی"],["length_m","طول هر خط","number"],["line_count","تعداد خط","number"],["width_cm","عرض (سانتی‌متر)","number"],["filled_parts","قسمت پر","number"],["empty_parts","قسمت خالی","number"],["start_lat","عرض جغرافیایی شروع","number"],["start_lon","طول جغرافیایی شروع","number"],["end_lat","عرض جغرافیایی پایان","number"],["end_lon","طول جغرافیایی پایان","number"],["primer","پرایمر","checkbox"],["lacquer","لاک","checkbox"],["glass_beads","گلاسبید","checkbox"]]);
    row.append(grid);
   }
   row.append(mButton("حذف ردیف عملیات",()=>remove(items,item)));operations.append(row);
  }
 }
 draw();
 const save=mEl("button","button primary","ذخیره اصلاحات گزارش");save.type="submit";
 form.append(operations,mButton("افزودن ردیف عملیات",()=>{items.push(manual?{details:[]}:{marking_type:"ممتد",color:"سفید",width_cm:15,line_count:1});draw();}),status,save,mButton("انصراف",()=>form.remove()));
 form.onsubmit=async event=>{
  event.preventDefault();
  if(save.disabled)return;
  save.disabled=true;
  try{
   recalculateOperationReport(entry.kind,report);
   validateOperationReport(entry.kind,report,{legacy:!work});
   if(work){
    report.paint_rates=reportPaintRates(entry.kind,report,work.stock);
    const updated=await saveTechnicalWorkReport(work,report);
    centralWorkReports=centralWorkReports.map(row=>row.request_id===work.request_id?updated:row);
   }else{
    if(!LOCAL_DEMO&&!manual&&(report.server_id||remoteReportsCache.some(row=>row.id===report.id&&row.client_id===report.client_id))){
     const response=await fetch(API_BASE+"/api/reports/"+(report.server_id||report.id),{method:"PUT",headers:authHeaders({"Content-Type":"application/json"}),body:JSON.stringify(report)});
     const data=await response.json();
     if(!response.ok)throw Error(apiSaveError(data));
     Object.assign(report,data);
     remoteReportsCache=remoteReportsCache.map(row=>row.id===data.id?data:row);
    }
    const all=reviewRead();
    all[entry.key]={...entry,report,status:"pending",edited:true,updated:new Date().toISOString()};
    localStorage.setItem(reviewKey,JSON.stringify(all));
   }
   renderTechnical();
   showSaveFeedback("اصلاحات گزارش ذخیره شد.");
  }catch(error){status.textContent=error.message;showSaveFeedback(error.message,true);}
  finally{save.disabled=false;}
 };
 list.prepend(form);
 form.scrollIntoView({block:"start"});
}

function normalizeProject(value){
 return String(value??"").trim().toLowerCase().replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)%16));
}
function matchesProject(report,query){
 return !query.trim()||normalizeProject(projectCode(report))===normalizeProject(query);
}
function projectFilter(draw){
 const input=mEl("input");
 input.type="search";
 input.placeholder="همه پروژه‌ها";
 input.oninput=draw;
 return input;
}
function wageWorkbook(rows){
 const projectColumn=rows[0].indexOf("کد پروژه");
 const amountColumn=rows[0].length-1;
 const totals=new Map();
 for(const row of rows.slice(1)){
  const code=row[projectColumn];
  totals.set(code,(totals.get(code)||0)+row[amountColumn]);
 }
 return [
  {name:"خلاصه پروژه‌ها",rows:[["کد پروژه","مبلغ (ریال)"],...totals],totals:[1]},
  {name:"ریز دستمزد",rows,totals:[amountColumn]}
 ];
}
async function exportTechnicalReports(entries,panel){
 const reports=[["شماره گزارش","تاریخ","نوع اکیپ","اکیپ یا دستگاه","منطقه","کد پروژه","شماره قرارداد","وضعیت"]];
 const axial=[],manual=[];
 for(const {report:r,kind,status} of entries){
  reports.push([r.report_no||r.id,r.date||isoToJalali(r.report_date),kind==="manual"?"دستی":"محوری",
   r.crew||r.device_name,r.region,projectCode(r),contractNumber(r),status==="approved"?"تأیید شده":"در انتظار تأیید"]);
  (kind==="manual"?manual:axial).push(r);
 }
 try{
  await saveXlsxFile([{name:"فهرست گزارش‌ها",rows:reports},
   operationExportSheet("axial",axial,"عملیات محوری"),operationExportSheet("manual",manual,"عملیات دستی"),
   paintRatesSheet(entries)],"technical-reports.xlsx",panel);
 }catch(error){showSaveFeedback(error.message,true);}
}

function accountingWord(letter,report,headers,rows){
 const escape=value=>String(value??"").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
 function paragraph(value,title=false,cell=false){
  const font=title?"B Titr":"B Nazanin",size=cell?22:title?26:28;
  return `<w:p><w:pPr><w:bidi/><w:spacing w:after="${cell?40:140}"/><w:jc w:val="${cell?"center":"right"}"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:rtl/><w:lang w:bidi="fa-IR"/></w:rPr><w:t>${escape(typeof value==="number"?fa(value):value)}</w:t></w:r></w:p>`;
 }
 const text=[...letter.children, ...report.querySelectorAll("h3,p")].map(node=>paragraph(node.textContent,node.matches("h3,.subject"))).join("");
 const borders=["top","bottom","left","right","insideH","insideV"].map(edge=>`<w:${edge} w:val="single" w:sz="5" w:color="A3B5C8"/>`).join("");
 const table=[headers,...rows].map((row,i)=>`<w:tr><w:trPr><w:cantSplit/>${i===0?"<w:tblHeader/>":""}</w:trPr>${row.map(value=>`<w:tc><w:tcPr><w:tcW w:w="2300" w:type="dxa"/><w:shd w:fill="${i===0?"DCE7F4":i===rows.length?"FCE4CD":"FFFFFF"}"/></w:tcPr>${paragraph(value,i===0||i===rows.length,true)}</w:tc>`).join("")}</w:tr>`).join("");
 const mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document";
 return officeZip({
  "[Content_Types].xml":`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="${mime}.main+xml"/></Types>`,
  "_rels/.rels":'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  "word/document.xml":`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${text}<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="9200" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr><w:tblGrid>${'<w:gridCol w:w="2300"/>'.repeat(4)}</w:tblGrid>${table}</w:tbl><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1250" w:right="1300" w:bottom="1250" w:left="1300"/><w:bidi/></w:sectPr></w:body></w:document>`
 },mime);
}
