/* Manual crew prototype: independent local inventory and report ledger. */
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

function manualMeasurementGuide(name){
 const figure=mEl("figure","manual-measurement-guide");
 const canvas=mEl("canvas","manual-pattern-guide");
 canvas.width=680;canvas.height=324;
 canvas.style.cssText="display:block;width:340px;max-width:100%;height:auto;border-radius:8px";
 figure.style.cssText="margin:8px 0 14px";
 canvas.setAttribute("role","img");
 const ctx=canvas.getContext("2d");
 ctx.scale(2,2);
 ctx.fillStyle="#142548";ctx.fillRect(0,0,340,162);
 const paint="#f8fafc",measure="#ffbd72",sample="#81ddf5";
 function path(points,color,width=2,dash=[]){
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.beginPath();
  points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();ctx.setLineDash([]);
 }
 function label(value,x,y,color=measure){
  ctx.fillStyle=color;ctx.font="bold 13px sans-serif";ctx.textAlign="center";ctx.fillText(value,x,y);
 }
 function dimension(x1,y1,x2,y2,value,x,y,color=measure){
  const angle=Math.atan2(y2-y1,x2-x1);
  path([[x1,y1],[x2,y2]],color);
  for(const [a,b,d] of [[x1,y1,angle],[x2,y2,angle+Math.PI]]){
   path([[a+7*Math.cos(d-.55),b+7*Math.sin(d-.55)],[a,b],
    [a+7*Math.cos(d+.55),b+7*Math.sin(d+.55)]],color);
  }
  label(value,x,y,color);
 }
 let caption;
 if(name==="فلش هشتی"){
  path([[55,103],[160,40],[265,103]],paint,12);
  path([[157,38],[261,101]],measure,2,[5,4]);
  path([[165,25],[272,89]],measure,1,[3,3]);
  dimension(172,23,274,84,"طول یک شاخه",247,33);
  dimension(96,71,104,86,"عرض رنگ",66,65,sample);
  label("شاخهٔ ۱",99,122,paint);label("شاخهٔ ۲",222,122,paint);
  caption="متر را در امتداد هر شاخه بگیرید. عرض را عمود بر همان شاخه و فقط روی قسمت رنگ‌شده بگیرید. هر هشتی کامل دو شاخه دارد. شاخه‌هایی با طول یا عرض متفاوت را در ردیف جدا ثبت کنید.";
 }else if(name==="بلوک عابر پیاده"){
  ctx.fillStyle=paint;
  for(const x of [73,121,169,217])ctx.fillRect(x,36,23,74);
  dimension(49,36,49,110,"طول بلوک",57,131);
  dimension(73,24,96,24,"عرض ثابت ۵۰ سانتی‌متر",135,15,sample);
  label("۴ بلوک رنگ‌شده",165,145,paint);
  caption="طول یک بلوک را از ابتدا تا انتهای قسمت رنگ‌شده بگیرید و تعداد بلوک‌ها را بشمارید. فاصلهٔ خالی بین بلوک‌ها را حساب نکنید. عرض در فرم ۵۰ سانتی‌متر ثابت است.";
 }else if(name==="اکستروژن عرضی"){
  const left=64,top=54,right=293,bottom=113,block=22,gap=12;
  path([[left,top],[right,top],[right,bottom],[left,bottom],[left,top]],sample,1,[3,3]);
  ctx.fillStyle=paint;
  for(let y=59;y<110;y+=17)for(let x=left;x<right;x+=block+gap)ctx.fillRect(x,y,Math.min(block,right-x),9);
  dimension(left,131,right,131,"طول هر اجرا (متر)",178,151);
  dimension(50,top,50,bottom,"عرض (متر)",38,44,sample);
  dimension(left,46,left+block,46,"پر",75,35);
  dimension(left+block,39,left+block+gap,39,"خالی",94,24,sample);
  caption="طول یک اجرا را از ابتدا تا انتهای محدوده در امتداد تکرار لقمه‌ها و عرض آن را عمود بر طول بگیرید. «پر» طول روی رنگ یک لقمه است و «خالی» فاصله از لبهٔ همان لقمه تا لبهٔ لقمهٔ بعدی در همان امتداد است. پر و خالی را به سانتی‌متر و طول و عرض کل را به متر وارد کنید. تعداد اجراهای هم‌اندازه را برای همان آدرس ثبت کنید.";
 }else if(name==="ایستگاه اتوبوس و تاکسی"){
  const yellow="#ffcf54";
  path([[46,45],[294,45]],sample,5);
  label("جدول کنار خیابان",187,29,sample);
  path([[48,53],[48,109],[70,109]],yellow,5);
  path([[239,109],[290,109],[290,53]],yellow,5);
  path([[70,109],[239,109]],yellow,5,[18,12]);
  label("ایستگاه اتوبوس",171,83,yellow);
  dimension(75,131,92,131,"طول قسمت رنگ‌شده",101,153);
  dimension(110,131,122,131,"فاصلهٔ خالی",208,153,sample);
  dimension(306,53,306,109,"خط انتهایی",287,129);
  caption="خط زرد کنار ایستگاه را در امتداد رنگ اندازه بگیرید. برای خط منقطع، فقط طول قسمت‌های زرد را جمع کنید و فاصلهٔ خالی را در متراژ اجرا نیاورید. خطوط انتهایی را جدا طول بگیرید. عرض رنگ را عمود بر خط بگیرید. نوشتهٔ روی آسفالت در زیرالگوی «کلمه» جدا ثبت می‌شود.";
 }else if(name==="کانال"){
  ctx.fillStyle=paint;ctx.fillRect(31,35,213,22);ctx.fillRect(31,101,213,22);
  dimension(258,35,258,57,"۵۰ سانتی‌متر",295,49);
  dimension(258,57,258,101,"۱ متر خالی",293,84,sample);
  dimension(258,101,258,123,"۵۰ سانتی‌متر",295,118);
  dimension(31,137,244,137,"طول هر خط",138,156);
  caption="دو خط موازی با عرض ۵۰ سانتی‌متر اجرا می‌شوند. فاصلهٔ خالی یک متر را بین دو لبهٔ داخلی خطوط بگیرید. طول را در امتداد هر خط رنگ‌شده اندازه بگیرید. اگر هر دو خط هم‌اندازه‌اند، طول یک خط و تعداد ۲ را ثبت کنید.";
 }else if(name==="هاشور مثلث"){
  const outline=new Path2D();
  outline.moveTo(170,19);outline.lineTo(53,119);outline.lineTo(287,119);outline.closePath();
  ctx.fillStyle="#a62f37";ctx.fill(outline);
  path([[170,19],[53,119],[287,119],[170,19]],paint,1);
  ctx.save();ctx.clip(outline);
  for(const [y,span] of [[53,31],[77,60],[103,89]]){
   path([[170-span,y-10],[170,y],[170+span,y-10]],paint,6);
  }
  ctx.restore();
  dimension(170,19,170,119,"۲. ارتفاع",221,58,sample);
  dimension(53,135,287,135,"۱. طول قاعده",170,154);
  dimension(81,93,170,103,"۳. دو شاخهٔ نوار",67,76);
  dimension(170,103,259,93,"",0,0);
  caption="۱. قاعده را از یک سر ضلع پهن تا سر دیگر بگیرید. ۲. از وسط قاعده تا نوک، ارتفاع را عمود بر قاعده بگیرید. ۳. طول هر نوار سفید هشتی را در امتداد رنگ، از یک سر تا شکست و از شکست تا سر دیگر بگیرید. مجموع دو شاخه را برای همان نوار وارد کنید. همهٔ اندازه‌ها به متر هستند.";

 }else{
  const bed=[[31,69],[82,61],[136,69],[195,47],[252,44],[305,54],[305,115],[31,115]];
  const outline=new Path2D();
  bed.forEach(([x,y],i)=>i?outline.lineTo(x,y):outline.moveTo(x,y));
  outline.closePath();
  ctx.fillStyle="#a62f37";ctx.fill(outline);
  path([...bed,bed[0]],paint,1);
  ctx.save();ctx.clip(outline);
  const strips=[[[37,60],[57,116]],[[100,55],[124,116]],
   [[180,53],[208,115]],[[263,42],[298,116]]];
  for(const strip of strips)path(strip,paint,7);
  ctx.restore();
  dimension(31,130,305,130,"۱. طول کل بستر در امتداد مسیر",168,151);
  dimension(73,62,73,115,"۲. عرض نمونهٔ ۱",83,47,sample);
  dimension(147,65,147,115,"عرض نمونهٔ ۲",153,34,sample);
  dimension(180,53,208,115,"۳. طول نوار سفید",252,28);
  path([[218,32],[194,79]],measure,1,[3,3]);
  caption="۱. طول کل بستر قرمز را در امتداد مسیر، از ابتدای قطعه تا انتهای آن، اندازه بگیرید. ۲. عرض بستر قرمز را در چند نقطه عمود بر مسیر، از لبهٔ سمت سواره‌رو تا لبهٔ کنار جدول، بگیرید و هر عرض را جدا ثبت کنید. اگر عرض ناگهان تغییر می‌کند، قطعه را در محل تغییر جدا ثبت کنید و طول و عرض‌های هر قطعه را مستقل بگیرید. ۳. طول هر نوار سفید را از یک سر نوار تا سر دیگر در امتداد مورب خود نوار بگیرید و جدا ثبت کنید. عدد ۰٫۵ متر عرض ثابت نوار در فرم است. همهٔ اندازه‌ها را به متر وارد کنید.";

 }
 canvas.setAttribute("aria-label","راهنمای اندازه‌گیری "+name+"، "+caption);
 if(name==="ایستگاه اتوبوس و تاکسی"||name==="اکستروژن عرضی"){
  const photo=mEl("img");
  photo.src=name==="اکستروژن عرضی"?"transverse-extrusion.jpg":"bus-stop-pattern.jpg";
  photo.alt=name==="اکستروژن عرضی"?"نمونهٔ اجرای اکستروژن عرضی با لقمه‌های سفید":"نمونهٔ ایستگاه اتوبوس با خطوط زرد کنار جدول";
  photo.loading="lazy";
  photo.style.cssText="display:block;width:340px;max-width:100%;height:auto;margin:0 0 8px;border-radius:8px";
  figure.append(photo);
 }
 figure.append(canvas,mEl("figcaption","hint",caption));
 if(name==="هاشور سرد و دوجزیی"){
  figure.append(mEl("p","hint","نمونهٔ ثبت با عرض متغیر: طول کل ۱۰ متر، عرض‌های نمونه ۲ و ۳ متر، و طول یک نوار دوجزیی ۲ متر. با روش فعلی فرم، میانگین عرض ۲٫۵ متر و مساحت تقریبی کل بستر ۲۵ مترمربع است. پس از کسر ۱ مترمربع نوار، مساحت خالص سرد ۲۴ مترمربع می‌شود."));
 }

 return figure;
}

function manualPatternGuide(name){
 if(["فلش هشتی","بلوک عابر پیاده","هاشور مثلث","هاشور سرد و دوجزیی","اکستروژن عرضی","ایستگاه اتوبوس و تاکسی","کانال"].includes(name))return manualMeasurementGuide(name);
 const canvas=mEl("canvas","manual-pattern-guide");
 canvas.width=300;canvas.height=132;
 const label="نمای شماتیک "+name+(name==="خط پارک"?" در دو حالت L و T":"");
 canvas.setAttribute("role","img");
 canvas.setAttribute("aria-label",label);canvas.title=label;
 canvas.style.cssText="display:block;width:150px;max-width:100%;height:auto;margin:6px 0 10px;border-radius:8px";
 const ctx=canvas.getContext("2d");
 ctx.scale(2,2);
 ctx.fillStyle="#142548";ctx.fillRect(0,0,150,66);
 ctx.strokeStyle="#f8fafc";ctx.fillStyle="#ffab51";ctx.lineWidth=4;
 ctx.lineJoin="round";ctx.lineCap="round";
 function line(points,fill=false){
  ctx.beginPath();ctx.moveTo(...points[0]);points.slice(1).forEach(point=>ctx.lineTo(...point));
  if(fill){ctx.closePath();ctx.fill();}else ctx.stroke();
 }
 const rect=(x,y,w,h)=>ctx.fillRect(x,y,w,h);
 const text=value=>{ctx.font="bold 19px sans-serif";ctx.textAlign="center";ctx.fillText(value,75,40);};
 const chevron=y=>line([[38,y+12],[75,y],[112,y+12]]);
 const arrow=()=>line([[69,55],[69,32],[56,32],[75,12],[94,32],[81,32],[81,55]],true);
 const hatch=()=>{for(let x=28;x<=108;x+=16)line([[x,48],[x+14,18]]);};
 switch(name){
  case "فلش هشتی":case "سرعت‌کاه":chevron(17);chevron(35);break;
  case "قاب":ctx.strokeRect(26,15,98,36);break;
  case "محوری":for(let x=17;x<130;x+=40)rect(x,30,26,6);break;
  case "مثلث توپر":line([[36,50],[75,12],[114,50]],true);break;
  case "کاهنده":for(const [i,x] of [24,42,66,95,128].entries())rect(x,19+i*2,5,28-i*4);break;
  case "کلمه":case "کلمه ضد سرخوردگی":text("آهسته");break;
  case "فلش":case "فلش جهت نما":arrow();break;
  case "بلوک عابر پیاده":for(let x=26;x<=114;x+=22)rect(x,15,12,36);break;
  case "بستر سرد":case "بستر دوجزیی":rect(23,16,104,34);break;
  case "دوجزیی ضد سرخوردگی":
   rect(22,16,106,34);ctx.fillStyle="#142548";
   for(let x=29;x<125;x+=8)for(let y=22;y<48;y+=7){ctx.beginPath();ctx.arc(x,y,1.3,0,2*Math.PI);ctx.fill();}
   break;
  case "هاشور سرد و دوجزیی":case "هاشور سرد":case "هاشور دوجزیی":
   hatch();if(name!=="هاشور سرد")rect(23,46,105,6);break;
  case "هاشور مثلث":case "سرجزیره":
   line([[23,54],[127,54],[127,12],[23,54]]);
   for(const [x,y] of [[53,44],[71,36],[89,29],[107,22]])line([[x,51],[x+12,y]]);
   break;
  case "خط پارک":
   line([[23,14],[23,38],[53,38]]);
   line([[88,14],[126,14]]);line([[107,14],[107,38]]);
   ctx.font="bold 13px sans-serif";ctx.textAlign="center";
   ctx.fillText("L",36,56);ctx.fillText("T",107,56);
   break;
  default:return mEl("small","hint","طرح تصویری برای این الگوی سفارشی تعریف نشده است.");
 }
 return canvas;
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
function hatchMeasure(length,widths,strips,triangle=false,stripsOnly=false){
 if(stripsOnly){
  if(!triangle||!strips.length||strips.some(value=>!Number.isFinite(value)||value<=0))throw Error("طول دست‌کم یک نوار دوجزیی را وارد کنید.");
  const length=strips.reduce((sum,value)=>sum+value,0);
  return {width:0,coldLength:0,coldArea:0,dualLength:mRound(length),dualArea:mRound(length*.5)};
 }
 if(![length,...widths,...strips].every(Number.isFinite)||length<=0||!widths.length||widths.some(w=>w<=0)||strips.some(w=>w<=0)||(triangle?widths.length!==1:strips.length*.5>length))throw Error(triangle?"قاعده، ارتفاع و طول نوارهای سرجزیره را بررسی کنید.":"ابعاد هاشور معتبر نیست؛ مجموع نوارهای نیم‌متری نباید از طول کلی بیشتر باشد.");
 const width=widths.reduce((a,b)=>a+b,0)/widths.length,dualLength=strips.reduce((a,b)=>a+b,0),dualArea=dualLength*.5,coldArea=length*width*(triangle?.5:1)-dualArea;
 if(coldArea<0)throw Error("مساحت دوجزیی بیشتر از مساحت کل است.");
 return {width:mRound(width),coldLength:mRound(triangle?length:length-strips.length*.5),dualLength:mRound(dualLength),coldArea:mRound(coldArea),dualArea:mRound(dualArea)};
}
function initManual(){
 const root=document.getElementById("manual-panels");if(root.childElementCount)return;
 const user=currentUser();if(!user)return;
 const canWrite=["admin","operator","manager"].includes(user.role);
 const banner=mEl("div","workspace-banner manual-banner");const title=mEl("div");title.append(mEl("span","eyebrow","اکیپ دستی"),mEl("h2",null,"عملیات خط‌کشی دستی"),mEl("p",null,"مدیریت اقلام و محاسبه سطح عملیات"));const icon=mEl("div","crosswalk-symbol");icon.setAttribute("aria-hidden","true");banner.append(title,icon);root.append(banner);const panel=mEl("section","panel manual-entry-panel");panel.append(mEl("h2",null,"ثبت گزارش اکیپ دستی"),mEl("p","hint","برای هر محل اجرا، آدرس و الگو را یک‌بار وارد کنید و زیرالگوهای اجراشده را تکمیل کنید."));
 const f=mEl("form");const header=mEl("div","manual-grid");const crew=mSelect(registeredPeople("manager").map(person=>person.name),"انتخاب اکیپ"),region=mSelect(Array.from(document.getElementById("region").options).map(o=>o.value).filter(Boolean),"انتخاب منطقه"),supervisor=mSelect([],"انتخاب ناظر");
 const supervisors=registeredPeople("supervisor");
 supervisor.append(...supervisors.map(person=>new Option(person.name,String(person.id))));
 const officeSupervisor=()=>supervisors.find(person=>String(person.id)===supervisor.value);
 const lockCrew=()=>{
  if(user.role!=="manager")return;
  crew.replaceChildren(new Option(user.display_name,user.display_name));
  crew.disabled=true;
 };
 lockCrew();
 const date=mEl("input");date.value=jalaliToday();date.required=true;date.placeholder="۱۴۰۵/۰۹/۱۴";
 const workers=mSelect(["1","2","3","4","5"],"تعداد کارگر"),car=mEl("input");car.type="checkbox";car.className="lacquer-check";panel.append(mButton("دریافتی و مانده انبار اکیپ",()=>showWorkspaceTab("warehouse",{crew_type:"manual",destination:crew.value,region:region.value})));
 header.append(mLabel("تاریخ شمسی",attachManualCalendar(date)),mLabel("نام اکیپ",crew),mLabel("تعداد کارگر",workers),mLabel("سواری",car),mLabel("منطقه",region),mLabel("نام ناظر",supervisor));f.append(header);bindProject(region);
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
 let warehouseStock=null;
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
 const unitAreaLabel=mLabel("مساحت هر عدد (مترمربع)",unitArea);row.dataset.name=name;row.append(mEl("strong","component-title",name),manualPatternGuide(name));
 if(isCount){grid.append(mLabel("تعداد (عدد)",count),unitAreaLabel,mLabel("جمع متر مربع",area));}else{grid.append(mLabel(triangle?"طول قاعده (متر)":"طول هر خط (متر)",l),mLabel(triangle?"تعداد مثلث":"تعداد خط",count),mLabel(triangle?"ارتفاع (متر)":"عرض (متر)",w));if(!isBlock)grid.append(mLabel("ضریب",coef));grid.append(mLabel("جمع متر طول",linear),mLabel("جمع متر مربع",area));}
 const lacquerLabel=mLabel("اجرای لاک",lacquer);
 const countedDual=()=>isCount&&isDualManual({pattern},{color:paint.value,component:name});
 const updateCoating=()=>{
  unitArea.required=isCount&&(countedDual()||!manualWord(name));
  calc();
 };
 paint.onchange=updateCoating;paint.addEventListener("warehouse-color-options",updateCoating);
 grid.append(mLabel("نوع رنگ مصرفی",paint),lacquerLabel,mLabel("گلاسبید",glass));row.append(grid);container.append(row);
 const calc=()=>{const q=isCount?0:mRound(mNum(l)*mNum(count)),a=isCount?mRound(mNum(count)*mNum(unitArea)):mRound(q*mNum(w)*(isBlock?1:mNum(coef)));linear.value=q?fa(q):"—";area.value=a?fa(a):"—";row.dataset.area=String(a);total();};[l,count,w,coef,unitArea].forEach(el=>{el.oninput=calc;el.onchange=calc;});
 row.collect=()=>({component:name,unit:isCount?"عدد":triangle?"متر مربع":custom?.unit||saved?.unit||"متر طول",length_m:isCount?0:mNum(l),count:mNum(count),width_m:isCount?0:mNum(w),factor:isCount||isBlock?1:mNum(coef),total_m:isCount?0:mRound(mNum(l)*mNum(count)),...(isCount&&mNum(unitArea)>0?{unit_area_m2:mNum(unitArea)}:{}),area_m2:Number(row.dataset.area||0),paint_family:warehouseGroup(warehouseStock?.materials?.find(item=>item.name===paint.value)),lacquer:lacquer.checked,glass_beads:glass.checked,color:paint.value});
 refresh();if(saved){l.value=saved.length_m||"";count.value=saved.count||"";if(!isBlock){w.value=saved.width_m||"";if(w.tagName==="SELECT"&&!w.value&&saved.width_m){w.add(new Option(fa(saved.width_m*100)+" سانتی‌متر (قبلی)",String(saved.width_m)));w.value=String(saved.width_m);}}coef.value=triangle?.5:saved.factor||1;paint.dataset.savedColor=saved.color;refresh();paint.value=saved.color;lacquer.checked=!!saved.lacquer;glass.checked=!!saved.glass_beads;}updateCoating();
 }
 function hatch(container,saved,triangle=false){
 const box=mEl("div","manual-line manual-detail"),grid=mEl("div","manual-grid"),length=mInput(0),widths=mEl("div"),strips=mEl("div"),colors=mEl("div"),out=mEl("output");box.append(mEl("strong","component-title",triangle?"سرجزیره، بستر مسی سرد و نوار دوجزیی":"بستر سرد و نوار دوجزیی ۵۰ سانتی"),manualPatternGuide(triangle?"هاشور مثلث":"هاشور سرد و دوجزیی"),grid,widths,strips,colors,out);const elevation=mLabel(triangle?"ارتفاع از وسط قاعده تا نوک (متر)":"طول کلی بستر (متر)",length);grid.append(elevation);box.dataset.hatchForm="true";
 box.draftShape=()=>({widths:Array.from(widths.children,()=>0),strips:Array.from(strips.children,()=>0),
  paints:Array.from(colors.querySelectorAll("select"),p=>({kind:p.dataset.hatchKind})),length:0});container.append(box);
 const coldGlass=mEl("input"),dualGlass=mEl("input"),dualLacquer=mEl("input");
 for(const input of [coldGlass,dualGlass,dualLacquer]){input.type="checkbox";input.className="lacquer-check";}
 coldGlass.checked=!!saved?.cold_glass;
 dualGlass.checked=!!saved?.dual_glass;
 dualLacquer.checked=!!saved?.dual_lacquer;
 const coldBeads=mLabel("گلاسبید بخش سرد",coldGlass);
 grid.append(coldBeads,mLabel("گلاسبید بخش دوجزیی",dualGlass),mLabel("لاک بخش دوجزیی",dualLacquer));
 function addWidth(v=0){const r=mEl("div","manual-grid"),w=mInput(v);r.append(mLabel(triangle?"طول قاعده (متر)":"عرض نمونه بستر سرد (متر)",w));if(!triangle)r.append(mButton("حذف عرض",()=>{r.remove();calc();}));widths.append(r);w.oninput=calc;}
 function addStrip(v=0){const r=mEl("div","manual-grid"),w=mInput(v);r.append(mLabel(triangle?"مجموع طول دو شاخهٔ همین نوار (متر)":"طول نوار دوجزیی (متر)",w),mEl("span",null,"عرض ثابت: ۵۰ سانتی‌متر"),mButton("حذف نوار",()=>{r.remove();calc();}));strips.append(r);w.oninput=calc;calc();}
 function addColor(kind,value="",used=0){const r=mEl("div","manual-grid"),p=mSelect([],"انتخاب رنگ "+kind);p.className="manual-color";p.dataset.hatchKind=kind;p.required=false;r.append(mLabel(triangle&&kind==="سرد"?"رنگ مسی سرد بستر":"رنگ "+kind,p),mButton("حذف رنگ",()=>r.remove()));colors.append(r);if(value)p.dataset.savedColor=value;refresh();if(value)p.value=value;}
 if(!triangle)box.append(mButton("＋ افزودن عرض نمونه",()=>addWidth()));
 const mode=mEl("input");mode.type="checkbox";mode.checked=triangle&&saved?.strips_only===true;
 if(triangle)grid.prepend(mLabel("فقط نوار دوجزیی (بدون بستر مسی سرد)",mode));
 const coldColor=mButton("＋ رنگ سرد",()=>addColor("سرد"));
 box.append(mButton("＋ افزودن نوار دوجزیی",()=>addStrip()),coldColor,mButton("＋ رنگ دوجزیی",()=>addColor("دوجزیی")));
 function updateMode(){
  const hidden=mode.checked;
  for(const node of [elevation,widths,coldBeads,coldColor])node.hidden=hidden;
  for(const select of colors.querySelectorAll("select"))if(select.dataset.hatchKind==="سرد")select.parentElement.parentElement.hidden=hidden;
  calc();
 }
 mode.onchange=updateMode;
 function measure(){return hatchMeasure(mNum(length),Array.from(widths.querySelectorAll("input")).map(mNum),Array.from(strips.querySelectorAll("input")).map(mNum),triangle,mode.checked);}
 function calc(){try{const h=measure();box.dataset.area=String(mRound(h.coldArea+h.dualArea));out.value=(mode.checked?"":(triangle?"قاعده: ":"میانگین عرض: ")+fa(h.width)+" متر | مساحت خالص سرد: "+fa(h.coldArea)+" مترمربع | ")+"دوجزیی: "+fa(h.dualLength)+" متر طول / "+fa(h.dualArea)+" مترمربع";}catch(e){box.dataset.area="0";out.value=e.message;}total();}
 box.collect=()=>{const h=measure(),paints=Array.from(colors.children).map(r=>({kind:r.querySelector("select").dataset.hatchKind,color:r.querySelector("select").value})).filter(p=>p.color&&(!mode.checked||p.kind==="دوجزیی"));return {hatch:{...(mode.checked?{strips_only:true}:{}),length:mode.checked?0:mNum(length),widths:mode.checked?[]:Array.from(widths.querySelectorAll("input")).map(mNum),strips:Array.from(strips.querySelectorAll("input")).map(mNum),paints,cold_glass:coldGlass.checked,dual_glass:dualGlass.checked,dual_lacquer:dualLacquer.checked},details:[{component:"هاشور سرد",unit:"متر مربع",length_m:h.coldLength,count:1,width_m:h.width,factor:1,total_m:h.coldLength,area_m2:h.coldArea,color:paints.filter(p=>p.kind==="سرد").map(p=>p.color).join("، "),lacquer:false,glass_beads:coldGlass.checked},{component:"هاشور دوجزیی",unit:"متر طول",length_m:h.dualLength,count:1,width_m:.5,factor:1,total_m:h.dualLength,area_m2:h.dualArea,color:paints.filter(p=>p.kind==="دوجزیی").map(p=>p.color).join("، "),lacquer:dualLacquer.checked,glass_beads:dualGlass.checked}].filter(d=>d.area_m2>0)};};
 length.oninput=calc;if(saved){length.value=saved.length;(saved.widths.length?saved.widths:[0]).forEach(addWidth);(saved.strips||[]).forEach(addStrip);if(!saved.strips){addStrip();out.value="گزارش قدیمی: طول نوارها را دوباره وارد کنید.";}saved.paints.forEach(p=>addColor(p.kind,p.color,p.quantity));}else{addWidth();addColor("سرد");addColor("دوجزیی");}updateMode();
 }
 function operation(saved){const block=mEl("div","manual-block manual-operation"),g=mEl("div","manual-grid"),address=mEl("input"),pattern=mSelect(manualPatternOptions(),"انتخاب الگو"),parts=mEl("div"),guide=mEl("div");address.required=true;g.append(mLabel("آدرس",address),addressMarks(saved?.completion),mLabel("الگوی خط‌کشی",pattern));block.append(g,guide,parts,mButton("حذف عملیات",()=>{block.remove();total();}));operationRows.append(block);
 function build(old){parts.replaceChildren();guide.replaceChildren();if(["سرعت‌کاه","ایستگاه اتوبوس و تاکسی"].includes(pattern.value))guide.append(manualPatternGuide(pattern.value));if(pattern.value==="هاشور سرد و دوجزیی"||(pattern.value==="سرجزیره"&&(!old||old.hatch))){hatch(parts,old?.hatch,pattern.value==="سرجزیره");return;}for(const name of new Set([...manualSubpatterns(pattern.value),...(old?.details||[]).map(d=>d.component)]))detail(parts,pattern.value,name,old?.details.find(d=>d.component===name));total();}
 block.draftData=()=>({completion:addressStatus(g),address:address.value,pattern:pattern.value,details:[],
  hatch:parts.firstElementChild?.draftShape?.(),lines:Array.from(parts.children,part=>({
   name:part.dataset.name,values:readFields(part.querySelectorAll("input,select"))}))});
 block.restoreDraft=data=>{
  for(const part of parts.children){
   const line=data.lines.find(item=>item.name===part.dataset.name);
   if(!line)continue;
   const fields=part.querySelectorAll("input,select");
   restoreFields(fields,line.values);
  fields.forEach(field=>field.dispatchEvent(new Event(field.type==="checkbox"||field.tagName==="SELECT"?"change":"input")));
  }
 };
 pattern.className="manual-pattern";pattern.onchange=()=>build();block.collect=()=>{const base={completion:addressStatus(g),address:address.value.trim(),pattern:pattern.value};if(parts.firstElementChild?.dataset.hatchForm==="true")return {...base,...parts.firstElementChild.collect()};return {...base,details:Array.from(parts.children).map(e=>e.collect()).filter(d=>parts.children.length===1||d.color||(d.unit==="عدد"?d.count>0:d.length_m>0||d.width_m>0))};};if(saved){address.value=saved.address;pattern.value=saved.pattern;build(saved);}
 }
 ops.append(mEl("h3",null,"ردیف‌های عملیاتی"),operationRows,mButton("＋ افزودن عملیات",operation),sum);f.append(ops,status);const save=mEl("button","button primary save-report","✓ ثبت نهایی گزارش دستی");save.type="submit";f.append(save);panel.append(f);root.append(panel);
 const reportsPanel=mEl("section","panel manual-reports-panel"),cards=mEl("div");
 const filter=mSelect(["همه اکیپ‌ها",...registeredPeople("manager").map(person=>person.name)]);filter.value="همه اکیپ‌ها";filter.onchange=()=>render();const search=mEl("input");search.type="search";search.placeholder="نام اکیپ، تاریخ یا شماره گزارش";search.oninput=()=>render();
 const project=projectFilter(()=>render());const sort=reportSortSelect();sort.onchange=()=>render();const filtered=()=>[...new Map([...manualRead(),...centralWorkReports.filter(work=>work.crew_type==="manual").map(work=>work.report)].map(report=>[report.work_flow||report.id,report])).values()].filter(r=>matchesProject(r,project.value)&&(filter.value==="همه اکیپ‌ها"||r.crew===filter.value)&&reportSearch([r.crew,r.date,r.report_no,r.region],search.value));
 reportsPanel.append(mEl("h2",null,"گزارش‌های اکیپ دستی"),mLabel("فیلتر گزارش‌ها",filter),mLabel("کد پروژه",project),mLabel("جستجو",search),mLabel("گروه‌بندی و ترتیب",sort),mButton("خروجی اکسل",()=>exportManual(filtered())),cards);root.append(reportsPanel);
 const drafts=installDrafts({kind:"manual",form:f,save,listBefore:cards,header:[crew,date,workers,car,region,supervisor],
  destination:crew,date,region,stock:refreshWarehouseStock,reset:resetEdit,
  capture:()=>Array.from(operationRows.children,block=>block.draftData()),
  restore:items=>{
   lockCrew();operationRows.replaceChildren();
   for(const data of items){operation(data);operationRows.lastElementChild.restoreDraft(data);}
   total();
  }
 });
 root.refreshDrafts=drafts.refresh;
 async function exportManual(data){
  try{
   if(!data.length)throw Error("گزارشی برای خروجی وجود ندارد.");
   const fields=["opening","received","consumed","returned","balance"];
   const sheets=[operationExportSheet("manual",data),{name:"مشخصات گزارش",
    rows:[["شماره گزارش","تاریخ","اکیپ","منطقه","کد پروژه","شماره قرارداد","ناظر","تعداد کارگر","سواری","وضعیت آدرس‌ها","توضیحات"],
     ...data.map(r=>[r.report_no,r.date,r.crew,r.region,projectCode(r),contractNumber(r),r.supervisor,r.workers,yesNo(r.car),completionSummary(r),r.crew_notes||""])]},
    {name:"انبار",rows:[["شماره گزارش","قلم","قبلی","دریافتی","مصرف","برگشتی","مانده"],
     ...data.flatMap(r=>[...new Set(fields.flatMap(field=>Object.keys(r[field]||{})))].filter(name=>fields.some(field=>r[field]?.[name]))
      .map(name=>[r.report_no,name,...fields.map(field=>r[field]?.[name]??"—")]))]},
    paintRatesSheet(data,"manual")];
   await saveXlsxFile(sheets,"manual-roadmarking.xlsx",reportsPanel);
  }catch(error){showSaveFeedback(error.message,true);}
 }
 function resetEdit(){
  f.reset();lockCrew();date.value=jalaliToday();operationRows.replaceChildren();operation();
  status.textContent="";refresh();refreshWarehouseStock();render();
 }
 function render(){
  cards.replaceChildren();
  const shown=sortEntries(filtered(),sort.value);
  for(const report of shown){
   const work=centralWorkReports.find(item=>item.request_id===report.work_flow);
   const entry={kind:"manual",report,work};
   const actions=[["نمایش / چاپ",()=>openTechnicalReport(entry)],
    ["اکسل",()=>exportFullTechnicalReport(entry,reportsPanel)]];

   cards.append(reportSummary([report.date,report.crew,fa(report.report_no)+reportMark(report),report.region+" | "+projectCode(report)],actions));
  }
  groupReportRows(cards,shown,sort.value);
  if(!cards.children.length)cards.append(mEl("p","muted","گزارشی ثبت نشده است."));
 }

 crew.onchange=()=>{refresh();refreshWarehouseStock();};
 f.onsubmit=async e=>{
  e.preventDefault();
  if(save.disabled)return;
  save.disabled=true;
  try{
   if(!canWrite||!currentUser())throw Error("اجازه ثبت ندارید");
   jalaliToISO(date.value);
   const operations=Array.from(operationRows.children).map(o=>o.collect());
   const info={crew:crew.value,region:region.value,supervisor:officeSupervisor()?.name||supervisor.value,
    supervisor_id:officeSupervisor()?.id,date:date.value,workers:workers.value,operations};
   validateOperationReport("manual",info);
   const reports=manualRead();
   const record={...info,...drafts.fields(),id:Date.now(),report_no:nextReportNumber(),
    contract_number:contractNumber(info),project_code:projectCode(info).replace(/^—$/,""),
    workers:Number(workers.value),car:car.checked,received:{},consumed:{},returned:{},
    area:mRound(operations.flatMap(o=>o.details).reduce((s,d)=>s+d.area_m2,0))};
   await saveOperationWork("manual",record,drafts.reference());
   drafts.finish();
   reports.push(record);
   localStorage.setItem(manualKey(),JSON.stringify(manualRebuild(reports)));
   resetEdit();showWorkspaceTab("warehouse",{crew_type:"manual",destination:record.crew});
   showSaveFeedback("گزارش دستی ثبت نهایی شد.");
  }catch(err){status.textContent=err.message;showSaveFeedback(err.message,true);}
  finally{save.disabled=false;}
 };
 if(!canWrite){f.querySelectorAll("input,select,button").forEach(e=>e.disabled=true);f.hidden=true;}else{operation();}root.refreshReports=render;refresh();render();
}
