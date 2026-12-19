const roleNames={admin:"مدیر اجرا",manager:"سراکیپ / مسئول خط‌کشی",supervisor:"ناظر",operator:"اپراتور",warehouse:"انبار",viewer:"مشاهده‌گر",technical:"کارشناس دفتر فنی",technical_lead:"سرپرست دفتر فنی"};
const workspaceNames={admin:"مدیر اجرا",technical:"دفتر فنی",axial:"اکیپ محوری",manual:"اکیپ دستی",warehouse:"انبار"};
const roleWorkspaces={admin:["admin","technical","axial","manual","warehouse"],manager:["manual"],supervisor:["axial"],
 operator:["axial","manual"],viewer:["axial","manual"],technical:["technical"],technical_lead:["technical"],warehouse:["warehouse"]};
const technicalPermissions={edit_reports:"ویرایش گزارش‌ها",approve_reports:"تأیید نهایی گزارش‌ها",review_returns:"بررسی و تأیید برگشتی مستقل",view_wages:"مشاهده دستمزد و کارانه"};
const rolePermissions={technical:technicalPermissions,technical_lead:technicalPermissions,warehouse:{
 warehouse_manual:"انبار اکیپ‌های دستی",warehouse_axial:"انبار ماشین‌های محوری",issue_receipts:"ثبت رسید تحویل",
 manage_materials:"تعریف قلم و بسته‌بندی",resolve_disputes:"تأیید مغایرت دریافتی"
}};
function accountCan(user,permission){
 return user?.role==="admin"||(Object.hasOwn(rolePermissions[user?.role]||{},permission)&&(user.permissions==null||user.permissions.includes(permission)));
}
function accountWorkspaces(user){
 const defaults=roleWorkspaces[user?.role]||[];
 return user?.role==="admin"||user?.workspace_access==null?defaults:defaults.filter(mode=>user.workspace_access.includes(mode));
}
function mountWorkspaceChoice(){
 const choice=document.getElementById("crew-mode"),selected=choice.value;
 choice.replaceChildren(...Object.entries(workspaceNames).map(([key,title])=>
  new Option(key==="axial"?"ناظر اجرا":title,key)));
 choice.value=selected||"axial";
}
let usersLoadSequence=0;
async function loadUsers(){
 const box=document.getElementById("user-list"),status=document.getElementById("user-list-status");
 const refresh=document.getElementById("refresh-users"),user=currentUser();
 if(user?.role!=="admin")return;
 if(LOCAL_DEMO||!API_BASE){
  status.textContent="برای تأیید کاربران و تغییر دسترسی‌ها، با حساب مدیر اجرا وارد نسخه متصل به سرور شوید.";
  return;
 }
 const sequence=++usersLoadSequence;
 const sessionToken=token();
 const isCurrent=()=>sequence===usersLoadSequence&&sessionToken===token();
 refresh.disabled=true;
 status.textContent="در حال دریافت کاربران…";
 try{
  const response=await fetch(API_BASE+"/api/admin/operators",{headers:authHeaders(),cache:"no-store"});
  if(!response.ok){
   if([401,403].includes(response.status))throw Error("برای مدیریت کاربران دوباره با حساب مدیر اجرا وارد شوید.");
   throw Error("دریافت فهرست کاربران انجام نشد. دوباره به‌روزرسانی کنید.");
  }
  const users=await response.json();
  if(!isCurrent())return;
  box.replaceChildren();
  const pending=users.filter(user=>!user.archived_at&&user.registration_pending);
  const existing=users.filter(user=>!user.archived_at&&!user.registration_pending);
  status.textContent=fa(pending.length)+" درخواست در انتظار تأیید";
  for(const [title,group,empty] of [
   ["درخواست‌های ثبت‌نام",pending,"درخواست جدیدی برای تأیید وجود ندارد."],
   ["حساب‌های موجود",existing,"حساب دیگری وجود ندارد."]
  ]){
   const section=mEl("section","user-group");
   section.append(mEl("h3",null,title));
   if(!group.length)section.append(mEl("p","hint",empty));
   for(const account of group)section.append(userAccessCard(account));
   box.append(section);
  }
 }catch(error){if(isCurrent())status.textContent=error.message||"ارتباط با سرور برقرار نشد.";}
 finally{if(isCurrent())refresh.disabled=false;}
}

function adminPasswordEditor(user){
 const panel=mEl("details","admin-password-editor"),form=mEl("form","manual-grid");
 const password=mEl("input"),repeat=mEl("input"),status=mEl("p","manual-alert");
 for(const input of [password,repeat]){
  input.type="password";input.required=true;input.minLength=10;input.maxLength=200;
  input.autocomplete="new-password";
 }
 password.oninput=repeat.oninput=()=>repeat.setCustomValidity("");
 status.setAttribute("role","status");
 const submit=mEl("button","button primary","ذخیره رمز جدید");submit.type="submit";
 form.onsubmit=async event=>{
  event.preventDefault();
  if(password.value!==repeat.value){
   repeat.setCustomValidity("تکرار رمز جدید یکسان نیست.");repeat.reportValidity();return;
  }
  if(!password.value.trim()){status.textContent="رمز جدید نمی‌تواند فقط فاصله باشد.";return;}
  submit.disabled=true;status.textContent="";
  try{
   const response=await fetch(API_BASE+"/api/admin/users/"+user.id,{
    method:"POST",headers:authHeaders({"Content-Type":"application/json"}),
    body:JSON.stringify({password:password.value})
   });
   if(!response.ok)throw Error(apiSaveError(await response.json()));
   form.reset();panel.open=false;showSaveFeedback("رمز عبور تغییر کرد.");
  }catch(error){status.textContent=error.message||"تغییر رمز انجام نشد.";}
  finally{submit.disabled=false;}
 };
 form.append(mLabel("رمز جدید (حداقل ۱۰ نویسه)",password),mLabel("تکرار رمز جدید",repeat),submit,status);
 panel.append(mEl("summary",null,"تغییر رمز عبور"),form);
 return panel;
}
function userAccessCard(user){
 const card=mEl("article","user-access-card");
 const header=mEl("div","section-title");
 header.append(mEl("strong",null,user.display_name+" ("+user.username+")"),
  mEl("span","hint",user.registration_pending?"در انتظار تأیید":user.active?"فعال":"غیرفعال"));
 card.append(header,adminPasswordEditor(user));
 if(user.role==="admin"){
  card.append(mEl("p","hint","مدیر اجرا · دسترسی کامل"));
  return card;
 }
 const select=mEl("select");
 select.replaceChildren(...Object.entries(roleNames).map(([role,title])=>new Option(title,role)));
 select.value=user.role;
 const scope=mEl("select");
 scope.add(new Option("پیش‌فرض نقش",""));
 scope.add(new Option("فقط گزارش‌های خودش","own"));
 scope.add(new Option("همه گزارش‌ها","all"));
 const modes=mEl("fieldset"),permissions=mEl("fieldset"),fields=mEl("div","user-access-fields");
 let modeInputs=[],permissionInputs=[];
 function choices(group,title,options,checked){
  group.replaceChildren(mEl("legend",null,title));
  return Object.entries(options).map(([key,label])=>{
   const input=mEl("input");input.type="checkbox";input.value=key;input.checked=checked(key);
   input.disabled=select.value==="admin";
   group.append(mLabel(label,input));
   return input;
  });
 }
 function syncOptions(){
  const role=select.value,unchanged=role===user.role;
  const options=Object.fromEntries(roleWorkspaces[role].map(mode=>[mode,workspaceNames[mode]]));
  modeInputs=choices(modes,"محیط‌های مجاز",options,mode=>!unchanged||accountWorkspaces(user).includes(mode));
  permissionInputs=choices(permissions,"اختیارات داخل محیط",rolePermissions[role]||{},key=>!unchanged||accountCan(user,key));
  permissions.hidden=!permissionInputs.length;
  const own=["manager","supervisor"].includes(role);
  scope.disabled=own||["admin","warehouse"].includes(role);
  scope.value=own?"own":unchanged?user.report_scope??"":"";
 }
 select.onchange=syncOptions;syncOptions();
 fields.append(mLabel("نقش کاربر",select),mLabel("گزارش‌های قابل مشاهده",scope),modes,permissions);
 const notice=mEl("p","manual-alert");
 notice.setAttribute("role","status");
 const actions=mEl("div","user-access-actions");
 const checked=inputs=>inputs.filter(input=>input.checked).map(input=>input.value);
 const settings=()=>({role:select.value,report_scope:scope.value||null,workspace_access:checked(modeInputs),permissions:checked(permissionInputs)});
 async function save(payload,archive=false){
  for(const button of actions.querySelectorAll("button"))button.disabled=true;
  notice.textContent="";
  try{
   const response=await fetch(API_BASE+"/api/admin/users/"+user.id+(archive?"/archive":""),{
    method:"POST",headers:authHeaders({"Content-Type":"application/json"}),body:JSON.stringify(payload)
   });
   if(!response.ok)throw Error(apiSaveError(await response.json()));
   await Promise.all([loadUsers(),loadReportPeople().catch(()=>{})]);
   assignAxialSupervisor();
   showSaveFeedback(archive?"کاربر حذف شد.":user.registration_pending&&payload.active?"ثبت‌نام تأیید شد و دسترسی‌ها ذخیره شدند.":"تنظیمات حساب ذخیره شد.");
  }catch(error){notice.textContent=error.message;showSaveFeedback(error.message,true);}
  finally{for(const button of actions.querySelectorAll("button"))button.disabled=false;}
 }
 const approval=user.registration_pending?"تأیید ثبت‌نام و ذخیره دسترسی‌ها":user.active?"غیرفعال‌کردن حساب":"فعال‌کردن حساب";
 actions.append(mButton(approval,()=>save(user.active?{active:false}:{...settings(),active:true})));
 if(!user.registration_pending)actions.prepend(mButton("ذخیره نقش و دسترسی‌ها",()=>save(settings())));
 const remove=mButton("حذف کاربر",()=>{
  if(confirm("حساب «"+user.display_name+"» حذف شود؟ سوابق گزارش‌ها حفظ می‌شوند."))save({},true);
 });
 remove.classList.add("danger");
 actions.append(remove);
 card.append(fields,actions,notice);
 return card;
}
function chooseMapPoint(row,kind){
 const overlay=document.createElement("div");overlay.style.cssText="position:fixed;inset:0;background:white;z-index:9999;display:flex;flex-direction:column;padding:10px;gap:8px;overflow:auto";document.body.append(overlay);
 const bar=document.createElement("div");bar.style.cssText="display:flex;gap:8px;flex-wrap:wrap";const btn=(t,f)=>{const b=document.createElement("button");b.type="button";b.textContent=t;b.onclick=f;bar.append(b);return b;};const info=document.createElement("p");const canvas=document.createElement("div");canvas.style.cssText="position:relative;overflow:hidden;flex:1;min-height:280px;background:#ddd;touch-action:none;direction:ltr";
 let lat=Number(row.dataset[kind+"Lat"]||35.6892),lon=Number(row.dataset[kind+"Lon"]||51.389),zoom=15,chosen=null,drag=null;
 const world=(a,b)=>{const n=256*2**zoom;return [(b+180)/360*n,(1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,a))*Math.PI/180))/Math.PI)/2*n];};
 const geo=(x,y)=>{const n=256*2**zoom;return [Math.atan(Math.sinh(Math.PI*(1-2*y/n)))*180/Math.PI,((x/n*360)%360+360)%360-180];};
 function draw(){canvas.replaceChildren();const [x,y]=world(lat,lon),w=canvas.clientWidth,h=canvas.clientHeight,n=2**zoom;const left=x-w/2,top=y-h/2;for(let i=Math.floor(left/256);i<=Math.floor((left+w)/256);i++)for(let j=Math.floor(top/256);j<=Math.floor((top+h)/256);j++){if(j<0||j>=n)continue;const img=document.createElement("img");img.src="https://tile.openstreetmap.org/"+zoom+"/"+((i%n+n)%n)+"/"+j+".png";img.style.cssText="position:absolute;width:256px;height:256px;pointer-events:none;left:"+(i*256-left)+"px;top:"+(j*256-top)+"px";img.draggable=false;canvas.append(img);}if(chosen){const [px,py]=world(...chosen);const pin=document.createElement("span");pin.textContent="📍";pin.style.cssText="position:absolute;font-size:30px;pointer-events:none;left:"+(px-left-15)+"px;top:"+(py-top-30)+"px";canvas.append(pin);}info.textContent=chosen?chosen.map(v=>v.toFixed(6)).join(", "):"برای انتخاب نقطه روی نقشه بزنید؛ برای حرکت نقشه را بکشید.";}
 canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);};canvas.onpointerup=e=>{if(!drag)return;const dx=e.clientX-drag[0],dy=e.clientY-drag[1];drag=null;const [x,y]=world(lat,lon);if(Math.hypot(dx,dy)>8){[lat,lon]=geo(x-dx,y-dy);}else{const r=canvas.getBoundingClientRect();chosen=geo(x+e.clientX-r.left-r.width/2,y+e.clientY-r.top-r.height/2);}draw();};
 btn("+",()=>{zoom=Math.min(19,zoom+1);draw();});btn("−",()=>{zoom=Math.max(3,zoom-1);draw();});btn("GPS گوشی",()=>{if(!navigator.geolocation){info.textContent="GPS در دسترس نیست";return;}navigator.geolocation.getCurrentPosition(p=>{lat=p.coords.latitude;lon=p.coords.longitude;chosen=[lat,lon];draw();},()=>{info.textContent="GPS در دسترس نیست؛ نقطه را دستی انتخاب کنید.";},{enableHighAccuracy:true,timeout:15000});});
 btn("ثبت نقطه",()=>{if(!chosen){info.textContent="ابتدا نقطه را انتخاب کنید.";return;}const [a,b]=chosen;row.dataset[kind+"Lat"]=String(a);row.dataset[kind+"Lon"]=String(b);row.querySelector(".gps-"+kind).value=a.toFixed(6)+", "+b.toFixed(6);overlay.remove();});btn("بازگشت",()=>overlay.remove());const credit=document.createElement("a");credit.href="https://www.openstreetmap.org/copyright";credit.target="_blank";credit.rel="noopener";credit.textContent="© OpenStreetMap contributors";overlay.append(bar,info,canvas,credit);if(row.dataset[kind+"Lat"])chosen=[lat,lon];requestAnimationFrame(draw);
}
function makeXlsx(workbook){
 const xml=value=>String(value??"").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
 function col(index){
  let name="";
  for(let i=index+1;i;i=Math.floor((i-1)/26))name=String.fromCharCode(65+(i-1)%26)+name;
  return name;
 }
 const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
 const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
 const pkg="http://schemas.openxmlformats.org/package/2006/relationships";
 const types="application/vnd.openxmlformats-officedocument.spreadsheetml";
 const sections=Array.isArray(workbook[0])?[{name:"گزارش",rows:workbook}]:workbook;
 const combined=[],styles=[],merges=[];
 let columns=1;
 for(const {rows} of sections)for(const row of rows)columns=Math.max(columns,row.length);
 for(const {name,rows,totals=[],spans=[]} of sections){
  if(!rows.length)continue;
  if(combined.length)combined.push([]);
  combined.push([name]);styles[combined.length-1]=1;
  if(columns>1)merges.push("A"+combined.length+":"+col(columns-1)+combined.length);
  const first=combined.length+2;
  for(const [index,row] of rows.entries()){
   styles[combined.length]=index===0?3:index%2===0?2:0;
   combined.push([...row]);
  }
  for(const [offset,column,count] of spans){
   const start=first+offset;
   merges.push(col(column)+start+":"+col(column)+(start+count-1));
   for(let i=1;i<count;i++)combined[start-1+i][column]="";
  }
  if(totals.length){
   const last=combined.length;
   styles[last]=3;
   combined.push(rows[0].map((_,i)=>i===0?"جمع کل":totals.includes(i)?{
    formula:last>=first?"SUM("+col(i)+first+":"+col(i)+last+")":"0",
    value:rows.slice(1).reduce((sum,r)=>sum+(typeof r[i]==="number"?r[i]:0),0)
   }:""));
  }
 }
 const sheets=[{name:"گزارش",rows:combined}];
 const files={
  "[Content_Types].xml":'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+types+'.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="'+types+'.styles+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="'+types+'.worksheet+xml"/>').join("")+'</Types>',
  "_rels/.rels":'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  "xl/workbook.xml":'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><bookViews><workbookView/></bookViews><sheets>'+sheets.map(({name},i)=>'<sheet name="'+xml(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>',
  "xl/_rels/workbook.xml.rels":'<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+'<Relationship Id="styles" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
  "xl/styles.xml":'<styleSheet xmlns="'+ns+'"><fonts count="3"><font><sz val="11"/><name val="Tahoma"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Tahoma"/></font><font><b/><sz val="11"/><color rgb="FF182554"/><name val="Tahoma"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF172454"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0F3FB"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE4CC"/></patternFill></fill></fills><borders count="2"><border/><border>'+["left","right","top","bottom"].map(side=>'<'+side+' style="thin"><color rgb="FFDCE2F0"/></'+side+'>').join("")+'</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4">'+[[0,0],[1,2],[0,3],[2,4]].map(([font,fill])=>'<xf numFmtId="0" fontId="'+font+'" fillId="'+fill+'" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2" wrapText="1"/></xf>').join("")+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
 };
 sheets.forEach(({rows:data},index)=>{
  const width=columns;
  const widths=Array.from({length:width},(_,i)=>{
   const size=data.reduce((max,row)=>Math.max(max,String(row[i]??"").length),0);
   return Math.max(12,Math.min(42,size+4));
  });
  const cols=widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join("");
  const body=data.map((row,i)=>{
   const style=styles[i]??0;
   const cells=Array.from({length:width},(_,j)=>{
    const value=row[j],attr=' r="'+col(j)+(i+1)+'" s="'+style+'"';
    if(value?.formula)return '<c'+attr+'><f>'+value.formula+'</f><v>'+value.value+'</v></c>';
    if(typeof value==="number"&&Number.isFinite(value))return '<c'+attr+'><v>'+value+'</v></c>';
    return '<c'+attr+' t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
   }).join("");
   const lines=widths.reduce((max,width,index)=>Math.max(max,...String(row[index]??"").split("\n").map(line=>Math.ceil(line.length/Math.max(1,width-4)))),1);
   const height=Math.min(180,Math.max(i===0?24:19,lines*16+3));
   return '<row r="'+(i+1)+'" ht="'+height+'" customHeight="1">'+cells+'</row>';
  }).join("");
  files["xl/worksheets/sheet"+(index+1)+".xml"]='<worksheet xmlns="'+ns+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+body+'</sheetData>' +(merges.length?'<mergeCells count="'+merges.length+'">'+merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join("")+'</mergeCells>':'')+'<pageMargins left="0.4" right="0.4" top="0.45" bottom="0.45" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="'+(width>7?'landscape':'portrait')+'" fitToWidth="1" fitToHeight="1"/></worksheet>';
 });
 return officeZip(files,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}
function officeZip(files,type){
 const enc=new TextEncoder();
 const parts=[],central=[];let offset=0,centralSize=0;const header=n=>{const b=new Uint8Array(n),d=new DataView(b.buffer);return {b,u16:(i,v)=>d.setUint16(i,v,true),u32:(i,v)=>d.setUint32(i,v>>>0,true)};};
 function crc(b){let c=-1;for(const x of b){c^=x;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^-1)>>>0;}
 for(const [name,value] of Object.entries(files)){const n=enc.encode(name),b=enc.encode(value),c=crc(b),h=header(30);h.u32(0,0x04034b50);h.u16(4,20);h.u32(14,c);h.u32(18,b.length);h.u32(22,b.length);h.u16(26,n.length);parts.push(h.b,n,b);const z=header(46);z.u32(0,0x02014b50);z.u16(4,20);z.u16(6,20);z.u32(16,c);z.u32(20,b.length);z.u32(24,b.length);z.u16(28,n.length);z.u32(42,offset);central.push(z.b,n);centralSize+=46+n.length;offset+=30+n.length+b.length;}
 const end=header(22);end.u32(0,0x06054b50);end.u16(8,Object.keys(files).length);end.u16(10,Object.keys(files).length);end.u32(12,centralSize);end.u32(16,offset);return new Blob([...parts,...central,end.b],{type});
}
async function saveXlsxFile(rows,name,target){
 return saveOfficeFile(makeXlsx(rows),name,target);
}
async function saveOfficeFile(blob,name,target){
 const format=name.endsWith(".docx")?"Word":"Excel";
 if(window.Capacitor?.isNativePlatform?.()){
  const fs=window.Capacitor.Plugins?.Filesystem,share=window.Capacitor.Plugins?.Share;
  if(!fs||!share)throw Error("این APK فاقد امکان ذخیره بومی است؛ نسخه جدید را نصب کنید.");
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(blob);});
  const result=await fs.writeFile({path:name,data,directory:"CACHE"});
  await share.share({title:"خروجی "+format,files:[result.uri],dialogTitle:"ذخیره یا ارسال "+format});
  return;
 }
 const old=target.querySelector(".xlsx-download");if(old)old.remove();const url=URL.createObjectURL(blob),link=document.createElement("a");link.className="button secondary xlsx-download";link.href=url;link.download=name;link.textContent="دانلود فایل "+format;target.prepend(link);link.click();setTimeout(()=>URL.revokeObjectURL(url),600000);
}

function renderAssignedReports(){
 const panel=document.getElementById("assigned-panel"),user=currentUser();
 panel.replaceChildren(mEl("h2",null,"گزارش‌های اکیپ‌های ارجاع‌شده به من"));
 const assigned=centralWorkReports.filter(work=>work.crew_type==="manual"&&work.report.supervisor_id===user.id);
 for(const work of assigned){
  const report=work.report;
  panel.append(reportSummary([report.date,report.crew,String(report.report_no)+reportMark(report),report.region],[
   ["نمایش",()=>previewManualReport(workReportCard(work))],
   ["چاپ / PDF",()=>previewManualReport(workReportCard(work),true)]
  ]));
 }
 if(!assigned.length)panel.append(mEl("p","hint","هنوز گزارشی به شما ارجاع نشده است."));
}

function showWorkspaceTab(tab,warehouseFilter){
 const user=currentUser(),nav=document.getElementById("workspace-tabs");
 if(!nav)return;
 const role=user?.role,admin=role==="admin",warehouseOnly=role==="warehouse",tech=technicalRole(role);
 const userManagement=document.getElementById("open-user-management");
 userManagement.hidden=!admin;
 userManagement.onclick=()=>showWorkspaceTab("admin");
 document.getElementById("refresh-users").onclick=loadUsers;
 const modes=accountWorkspaces(user);
 const mode=modes.includes(crewMode())?crewMode():modes[0];
 let moduleNav=document.getElementById("execution-workspaces");
 if(!moduleNav){
  moduleNav=mEl("nav","workspace-tabs");moduleNav.id="execution-workspaces";
  moduleNav.setAttribute("aria-label","محیط‌های مدیر اجرا");nav.before(moduleNav);
 }
 moduleNav.hidden=!admin;
 moduleNav.replaceChildren();
 if(admin){
  const sections=[["admin","admin"],["technical","technical"],["axial","entry"],["manual","manual-entry"],["warehouse","warehouse"]];
  const activeSection=({entry:"axial",reports:"axial","manual-entry":"manual","manual-reports":"manual"})[tab]||tab;
  for(const [area,key] of sections){
   const button=mButton(workspaceNames[area],()=>showWorkspaceTab(key));
   button.classList.toggle("active",area===activeSection);button.setAttribute("aria-pressed",String(area===activeSection));moduleNav.append(button);
  }
 }
 const manualMode=mode==="manual";
 const available=new Map();
 if(user){
  if(admin){
   available.set("entry","ثبت عملیات محوری");
   available.set("manual-entry","ثبت عملیات دستی");
   available.set("reports","گزارش محوری");
   available.set("manual-reports","گزارش دستی");
  }else if(!warehouseOnly&&!tech&&["manual","axial"].includes(mode)){
   if(["operator","manager","supervisor"].includes(role))available.set("entry","ثبت عملیات");
   available.set("reports","گزارش‌های من");
  }
  if(role==="supervisor"&&modes.includes("axial"))available.set("assigned","گزارش اکیپ‌های من");
  if(admin||modes.some(item=>["manual","axial","warehouse"].includes(item)))available.set("warehouse","انبار");
  if(modes.includes("technical"))available.set("technical","دفتر فنی");
  if(admin)available.set("admin","مدیر اجرا");
  if(!LOCAL_DEMO&&API_BASE&&(admin||role==="supervisor"))available.set("contract-tasks",admin?"ارجاع و پیگیری قراردادها":"پیگیری");
  if(!LOCAL_DEMO&&API_BASE)available.set("account","حساب کاربری");
 }
 if(!available.has(tab))tab=available.keys().next().value;
 for(const [key,label] of available){
  if(nav.querySelector('[data-tab="'+key+'"]'))continue;
  const button=mButton(label,()=>showWorkspaceTab(key));button.dataset.tab=key;nav.append(button);
 }
 for(const button of nav.querySelectorAll("button")){
  const key=button.dataset.tab;
  button.hidden=!available.has(key);
  if(!button.hidden)button.textContent=available.get(key);
  if(admin&&["admin","technical","warehouse","manual-entry","entry"].includes(key))button.hidden=true;
  button.classList.toggle("active",key===tab);
  button.setAttribute("aria-pressed",String(key===tab));
  button.onclick=()=>showWorkspaceTab(key);
 }
 nav.hidden=!user;
 const manualEntry=tab==="manual-entry"||(tab==="entry"&&manualMode&&!admin);
 const manualReports=tab==="manual-reports"||(tab==="reports"&&manualMode&&!admin);
 const axialEntry=tab==="entry"&&!manualEntry,axialReports=tab==="reports"&&!manualReports;
 const axial=document.getElementById("app-panels"),manual=document.getElementById("manual-panels");
 const techPanel=document.getElementById("technical-panels"),warehouse=document.getElementById("warehouse-panel"),adminPanel=document.getElementById("admin-panel");
 let assigned=document.getElementById("assigned-panel");
 if(!assigned){assigned=mEl("section","panel");assigned.id="assigned-panel";axial.after(assigned);}
 assigned.hidden=tab!=="assigned";if(!assigned.hidden)renderAssignedReports();
 const tasks=document.getElementById("contract-tasks-panel");
 tasks.hidden=tab!=="contract-tasks";
 if(tasks.hidden)tasks.replaceChildren();else renderContractTasks(tasks,admin);
 const account=document.getElementById("account-panel");if(account)account.hidden=tab!=="account";
 axial.hidden=!(axialEntry||axialReports);manual.hidden=!(manualEntry||manualReports);
 if(!manual.hidden)initManual();
 if(user && (axialEntry||manualEntry||tab==="contract-tasks"))loadRegionProjects();
 techPanel.hidden=tab!=="technical";if(!techPanel.hidden)renderTechnical();
 warehouse.hidden=tab!=="warehouse";
 if(warehouse.hidden)warehouse.replaceChildren();else renderWarehouse(warehouseFilter);
 document.getElementById("report-form").closest("section").hidden=!axialEntry;
 document.getElementById("reports").closest("section").hidden=!axialReports;
 const entry=manual.querySelector(".manual-entry-panel"),reports=manual.querySelector(".manual-reports-panel");
 if(entry)entry.hidden=!manualEntry;if(reports){reports.hidden=!manualReports;if(manualReports)manual.refreshReports?.();}
 if(axialEntry)refreshAxialWarehouse();
 if(manualReports)manual.refreshDrafts?.();
 if(axialReports)axialDrafts.refresh();
 adminPanel.hidden=tab!=="admin";if(!adminPanel.hidden)loadUsers();
 const creation=document.getElementById("manual-account-creation");
 const addUser=document.getElementById("open-account-creation");
 if(creation&&addUser){
  addUser.hidden=creation.hidden=LOCAL_DEMO;
  addUser.onclick=()=>{creation.open=true;document.getElementById("new-username").focus();};
  creation.ontoggle=()=>addUser.setAttribute("aria-expanded",String(creation.open));
 }
 const roleSelect=document.getElementById("new-role");
 if(![...roleSelect.options].some(option=>option.value==="technical_lead"))roleSelect.add(new Option(roleNames.technical_lead,"technical_lead"));
}

const reportPreviewCss=`
 *{box-sizing:border-box}
 body{font-family:"B Nazanin",Nazanin,Tahoma,Arial,sans-serif;font-size:10pt;color:#172146;direction:rtl;margin:0;padding:12px}
 @media print{body{padding:0}}
 td[rowspan]{vertical-align:middle}
 .accounting-letter{font-size:14pt;line-height:1.75}
 .accounting-letter h3,.accounting-letter .subject,th,h1,h2,h3,h4{font-family:"B Titr",Titr,"B Nazanin",Tahoma}
 h1,h2,h3,h4{break-after:avoid;color:#182554}
 h1,h2{font-size:15pt;margin:0 0 10px}
 table{width:100%;border-collapse:collapse;table-layout:fixed;margin:8px 0}
 thead{display:table-header-group}
 th,td{border:1px solid #aebec1;padding:4px;text-align:right;font-size:8.5pt;overflow-wrap:anywhere;vertical-align:top}
 th{background:#e9edf8;color:#182554}
 .preview-table-scroll{overflow-x:auto;margin:8px 0}
 .preview-table-scroll table{min-width:max(100%,var(--table-min-width));table-layout:auto;margin:0}
 .preview-table-scroll td:nth-child(2){min-width:9rem}
 .portrait{max-width:210mm;margin-inline:auto}
 @media print {
  .preview-table-scroll{overflow:visible}
  .preview-table-scroll table{min-width:0;width:100%;table-layout:fixed}
  .preview-table-scroll th,.preview-table-scroll td{font-size:7.5pt;padding:2px;min-width:0;word-break:normal;overflow-wrap:anywhere}
  .portrait .preview-table-scroll th,.portrait .preview-table-scroll td{font-size:6.5pt}
  .operation-wide th:first-child{width:4%}
  .operation-wide th:nth-child(2){width:14%}
 }
 tr,.sum{break-inside:avoid}
 .meta,.stock{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:8px 0}
 .meta div,.stock div,.sum{border:1px solid #aebec1;padding:5px;overflow-wrap:anywhere}
 .sum{font-weight:bold;margin:7px 0}
`;
function reportTableRows(table){
 return table.dataset.excelRows?JSON.parse(table.dataset.excelRows):
  Array.from(table.rows,row=>Array.from(row.cells,cell=>cell.textContent));
}
function showReportPreview(content){
 const overlay=mEl("div","print-overlay"),toolbar=mEl("div","print-toolbar");
 const frame=mEl("iframe","print-frame");
 const title=mEl("strong"),orientation=mEl("div","print-orientation");
 orientation.setAttribute("role","group");orientation.setAttribute("aria-label","جهت گزارش");
 let direction="landscape",printing=false;
 const print=mButton("چاپ افقی / ذخیره PDF",async()=>{
  if(printing||print.disabled)return;
  printing=true;print.disabled=true;
  const mode=direction;
  try{
   if(window.Capacitor?.isNativePlatform?.()&&window.Capacitor.getPlatform?.()==="android"){
    const printer=window.Capacitor.Plugins?.ReportPrint;
    if(!printer?.printReport)throw Error("برای چاپ با انتخاب جهت، نسخهٔ جدید APK را نصب کنید.");
    await printer.printReport({html:frame.srcdoc,orientation:mode});
   }else{
    frame.contentWindow.focus();
    frame.contentWindow.print();
   }
  }catch(error){showSaveFeedback(error.message||"چاپ در این دستگاه در دسترس نیست.",true);}
  finally{printing=false;print.disabled=false;}
 });
 const buttons=[["landscape","افقی"],["portrait","عمودی"]].map(([value,label])=>{
  const button=mButton(label,()=>{if(!printing)render(value);});
  return {value,label,button};
 });
 orientation.append(...buttons.map(item=>item.button));
 toolbar.append(title,orientation,print,mButton("بستن",()=>overlay.remove()));
 const clone=content.cloneNode(true);clone.hidden=false;clone.removeAttribute("hidden");
 clone.querySelectorAll("button,a").forEach(element=>element.remove());
 for(const table of clone.querySelectorAll("table")){
  const rows=reportTableRows(table);
  const headings=rows[0]||[];
  if(headings.length<=7)continue;
  const scroll=mEl("div","preview-table-scroll");
  scroll.tabIndex=0;
  scroll.setAttribute("role","region");
  scroll.setAttribute("aria-label",table.dataset.sheetName||"جدول قابل پیمایش");
  scroll.style.setProperty("--table-min-width",Math.max(800,headings.length*77)+"px");
  if(headings[0]==="ردیف"&&headings[1]==="آدرس")scroll.classList.add("operation-wide");
  table.replaceWith(scroll);
  scroll.append(table);
 }
 let generation=0;
 function render(mode){
  direction=mode;
  const turn=++generation;
  for(const item of buttons){
   item.button.setAttribute("aria-pressed",String(item.value===mode));
   if(item.value===mode){
    title.textContent="پیش‌نمایش A4 "+item.label;
    print.textContent="چاپ "+item.label+" / ذخیره PDF";
   }
  }
  frame.title=title.textContent;
  print.disabled=true;
  frame.onload=()=>{
   if(turn!==generation)return;
   print.disabled=false;
  };
  frame.srcdoc='<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8"><title>گزارش خط‌کشی</title><style>@page{size:A4 '+mode+';margin:11mm}'+reportPreviewCss+'</style></head><body class="'+mode+'">'+clone.outerHTML+'</body></html>';
 }
 overlay.append(toolbar,frame);document.body.append(overlay);
 render(content.querySelector(".accounting-letter")?"portrait":"landscape");
}
function previewManualReport(card){
 const report=mEl("section");
 report.append(mEl("h2",null,"گزارش عملیات خط‌کشی"),card.cloneNode(true));
 report.lastElementChild.hidden=false;
 showReportPreview(report);
}
async function shareManualText(card){const clone=card.cloneNode(true);clone.querySelectorAll("button,a").forEach(e=>e.remove());const text=clone.innerText||clone.textContent;try{if(window.Capacitor?.isNativePlatform?.()&&window.Capacitor.Plugins?.Share)await window.Capacitor.Plugins.Share.share({title:"گزارش خط‌کشی",text});else if(navigator.share)await navigator.share({title:"گزارش خط‌کشی",text});else if(navigator.clipboard)await navigator.clipboard.writeText(text);else alert("اشتراک در این دستگاه در دسترس نیست.");}catch(e){alert(e.message||"اشتراک انجام نشد.");}}

function nextReportNumber(){const key="roadmarking.report.sequence.v13";const n=Math.max(140500,Number(localStorage.getItem(key))||0)+1;localStorage.setItem(key,String(n));return n;}
function reportSearch(values,query){const norm=v=>String(v??"").replace(/[۰-۹]/g,x=>"۰۱۲۳۴۵۶۷۸۹".indexOf(x)).replace(/[٠-٩]/g,x=>"٠١٢٣٤٥٦٧٨٩".indexOf(x)).replace(/ي/g,"ی").replace(/ك/g,"ک").trim().toLowerCase();return norm(query).split(/\s+/).every(q=>norm(values.join(" ")).includes(q));}
function reportSummary(values,actions){const row=document.createElement("article");row.className="report-summary";const meta=document.createElement("div");meta.className="summary-meta";["تاریخ","اکیپ","شماره گزارش","منطقه"].forEach((label,i)=>{const cell=document.createElement("div"),small=document.createElement("small"),strong=document.createElement("strong");small.textContent=label;strong.textContent=values[i]||"—";cell.append(small,strong);meta.append(cell);});const buttons=document.createElement("div");buttons.className="summary-actions";for(const [name,fn] of actions){const b=document.createElement("button");b.type="button";b.className="button secondary";b.textContent=name;b.onclick=fn;buttons.append(b);}row.append(meta,buttons);return row;}

let saveFeedbackTimer;
function showSaveFeedback(message,failed=false){
 let notice=document.getElementById("save-feedback");
 if(!notice){
  notice=document.createElement("div");notice.id="save-feedback";notice.className="save-feedback";document.body.append(notice);
 }
 notice.setAttribute("role",failed?"alert":"status");
 notice.dataset.failed=String(failed);
 notice.textContent=message;
 notice.hidden=false;
 clearTimeout(saveFeedbackTimer);
 if(!failed)saveFeedbackTimer=setTimeout(()=>{notice.hidden=true;},4800);
}
function apiSaveError(data){
 if(typeof data?.detail==="string")return data.detail;
 if(Array.isArray(data?.detail))return data.detail.map(issue=>issue.loc.slice(1).map(part=>typeof part==="number"?part+1:part).join(" / ")+" · "+issue.msg).join(" | ");
 return "ثبت در سرور انجام نشد. دوباره تلاش کنید.";
}
document.addEventListener("invalid",event=>{
 const input=event.target;
 const label=input.labels?.[0]?.firstChild?.textContent?.trim()||input.getAttribute("aria-label")||"فیلد مشخص‌شده";
 const row=input.closest(".operation-row");
 const prefix=row?"ردیف "+fa([...row.parentElement.children].indexOf(row)+1)+" — ":"";
 showSaveFeedback(prefix+label+" — "+(input.validity.valueMissing?"این فیلد را تکمیل کنید.":"مقدار واردشده معتبر نیست."),true);
},true);
document.addEventListener("submit",()=>{
 const notice=document.getElementById("save-feedback");
 if(notice)notice.hidden=true;
},true);

function recalculateOperationReport(kind,report){
 if(kind==="manual"){
  for(const [index,operation] of report.operations.entries()){
   if(operation.hatch){
    const h=operation.hatch;
    try{
     const paints=h.strips_only?h.paints.filter(p=>p.kind==="دوجزیی"):h.paints;
     if(paints.some(p=>!p.color))throw Error("قلم رنگ هاشور را مشخص کنید.");
     const m=hatchMeasure(h.length,h.widths,h.strips,operation.pattern==="سرجزیره",h.strips_only===true);
     operation.details=[
      {component:"هاشور سرد",unit:"متر مربع",length_m:m.coldLength,width_m:m.width,area_m2:m.coldArea,glass_beads:!!h.cold_glass,lacquer:false,kind:"سرد"},
      {component:"هاشور دوجزیی",unit:"متر طول",length_m:m.dualLength,width_m:.5,area_m2:m.dualArea,glass_beads:!!h.dual_glass,lacquer:!!h.dual_lacquer,kind:"دوجزیی"}
     ].filter(row=>row.area_m2>0).map(({kind,...row})=>({...row,count:1,factor:1,total_m:row.length_m,color:paints.filter(p=>p.kind===kind).map(p=>p.color).join("، ")}));
    }catch(error){throw Error("ردیف "+fa(index+1)+"، "+error.message);}
   }else for(const row of operation.details){
    row.total_m=row.unit==="عدد"?0:mRound(row.length_m*row.count);
    row.area_m2=row.unit==="عدد"?mRound(row.count*(row.unit_area_m2||0)):mRound(row.total_m*row.width_m*row.factor);
   }
  }
  report.area=mRound(report.operations.flatMap(o=>o.details).reduce((sum,d)=>sum+d.area_m2,0));
 }else for(const item of report.items){
  if(item.marking_type==="ممتد"){item.filled_parts=1;item.empty_parts=0;}
  const measured=axialMarkingMeasure(item);
  Object.assign(item,{total_length_m:measured.total,effective_length_m:measured.useful,fill_ratio:measured.total?measured.useful/measured.total:0});
 }
}
function validateOperationReport(kind,report,{legacy=false}={}){
 const manual=kind==="manual",errors=[];
 const present=value=>typeof value==="string"&&!!value.trim();
 const positive=value=>Number.isFinite(value)&&value>0;
 const whole=value=>Number.isInteger(value)&&value>0;
 const nonnegative=value=>Number.isFinite(value)&&value>=0;
 for(const [key,label] of [["region","منطقه"],...(manual?[["crew","اکیپ"],["supervisor","ناظر"]]:[["device_name","دستگاه"],["operator","اپراتور"],["supervisor_name","ناظر"]])]){
  if(!present(report[key]))errors.push(label+" را مشخص کنید.");
 }
 if(manual){
  try{jalaliToISO(report.date);}catch{errors.push("تاریخ شمسی معتبر وارد کنید.");}
  if(report.workers==null||report.workers===""||!Number.isInteger(Number(report.workers))||Number(report.workers)<0)errors.push("تعداد کارگر را وارد کنید.");
 }else if(!/^\d{4}-\d{2}-\d{2}$/.test(report.report_date)||!Number.isFinite(Date.parse(report.report_date))||new Date(report.report_date).toISOString().slice(0,10)!==report.report_date)errors.push("تاریخ گزارش معتبر نیست.");
 const items=manual?report.operations:report.items;
 if(!items?.length)errors.push("حداقل یک ردیف عملیات وارد کنید.");
 for(const [index,row] of (items||[]).entries()){
  const missing=[];
  if(!present(row.address))missing.push("آدرس");
  if(manual){
   if(!present(row.pattern))missing.push("الگو");
   if(!row.details?.length)missing.push("زیرردیف عملیات");
   for(const [i,d] of (row.details||[]).entries()){
    const names=[];
    if(!present(d.component))names.push("عنوان");
    if(!["عدد","متر طول","متر مربع"].includes(d.unit))names.push("واحد");
    if(!present(d.color))names.push("قلم رنگ");
    if(!whole(d.count))names.push("تعداد");
    if(d.unit==="عدد"&&(isDualManual(row,d)||(!legacy&&!manualWord(d.component)))&&!positive(d.unit_area_m2))names.push("مساحت هر عدد (مترمربع)");
    if(d.unit!=="عدد"&&((!row.hatch&&!positive(d.length_m))||!positive(d.width_m)||!positive(d.factor)))names.push("طول، عرض و ضریب");
    if(names.length)missing.push("زیرردیف "+fa(i+1)+" ("+names.join("، ")+")");
   }
  }else{
   if(!payTypes.includes(row.pay_method))missing.push("روش اجرا");
   if(!axialMarkingTypes.includes(row.marking_type))missing.push("نوع خط");
   if(!["سفید","زرد"].includes(row.color))missing.push("رنگ خط");
   if(!legacy&&!present(row.material))missing.push("قلم رنگ از انبار");
   if(!positive(row.length_m))missing.push("طول هر خط");
   if(!whole(row.line_count)||row.line_count>10000)missing.push("تعداد خط");
   if(isTransverseExtrusion(row)){
    if(!whole(row.width_cm)||row.width_cm>100000)missing.push("عرض هر اجرا");
    if(row.marking_type!=="منقطع")missing.push("نوع خط منقطع برای اکستروژن عرضی");
    if(!row.material?.includes("اسکرید"))missing.push("قلم رنگ گرم اسکرید");
   }else if(![15,20].includes(row.width_cm))missing.push("عرض ۱۵ یا ۲۰ سانتی‌متر");
   if(row.marking_type!=="ممتد"&&(!positive(row.filled_parts)||!nonnegative(row.empty_parts)))missing.push("قسمت پر مثبت و قسمت خالی معتبر");
   if([["start_lat",90],["end_lat",90],["start_lon",180],["end_lon",180]].some(([key,max])=>row[key]!=null&&Math.abs(row[key])>max))missing.push("مختصات جغرافیایی");
  }
  if(missing.length)errors.push("ردیف "+fa(index+1)+" — "+missing.join("، "));
 }
 if(legacy){
  const materials=manual?manualMaterials:["white","yellow","thinner"];
  for(const key of materials){
   const [opening,received,consumed,returned]=["opening","received","consumed","returned"].map(name=>(manual?report[name]?.[key]:report[key+"_"+name])??0);
   if(![opening,received,consumed,returned].every(nonnegative)||opening+received<consumed+returned)errors.push("مقدار یا مانده قلم "+({white:"سفید",yellow:"زرد",thinner:"تینر"}[key]||key)+" نامعتبر است.");
   else if(manual)(report.balance??={})[key]=mRound(opening+received-consumed-returned);
   else report[key+"_balance"]=mRound(opening+received-consumed-returned);
  }
 }
 if(errors.length)throw Error(errors.join("\n"));
}
