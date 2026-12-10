const warehouseStorageKey="roadmarking.warehouse.demo.v20";
const warehouseKinds={received:"دریافتی از انبار",consumed:"مصرفی",returned:"برگشتی به انبار"};
const receiptStatus={pending:"در انتظار بررسی دفتر فنی",return_pending:"برگشتی در انتظار تأیید دفتر فنی",disputed:"مغایرت · در انتظار دفتر فنی",approved:"تأیید شده",posted:"ثبت شده"};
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
 return JSON.stringify([row.crew_type,row.destination,row.material]);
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
 const matches=data.movements.filter(row=>row.crew_type===params.crew_type&&row.destination===params.destination);
 const visible=warehouseOnly?matches.filter(row=>row.kind==="received"&&row.actor_id===currentUser().id):matches;
 return {materials:data.materials,movements:visible.filter(row=>(!kind||row.kind===kind)&&(!params.region||row.region===params.region)).slice(-200).reverse(),balances:warehouseOnly?[]:demoBalances(matches)};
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
 const retry=data.movements.find(row=>row.request_id===payload.request_id);
 if(retry)return retry;
 const key=warehouseKey(payload),pending=payload.kind==="returned";
 const previous=demoBalances(data.movements).find(row=>warehouseKey(row)===key);
 const delta=Number(payload.quantity)*(payload.kind==="received"?1:-1);
 const balance=mRound(Number(previous?.balance||0)+delta);
 if(balance<0||payload.counted_balance!=null&&balance!==Number(payload.counted_balance))throw Error("موجودی کافی نیست یا تغییر کرده است. مانده را به‌روزرسانی کنید.");
 data.movements.push({...payload,balance:pending?0:balance,status:pending?"return_pending":"posted",actor_id:currentUser().id,
  delivered_quantity:payload.kind!=="consumed"?payload.quantity:null,delivered_material:payload.kind==="received"?payload.material:null,
  created_at:new Date().toISOString(),id:(data.movements.at(-1)?.id||0)+1});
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
 const region=warehouseRegionSelect("همه مناطق");
 region.value=initial.region||"";
 const material=mSelect([],"انتخاب قلم");
 const message=mEl("p","manual-alert");
 message.setAttribute("role","status");
 const stockEntry=mEl("div"),balances=mEl("div","warehouse-table"),history=mEl("div","warehouse-table");
 const exportButton=mButton("اکسل انبار",exportWarehouse);
 const filters=mEl("div","manual-grid");
 filters.append(mLabel("نوع اکیپ",type),mLabel("اکیپ یا دستگاه",destination),mLabel("فیلتر منطقه",region),mButton("نمایش / به‌روزرسانی",load));
 panel.append(mEl("h2",null,warehouseOnly?"ثبت رسید تحویل به اکیپ":"دریافتی و گردش اقلام اکیپ"),filters,message);
 const balanceHeaders=["قلم","واحد","مانده"];
 const movementHeaders=["تاریخ","منطقه","کد پروژه","قلم","واحد","نوع گردش","مقدار","مانده شمارش‌شده","مانده","وضعیت","شرح مغایرت","نظر دفتر فنی"];
 let current,loadNumber=0,loadedMaterials=[];
 const scope=()=>({crew_type:type.value,destination:destination.value});
 const parameters=()=>({...scope(),region:region.value});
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
  if(canConsume)stockEntry.replaceChildren(renderStockEntries(data,scope(),()=>entryRegion.value||region.value,load));
  if(warehouseOnly){
   history.replaceChildren(renderReceiptCards(data.movements,data.materials,load));
  }else{
   history.replaceChildren(renderReceiptCards(data.movements.filter(row=>row.kind==="received"&&["pending","disputed"].includes(row.status)),data.materials,load),
    manualTable(movementHeaders,movementRows(data.movements)));
  }
 }
 const balanceRows=items=>items.map(r=>[r.material,unitOf(r.material),Number(r.balance)]);
 const movementRows=items=>items.map(r=>[isoToJalali(r.created_at.slice(0,10)),r.region||"—",projectCode(r),r.material,unitOf(r.material),r.counted_balance!=null?"ثبت مانده شمارش‌شده":warehouseKinds[r.kind],Number(r.quantity),r.counted_balance==null?"—":Number(r.counted_balance),["pending","disputed","return_pending"].includes(r.status)?"—":Number(r.balance),receiptStatus[r.status]||"ثبت شده",r.discrepancy_note,r.review_note]);
 async function load(){
  const request=++loadNumber;
  const params=parameters();
  exportButton.disabled=true;
  current=null;
  balances.replaceChildren();
  stockEntry.replaceChildren();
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
    all.splice(0,all.length,...readDemoWarehouse().movements.filter(r=>r.crew_type===params.crew_type&&r.destination===params.destination&&(!params.region||r.region===params.region)).reverse());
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

 if(canDeliver){
  const catalog=mEl("form","manual-grid"),name=mEl("input"),unit=mEl("input");
  name.required=unit.required=true;
  name.maxLength=120;
  unit.maxLength=32;
  const category=mEl("select");
  for(const [key,label] of [["other","سایر اقلام"],["equipment","تجهیزات"],["cold","رنگ سرد"],["hot","رنگ گرم"],["dual","رنگ دوجزئی"]])category.add(new Option(label,key));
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
 const entryRegion=warehouseRegionSelect("انتخاب منطقهٔ ثبت");
 entryRegion.value=initial.region||"";
 entryRegion.required=true;
 if(canDeliver){
  const form=mEl("form","manual-grid"),deliveryRegion=warehouseRegionSelect("انتخاب منطقه"),quantity=mInput(0,0.000001,0.000001);
  deliveryRegion.value=initial.region||"";
  deliveryRegion.required=quantity.required=true;
  quantity.max="999999999.999999";
  const submit=mEl("button","button primary","ثبت رسید تحویل");
  form.append(mLabel("منطقهٔ تحویل",deliveryRegion),mLabel("قلم",material),mLabel("مقدار",quantity),submit);
  const post=warehouseWriter();
  form.onsubmit=async event=>{
   event.preventDefault();
   const data={...scope(),region:deliveryRegion.value,kind:"received",material:material.value,quantity:quantity.value};
   if(!data.destination||!data.region||!data.material)return;
   submit.disabled=true;
   try{await post(data);quantity.value="";await load();}catch(error){message.textContent=error.message;}finally{submit.disabled=false;}
  };
  panel.append(form);
 }
 if(canConsume)panel.append(mLabel("منطقهٔ مصرف یا برگشتی",entryRegion),stockEntry);
 if(warehouseOnly)panel.append(mEl("h3",null,"رسیدهای ثبت‌شدهٔ شما"),history);
 else panel.append(mEl("h3",null,"مانده فعلی"),balances,mEl("h3",null,"آخرین ۲۰۰ گردش اکیپ"),history,exportButton);
 type.onchange=()=>{fillDestinations();load();};
 destination.onchange=load;
 region.onchange=()=>{entryRegion.value=region.value;load();};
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

function warehouseRegionSelect(placeholder){
 return mSelect(Array.from(document.getElementById("region").options,o=>o.value).filter(Boolean),placeholder);
}

function warehouseWriter(){
 let pending;
 return async data=>{
  const fingerprint=JSON.stringify(data);
  if(pending?.fingerprint!==fingerprint)pending={fingerprint,id:globalThis.crypto?.randomUUID?.()||Date.now()+"-"+Math.random()};
  await addWarehouseMovement({...data,request_id:pending.id});
  pending=null;
 };
}

function renderStockEntries(data,scope,region,reload){
 const root=mEl("div","warehouse-table");
 if(!data.balances.length){
  root.append(mEl("p","hint","هنوز قلمی از انبار برای این اکیپ یا دستگاه ثبت نشده است."));
  return root;
 }
 const canWrite=["admin","operator","manager","supervisor"].includes(currentUser()?.role);
 const table=manualTable(["قلم","گروه","واحد","موجودی جاری",...(canWrite?["ثبت مصرف، برگشتی یا مانده"]:[])],[]);
 const units=new Map(data.materials.map(item=>[item.name,item]));
 for(const row of data.balances){
  const item=units.get(row.material);
  const available=Number(row.balance);
  const tr=mEl("tr");
  for(const value of [row.material,item?.category==="equipment"?"تجهیزات":"مواد و اقلام",item?.unit||"—",fa(available)])tr.append(mEl("td",null,value));
  if(canWrite){
   const cell=mEl("td"),controls=mEl("div","manual-grid");
   const action=mEl("select");
   for(const [key,label] of [["consumed","مصرف"],["returned","برگشتی"],["count","مانده شمارش‌شده"]])action.add(new Option(label,key));
   const amount=mInput(0,0,0.000001);amount.max=String(available);amount.required=true;
   const alert=mEl("p","manual-alert");alert.setAttribute("role","status");
   const post=warehouseWriter();
   const save=mButton("ثبت "+row.material,async()=>{
    const zone=region();
    if(!zone){alert.textContent="ابتدا منطقهٔ ثبت را انتخاب کنید.";return;}
    if(!amount.reportValidity())return;
    const value=Number(amount.value);
    const count=action.value==="count";
    const quantity=count?mRound(available-value):value;
    if(count?quantity<0:!(quantity>0)){alert.textContent="مقدار معتبر را وارد کنید.";return;}
    save.disabled=true;
    try{
     await post({...scope,region:zone,material:row.material,kind:count?"consumed":action.value,quantity,...(count?{counted_balance:value}:{})});
     await reload();
    }catch(error){alert.textContent=error.message;save.disabled=false;}
   });
   controls.append(mLabel("نوع ثبت",action),mLabel("مقدار",amount),save);
   cell.append(controls,alert);
   tr.append(cell);
  }
  table.tBodies[0].append(tr);
 }
 root.append(table,mEl("p","hint","مقدار برگشتی پس از تأیید گزارش توسط دفتر فنی از موجودی کم می‌شود."));
 return root;
}

function mountWarehouseStock(root,crewType,destination,region,onStock){
 const details=mEl("details","stock-details"),content=mEl("div","warehouse-table");
 details.open=true;
 details.append(mEl("summary",null,"موجودی انبار اکیپ و ثبت مصرف یا برگشتی"),content);
 root.replaceChildren(details);
 let revision=0;
 async function refresh(){
  const request=++revision;
  content.replaceChildren();
  if(!details.open||!currentUser())return;
  if(!destination.value){
   onStock?.(null);
   content.textContent="اکیپ یا دستگاه را انتخاب کنید.";
   return;
  }
  const scope={crew_type:crewType,destination:destination.value};
  content.textContent="در حال دریافت موجودی…";
  try{
   const data=await warehouseData(scope);
   if(request!==revision)return;
   onStock?.(data);
   const statuses=data.movements.filter(row=>row.kind==="received"||row.kind==="returned").slice(0,12);
   content.replaceChildren(renderStockEntries(data,scope,()=>region.value,refresh));
   if(statuses.length)content.append(mEl("h4",null,"آخرین تحویل‌ها و برگشتی‌ها"),renderReceiptCards(statuses,data.materials,refresh));
  }catch(error){if(request===revision){onStock?.(null);content.textContent=error.message;}}
 }
 details.ontoggle=refresh;
 destination.addEventListener("change",refresh);
 region.addEventListener("change",refresh);
 return refresh;
}

function demoBalances(movements){
 const balances=new Map();
 for(const movement of movements){
  if(["pending","disputed","return_pending"].includes(movement.status))continue;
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
 if(!row||!(office?["pending","disputed","return_pending"].includes(row.status):row.status==="pending"))throw Error("این رسید قبلاً بررسی شده است.");
 if(decision.action==="dispute"){
  Object.assign(row,{status:"disputed",crew_quantity:decision.quantity,discrepancy_note:decision.note});
 }else{
  if(office){
   if(row.kind==="returned"){
    const currentBalance=demoBalances(data.movements).find(item=>warehouseKey(item)===warehouseKey(row))?.balance||0;
    if(Number(decision.quantity)>currentBalance)throw Error("موجودی برای تأیید این برگشتی کافی نیست.");
   }
   Object.assign(row,{quantity:decision.quantity,material:row.kind==="returned"?row.material:decision.material||row.material,review_note:decision.note});
  }
  Object.assign(row,{status:"approved"});
  row.balance=demoBalances(data.movements).find(item=>warehouseKey(item)===warehouseKey(row))?.balance||0;
 }
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
}

function renderReceiptCards(receipts,materials,reload,office=false){
 const list=mEl("div","receipt-list");

 for(const receipt of receipts){
  const card=mEl("article","report-card manual-block"),unit=materials.find(item=>item.name===receipt.material)?.unit||"";
  const original=receipt.delivered_material||receipt.material;
  const deliveredUnit=materials.find(item=>item.name===original)?.unit||unit;
  card.append(
   mEl("h4",null,(receipt.kind==="returned"?"گزارش برگشتی ":"رسید تحویل ")+fa(receipt.id)+" | "+receipt.destination+" | "+(receipt.region||"منطقه ثبت نشده")),
   mEl("p",null,(receipt.kind==="returned"?"برگشتی ثبت‌شده: ":"تحویل ثبت‌شده: ")+original+" — "+fa(receipt.delivered_quantity??receipt.quantity)+" "+deliveredUnit),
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
   if(final)amount.value=String(receipt.crew_quantity??receipt.quantity);
   amount.required=true;
   amount.max="999999999.999999";
   const note=mEl("textarea");note.required=true;note.maxLength=500;
   const material=mSelect(materials.map(item=>item.name),"انتخاب قلم");
   material.value=receipt.material;
   box.append(mLabel(final?"مقدار نهایی":"مقدار تحویل واقعی",amount),mLabel(final?"شرح اصلاح":"شرح مغایرت",note));
   if(final&&receipt.kind!=="returned")box.prepend(mLabel("قلم نهایی",material));
   const save=mButton(final?"تأیید نهایی دفتر فنی":"ارسال مغایرت به دفتر فنی",()=>{
    if(!amount.reportValidity()||!note.reportValidity()||!note.value.trim()||(final&&!material.reportValidity()))return;
    submit({action:kind,quantity:amount.value,note:note.value.trim(),...(final?{material:material.value}:{})},save);
   });
   box.append(save);
   return box;
  }
  if(office&&["pending","disputed","return_pending"].includes(receipt.status))card.append(correction("finalize"));
  card.append(error);list.append(card);
 }
 return list;
}

function renderReceiptReview(panel){
 const results=mEl("div"),project=projectFilter(()=>{}),state=mEl("select");
 state.add(new Option("در انتظار تأیید","pending"));
 state.add(new Option("گزارش برگشتی تأییدشده","approved"));
 let current=[];
 let version=0;
 async function load(){
  const request=++version;
  const code=normalizeProject(project.value);
  const reviewState=state.value;
  current=[];
  results.textContent="در حال دریافت گزارش‌های انبار…";
  try{
   const [receipts,materials]=LOCAL_DEMO?
    [readDemoWarehouse().movements.filter(row=>(reviewState==="approved"?row.kind==="returned"&&row.status==="approved":["pending","disputed","return_pending"].includes(row.status))&&(!code||normalizeProject(projectCode(row))===code)),readDemoWarehouse().materials]:
    await Promise.all([warehouseRequest("receipts/disputes",{review_state:reviewState}),warehouseRequest("materials")]);
   if(request!==version)return;
   current=receipts.filter(row=>!code||matchesProject(row,code));
   results.replaceChildren(current.length?renderReceiptCards(current,materials,load,reviewState==="pending"):mEl("p","hint","گزارشی برای این انتخاب وجود ندارد."));
  }catch(e){if(request===version)results.textContent=e.message;}
 }
 const download=mButton("اکسل گزارش انبار",async()=>{
  const header=["رسید","اکیپ یا دستگاه","منطقه","کد پروژه","قلم","نوع گردش","مقدار اولیه","مقدار نهایی","وضعیت","شرح اصلاح"];
  const rows=current.map(row=>[row.id,row.destination,row.region||"—",projectCode(row),row.material,warehouseKinds[row.kind],Number(row.delivered_quantity??row.quantity),row.status==="approved"?Number(row.quantity):"—",receiptStatus[row.status],row.review_note]);
  try{await saveXlsxFile([{name:"گزارش انبار",rows:[header,...rows]}],"warehouse-review.xlsx",panel);}
  catch(error){window.alert(error.message);}
 });
 panel.append(mEl("h2",null,"تأیید گزارش‌های انبار"),mLabel("وضعیت گزارش",state),mLabel("کد پروژه",project),mButton("به‌روزرسانی",load),download,results);
 project.onchange=state.onchange=load;
 load();
}
