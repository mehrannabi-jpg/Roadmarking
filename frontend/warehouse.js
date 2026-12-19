const warehouseStorageKey="roadmarking.warehouse.demo.v20";
const warehouseKinds={received:"دریافتی از انبار",consumed:"مصرفی",returned:"برگشتی به انبار"};
const receiptStatus={pending:"در انتظار تأیید اکیپ",return_pending:"برگشتی در انتظار تأیید دفتر فنی",disputed:"مغایرت · در انتظار تأیید انباردار",approved:"تأیید شده",posted:"ثبت شده"};
const warehouseGroups={cold:"رنگ سرد",hot:"رنگ گرم",dual:"رنگ دوجزئی",equipment:"تجهیزات",other:"سایر اقلام"};
function warehouseGroup(item){
 const name=item?.name||"";
 if(item?.category==="equipment")return "equipment";
 if(/دوجز[یئ]ی/.test(name.replace(/[‌\s]/g,"")))return "dual";
 if(name.startsWith("رنگ ")&&name.includes("سرد"))return "cold";
 if(name.startsWith("رنگ ")&&name.includes("گرم"))return "hot";
 return item?.category||"other";
}
function warehouseGroupSelect(){
 const select=mEl("select");
 select.add(new Option("همه اقلام",""));
 for(const [key,label] of Object.entries(warehouseGroups))select.add(new Option(label,key));
 return select;
}
const weightHeaders=["وزن واحد (کیلوگرم)","وزن کل (کیلوگرم)"];
function unitWeightKg(item){
 if(item?.unit_weight_kg!=null&&item.unit_weight_kg!=="")return Number(item.unit_weight_kg);
 const unit=(item?.unit||"").replace(/[\s‌]/g,"").toLowerCase();
 if(["کیلو","کیلوگرم","kg"].includes(unit))return 1;
 if(["گرم","g"].includes(unit))return 0.001;
 return null;
}
function totalWeightKg(item,quantity){
 const weight=unitWeightKg(item);
 return weight==null||quantity==null||quantity===""||!Number.isFinite(Number(quantity))?null:Number((Number(quantity)*weight).toPrecision(15));
}
function weightCells(item,quantity){
 return [unitWeightKg(item)??"—",totalWeightKg(item,quantity)??"—"];
}
const weightNumber=new Intl.NumberFormat("fa-IR",{maximumFractionDigits:12});
function weightOutput(input,getMaterial){
 const output=mEl("output","material-hint");
 function refresh(){
  const item=getMaterial(),total=totalWeightKg(item,input.value),weight=unitWeightKg(item);
  output.textContent="وزن واحد: "+(weight==null?"—":weightNumber.format(weight))+" | وزن کل: "+(total==null?"—":weightNumber.format(total))+" کیلوگرم";
 }
 input.addEventListener("input",refresh);
 refresh();
 return {output,refresh};
}
function packageKey(row){
 return JSON.stringify([row.material,row.packaging_type||null,row.unit_weight_kg==null?null:Number(row.unit_weight_kg)]);
}
function packageBalances(rows){
 return rows.flatMap(row=>row.packages?.length?row.packages.map(pack=>({...pack,material:row.material})):Number(row.balance)>0?[row]:[]);
}
function packageLabel(row,material){
 return row.packaging_type||material?.unit||"—";
}
function packageQuantityFields(row){
 return {material:row.material,packaging_type:row.packaging_type||null,unit_weight_kg:row.unit_weight_kg??null};
}
function movementWeight(row,item){
 return {...item,unit_weight_kg:row.unit_weight_kg??item?.unit_weight_kg};
}
function transactionWeight(quantity,initial){
 const input=mInput(Number(initial)||0,0.000001,0.000001);
 input.max="999999999.999999";
 const preview=weightOutput(quantity,()=>({unit_weight_kg:input.value}));
 input.oninput=preview.refresh;
 return {input,output:preview.output,refresh:preview.refresh};
}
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
 if(!response.ok)throw Error(apiSaveError(result));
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
   warehouseRequest("balances",params)
  ]);
  return {materials,movements,balances};
 }
 const data=readDemoWarehouse();
 const matches=data.movements.filter(row=>row.crew_type===params.crew_type&&row.destination===params.destination);
 const visible=warehouseOnly?matches.filter(row=>row.kind==="received"&&row.actor_id===currentUser().id):matches;
 return {materials:data.materials,movements:visible.filter(row=>(!kind||row.kind===kind)&&(!params.region||row.region===params.region)).slice(-200).reverse(),balances:demoBalances(matches)};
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
 const key=warehouseKey(payload),pending=payload.kind!=="consumed";
 const previous=demoBalances(data.movements).find(row=>warehouseKey(row)===key);
 const delta=Number(payload.quantity)*(payload.kind==="received"?1:-1);
 const balance=mRound(Number(previous?.balance||0)+delta);
 if(balance<0||payload.counted_balance!=null&&balance!==Number(payload.counted_balance))throw Error("موجودی کافی نیست یا تغییر کرده است. مانده را به‌روزرسانی کنید.");
 data.movements.push({...payload,balance:pending?0:balance,status:payload.kind==="received"?"pending":pending?"return_pending":"posted",actor_id:currentUser().id,
  delivered_quantity:payload.kind!=="consumed"?payload.quantity:null,delivered_unit_weight_kg:payload.unit_weight_kg??null,delivered_material:payload.kind==="received"?payload.material:null,
  created_at:new Date().toISOString(),id:(data.movements.at(-1)?.id||0)+1});
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
}

async function savePackageDefinitions(name,packages){
 if(!LOCAL_DEMO)return warehouseRequest("materials/packages",null,{name,packages});
 const data=readDemoWarehouse(),item=data.materials.find(candidate=>candidate.name===name);
 if(!item)throw Error("قلم پیدا نشد.");
 item.packages=packages;
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
}

function renderWarehouse(initial={}){
 const panel=document.getElementById("warehouse-panel"),user=currentUser();
 panel.replaceChildren();
 const warehouseOnly=user.role==="warehouse";
 const canDeliver=accountCan(user,"issue_receipts"),canManageMaterials=accountCan(user,"manage_materials");
 const type=mEl("select"),modes=accountWorkspaces(user);
 const stockModes=modes.includes("warehouse")?["manual","axial"].filter(mode=>accountCan(user,"warehouse_"+mode)):modes.filter(mode=>["manual","axial"].includes(mode));
 if(!stockModes.length&&!canManageMaterials){
  panel.append(mEl("p","hint","هیچ انبار اکیپ یا ماشینی برای این حساب فعال نیست."));
  return;
 }
 for(const mode of stockModes)type.add(new Option(mode==="manual"?"اکیپ دستی":"ماشین محوری",mode));
 type.value=[initial.crew_type,crewMode()].find(mode=>stockModes.includes(mode))||stockModes[0];
 type.disabled=stockModes.length===1;
 const destination=mSelect([],"انتخاب اکیپ یا دستگاه");
 const group=warehouseGroupSelect();
 const material=mSelect([],"انتخاب قلم");
 const message=mEl("p","manual-alert");
 message.setAttribute("role","status");
 const stockEntry=mEl("div","warehouse-view"),receipts=mEl("div","warehouse-view"),history=mEl("div","warehouse-view"),delivery=mEl("div","warehouse-view");
 const title=mEl("h3",null,"موجودی اقلام");
 const nav=mEl("nav","warehouse-nav");
 nav.setAttribute("aria-label","بخش‌های انبار");
 const tabs=[];
 function selectView(active){
  for(const [button,view] of tabs){
   view.hidden=view!==active;
   button.setAttribute("aria-pressed",String(view===active));
  }
 }
 function addView(label,view){
  const button=mButton(label,()=>selectView(view));
  tabs.push([button,view]);
  nav.append(button);
 }
 const exportButton=mButton("اکسل انبار",exportWarehouse);
 const filters=mEl("div","warehouse-filters");
 filters.append(mLabel("نوع اکیپ",type),mLabel("اکیپ یا دستگاه",destination),mLabel("گروه اقلام",group),mButton("به‌روزرسانی موجودی",load));
 const header=mEl("header","warehouse-header");
 header.append(mEl("h2",null,"انبار اکیپ‌ها"),title);
 panel.append(header,filters,nav,message);
 const balanceHeaders=["قلم","بسته‌بندی","تعداد مانده",...weightHeaders];
 const movementHeaders=["تاریخ","منطقه","کد پروژه","قلم","واحد","نوع گردش","مقدار",...weightHeaders,"مانده شمارش‌شده","مانده","وضعیت","شرح مغایرت","نظر دفتر فنی"];
 let current,loadNumber=0,loadedMaterials=[];
 let renderPackageEditors=()=>{},updatePackageChoices=()=>{};
 const scope=()=>({crew_type:type.value,destination:destination.value});
 const parameters=scope;
 const itemOf=name=>loadedMaterials.find(item=>item.name===name);
 const unitOf=name=>itemOf(name)?.unit||"";

 function fillDestinations(){
  if(user.role==="manager"){
   destination.replaceChildren(new Option(user.display_name,user.display_name));
   destination.disabled=true;
   return;
  }
  const names=type.value==="manual"?registeredPeople("manager").map(person=>person.name):Array.from(document.getElementById("device-name").options,o=>o.value).filter(Boolean);
  destination.replaceChildren(new Option("انتخاب اکیپ یا ماشین",""),...names.map(name=>new Option(name,name)));
 }
 function applyData(data){
  const selected=material.value;
  current=data;
  loadedMaterials=data.materials;
  renderPackageEditors();
  material.replaceChildren(new Option("انتخاب قلم",""),...loadedMaterials.filter(item=>!group.value||warehouseGroup(item)===group.value).map(item=>new Option(item.name+" ("+item.unit+")",item.name)));
  material.value=Array.from(material.options).some(option=>option.value===selected)?selected:"";
  updatePackageChoices();
  const filtered=filterWarehouseGroup(data,group.value);
  stockEntry.replaceChildren(renderStockEntries(filtered,scope()));
  if(!warehouseOnly)stockEntry.append(renderWorkReports(scope(),data,load));
  receipts.replaceChildren(renderReceiptTable(filtered.movements.filter(row=>row.kind==="received"),filtered.materials,load));
  if(!warehouseOnly){
   const log=mEl("div","warehouse-table");
   log.append(manualTable(movementHeaders,movementRows(filtered.movements)));
   history.replaceChildren(exportButton,log);
  }
 }
 const balanceRows=items=>packageBalances(items).map(r=>[r.material,packageLabel(r,itemOf(r.material)),Number(r.balance),...weightCells(r,r.balance)]);
 const movementRows=items=>items.map(r=>[isoToJalali(r.created_at.slice(0,10)),r.region||"—",projectCode(r),r.material,r.packaging_type||unitOf(r.material),r.counted_balance!=null?"ثبت مانده شمارش‌شده":warehouseKinds[r.kind],Number(r.quantity),...weightCells(movementWeight(r,itemOf(r.material)),r.quantity),r.counted_balance==null?"—":Number(r.counted_balance),["pending","disputed","return_pending"].includes(r.status)?"—":Number(r.balance),receiptStatus[r.status]||"ثبت شده",r.discrepancy_note,r.review_note]);
 async function load(){
  const request=++loadNumber;
  const params=parameters();
  exportButton.disabled=true;
  current=null;
  title.textContent=params.destination||"انتخاب اکیپ یا ماشین";
  material.disabled=true;
  stockEntry.replaceChildren();
  receipts.replaceChildren();
  history.replaceChildren();
  if(!params.destination){
   message.textContent="برای دیدن موجودی، اکیپ یا ماشین را انتخاب کنید.";
   if(canManageMaterials)try{
    const materials=LOCAL_DEMO?readDemoWarehouse().materials:await warehouseRequest("materials");
    if(request!==loadNumber)return;
    loadedMaterials=materials;
    renderPackageEditors();
   }catch(error){if(request===loadNumber)message.textContent=error.message;}
   return;
  }
  message.textContent="در حال دریافت اطلاعات…";
  try{
   const data=await warehouseData(params);
   if(request!==loadNumber)return;
   applyData(data);
   material.disabled=false;
   exportButton.disabled=false;
   message.textContent="";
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
   await saveXlsxFile([{name:"مانده اقلام",rows:[balanceHeaders,...balanceRows(filterWarehouseGroup(snapshot,group.value).balances)]},{name:"گردش انبار",rows:[movementHeaders,...movementRows(filterWarehouseGroup({...snapshot,movements:all},group.value).movements)]}],"warehouse.xlsx",panel);
  }catch(error){message.textContent=error.message;}
 }

 if(canManageMaterials){
  const catalog=mEl("form","warehouse-filters"),name=mEl("input"),unit=mEl("input"),category=mEl("select");
  name.required=unit.required=true;
  name.maxLength=120;
  unit.maxLength=32;
  for(const [key,label] of Object.entries(warehouseGroups))category.add(new Option(label,key));
  category.value="other";
  const add=mEl("button","button secondary","ذخیره قلم");
  catalog.append(mLabel("نام قلم",name),mLabel("واحد سنجش",unit),mLabel("گروه قلم",category),add);
  catalog.onsubmit=async event=>{
   event.preventDefault();
   const payload={name:name.value.trim(),unit:unit.value.trim(),category:category.value};
   if(!payload.name||!payload.unit){showSaveFeedback("نام قلم و واحد سنجش را وارد کنید.",true);return;}
   payload.category=warehouseGroup(payload);
   add.disabled=true;
   try{await addWarehouseMaterial(payload);catalog.reset();category.value="other";await load();message.textContent="قلم ذخیره شد.";showSaveFeedback(message.textContent);}
   catch(error){message.textContent=error.message;showSaveFeedback(error.message,true);}finally{add.disabled=false;}
  };
  const catalogPanel=mEl("details","warehouse-catalog");
  const definitions=mEl("form","warehouse-filters"),product=mSelect([],"انتخاب قلم"),packName=mEl("input"),packWeight=mInput(0,0.000001,0.000001),packageList=mEl("div");
  const savePack=mEl("button","button secondary","افزودن بسته‌بندی");
  packName.maxLength=60;
  packName.required=packWeight.required=true;
  packWeight.max="999999999.999999";
  const removeProduct=mButton("حذف قلم انتخاب‌شده",async event=>{
   const name=product.value;
   if(!name||!confirm("قلم «"+name+"» حذف شود؟"))return;
   const button=event.currentTarget;button.disabled=true;
   try{
    if(LOCAL_DEMO){
     const data=readDemoWarehouse();
     if(data.movements.some(row=>row.material===name))throw Error("این قلم سابقه گردش انبار دارد.");
     data.materials=data.materials.filter(item=>item.name!==name);
     localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
    }else await warehouseRequest("materials/remove",null,{name});
    await load();product.value="";showDefinitions();showSaveFeedback("قلم حذف شد.");
   }catch(error){showSaveFeedback(error.message,true);}
   finally{button.disabled=!product.value;}
  });
  function showDefinitions(){
   const name=product.value,packs=itemOf(name)?.packages||[];
   removeProduct.disabled=!name;
   packageList.replaceChildren();
   packs.forEach((pack,index)=>{
    const line=mEl("div","catalog-action-row");
    line.append(mEl("span",null,pack.name+" "+weightNumber.format(pack.unit_weight_kg)+" کیلویی"));
    if(user.role==="admin")line.append(mButton("حذف بسته‌بندی",async event=>{
     if(!confirm("این تعریف بسته‌بندی حذف شود؟"))return;
     const button=event.currentTarget;button.disabled=true;
     try{
      await savePackageDefinitions(name,packs.filter((_,position)=>position!==index));
      await load();product.value=name;showDefinitions();showSaveFeedback("بسته‌بندی حذف شد.");
     }catch(error){showSaveFeedback(error.message,true);button.disabled=false;}
    }));
    packageList.append(line);
   });
  }
  renderPackageEditors=()=>{
   const selected=product.value;
   product.replaceChildren(new Option("انتخاب قلم",""),...loadedMaterials.map(item=>new Option(item.name,item.name)));
   product.value=selected;
   showDefinitions();
  };
  product.onchange=showDefinitions;
  definitions.append(mLabel("قلم برای تعریف بسته‌بندی",product),mLabel("نوع بسته‌بندی",packName),mLabel("وزن هر بسته (کیلوگرم)",packWeight),savePack,packageList);
  if(user.role==="admin")definitions.append(removeProduct);
  definitions.onsubmit=async event=>{
   event.preventDefault();
   const item=itemOf(product.value);
   if(!item||!packName.value.trim()){showSaveFeedback("قلم و نوع بسته‌بندی را مشخص کنید.",true);return;}
   const pack={name:packName.value.trim(),unit_weight_kg:packWeight.value},packs=item.packages||[];
   if(packs.some(value=>value.name===pack.name&&Number(value.unit_weight_kg)===Number(pack.unit_weight_kg))){message.textContent="این بسته‌بندی قبلاً تعریف شده است.";showSaveFeedback(message.textContent,true);return;}
   savePack.disabled=true;
   try{
    await savePackageDefinitions(item.name,[...packs,pack]);
    packName.value=packWeight.value="";
    await load();
    product.value=item.name;showDefinitions();
    message.textContent="بسته‌بندی ذخیره شد.";
    showSaveFeedback(message.textContent);
   }catch(error){message.textContent=error.message;showSaveFeedback(error.message,true);}finally{savePack.disabled=false;}
  };
  catalogPanel.append(mEl("summary",null,"تعریف قلم و بسته‌بندی"),catalog,mEl("h4",null,"بسته‌بندی‌های هر قلم"),definitions);
  delivery.append(catalogPanel);
 }
 if(canDeliver&&stockModes.length){
  const form=mEl("form","warehouse-filters"),quantity=mInput(0,0.000001,0.000001);
  quantity.required=true;
  quantity.max="999999999.999999";
  const submit=mEl("button","button primary","ثبت رسید تحویل");
  const weight=transactionWeight(quantity),pack=mSelect([],"انتخاب بسته‌بندی"),packName=mEl("input");
  weight.input.required=true;
  packName.maxLength=60;
  function showPackage(){
   const selected=pack.value===""?null:itemOf(material.value)?.packages?.[Number(pack.value)];
   packName.value=selected?.name||itemOf(material.value)?.unit||"";
   weight.input.value=selected?.unit_weight_kg??"";
   packName.readOnly=weight.input.readOnly=!!selected;
   weight.refresh();
  }
  updatePackageChoices=()=>{
   const packages=itemOf(material.value)?.packages||[],selected=pack.dataset.material===material.value?pack.value:"";
   if(pack.dataset.material===material.value&&pack.options.length===packages.length+1&&pack.options.length>1)return;
   pack.dataset.material=material.value;
   pack.replaceChildren(new Option(packages.length?"انتخاب بسته‌بندی":"ورود دستی بسته‌بندی",""),...packages.map((item,index)=>new Option(item.name+" "+weightNumber.format(item.unit_weight_kg)+" کیلویی",String(index))));
   pack.required=packages.length>0;
   pack.value=packages.length===1?"0":selected&&Number(selected)<packages.length?selected:"";
   showPackage();
  };
  material.onchange=updatePackageChoices;
  pack.onchange=showPackage;
  form.append(mLabel("قلم",material),mLabel("بسته‌بندی تعریف‌شده",pack),mLabel("نوع بسته‌بندی تحویل",packName),
   mLabel("تعداد بسته",quantity),mLabel("وزن واحد (کیلوگرم)",weight.input),weight.output,submit);
  const post=warehouseWriter();
  form.onsubmit=async event=>{
   event.preventDefault();
   const data={...scope(),kind:"received",material:material.value,quantity:quantity.value,packaging_type:packName.value.trim()||null,unit_weight_kg:weight.input.value};
   if(!data.destination||!data.material||material.disabled){showSaveFeedback("اکیپ یا دستگاه و قلم تحویلی را انتخاب کنید.",true);return;}
   submit.disabled=true;
   try{
    await post(data);
    quantity.value="";
    weight.refresh();
    if(data.crew_type===type.value&&data.destination===destination.value){
     await load();
     selectView(receipts);
     message.textContent="رسید ثبت شد و در انتظار تأیید اکیپ است.";
    }
    showSaveFeedback("رسید ثبت شد و در انتظار تأیید اکیپ است.");
   }catch(error){message.textContent=error.message;showSaveFeedback(error.message,true);}finally{submit.disabled=false;}
  };
  delivery.prepend(mEl("h3",null,"تحویل به مقصد انتخاب‌شده"),form);
 }
 addView("موجودی",stockEntry);
 addView(warehouseOnly?"رسیدها و تأییدها":"دریافتی",receipts);
 if(!warehouseOnly)addView("گردش انبار",history);
 if((canDeliver&&stockModes.length)||canManageMaterials)addView(canDeliver&&stockModes.length?"ثبت تحویل":"تعریف اقلام",delivery);
 panel.append(stockEntry,receipts);
 if(!warehouseOnly)panel.append(history);
 if((canDeliver&&stockModes.length)||canManageMaterials)panel.append(delivery);
 selectView(stockEntry);
 type.onchange=()=>{fillDestinations();selectView(stockEntry);load();};
 destination.onchange=()=>{selectView(stockEntry);load();};
 group.onchange=()=>{if(current)applyData(current);};
 fillDestinations();
 if(initial.destination&&Array.from(destination.options).some(option=>option.value===initial.destination))destination.value=initial.destination;
 load();
}

let axialWarehouseStock=null;
function availablePaint(stock){
 const balances=new Map((stock?.balances||[]).map(row=>[row.material,Number(row.balance)]));
 return (stock?.materials||[]).filter(item=>["cold","hot","dual"].includes(warehouseGroup(item))&&balances.get(item.name)>0);
}

function showMaterialBalance(select,stock){
 let hint=select.parentElement.querySelector(".material-balance");
 if(!hint){
  hint=mEl("small","material-hint material-balance");
  hint.setAttribute("aria-live","polite");
  select.after(hint);
 }
 const balance=stock?.balances.find(row=>row.material===select.value);
 const quantity=balance?.balance;
 const unit=stock?.materials.find(item=>item.name===select.value)?.unit||"";
 hint.textContent=quantity==null?"":"مانده: "+weightNumber.format(quantity)+" "+unit+(balance.total_weight_kg==null?"":" · "+weightNumber.format(balance.total_weight_kg)+" کیلوگرم");
}

function axialMaterialCategory(method){
 if(/دوجزیی|دوجزئی/.test(method))return "dual";
 if(method.includes("گرم")||method.includes("اکستروژن"))return "hot";
 return "cold";
}

function configureAxialMaterials(row){
 const method=row.querySelector(".pay-method"),color=row.querySelector(".line-color");
 const material=row.querySelector(".line-material");
 const primer=row.querySelector(".line-primer"),lacquer=row.querySelector(".line-lacquer"),glass=row.querySelector(".line-glass-beads");
 const glassLabel=glass.closest("label");
 const glassHint=mEl("small","material-hint");glassLabel.append(glassHint);
 function refresh(resetPrimer=false){
  const category=axialMaterialCategory(method.value);
  const family={cold:"سرد",hot:"گرم",dual:"دوجزیی"}[category];
  const extrusion=method.value==="اکستروژن عرضی";
  const suggested="رنگ "+family+" "+color.value;
  const previous=material.value;
  const choices=availablePaint(axialWarehouseStock).filter(item=>warehouseGroup(item)===category&&(!extrusion||item.name.includes("اسکرید"))&&(!/سفید|زرد/.test(item.name)||item.name.includes(color.value))).map(item=>item.name);
  material.replaceChildren(new Option(choices.length?"انتخاب رنگ مصرفی":extrusion?"رنگ گرم اسکرید دارای موجودی نیست":"رنگ دارای موجودی نیست",""),...choices.map(name=>new Option(name,name)));
  material.value=choices.includes(previous)?previous:choices.includes(suggested)?suggested:choices.length===1?choices[0]:"";
  showMaterialBalance(material,axialWarehouseStock);
  const needsPrimer=category==="hot";
  glassHint.textContent=method.value?"پیشنهاد برای بازتاب شبانه":"";
  const canLacquer=category==="dual";
  primer.closest("label").hidden=!needsPrimer;
  primer.disabled=!needsPrimer;
  if(resetPrimer||!needsPrimer)primer.checked=needsPrimer;
  lacquer.closest("label").hidden=!canLacquer;
  lacquer.disabled=!canLacquer;
  if(!canLacquer)lacquer.checked=false;
 }
 method.addEventListener("change",()=>{material.value="";refresh(true);});
 color.addEventListener("change",()=>{material.value="";refresh();});
 row.addEventListener("warehouse-stock",()=>refresh());
 material.addEventListener("change",()=>showMaterialBalance(material,axialWarehouseStock));
 refresh(true);
}

function filterWarehouseGroup(data,group){
 if(!group)return data;
 const items=new Map(data.materials.map(item=>[item.name,item]));
 const includes=row=>warehouseGroup(items.get(row.material))===group;
 return {...data,balances:data.balances.filter(includes),movements:data.movements.filter(includes)};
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

async function saveTechnicalWorkReport(work,report){
 if(!LOCAL_DEMO){
  const response=await fetch(API_BASE+"/api/warehouse/work-reports/"+encodeURIComponent(work.request_id),{method:"PUT",headers:authHeaders({"Content-Type":"application/json"}),body:JSON.stringify({report})});
  const data=await response.json();
  if(!response.ok)throw Error(apiSaveError(data));
  return data;
 }
 const data=readDemoWarehouse(),row=data.work_reports.find(item=>item.request_id===work.request_id);
 if(!row)throw Error("گزارش پیدا نشد.");
 row.report={...report,technical_edited_at:new Date().toISOString()};
 row.destination=report[work.crew_type==="manual"?"crew":"device_name"];
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
 return row;
}

function renderStockEntries(data,scope,draftMode=false){
 const root=mEl("div","warehouse-table");
 if(!data.balances.length){
  root.append(mEl("p","hint","هنوز قلمی از انبار برای این اکیپ یا دستگاه ثبت نشده است."));
  return root;
 }
 const canWrite=draftMode&&["admin","operator","manager","supervisor"].includes(currentUser()?.role);
 const columns=["قلم","گروه","بسته‌بندی","تعداد مانده",...weightHeaders,...(canWrite?["مصرف در این گزارش"]:[])];
 const table=manualTable(columns,[]);
 table.classList.add("warehouse-cards");
 const units=new Map(data.materials.map(item=>[item.name,item]));
 for(const row of packageBalances(data.balances)){
  const item=units.get(row.material);
  const available=Number(row.balance);
  const tr=mEl("tr");
  [row.material,warehouseGroups[warehouseGroup(item)],packageLabel(row,item),fa(available),...weightCells(row,available).map(value=>typeof value==="number"?weightNumber.format(value):value)].forEach((value,i)=>tr.append(warehouseCell(columns[i],value)));
  if(canWrite&&draftMode){
   const cell=warehouseCell(columns[6]),draft=operationDraft(scope),key=packageKey(row);
   const input=mInput(Number(draft.quantities[key]||0),0,0.000001);
   input.max=String(available);
   const packageSuffix=row.unit_weight_kg==null?"":" "+packageLabel(row,item)+" "+weightNumber.format(row.unit_weight_kg)+" کیلویی";
   input.setAttribute("aria-label","مصرف "+row.material+packageSuffix);
   const preview=weightOutput(input,()=>row);
   input.oninput=()=>{draft.quantities[key]=input.value;};
   cell.append(input,preview.output);
   tr.append(cell);
  }
  table.tBodies[0].append(tr);
 }
 root.append(table);
 if(canWrite)root.append(mEl("p","hint","مصرف با ثبت نهایی گزارش از موجودی کم می‌شود."));
 return root;
}

function mountWarehouseStock(root,crewType,destination,onStock){
 const details=mEl("details","stock-details"),content=mEl("div","warehouse-table");
 details.open=true;
 const group=warehouseGroupSelect();
 details.append(mEl("summary",null,"موجودی انبار اکیپ و ثبت مصرف یا برگشتی"),mLabel("گروه اقلام موجودی",group),content);
 root.replaceChildren(details);
 let revision=0;
 let loaded,lastDestination;
 function show(){
  if(!loaded)return;
  const {data,scope}=loaded;
  const filtered=filterWarehouseGroup(data,group.value);
  content.replaceChildren(renderStockEntries(filtered,scope,true));
  content.append(renderReceiptTable(filtered.movements.filter(row=>row.kind==="received"),filtered.materials,refresh));
  const returns=filtered.movements.filter(row=>row.kind==="returned").slice(0,12);
  if(returns.length)content.append(mEl("h4",null,"آخرین برگشتی‌ها"),manualTable(["قلم","مقدار","وضعیت"],returns.map(row=>[row.material,Number(row.quantity),receiptStatus[row.status]])));
 }
 async function refresh(){
  const request=++revision;
  if(destination.value!==lastDestination)onStock?.(null);
  lastDestination=destination.value;
  loaded=null;
  content.replaceChildren();
  if(!currentUser()){onStock?.(null);return;}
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
   loaded={data,scope};
   show();
  }catch(error){if(request===revision){onStock?.(null);content.textContent=error.message;}}
 }
 details.ontoggle=refresh;
 destination.addEventListener("change",refresh);
 group.onchange=show;
 return refresh;
}

function demoBalances(movements,materials=readDemoWarehouse().materials){
 const balances=new Map();
 for(const movement of movements){
  if(["pending","disputed","return_pending"].includes(movement.status))continue;
  const key=warehouseKey(movement);
  const item=materials.find(candidate=>candidate.name===movement.material);
  const pack=packageQuantityFields(movement);
  pack.packaging_type=pack.unit_weight_kg==null?null:pack.packaging_type||item?.unit||null;
  const entry=balances.get(key)||{...movement,balance:0,packages:[]};
  const owned=entry.packages.find(candidate=>packageKey(candidate)===packageKey(pack));
  if(!owned)entry.packages.push({...pack,balance:0});
  const amount=Number(movement.quantity);
  entry.balance=mRound(entry.balance+amount*(movement.kind==="received"?1:-1));
  if(movement.kind==="received")entry.packages.find(candidate=>packageKey(candidate)===packageKey(pack)).balance+=amount;
  else{
   let remaining=amount;
   const candidates=pack.unit_weight_kg==null?[...entry.packages].sort((a,b)=>Number(a.unit_weight_kg!=null)-Number(b.unit_weight_kg!=null)):[entry.packages.find(candidate=>packageKey(candidate)===packageKey(pack))];
   for(const candidate of candidates){
    const used=Math.min(remaining,Math.max(candidate.balance,0));
    candidate.balance=mRound(candidate.balance-used);
    remaining-=used;
   }
   if(remaining){
    const unknown=entry.packages.find(candidate=>candidate.unit_weight_kg==null);
    if(unknown)unknown.balance-=remaining;
    else entry.packages.push({material:movement.material,unit_weight_kg:null,packaging_type:null,balance:-remaining});
   }
  }
  balances.set(key,entry);
 }
 for(const entry of balances.values()){
  let excess=mRound(entry.packages.reduce((sum,item)=>sum+Math.max(0,item.balance),0)-entry.balance);
  if(excess>0)for(const item of entry.packages){
   const used=Math.min(excess,Math.max(0,item.balance));
   item.balance=mRound(item.balance-used);
   excess-=used;
  }
  entry.packages=entry.packages.filter(item=>item.balance>0);
  entry.total_weight_kg=entry.packages.some(item=>item.unit_weight_kg==null)?null:entry.packages.reduce((sum,item)=>sum+item.balance*Number(item.unit_weight_kg),0);
 }
 return [...balances.values()];
}

function demoPackageStock(data,movement){
 const row=demoBalances(data.movements,data.materials).find(item=>warehouseKey(item)===warehouseKey(movement));
 const material=data.materials.find(item=>item.name===movement.material);
 const pack={...movement,packaging_type:movement.unit_weight_kg==null?null:movement.packaging_type||material?.unit||null};
 return Number(row?.packages.find(item=>packageKey(item)===packageKey(pack))?.balance||0);
}

async function submitReceiptDecision(receipt,decision){
 if(!LOCAL_DEMO)return warehouseRequest("receipts/"+receipt.id+"/decision",null,decision);
 const data=readDemoWarehouse(),row=data.movements.find(item=>item.id===receipt.id);
 const warehouse=decision.action==="warehouse_approve",technical=decision.action==="finalize";
 const expected=technical?"return_pending":warehouse?"disputed":"pending";
 if(!row||row.status!==expected||(technical?(row.kind!=="returned"||row.work_report_id):row.kind!=="received"))throw Error("این رسید قبلاً بررسی شده است.");
 if(decision.action==="dispute"){
  Object.assign(row,{status:"disputed",crew_quantity:decision.quantity,crew_unit_weight_kg:decision.unit_weight_kg,discrepancy_note:decision.note});
 }else{
  if(warehouse||technical){
   if(technical){
    const approved={...row,quantity:decision.quantity??row.quantity,unit_weight_kg:decision.unit_weight_kg??row.unit_weight_kg};
    const currentBalance=demoPackageStock(data,approved);
    if(Number(approved.quantity)>currentBalance)throw Error("موجودی برای تأیید این برگشتی کافی نیست.");
    row.package_balance=mRound(currentBalance-Number(approved.quantity));
   }
   Object.assign(row,{quantity:row.kind==="returned"?decision.quantity??row.quantity:row.crew_quantity??row.quantity,unit_weight_kg:technical?decision.unit_weight_kg??row.unit_weight_kg:row.crew_unit_weight_kg??row.unit_weight_kg,review_note:decision.note});
  }
  Object.assign(row,{status:"approved",unit_weight_kg:row.unit_weight_kg??decision.unit_weight_kg});
  row.balance=demoBalances(data.movements).find(item=>warehouseKey(item)===warehouseKey(row))?.balance||0;
 }
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
}

function renderReceiptReview(panel){
 const results=mEl("div"),project=projectFilter(()=>{}),state=mEl("select");
 for(const [key,text] of [["pending","در انتظار تأیید"],["approved","تأییدشده"]])state.add(new Option(text,key));
 let current=[],catalog=[],version=0;
 async function load(){
  const request=++version;
  const code=normalizeProject(project.value);
  const reviewState=state.value;
  results.textContent="در حال دریافت برگشتی‌ها…";
  try{
   const [receipts,materials]=LOCAL_DEMO?
    [readDemoWarehouse().movements.filter(row=>row.kind==="returned"&&(reviewState==="approved"?row.status==="approved":row.status==="return_pending"&&!row.work_report_id)),readDemoWarehouse().materials]:
    await Promise.all([warehouseRequest("receipts/disputes",{review_state:reviewState}),warehouseRequest("materials")]);
   if(request!==version)return;
   current=receipts.filter(row=>!code||matchesProject(row,code));
   catalog=materials;
   results.replaceChildren(renderReceiptTable(current,materials,load,true));
  }catch(e){if(request===version)results.textContent=e.message;}
 }
 const download=mButton("اکسل برگشتی‌ها",async()=>{
  const header=["رسید","اکیپ یا دستگاه","منطقه","کد پروژه","قلم","مقدار اعلامی","مقدار تأییدشده","مانده",...weightHeaders];
  const rows=current.map(row=>{
   const item=catalog.find(candidate=>candidate.name===row.material),approved=row.status==="approved";
   return [row.id,row.destination,row.region||"—",projectCode(row),row.material,Number(row.delivered_quantity??row.quantity),
    approved?Number(row.quantity):"—",approved?Number(row.balance):"—",...weightCells(movementWeight(row,item),row.quantity)];
  });
  await saveXlsxFile([{name:"برگشتی تأییدشده",rows:[header,...rows]}],"warehouse-returns.xlsx",panel).catch(e=>{results.textContent=e.message;});
 });
 panel.append(mEl("h2",null,"بررسی برگشتی‌های مستقل"),mLabel("وضعیت",state),mLabel("کد پروژه",project),mButton("به‌روزرسانی",load),download,results);
 project.onchange=state.onchange=load;
 load();
}

function receiptDay(row){
 const timestamp=row.created_at||"";
 const instant=new Date(/Z$|[+-]\d{2}:\d{2}$/.test(timestamp)?timestamp:timestamp+"Z");
 if(!Number.isFinite(instant.getTime()))return timestamp.slice(0,10);
 return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).format(instant);
}
async function appendTechnicalReceipts(card,work){
 const heading=mEl("h4",null,"دریافتی انبار در تاریخ گزارش برای همین اکیپ و پروژه");
 let date;
 try{date=work.report.report_date||jalaliToISO(work.report.date);}
 catch{card.append(heading,mEl("p","hint","تاریخ گزارش برای تطبیق دریافتی‌ها معتبر نیست."));return;}
 const params={crew_type:work.crew_type,destination:work.destination,kind:"received",issued_on:date};
 const code=String(work.report.project_code||"").trim();
 if(code)params.project_code=code;
 if(work.report.region)params.region=work.report.region;
 let rows=[];
 try{
  if(LOCAL_DEMO)rows=readDemoWarehouse().movements.filter(row=>row.crew_type===work.crew_type&&row.destination===work.destination
   &&row.kind==="received"&&receiptDay(row)===date&&(!code||matchesProject(row,normalizeProject(code)))
   &&(!params.region||row.region===params.region));
  else{
   let page=await warehouseRequest("movements",params);
   rows.push(...page);
   while(page.length===200){
    page=await warehouseRequest("movements",{...params,before_id:page.at(-1).id});
    rows.push(...page);
   }
  }
 }catch(error){card.append(heading,mEl("p","manual-alert","دریافتی‌ها دریافت نشدند. "+error.message));return;}
 card.append(heading,rows.length?namedReportTable("دریافتی انبار",
  ["شماره رسید","قلم","بسته‌بندی","تعداد","وزن واحد (کیلوگرم)","وزن کل (کیلوگرم)","وضعیت"],
  rows.map(row=>[row.id,row.material,packageLabel(row),Number(row.quantity),unitWeightKg(row)??"—",
   totalWeightKg(row,row.quantity)??"—",receiptStatus[row.status]||"—"])
 ):mEl("p","hint","رسید دریافتی برای این تاریخ و مقصد ثبت نشده است."));
}
function renderReceiptTable(rows,materials,reload,technical=false){
 const root=mEl("section","warehouse-table");
 root.append(mEl("h4",null,technical?"برگشتی انبار":"دریافتی و تأیید انبار"));
 if(!rows.length){root.append(mEl("p","hint","رسیدی در این فهرست ثبت نشده است."));return root;}
 const days=new Map();
 for(const row of rows){
  const day=receiptDay(row);
  if(!days.has(day))days.set(day,[]);
  days.get(day).push(row);
 }
 for(const [day,batch] of [...days].sort(([a],[b])=>b.localeCompare(a))){
  const group=mEl("details","report-day"),summary=mEl("summary");
  summary.append(mEl("strong",null,day?isoToJalali(day):"تاریخ ثبت نشده"),mEl("span",null,fa(batch.length)+" رسید"));
  group.append(summary,renderReceiptDayTable(batch,materials,reload,technical));root.append(group);
 }
 return root;
}

function renderReceiptDayTable(rows,materials,reload,technical){
 const root=mEl("div","receipt-day-table");
 const role=currentUser()?.role;
 const canConfirm=["admin","operator","manager","supervisor"].includes(role);
 const canWarehouse=accountCan(currentUser(),"resolve_disputes");
 const columns=["تاریخ","قلم","گروه","مقدار","واحد",...weightHeaders,"وضعیت","اقدام"];
 const table=manualTable(columns,[]);
 table.classList.add("warehouse-cards");
 const lookup=new Map(materials.map(item=>[item.name,item]));
 for(const row of rows){
  const item=lookup.get(row.material),tr=mEl("tr");
  const caption=(row.kind==="returned"?"برگشتی · ":"")+(row.status==="posted"?"ثبت شده":receiptStatus[row.status]);
  [isoToJalali(receiptDay(row)),row.material,warehouseGroups[warehouseGroup(item)],fa(row.quantity),packageLabel(row,item),...weightCells(movementWeight(row,item),row.quantity).map(value=>typeof value==="number"?weightNumber.format(value):value),caption].forEach((value,i)=>tr.append(warehouseCell(columns[i],value)));
  tr.lastElementChild.dataset.status=row.status;
  const td=warehouseCell(columns[8]),error=mEl("p","manual-alert");
  async function send(button,decision){
   button.disabled=true;
   try{await submitReceiptDecision(row,decision);await reload();showSaveFeedback(decision.action==="dispute"?"مغایرت ثبت شد.":"رسید به‌روز شد.");}
   catch(e){error.textContent=e.message;showSaveFeedback(e.message,true);button.disabled=false;}
  }
  if(canConfirm&&row.kind==="received"&&row.status==="pending"){
   const receiving=mEl("details","warehouse-item-editor"),amount=mInput(Number(row.quantity),0,0.000001),note=mEl("input");
   const weight=transactionWeight(amount,row.unit_weight_kg);
   amount.required=weight.input.required=true;
   note.maxLength=500;
   const confirm=mButton("تأیید دریافت",()=>{
    if(!amount.checkValidity()||!weight.input.checkValidity()){receiving.open=true;amount.reportValidity()&&weight.input.reportValidity();return;}
    if(Number(amount.value)!==Number(row.quantity)||(row.unit_weight_kg!=null&&Number(weight.input.value)!==Number(row.unit_weight_kg))){
     receiving.open=true;
     error.textContent="تعداد یا وزن با رسید تحویل فرق دارد. شرح را وارد کنید و مغایرت را بفرستید.";
     return;
    }
    send(confirm,{action:"accept",unit_weight_kg:weight.input.value});
   });
   const submit=mButton("ارسال اصلاح به انبار",()=>{
    if(!amount.reportValidity()||!weight.input.reportValidity()||!note.value.trim()){error.textContent="تعداد، وزن واحد و شرح مغایرت را وارد کنید.";return;}
    send(submit,{action:"dispute",quantity:amount.value,unit_weight_kg:weight.input.value,note:note.value.trim()});
   });
   receiving.append(mEl("summary",null,"تعداد و وزن دریافتی / مغایرت"),mLabel("تعداد دریافتی",amount),
    mLabel("وزن واحد دریافتی (کیلوگرم)",weight.input),weight.output,mLabel("شرح مغایرت",note),submit);
   td.append(confirm,receiving);
  }
  if(canWarehouse&&row.status==="disputed"){
   const approve=mButton("تأیید اصلاح اکیپ",()=>send(approve,{action:"warehouse_approve"}));
   td.append(mEl("p",null,"مقدار اصلاحی: "+fa(row.crew_quantity)+" · وزن واحد: "+(row.crew_unit_weight_kg==null?"—":weightNumber.format(row.crew_unit_weight_kg)+" کیلوگرم")+" · "+row.discrepancy_note),approve);
  }
  if(technical&&row.status==="return_pending"&&!row.work_report_id){
   const quantity=mInput(Number(row.quantity),0,0.000001);
   quantity.value=String(row.quantity);quantity.required=true;
   const approve=mButton("تأیید برگشتی",()=>{
    if(!quantity.reportValidity())return;
    send(approve,{action:"finalize",quantity:quantity.value});
   });
   td.append(mLabel("مقدار تحویل‌شده به انبار",quantity),weightOutput(quantity,()=>movementWeight(row,item)).output,approve);
  }
  if(role==="admin"&&!row.work_report_id&&((row.kind==="received"&&row.status==="pending")||
   (row.kind==="returned"&&row.status==="return_pending"))){
   td.append(mButton("حذف رسید",async event=>{
    if(!confirm("رسید در انتظار تأیید حذف شود؟"))return;
    const button=event.currentTarget;button.disabled=true;
    try{
     if(LOCAL_DEMO){
      const data=readDemoWarehouse(),candidate=data.movements.find(item=>item.id===row.id);
      if(!candidate||candidate.status!==row.status)throw Error("وضعیت رسید تغییر کرده است.");
      data.movements=data.movements.filter(item=>item.id!==row.id);
      localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
     }else await warehouseRequest("receipts/"+row.id+"/remove",null,{});
     await reload();showSaveFeedback("رسید حذف شد.");
    }catch(error){error.textContent=error.message;showSaveFeedback(error.message,true);button.disabled=false;}
   }));
  }
  td.hidden=!td.childElementCount;
  if(!td.hidden)td.append(error);
  tr.append(td);table.tBodies[0].append(tr);
 }
 root.append(rows.length?table:mEl("p","hint","دریافتی ثبت نشده است."));
 return root;
}

function warehouseCell(label,value){
 const cell=mEl("td",null,value);
 cell.dataset.label=label;
 return cell;
}

const workDrafts={};
const workStatus={awaiting_return:"در انتظار تکمیل برگه برگشتی",return_pending:"در انتظار تأیید دفتر فنی",technical_pending:"در انتظار تأیید دفتر فنی",approved:"تأیید نهایی"};
let centralWorkReports=[];
function workScopeKey(scope){return JSON.stringify([scope.crew_type,scope.destination]);}
function operationDraft(scope){
 const key=workScopeKey(scope);
 return workDrafts[key]??={quantities:{},id:globalThis.crypto?.randomUUID?.()||Date.now()+"-"+Math.random()};
}
function quantityEntries(quantities){
 return Object.entries(quantities).filter(([,quantity])=>Number(quantity)>0).map(([key,quantity])=>{
  const [material,packaging_type,unit_weight_kg]=JSON.parse(key);
  return {material,packaging_type,unit_weight_kg,quantity:Number(quantity)};
 });
}
function reportPaintFamily(material, fallback=""){
 const group=warehouseGroup(material);
 if(group!=="other")return group;
 const label=(material?.name||"")+" "+fallback;
 if(isDualCoating(label))return "dual";
 if(label.includes("سرد"))return "cold";
 if(label.includes("گرم"))return "hot";
 return "other";
}
function paintRateRows(kind,report,catalog,consumption){
 const paints=new Map(catalog.map(item=>[item.name||item.material,item]));
 const totals={dual:{grams:null,length:0,area:0,missingWeight:false},cold:{grams:null,length:0,area:0,missingWeight:false}};
 const axialItems=kind==="axial"?report.items||[]:[];
 const extrusions=axialItems.filter(isTransverseExtrusion);
 const extrusionPaints=new Set(extrusions.map(item=>item.material).filter(Boolean));
 if(extrusions.length){
  totals.extrusion={grams:null,length:0,area:extrusions.reduce((sum,item)=>sum+transverseUsefulArea(item),0),
   missingWeight:axialItems.some(item=>!isTransverseExtrusion(item)&&extrusionPaints.has(item.material))};
 }
 const axialFamily=item=>reportPaintFamily(paints.get(item.material)||{name:item.material},item.pay_method);
 for(const item of consumption){
  const paint=paints.get(item.material)||{name:item.material};
  const row=extrusionPaints.has(item.material)?totals.extrusion:totals[reportPaintFamily(paint)];
  if(!row)continue;
  const weight=totalWeightKg({...paint,unit_weight_kg:item.unit_weight_kg??paint.unit_weight_kg},item.quantity??item.consumed);
  if(weight==null||!Number.isFinite(weight))row.missingWeight=true;
  else row.grams=(row.grams??0)+weight*1000;
 }
 function add(family,length,area){
  const row=totals[family];
  if(!row)return;
  row.length+=Number(length)||0;
  row.area+=Number(area)||0;
 }
 if(kind==="manual"){
  for(const operation of report.operations||[])for(const detail of operation.details||[]){
   const selected=paints.get(detail.color);
   const type=manualPaintType(operation,{...detail,paint_family:selected?.category||detail.paint_family});
   add(type==="anti_slip"?"dual":type,detail.total_m,detail.area_m2);
  }
 }else{
  const items=report.items||[];
  for(const item of items)if(!isTransverseExtrusion(item))add(axialFamily(item),axialMarkingMeasure(item).useful,0);
  // Older axial reports record kilograms by white/yellow. Assign them only where the family is identifiable.
  if(!consumption.length&&!report.work_flow&&!report.paint_rates?.length){
   for(const [color,key] of [["سفید","white_consumed"],["زرد","yellow_consumed"]]){
    const families=new Set(items.filter(item=>item.color===color).map(axialFamily));
    const kg=Number(report[key]);
    if(families.size===1&&report[key]!=null&&report[key]!==""&&Number.isFinite(kg)&&kg>=0){
     const row=totals[[...families][0]];
     if(row)row.grams=(row.grams??0)+kg*1000;
    }else if(families.size>1||report[key]==null||report[key]===""){
     for(const family of families)if(totals[family])totals[family].missingWeight=true;
    }
   }
  }
 }
 if(!consumption.length){
  for(const saved of report.paint_rates||[]){
   const row=totals[saved.family];
   if(row&&!row.missingWeight&&Number(saved.grams)>0)row.grams=Number(saved.grams);
  }
 }
 return Object.entries(totals).map(([family,row])=>{
  const grams=row.missingWeight?null:row.grams;
  return {family,grams,length:row.length,area:row.area,
   perMeter:row.length>0&&grams!=null?grams/row.length:null,
   perArea:row.area>0&&grams!=null?grams/row.area:null};
 });
}
function reportPaintRates(kind,report,stock){
 const entries=stock??centralWorkReports.find(work=>work.request_id===report.work_flow)?.stock??[];
 const catalog=entries.map(({material,unit,category})=>({name:material,unit,category}));
 return paintRateRows(kind,report,catalog,entries);
}
function reportPaintRateValues(kind,rates){
 return rates.map(row=>{
  const extrusion=row.family==="extrusion",area=kind==="manual"||extrusion;
  return [extrusion?"گرم اسکرید ـ اکستروژن عرضی":warehouseGroups[row.family],
   row.grams==null?"—":area?row.grams/1000:row.grams,area?"کیلوگرم":"گرم",
   area?row.area:row.length,area?"مترمربع":"متر مفید",
   area?(row.perArea==null?"—":row.perArea/1000):row.perMeter??"—",area?"کیلوگرم/مترمربع":"گرم/متر مفید"];
 });
}
function reportPaintRatesTable(kind,report,stock){
 const headers=["نوع رنگ","مصرف","واحد وزن","کارکرد مفید","واحد کارکرد","میانگین مصرف","واحد میانگین"];
 const rows=reportPaintRateValues(kind,reportPaintRates(kind,report,stock));
 const table=namedReportTable("میانگین مصرف رنگ",headers,rows);
 rows.forEach((row,index)=>{
  if(row[4]==="مترمربع"&&typeof row[5]==="number")table.tBodies[0].rows[index].cells[5].textContent=weightNumber.format(row[5]);
 });
 table.dataset.excelRows=JSON.stringify([headers,...rows]);
 return table;
}
function paintRatesSheet(reports,defaultKind){
 return {name:"میانگین مصرف رنگ",rows:[
  ["شماره گزارش","کد پروژه","نوع اکیپ","نوع رنگ","مصرف","واحد وزن","کارکرد","واحد کارکرد","میانگین","واحد میانگین"],
  ...reports.flatMap(entry=>{
   const report=defaultKind?entry:entry.report,kind=defaultKind||entry.kind;
   return reportPaintRateValues(kind,reportPaintRates(kind,report,entry.work?.stock)).map(row=>[
    report.report_no||report.id,projectCode(report),kind==="manual"?"دستی":"محوری",...row
   ]);
  })
 ]};
}
async function saveOperationWork(kind,report,reference=null){
 const scope={crew_type:kind,destination:kind==="manual"?report.crew:report.device_name};
 const draft=operationDraft(scope);
 if(reference)draft.id=reference.request_id;
 if(Object.values(draft.quantities).some(value=>!Number.isFinite(Number(value))||Number(value)<0))throw Error("مقادیر مصرف را بررسی کنید.");
 const consumption=quantityEntries(draft.quantities);
 const data=await warehouseData(scope);
 const painted=kind==="manual"?(report.operations||[]).flatMap(operation=>operation.hatch?
  operation.hatch.paints.map(item=>item.color):(operation.details||[]).map(item=>item.color)):(report.items||[]).map(item=>item.material);
 for(const name of new Set(painted.filter(Boolean))){
  if(!consumption.some(item=>item.material===name))throw Error("مصرف «"+name+"» را در جدول موجودی وارد کنید.");
 }
 report.paint_rates=paintRateRows(kind,report,data.materials,consumption);
 report.work_flow=draft.id;
 const payload={...scope,request_id:draft.id,...reference,report,consumption};
 let result;
 if(LOCAL_DEMO){
  const stored=readDemoWarehouse();
  stored.work_reports??=[];
  result=stored.work_reports.find(work=>work.request_id===draft.id);
  if(!result){
   const stock=[];
   for(const item of consumption){
    const material=stored.materials.find(candidate=>candidate.name===item.material);
    const opening=demoPackageStock(stored,{...scope,...item}),remaining=mRound(opening-item.quantity);
    if(!material||remaining<0)throw Error("موجودی «"+item.material+"» برای ثبت مصرف کافی نیست.");
    stock.push({...item,unit:material.unit,category:material.category,opening,consumed:item.quantity,balance:remaining});
    stored.movements.push({...scope,...item,kind:"consumed",status:"posted",created_at:new Date().toISOString(),id:(stored.movements.at(-1)?.id||0)+1,balance:remaining,package_balance:remaining,work_report_id:draft.id});
   }
   result={...scope,request_id:draft.id,report,stock,actor_id:currentUser().id,status:"awaiting_return",returns:[]};
   stored.work_reports.push(result);
   localStorage.setItem(warehouseStorageKey,JSON.stringify(stored));
  }
 }else result=await warehouseRequest("work-reports",null,payload);
 Object.assign(report,result.report);
 delete workDrafts[workScopeKey(scope)];
 return report;
}
async function loadWorkReports(){
 if(!currentUser()||currentUser().role==="warehouse")return [];
 if(!LOCAL_DEMO)return warehouseRequest("work-reports");
 const data=readDemoWarehouse(),user=currentUser();
 return (data.work_reports||[]).filter(row=>user.role==="admin"||(user.role==="technical"?["return_pending","technical_pending","approved"].includes(row.status):row.actor_id===user.id)).reverse()
  .map(row=>({...row,returns:data.movements.filter(item=>item.work_report_id===row.request_id&&item.kind==="returned").map(item=>({...data.materials.find(material=>material.name===item.material),...item}))}));
}
async function decideOperationWork(work,action,returns=[]){
 if(!LOCAL_DEMO)return warehouseRequest("work-reports/"+work.request_id+"/"+action,null,{returns});
 const data=readDemoWarehouse(),stored=(data.work_reports||[]).find(row=>row.request_id===work.request_id);
 if(!stored||!(action==="returns"?stored.status==="awaiting_return":["technical_pending","return_pending"].includes(stored.status)))throw Error("وضعیت گزارش تغییر کرده است. صفحه را به‌روزرسانی کنید.");
 if(action==="approve"){
  const amounts=new Map(returns.map(row=>[row.id,Number(row.quantity)]));
  for(const row of data.movements.filter(item=>item.work_report_id===work.request_id&&item.status==="return_pending")){
   const quantity=amounts.get(row.id)??Number(row.quantity);
   const balance=mRound(demoPackageStock(data,row)-quantity);
   if(balance<0)throw Error("موجودی «"+row.material+"» برای تأیید کافی نیست.");
   Object.assign(row,{quantity,balance,package_balance:balance,status:"approved"});
  }
  stored.status="approved";
 }
 else{
  for(const item of returns){
   const movement={crew_type:stored.crew_type,destination:stored.destination,...item};
   if(item.quantity>demoPackageStock(data,movement))throw Error("موجودی «"+item.material+"» برای ثبت برگشتی کافی نیست.");
   data.movements.push({...movement,work_report_id:stored.request_id,kind:"returned",status:"return_pending",created_at:new Date().toISOString(),
    id:(data.movements.at(-1)?.id||0)+1,delivered_quantity:item.quantity,delivered_unit_weight_kg:item.unit_weight_kg,balance:0});
  }
  stored.status="technical_pending";
 }
 localStorage.setItem(warehouseStorageKey,JSON.stringify(data));
}
function workReportCard(work){
 const card=reviewCard({kind:work.crew_type,report:work.report,deferSignatures:true});
 const entries=new Map(work.stock.map(row=>[packageKey(row),{
  item:row,opening:Number(row.opening),consumed:Number(row.consumed),declared:0,returned:0,balance:Number(row.balance)
 }]));
 for(const item of work.returns||[]){
  const row=entries.get(packageKey(item))||{item,opening:null,consumed:0,declared:0,returned:0,balance:null};
  row.declared+=Number(item.delivered_quantity??item.quantity);
  row.returnItem=item;
  if(item.status==="approved"){row.returned+=Number(item.quantity);row.balance=Number(item.package_balance??item.balance);}
  entries.set(packageKey(item),row);
 }
 const rows=[...entries.values()].map(({item,returnItem,opening,consumed,declared,returned,balance})=>[
  item.material,packageLabel(returnItem||item,item),opening??"—",consumed,declared,returned,balance??"—",unitWeightKg(returnItem||item)??"—",
  totalWeightKg(item,consumed)??"—",
  totalWeightKg(returnItem||item,declared)??"—",totalWeightKg(returnItem||item,returned)??"—",balance==null?"—":totalWeightKg(returnItem||item,balance)??"—"
 ]);
 const headers=["قلم","بسته‌بندی","موجودی پیش از مصرف","مصرف","برگشتی اعلامی","برگشتی تأییدشده","مانده",
  "وزن واحد (کیلوگرم)","وزن مصرف","وزن برگشتی اعلامی","وزن برگشتی تأییدشده","وزن مانده"];
 const table=namedReportTable("گردش اقلام",headers,rows.map(row=>row.map((value,index)=>index>=7&&typeof value==="number"?weightNumber.format(value):value)));
 table.dataset.excelRows=JSON.stringify([headers,...rows]);
 card.append(mEl("h4",null,"اقلام گزارش و مانده پس از تأیید برگشتی"),table,
  mEl("h4",null,"میانگین مصرف رنگ"),reportPaintRatesTable(work.crew_type,work.report,work.stock),reportSignatureTable(work.report));
 return card;
}
function renderWorkReports(scope,data,reload){
 const root=mEl("div","warehouse-view");
 root.append(mEl("h4",null,"برگهٔ برگشتی گزارش عملیات"));
 loadWorkReports().then(workReports=>{
  const selected=workReports.filter(work=>work.crew_type===scope.crew_type&&work.destination===scope.destination);
  if(!selected.length){root.append(mEl("p","hint","گزارش عملیاتی برای این مقصد ثبت نشده است."));return;}
  for(const work of selected){
   const line=mEl("article","manual-block"),status=mEl("p","manual-alert");
   line.append(mEl("strong",null,"گزارش "+fa(work.report.report_no||work.report.id)),mEl("p",null,workStatus[work.status]),
    mButton("مشاهدهٔ گزارش",()=>previewManualReport(workReportCard(work))));
   if(work.status==="awaiting_return"){
    const inputRows=packageBalances(data.balances).map(row=>{
     const input=mInput(0,0,0.000001);input.max=String(row.balance);
     return {input,row};
    });
    const grid=mEl("div","manual-grid");
    for(const {input,row} of inputRows){
     const label=row.material+" · "+packageLabel(row,data.materials.find(item=>item.name===row.material))+
      (row.unit_weight_kg==null?"":" "+weightNumber.format(row.unit_weight_kg)+" کیلویی")+" · مانده "+fa(row.balance);
     grid.append(mLabel(label,input),weightOutput(input,()=>row).output);
    }
    const send=mButton("ارسال برگه به دفتر فنی",async()=>{
     if(inputRows.some(({input})=>!input.reportValidity()))return;
     const returns=inputRows.filter(({input})=>Number(input.value)>0).map(({row,input})=>({...packageQuantityFields(row),quantity:input.value}));
     send.disabled=true;
     try{await decideOperationWork(work,"returns",returns);await reload();showSaveFeedback("برگشتی ثبت و به دفتر فنی ارسال شد.");}catch(e){status.textContent=e.message;showSaveFeedback(e.message,true);send.disabled=false;}
    });
    line.append(grid,mEl("p","hint","اگر برگشتی ندارید، مقادیر را خالی بگذارید."),send);
   }
   line.append(status);root.append(line);
  }
 }).catch(error=>root.append(mEl("p","manual-alert",error.message)));
 return root;
}
async function renderOperationReview(panel){
 const content=mEl("div"),error=mEl("p","manual-alert");
 panel.append(mEl("h2",null,"گزارش کامل عملیات و انبار"),error,content);
 try{
  centralWorkReports=await loadWorkReports();
  const reports=centralWorkReports.filter(work=>["return_pending","technical_pending","approved"].includes(work.status));
  if(!reports.length)content.textContent="گزارش آمادهٔ بررسی وجود ندارد.";
  for(const work of reports){
   const report=work.report,entry={kind:work.crew_type,work,report};
   const group=mEl("details","operation-review-group"),summary=mEl("summary");
   const date=report.date||isoToJalali(report.report_date);
   summary.append(mEl("strong",null,"گزارش "+fa(report.report_no||report.id)),
    mEl("span",null,[date,work.destination,report.region].filter(Boolean).join(" · ")),
    mEl("span","operation-review-status",workStatus[work.status]));
   const card=workReportCard(work),actions=mEl("div","manual-buttons operation-review-actions");
   actions.append(mButton("نمایش / چاپ گزارش کامل",()=>openTechnicalReport(entry)),
    mButton("اکسل گزارش کامل",()=>exportFullTechnicalReport(entry,panel)));
   if(accountCan(currentUser(),"edit_reports")){
    actions.append(mButton("ویرایش کامل گزارش",()=>editReviewFull(entry,content)));
   }
   if(accountCan(currentUser(),"approve_reports")&&["return_pending","technical_pending"].includes(work.status)){
    const edits=(work.returns||[]).filter(row=>row.status==="return_pending").map(row=>{
     const input=mInput(Number(row.quantity),0,0.000001);
     input.value=String(row.quantity);
     input.required=true;
     input.max="999999999.999999";
     return {row,input};
    });
    if(edits.length){
     const grid=mEl("div","manual-grid");
     for(const {row,input} of edits)grid.append(mLabel("مقدار نهایی "+row.material+" · اعلام اکیپ "+fa(row.delivered_quantity??row.quantity),input),weightOutput(input,()=>row).output);
     card.append(mEl("h4",null,"اصلاح مقدار برگشتی"),grid);
    }
    const approve=mButton("تأیید نهایی گزارش",async()=>{
     if(edits.some(({input})=>!input.reportValidity()))return;
     approve.disabled=true;
     try{await decideOperationWork(work,"approve",edits.map(({row,input})=>({id:row.id,quantity:input.value})));renderTechnical();showSaveFeedback("گزارش تأیید شد.");}catch(e){error.textContent=e.message;showSaveFeedback(e.message,true);approve.disabled=false;}
    });
    approve.classList.add("report-approve");
   actions.append(approve);
   }
   card.append(actions);group.append(summary,card);content.append(group);
  }
 }catch(e){error.textContent=e.message;}
}
