const warehouseStorageKey="roadmarking.warehouse.demo.v20";
const warehouseKinds={received:"دریافتی از انبار",consumed:"مصرفی",returned:"برگشتی به انبار"};
const receiptStatus={pending:"در انتظار بررسی اکیپ",disputed:"مغایرت · در انتظار دفتر فنی",approved:"تأیید شده",posted:"ثبت شده"};
const yesNo=value=>value?"بله":"خیر";

async function warehouseRequest(path,params,payload){
 const query=params?"?"+new URLSearchParams(params):"";
 const response=await fetch(API_BASE+"/api/warehouse/"+path+query,{
  method:payload?"POST":"GET",
  headers:authHeaders(payload?{"Content-Type":"application/json"}:{}),
  body:payload?JSON.stringify(payload):undefined
 });
 if(response.status===401){logout();throw Error("دوباره وارد سامانه شوید.");}
 const result=await response.json();
 if(!response.ok)throw Error(typeof result.detail==="string"?result.detail:"اطلاعات گردش انبار معتبر نیست.");
 return result;
}

function readDemoWarehouse(){
 return JSON.parse(localStorage.getItem(warehouseStorageKey)||'{"materials":[],"movements":[]}');
}
function warehouseKey(row){
 return JSON.stringify([row.crew_type,row.destination,row.project_code,row.material]);
}

async function warehouseData(params,kind){
 const warehouseOnly=currentUser()?.role==="warehouse";
 if(!LOCAL_DEMO){
  const [materials,movements,balances]=await Promise.all([
   warehouseRequest("materials"),
   warehouseRequest("movements",kind?{...params,kind}:params),
   warehouseOnly?[]:warehouseRequest("balances",params)
  ]);
  return {materials,movements,balances};
 }
 const data=readDemoWarehouse();
 const matches=data.movements.filter(row=>row.crew_type===params.crew_type&&row.destination===params.destination&&(!params.project_code||row.project_code===params.project_code));
 const visible=warehouseOnly?matches.filter(row=>row.kind==="received"&&row.actor_id===currentUser().id):matches;
 return {materials:data.materials,movements:visible.filter(row=>!kind||row.kind===kind).slice(-200).reverse(),balances:warehouseOnly?[]:demoBalances(matches)};
}

async function addWarehouseMaterial(payload){
 if(!LOCAL_DEMO)return warehouseRequest("materials",null,payload);
 const data=readDemoWarehouse();
 if(data.materials.some(item=>item.name===payload.name))throw Error("این قلم قبلاً تعریف شده است.");
 data.materials.push(payload);
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
}

async function addWarehouseMovement(payload){
 if(!LOCAL_DEMO)return warehouseRequest("movements",null,payload);
 const data=readDemoWarehouse();
 const key=warehouseKey(payload),pending=payload.kind==="received";
 const previous=demoBalances(data.movements).find(row=>warehouseKey(row)===key);
 const balance=pending?0:mRound(Number(previous?.balance||0)-Number(payload.quantity));
 if(balance<0)throw Error("موجودی این قلم برای اکیپ و پروژه کافی نیست.");
 data.movements.push({...payload,balance,status:pending?"pending":"posted",actor_id:currentUser().id,
  delivered_quantity:pending?payload.quantity:null,delivered_material:pending?payload.material:null,
  created_at:new Date().toISOString(),id:data.movements.length+1});
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
}

function renderWarehouse(initial={}){
 const panel=document.getElementById("warehouse-panel"),user=currentUser();
 panel.replaceChildren();
 const warehouseOnly=user.role==="warehouse";
 const canDeliver=["admin","warehouse"].includes(user.role);
 const canConsume=["admin","manager","supervisor","operator"].includes(user.role);
 const type=mEl("select");
 type.add(new Option("اکیپ دستی","manual"));
 type.add(new Option("ماشین محوری","axial"));
 type.value=initial.crew_type||(crewMode()==="manual"?"manual":"axial");
 const destination=mSelect([],"انتخاب اکیپ یا دستگاه");
 const project=projectFilter(()=>{});
 project.maxLength=120;
 project.value=initial.project_code==="—"?"":initial.project_code||"";
 const material=mSelect([],"انتخاب قلم");
 const message=mEl("p","manual-alert");
 message.setAttribute("role","status");
 const balances=mEl("div","warehouse-table"),history=mEl("div","warehouse-table");
 const exportButton=mButton("اکسل انبار",exportWarehouse);
 const filters=mEl("div","manual-grid");
 filters.append(mLabel("نوع اکیپ",type),mLabel("اکیپ یا دستگاه",destination),mLabel("فیلتر کد پروژه",project),mButton("نمایش / به‌روزرسانی",load));
 panel.append(mEl("h2",null,warehouseOnly?"ثبت رسید تحویل به اکیپ":"دریافتی و گردش اقلام اکیپ"),filters,message);
 const balanceHeaders=["کد پروژه","قلم","واحد","مانده"];
 const movementHeaders=["تاریخ","کد پروژه","قلم","واحد","نوع گردش","مقدار","مانده","وضعیت","شرح مغایرت","نظر دفتر فنی"];
 let current,loadNumber=0,loadedMaterials=[];
 const parameters=()=>({crew_type:type.value,destination:destination.value,project_code:normalizeProject(project.value)});
 const unitOf=name=>loadedMaterials.find(item=>item.name===name)?.unit||"";
 function fillDestinations(){
  const names=type.value==="manual"?[...new Set([...manualCrews,...(payRead().extraCrews||[])])]:Array.from(document.getElementById("device-name").options,o=>o.value).filter(Boolean);
  destination.replaceChildren(...names.map(name=>new Option(name,name)));
 }
 function applyData(data){
  const selected=material.value;
  current=data;
  loadedMaterials=data.materials;
  material.replaceChildren(new Option("انتخاب قلم",""),...loadedMaterials.map(item=>new Option(item.name+" ("+item.unit+")",item.name)));
  material.value=loadedMaterials.some(item=>item.name===selected)?selected:"";
  balances.replaceChildren(manualTable(balanceHeaders,balanceRows(data.balances)));
  if(warehouseOnly){
   history.replaceChildren(renderReceiptCards(data.movements,data.materials,load));
  }else{
   history.replaceChildren(renderReceiptCards(data.movements.filter(row=>row.kind==="received"&&["pending","disputed"].includes(row.status)),data.materials,load),
    manualTable(movementHeaders,movementRows(data.movements)));
  }
 }
 const balanceRows=items=>items.map(r=>[r.project_code,r.material,unitOf(r.material),Number(r.balance)]);
 const movementRows=items=>items.map(r=>[isoToJalali(r.created_at.slice(0,10)),r.project_code,r.material,unitOf(r.material),warehouseKinds[r.kind],Number(r.quantity),["pending","disputed"].includes(r.status)?"—":Number(r.balance),receiptStatus[r.status]||"ثبت شده",r.discrepancy_note,r.review_note]);
 async function load(){
  const request=++loadNumber;
  const params=parameters();
  exportButton.disabled=true;
  current=null;
  balances.replaceChildren();
  history.replaceChildren();
  if(!params.destination)return;
  message.textContent="در حال دریافت اطلاعات…";
  try{
   const data=await warehouseData(params);
   if(request!==loadNumber)return;
   applyData(data);
   exportButton.disabled=false;
   message.textContent=data.movements.length?"":"گردشی برای این انتخاب ثبت نشده است.";
  }catch(error){if(request===loadNumber)message.textContent=error.message;}
 }
 async function exportWarehouse(){
  if(!current)return;
  const snapshot=current,params=parameters();
  try{
   const all=[...snapshot.movements];
   if(LOCAL_DEMO){
    all.splice(0,all.length,...readDemoWarehouse().movements.filter(r=>r.crew_type===params.crew_type&&r.destination===params.destination&&(!params.project_code||r.project_code===params.project_code)).reverse());
   }else{
    let page=snapshot.movements;
    while(page.length===200){
     page=await warehouseRequest("movements",{...params,before_id:page.at(-1).id});
     all.push(...page);
    }
   }
   await saveXlsxFile([{name:"مانده اقلام",rows:[balanceHeaders,...balanceRows(snapshot.balances)]},{name:"گردش انبار",rows:[movementHeaders,...movementRows(all)]}],"warehouse.xlsx",panel);
  }catch(error){message.textContent=error.message;}
 }

 if(user.role==="admin"){
  const catalog=mEl("form","manual-grid"),name=mEl("input"),unit=mEl("input");
  name.required=unit.required=true;
  name.maxLength=120;
  unit.maxLength=32;
  const category=mEl("select");
  for(const [key,label] of [["other","سایر اقلام"],["cold","رنگ سرد"],["hot","رنگ گرم"],["dual","رنگ دوجزئی"]])category.add(new Option(label,key));
  const add=mEl("button","button secondary","تعریف قلم");
  catalog.append(mLabel("نام قلم جدید",name),mLabel("واحد سنجش",unit),mLabel("گروه قلم",category),add);
  catalog.onsubmit=async event=>{
   event.preventDefault();
   const payload={name:name.value.trim(),unit:unit.value.trim(),category:category.value};
   if(!payload.name||!payload.unit)return;
   add.disabled=true;
   try{await addWarehouseMaterial(payload);materialCatalogRequest=null;catalog.reset();await load();}catch(error){message.textContent=error.message;}finally{add.disabled=false;}
  };
  panel.append(catalog);
 }
 if(canDeliver||canConsume){
  const form=mEl("form","manual-grid"),code=mEl("input"),quantity=mInput(0,0.000001,0.000001),kind=mEl("select");
  if(canDeliver)kind.add(new Option("تحویل از انبار به اکیپ","received"));
  if(canConsume)for(const value of ["consumed","returned"])kind.add(new Option(warehouseKinds[value],value));
  code.required=quantity.required=true;
  code.maxLength=120;
  code.value=project.value;
  quantity.max="999999999.999999";
  const submit=mEl("button","button primary",warehouseOnly?"ثبت رسید تحویل":"ثبت گردش");
  form.append(mLabel("نوع ثبت",kind),mLabel("کد پروژه گردش",code),mLabel("قلم",material),mLabel("مقدار",quantity),submit);
  let pending;
  form.onsubmit=async event=>{
   event.preventDefault();
   const data={crew_type:type.value,destination:destination.value,project_code:normalizeProject(code.value),kind:kind.value,material:material.value,quantity:quantity.value};
   if(!data.destination||!data.project_code||!data.material)return;
   const fingerprint=JSON.stringify(data);
   if(pending?.fingerprint!==fingerprint)pending={fingerprint,id:globalThis.crypto?.randomUUID?.()||Date.now()+"-"+Math.random()};
   submit.disabled=true;
   try{
    await addWarehouseMovement({...data,request_id:pending.id});
    pending=null;
    quantity.value="";
    project.value=data.project_code;
    await load();
   }catch(error){message.textContent=error.message;}finally{submit.disabled=false;}
  };
  panel.append(form);
 }
 if(warehouseOnly)panel.append(mEl("h3",null,"رسیدهای ثبت‌شدهٔ شما"),history);
 else panel.append(mEl("h3",null,"مانده فعلی"),balances,mEl("h3",null,"آخرین ۲۰۰ گردش اکیپ"),history,exportButton);
 type.onchange=()=>{fillDestinations();load();};
 destination.onchange=load;
 project.onchange=load;
 fillDestinations();
 if(initial.destination&&Array.from(destination.options).some(option=>option.value===initial.destination))destination.value=initial.destination;
 load();
}

let materialCatalogRequest=null;
function materialCatalog(){
 if(LOCAL_DEMO)return Promise.resolve(readDemoWarehouse().materials);
 if(!API_BASE||!token()||!navigator.onLine)return Promise.resolve([]);
 materialCatalogRequest??=warehouseRequest("materials").catch(()=>{
  materialCatalogRequest=null;
  return [];
 });
 return materialCatalogRequest;
}

function axialMaterialCategory(method){
 if(method.includes("دوجزیی"))return "dual";
 if(method.includes("گرم")||method.includes("اکستروژن"))return "hot";
 return "cold";
}

function configureAxialMaterials(row){
 const method=row.querySelector(".pay-method"),color=row.querySelector(".line-color");
 const material=row.querySelector(".line-material");
 const primer=row.querySelector(".line-primer"),lacquer=row.querySelector(".line-lacquer"),glass=row.querySelector(".line-glass-beads");
 const glassLabel=glass.closest("label");
 const glassHint=mEl("small","material-hint");glassLabel.append(glassHint);
 let catalog=[];
 function refresh(){
  const category=axialMaterialCategory(method.value);
  const family={cold:"سرد",hot:"گرم",dual:"دوجزیی"}[category];
  const suggested="رنگ "+family+" "+color.value;
  const previous=material.value;
  const choices=[...new Set([suggested,...catalog.filter(item=>item.category===category).map(item=>item.name)])];
  material.replaceChildren(...choices.map(name=>new Option(name,name)));
  material.value=choices.includes(previous)?previous:suggested;
  const needsPrimer=category==="hot";
  glassHint.textContent=method.value?"پیشنهاد برای بازتاب شبانه":"";
  const canLacquer=category==="dual";
  primer.closest("label").hidden=!needsPrimer;
  primer.disabled=!needsPrimer;
  primer.checked=needsPrimer;
  lacquer.closest("label").hidden=!canLacquer;
  lacquer.disabled=!canLacquer;
  if(!canLacquer)lacquer.checked=false;
 }
 method.addEventListener("change",()=>{material.value="";refresh();});
 color.addEventListener("change",()=>{material.value="";refresh();});
 refresh();
 materialCatalog().then(items=>{catalog=items;const primerChoice=primer.checked;refresh();primer.checked=primerChoice;});
}

function mountWarehouseStock(root,crewType,destination,region){
 const details=mEl("details","stock-details"),content=mEl("div","warehouse-table");
 details.append(mEl("summary",null,"دریافتی انباردار و مانده اکیپ در پروژه"),content);
 root.replaceChildren(details);
 let revision=0;
 async function refresh(){
  const request=++revision;
  content.replaceChildren();
  if(!details.open||!currentUser())return;
  const code=projectCode({region:region.value});
  if(!destination.value||code==="—"){
   content.textContent="اکیپ یا دستگاه و منطقهٔ دارای کد پروژه را انتخاب کنید.";
   return;
  }
  content.textContent="در حال دریافت گردش انبار…";
  try{
   const data=await warehouseData({crew_type:crewType,destination:destination.value,project_code:normalizeProject(code)},"received");
   if(request!==revision)return;
   const units=new Map(data.materials.map(item=>[item.name,item.unit]));
   const balances=data.balances.map(row=>[row.material,units.get(row.material),Number(row.balance)]);
   const receipts=data.movements.filter(row=>row.kind==="received");
   content.replaceChildren(
    mEl("h4",null,"آخرین تحویل‌های انباردار"),
    receipts.length?renderReceiptCards(receipts,data.materials,refresh):mEl("p","hint","تحویلی در گردش‌های اخیر ثبت نشده است."),
    mEl("h4",null,"مانده جاری"),
    balances.length?manualTable(["قلم","واحد","مانده"],balances):mEl("p","hint","مانده‌ای ثبت نشده است.")
   );
  }catch(error){if(request===revision)content.textContent=error.message;}
 }
 details.ontoggle=refresh;
 destination.addEventListener("change",refresh);
 region.addEventListener("change",refresh);
 return refresh;
}

function demoBalances(movements){
 const balances=new Map();
 for(const movement of movements){
  if(["pending","disputed"].includes(movement.status))continue;
  const key=warehouseKey(movement);
  const delta=Number(movement.quantity)*(movement.kind==="received"?1:-1);
  balances.set(key,{...movement,balance:mRound((balances.get(key)?.balance||0)+delta)});
 }
 return [...balances.values()];
}

async function submitReceiptDecision(receipt,decision){
 if(!LOCAL_DEMO)return warehouseRequest("receipts/"+receipt.id+"/decision",null,decision);
 const data=readDemoWarehouse(),row=data.movements.find(item=>item.id===receipt.id);
 const office=decision.action==="finalize";
 if(!row||row.status!==(office?"disputed":"pending"))throw Error("این رسید قبلاً بررسی شده است.");
 if(decision.action==="dispute"){
  Object.assign(row,{status:"disputed",crew_quantity:decision.quantity,discrepancy_note:decision.note});
 }else{
  if(office)Object.assign(row,{quantity:decision.quantity,material:decision.material,review_note:decision.note});
  Object.assign(row,{status:"approved"});
  row.balance=demoBalances(data.movements).find(item=>warehouseKey(item)===warehouseKey(row))?.balance||0;
 }
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
}

function renderReceiptCards(receipts,materials,reload,office=false){
 const list=mEl("div","receipt-list");
 const canRespond=["admin","operator","manager","supervisor"].includes(currentUser()?.role);
 for(const receipt of receipts){
  const card=mEl("article","report-card manual-block"),unit=materials.find(item=>item.name===receipt.material)?.unit||"";
  const original=receipt.delivered_material||receipt.material;
  const deliveredUnit=materials.find(item=>item.name===original)?.unit||unit;
  card.append(
   mEl("h4",null,"رسید "+fa(receipt.id)+" | "+receipt.destination+" | "+receipt.project_code),
   mEl("p",null,"تحویل ثبت‌شده: "+original+" — "+fa(receipt.delivered_quantity??receipt.quantity)+" "+deliveredUnit),
   mEl("strong",null,receiptStatus[receipt.status]||"ثبت شده")
  );
  if(receipt.discrepancy_note)card.append(mEl("p",null,"مغایرت اکیپ: "+receipt.discrepancy_note+" | مقدار اعلامی: "+fa(receipt.crew_quantity)));
  if(receipt.review_note)card.append(mEl("p",null,"تأیید دفتر فنی: "+receipt.material+" — "+fa(receipt.quantity)+" "+unit+" | "+receipt.review_note));
  const error=mEl("p","manual-alert");
  async function submit(decision,button){
   button.disabled=true;
   error.textContent="";
   try{await submitReceiptDecision(receipt,decision);await reload();}
   catch(e){error.textContent=e.message;button.disabled=false;}
  }
  function correction(kind){
   const box=mEl("div","manual-grid"),final=kind==="finalize";
   const amount=mInput(final?Number(receipt.crew_quantity??receipt.quantity):0,0,0.000001);
   if(final&&receipt.crew_quantity!=null)amount.value=String(receipt.crew_quantity);
   amount.required=true;
   amount.max="999999999.999999";
   const note=mEl("textarea");note.required=true;note.maxLength=500;
   const material=mSelect(materials.map(item=>item.name),"انتخاب قلم");
   material.value=receipt.material;
   box.append(mLabel(final?"مقدار نهایی":"مقدار تحویل واقعی",amount),mLabel(final?"شرح اصلاح":"شرح مغایرت",note));
   if(final)box.prepend(mLabel("قلم نهایی",material));
   const save=mButton(final?"تأیید نهایی دفتر فنی":"ارسال مغایرت به دفتر فنی",()=>{
    if(!amount.reportValidity()||!note.reportValidity()||!note.value.trim()||(final&&!material.reportValidity()))return;
    submit({action:kind,quantity:amount.value,note:note.value.trim(),...(final?{material:material.value}:{})},save);
   });
   box.append(save);
   return box;
  }
  if(office&&receipt.status==="disputed")card.append(correction("finalize"));
  if(!office&&canRespond&&receipt.status==="pending"){
   const confirm=mButton("تأیید دریافتی",()=>submit({action:"accept"},confirm));
   const dispute=correction("dispute");dispute.hidden=true;
   card.append(confirm,mButton("ثبت مغایرت",()=>{dispute.hidden=!dispute.hidden;}),dispute);
  }
  card.append(error);list.append(card);
 }
 return list;
}

function renderReceiptReview(panel){
 const results=mEl("div"),project=projectFilter(()=>{});
 let version=0;
 async function load(){
  const request=++version;
  const code=normalizeProject(project.value);
  results.textContent="در حال دریافت مغایرت‌ها…";
  try{
   const [receipts,materials]=LOCAL_DEMO?
    [readDemoWarehouse().movements.filter(row=>row.status==="disputed"&&(!code||row.project_code===code)),readDemoWarehouse().materials]:
    await Promise.all([warehouseRequest("receipts/disputes",{project_code:code}),warehouseRequest("materials")]);
   if(request!==version)return;
   results.replaceChildren(receipts.length?renderReceiptCards(receipts,materials,load,true):mEl("p","hint","مغایرتی در انتظار بررسی نیست."));
  }catch(e){if(request===version)results.textContent=e.message;}
 }
 panel.append(mEl("h2",null,"مغایرت دریافتی انبار"),mLabel("کد پروژه",project),mButton("به‌روزرسانی",load),results);
 project.onchange=load;
 load();
}
