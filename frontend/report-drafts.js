"use strict";

function reportMark(r){
 return ["ناقص","تکمیلی"].includes(r.completion)?" • "+r.completion:"";
}

function readFields(fields){
 return Array.from(fields,field=>field.type==="checkbox"?field.checked:field.value);
}
function restoreFields(fields,values){
 Array.from(fields).forEach((field,index)=>{
  if(values[index]===undefined)return;
  if(field.type==="checkbox")field.checked=!!values[index];
  else field.value=values[index];
 });
}

function installDrafts({kind,form,save,listBefore,header,destination,date,region,capture,restore,reset,stock}){
 const manual=kind==="manual";
 const section=mEl("section","draft-editor"),notes=mEl("textarea");
 notes.maxLength=4000;notes.rows=3;notes.placeholder="شرح کار، موارد باقی‌مانده یا علت ناقص بودن گزارش";
 const marks=mEl("div","draft-marks"),choices=["ناقص","تکمیلی"].map(text=>{
  const input=mEl("input");input.type="checkbox";input.value=text;
  input.onchange=()=>{if(input.checked)for(const other of choices)if(other!==input)other.checked=false;};
  marks.append(mLabel(text,input));return input;
 });
 const fields=()=>({completion:choices.find(input=>input.checked)?.value||"",crew_notes:notes.value.trim()});
 const notice=mEl("strong","draft-notice"),list=mEl("section","draft-list");
 listBefore.before(list);
 const temporary=mButton("ثبت موقت",persist),cancel=mButton("انصراف از ویرایش",()=>{clear();reset();});
 cancel.hidden=true;
 section.append(notice,mEl("strong",null,"وضعیت گزارش"),marks,mLabel("توضیحات",notes),
  mEl("p","hint","ثبت موقت فقط برای شماست. پس از ثبت نهایی، امکان ویرایش برای اکیپ بسته می‌شود."),temporary,cancel);
 save.before(section);
 let active=null,version=0,dirty=false;
 const scope=()=>({crew_type:kind,destination:destination.value});
 const tab=name=>showWorkspaceTab(manual&&currentUser()?.role==="admin"?"manual-"+name:name);
 const demoKey=()=>"report-drafts."+currentUser().id+"."+kind;
 const demoRead=()=>JSON.parse(localStorage.getItem(demoKey())||"[]");
 form.addEventListener("input",()=>dirty=true);
 form.addEventListener("change",()=>dirty=true);
 function clear(){
  for(const key of Object.keys(workDrafts))if(JSON.parse(key)[0]===kind)delete workDrafts[key];
  active=null;dirty=false;notice.textContent="";cancel.hidden=true;
  choices.forEach(c=>c.checked=false);notes.value="";list.replaceChildren();list.hidden=true;version++;
 }
 async function persist(){
  if(save.disabled||!currentUser())return;
  const owner=currentUser().id;
  save.disabled=temporary.disabled=true;
  try{
   const snapshot={...fields(),header:readFields(header),date:date.value,region:region.value,
    destination:destination.value,operations:capture(),quantities:{...operationDraft(scope()).quantities}};
   const payload={crew_type:kind,request_id:active?.request_id,revision:active?.revision||0,snapshot};
   form.inert=true;
   if(LOCAL_DEMO){
    const saved=demoRead(),id=active?.request_id||"draft-"+crypto.randomUUID();
    if(active&&!saved.some(r=>r.request_id===id&&r.revision===active.revision))throw Error("پیش‌نویس تغییر کرده است.");
    localStorage.setItem(demoKey(),JSON.stringify([{request_id:id,revision:payload.revision+1,snapshot},...saved.filter(r=>r.request_id!==id)]));
   }else await warehouseRequest("report-drafts",null,payload);
   if(currentUser()?.id!==owner)return;
   clear();reset();tab("reports");showSaveFeedback("گزارش موقت ذخیره شد. از گزارش‌های من می‌توانید آن را ویرایش کنید.");
  }catch(error){showSaveFeedback(error.message,true);}
  finally{form.inert=false;save.disabled=temporary.disabled=false;}
 }
 async function open(row){
  if(save.disabled||((dirty||active)&&!confirm("اطلاعات ذخیره‌نشدهٔ فرم جایگزین شود؟")))return;
  clear();reset();
  const data=row.snapshot;
  active=row;
  restoreFields(header,data.header);
  region.updateProject?.();
  notes.value=data.crew_notes||"";
  choices.forEach(input=>input.checked=input.value===data.completion);
  workDrafts[workScopeKey(scope())]={id:row.request_id,quantities:destination.value===data.destination?{...data.quantities}:{}};
  notice.textContent="ویرایش گزارش موقت";cancel.hidden=false;
  tab("entry");form.inert=true;
  try{
   await stock();
   if(active!==row)return;
   restore(data.operations);dirty=false;
   form.scrollIntoView({block:"start"});
  }catch(error){showSaveFeedback(error.message,true);}
  finally{form.inert=false;}
 }
 async function refresh(){
  const user=currentUser(),ticket=++version;
  list.replaceChildren();list.hidden=true;
  if(!user||!["operator","admin",manual?"manager":"supervisor"].includes(user.role))return;
  try{
   const items=LOCAL_DEMO?demoRead():await warehouseRequest("report-drafts",{crew_type:kind});
   if(ticket!==version||currentUser()?.id!==user.id||!items.length)return;
   list.hidden=false;list.append(mEl("h3",null,"گزارش‌های موقت من ("+fa(items.length)+")"));
   for(const row of items){
    const data=row.snapshot,card=mEl("article","draft-card");
    card.append(mEl("strong",null,[data.date,data.destination,data.region].filter(Boolean).join(" | ")+reportMark(data)),
     mEl("p",null,data.crew_notes||data.operations?.[0]?.address||"بدون توضیحات"),mButton("ویرایش و تکمیل",()=>open(row)));
    list.append(card);
   }
  }catch(error){if(ticket===version){list.hidden=false;list.replaceChildren(mEl("p","manual-alert",error.message),mButton("دریافت دوبارهٔ پیش‌نویس‌ها",refresh));}}
 }
 function finish(){
  if(LOCAL_DEMO&&active)localStorage.setItem(demoKey(),JSON.stringify(demoRead().filter(r=>r.request_id!==active.request_id)));
  clear();
 }
 return {fields,finish,refresh,clear,temporary,reference:()=>active&&({request_id:active.request_id,draft_revision:active.revision})};
}

function axialDraftEditor(){
 const header=form.querySelectorAll("input[id],select[id]");
 const controls=row=>row.querySelectorAll("input,select");
 return installDrafts({kind:"axial",form,save:form.querySelector(".save-report"),header,
  listBefore:document.getElementById("reports"),date:document.getElementById("report-date"),
  destination:document.getElementById("device-name"),region:document.getElementById("region"),stock:refreshAxialWarehouse,
  capture:()=>Array.from(rows.children,row=>({values:readFields(controls(row)),address:row.querySelector(".address").value,
   gps:[row.dataset.startLat,row.dataset.startLon,row.dataset.endLat,row.dataset.endLon]})),
  restore:items=>{
   rows.replaceChildren();
   for(const item of items){
    addRow();const row=rows.lastElementChild;
    restoreFields(controls(row),item.values);
    for(const selector of [".pay-method",".line-color",".marking-type"])row.querySelector(selector).dispatchEvent(new Event("change"));
    restoreFields(controls(row),item.values);
    ["startLat","startLon","endLat","endLon"].forEach((key,i)=>{if(item.gps[i]!=null)row.dataset[key]=item.gps[i];});
    row.querySelector(".line-material").dispatchEvent(new Event("change"));
   }
   assignAxialSupervisor();updateTotals();
  },
  reset:()=>{form.reset();assignAxialSupervisor();document.getElementById("report-date").value=jalaliToday();
   rows.replaceChildren();addRow();refreshAxialWarehouse();updateTotals();}
 });
}
