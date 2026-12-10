const warehouseStorageKey="roadmarking.warehouse.demo.v20";
const warehouseKinds={received:"دریافتی از انبار",consumed:"مصرفی",returned:"برگشتی به انبار"};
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
 if(!LOCAL_DEMO){
  const [materials,movements,balances]=await Promise.all([
   warehouseRequest("materials"),
   warehouseRequest("movements",kind?{...params,kind}:params),
   warehouseRequest("balances",params)
  ]);
  return {materials,movements,balances};
 }
 const data=readDemoWarehouse();
 const matches=data.movements.filter(row=>row.crew_type===params.crew_type&&row.destination===params.destination&&(!params.project_code||row.project_code===params.project_code));
 const balances=new Map();
 for(const movement of matches)balances.set(warehouseKey(movement),movement);
 return {materials:data.materials,movements:matches.filter(row=>!kind||row.kind===kind).slice(-200).reverse(),balances:[...balances.values()]};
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
 const key=warehouseKey(payload);
 const previous=[...data.movements].reverse().find(row=>warehouseKey(row)===key);
 const delta=Number(payload.quantity)*(payload.kind==="received"?1:-1);
 const balance=mRound(Number(previous?.balance||0)+delta);
 if(balance<0)throw Error("موجودی این قلم برای اکیپ و پروژه کافی نیست.");
 data.movements.push({...payload,balance,created_at:new Date().toISOString(),id:data.movements.length+1});
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
}

function renderWarehouse(initial={}){
 const panel=document.getElementById("warehouse-panel"),user=currentUser();
 panel.replaceChildren();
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
 panel.append(mEl("h2",null,"انبار و دریافتی اکیپ‌ها"),mEl("p","hint","گردش انبار V20 به تفکیک اکیپ، پروژه و قلم ثبت می‌شود. دریافتی انباردار پس از ثبت در همین بخش برای اکیپ قابل مشاهده است."),filters,message);
 const balanceHeaders=["کد پروژه","قلم","واحد","مانده"];
 const movementHeaders=["تاریخ","کد پروژه","قلم","واحد","نوع گردش","مقدار","مانده"];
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
  history.replaceChildren(manualTable(movementHeaders,movementRows(data.movements)));
 }
 const balanceRows=items=>items.map(r=>[r.project_code,r.material,unitOf(r.material),Number(r.balance)]);
 const movementRows=items=>items.map(r=>[isoToJalali(r.created_at.slice(0,10)),r.project_code,r.material,unitOf(r.material),warehouseKinds[r.kind],Number(r.quantity),Number(r.balance)]);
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

 if(canDeliver){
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
  const submit=mEl("button","button primary","ثبت گردش");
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
 panel.append(mEl("h3",null,"مانده فعلی"),balances,mEl("h3",null,"آخرین ۲۰۰ گردش اکیپ"),history,exportButton);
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
   const receipts=data.movements.filter(row=>row.kind==="received").map(row=>[isoToJalali(row.created_at.slice(0,10)),row.material,units.get(row.material),Number(row.quantity)]);
   content.replaceChildren(
    mEl("h4",null,"آخرین تحویل‌های انباردار"),
    receipts.length?manualTable(["تاریخ","قلم","واحد","مقدار تحویل"],receipts):mEl("p","hint","تحویلی در گردش‌های اخیر ثبت نشده است."),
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
