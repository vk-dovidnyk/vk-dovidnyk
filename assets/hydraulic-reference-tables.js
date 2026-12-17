(function () {
"use strict";
function $(id){return document.getElementById(id);}
function val(id){return Number($(id).value);}
function fmt(x,d){return Number.isFinite(x)?x.toLocaleString("uk-UA",{minimumFractionDigits:d,maximumFractionDigits:d}):"—";}
function put(id,x,d){$(id).textContent=fmt(x,d);}
function status(id,t,k){const e=$(id);e.className="status "+(k||"info");e.textContent=t;}
function lerp(x0,x1,y0,y1,x){return x1===x0?y0:y0+(y1-y0)*(x-x0)/(x1-x0);}
function bracket(rows,x,key){if(x<rows[0][key]||x>rows[rows.length-1][key])return null;for(let i=0;i<rows.length-1;i++)if(x>=rows[i][key]&&x<=rows[i+1][key])return{a:rows[i],b:rows[i+1]};return{a:rows[rows.length-1],b:rows[rows.length-1]};}
function interpolateRows(rows,x,key,fields){const p=bracket(rows,x,key);if(!p)return null;const o={};fields.forEach(k=>o[k]=lerp(p.a[key],p.b[key],p.a[k],p.b[k],x));o.bracket=[p.a[key],p.b[key]];return o;}
function esc(v){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function fillTable(id,rows,cols,sel){$(id).innerHTML=rows.map(r=>"<tr"+(sel&&Math.abs(r[sel.key]-sel.value)<1e-8?' class="selected"':"")+">"+cols.map(c=>"<td>"+esc(c.f(r))+"</td>").join("")+"</tr>").join("");}
document.querySelectorAll("[data-ref-tab]").forEach(b=>b.addEventListener("click",function(){const id=b.dataset.refTab;document.querySelectorAll("[data-ref-tab]").forEach(x=>{const a=x===b;x.classList.toggle("active",a);x.setAttribute("aria-selected",a?"true":"false");});document.querySelectorAll(".source-tab-panel").forEach(p=>{const a=p.id==="ref-tab-"+id;p.hidden=!a;p.classList.toggle("active",a);});try{history.replaceState(null,"","#"+id);}catch(e){}}));

/* LUKINYKH / PAVLOVSKY */
const LUKI_SLOPES=[0.5,1,2,3,4,5,7,10,15,20,30,50];
const LUKI_CIRCLE_D=[50,75,100,125,150,200,250,300,350,400,450,500,550,600,700,800,900,1000,1100,1200,1250,1300,1400,1500,1750,2000,2500];
const LUKI_RECT_B=[200,250,300,400,500,600,800,1000,1250,1600,2000,2500];
function lukiPreset(){const k=$("luki-kind").value,list=k==="rect"?LUKI_RECT_B:LUKI_CIRCLE_D,sel=$("luki-size"),old=Number(sel.value);sel.innerHTML=list.map(x=>"<option value='"+x+"'>"+x+" мм</option>").join("");const preferred=k==="rect"?500:250;sel.value=String(list.includes(old)?old:preferred);}
function renderLukiTable(k,size,n,fill,grid,selectedSlope){
 const head=$("luki-table-head"),body=$("luki-table-body");
 if(k==="dyker"){
  $("luki-table-title").textContent="Таблиця для повнопрофільного дюкера";
  $("luki-table-note").textContent="Повне заповнення: для кожного ухилу наведено витрату, швидкість і гідравлічний радіус.";
  head.innerHTML="<tr><th>Ухил i, ‰</th><th>Q, л/с</th><th>v, м/с</th><th>R, м</th></tr>";
  body.innerHTML=grid.map(x=>"<tr"+(Math.abs(x.slope-selectedSlope)<1e-8?' class=\"selected\"':"")+"><th scope=\"row\">"+fmt(x.slope,2)+"</th><td>"+fmt(x.Q,3)+"</td><td>"+fmt(x.v,3)+"</td><td>"+fmt(x.R,5)+"</td></tr>").join("");
  return;
 }
 const rect=k==="rect",max=rect?2:1;
 $("luki-table-title").textContent=rect?"Таблиця для прямокутного каналу":"Таблиця для круглої самопливної труби";
 $("luki-table-note").textContent="Компактна таблична форма: рядки — відносне наповнення "+(rect?"h/b":"h/D")+", стовпці — ухили. У клітинці окремими рядками наведені Q (л/с) та v (м/с). Значення обчислені за формулою Павловського.";
 head.innerHTML="<tr><th rowspan=\"2\">"+(rect?"h/b":"h/D")+"</th>"+LUKI_SLOPES.map(x=>"<th class=\"group-head\">i = "+fmt(x,2)+"‰</th>").join("")+"</tr><tr>"+LUKI_SLOPES.map(()=>"<th>Q / v</th>").join("")+"</tr>";
 const selected=Math.round(fill/0.05)*0.05,rows=[];
 for(let j=1;j<=Math.round(max/0.05);j++){
  const h=Number((j*0.05).toFixed(2)),g=lukiGeo(k,size,h,n),cells=[];
  for(const slope of LUKI_SLOPES){
   const x=lukiFlow(g,slope/1000);
   cells.push("<td><div class=\"qv-pair\"><span><b>Q</b> "+fmt(x.Q,x.Q<100?2:1)+"</span><span><b>v</b> "+fmt(x.v,3)+"</span></div></td>");
  }
  rows.push("<tr"+(Math.abs(h-selected)<1e-8?' class=\"selected\"':"")+"><th scope=\"row\">"+fmt(h,2)+"</th>"+cells.join("")+"</tr>");
 }
 body.innerHTML=rows.join("");
}
function lukiGeo(kind,size,fill,n){const s=size/1000;let A,P;if(kind==="rect"){A=s*s*fill;P=s+2*s*fill;}else{const p=Math.acos(1-2*(kind==="dyker"?1:fill));A=s*s/8*(2*p-Math.sin(2*p));P=s*p;}const R=A/P,y=2.5*Math.sqrt(n)-0.13-0.75*Math.sqrt(R)*(Math.sqrt(n)-0.1),C=Math.pow(R,y)/n;return{A,P,R,y,C};}
function lukiFlow(g,ip){const v=g.C*Math.sqrt(g.R*ip);return{v:v,Q:g.A*v*1000,R:g.R,A:g.A,C:g.C,y:g.y,i:ip*1000};}
function lukiRun(){const k=$("luki-kind").value,size=val("luki-size"),fill=k==="dyker"?1:val("luki-fill"),n=k==="dyker"?0.013:val("luki-n"),mode=$("luki-mode").value;
 if(!(size>=50&&size<=2500)){status("luki-status","Розмір має бути в межах 50–2500 мм.","bad");return;}
 if(!(n>=0.005&&n<=0.03)){status("luki-status","Коефіцієнт n має бути в межах 0,005–0,030.","bad");return;}
 if(k==="rect"&&!(fill>=0.05&&fill<=2)){status("luki-status","Для прямокутного перерізу h/b має бути від 0,05 до 2,00.","bad");return;}
 if(k!=="rect"&&!(fill>=0.05&&fill<=1)){status("luki-status","Для круглої труби h/D має бути від 0,05 до 1,00.","bad");return;}
 const g=lukiGeo(k,size,fill,n),grid=LUKI_SLOPES.map(s=>Object.assign(lukiFlow(g,s/1000),{slope:s}));let r,br;
 if(mode==="slope"){const x=val("luki-slope");r=interpolateRows(grid,x,"slope",["v","Q","R","A","C","y","i"]);if(!r){status("luki-status","Ухил поза табличним діапазоном 0,5–50‰. Екстраполяція не виконується.","bad");return;}br=r.bracket;}
 else{const x=val("luki-q"),p=bracket(grid,x,"Q");if(!(x>0)||!p){status("luki-status","Для цього перерізу й наповнення доступний діапазон Q становить "+fmt(grid[0].Q,3)+"–"+fmt(grid[grid.length-1].Q,3)+" л/с. Змініть Q або геометрію; екстраполяція не виконується.","bad");return;}const ip=lerp(p.a.Q,p.b.Q,p.a.slope/1000,p.b.slope/1000,x);r={i:ip*1000,Q:x,v:lerp(p.a.Q,p.b.Q,p.a.v,p.b.v,x),R:g.R,A:g.A,C:g.C,y:g.y};br=[p.a.Q,p.b.Q];}
 put("luki-out-q",r.Q,3);put("luki-out-v",r.v,3);put("luki-out-i",r.i,3);put("luki-out-r",g.R,5);put("luki-out-a",g.A,5);put("luki-out-c",g.C,3);
 let msg=(mode==="slope"?"Інтерполяція за ухилом між "+fmt(br[0],2)+" і "+fmt(br[1],2)+"‰.":"Інтерполяція за витратою між "+fmt(br[0],3)+" і "+fmt(br[1],3)+" л/с.")+" n="+fmt(n,3)+".";
 if(k==="dyker"){const L=Math.max(0,val("luki-length")),z=Math.max(0,val("luki-zeta")),hf=r.i/1000*L,hm=z*r.v*r.v/(2*9.80665);$("luki-headloss").hidden=false;$("luki-headloss").textContent="Втрати дюкера: по довжині "+fmt(hf,3)+" м; місцеві за введеною Σζ "+fmt(hm,3)+" м; разом "+fmt(hf+hm,3)+" м. Σζ приймається за схемою конкретного дюкера.";}else $("luki-headloss").hidden=true;
 status("luki-status",msg,"success");
 renderLukiTable(k,size,n,fill,grid,r.i);
}
function lukiModeUI(){const m=$("luki-mode").value;$("luki-slope-field").hidden=m!=="slope";$("luki-q-field").hidden=m!=="flow";}
function lukiKindUI(){
 const k=$("luki-kind").value;lukiPreset();
 $("luki-size-label").textContent=k==="rect"?"Ширина каналу b, мм":"Внутрішній діаметр D, мм";
 $("luki-fill-field").hidden=k==="dyker";$("luki-length-field").hidden=k!=="dyker";$("luki-zeta-field").hidden=k!=="dyker";
 if(k==="dyker"){
  $("luki-fill").value=1;$("luki-n").value="0.013";$("luki-n").disabled=true;
  $("luki-n-hint").textContent="n = 0,013 — напірний дюкер зі сталевих / чавунних труб.";
 }else if(k==="rect"){
  $("luki-n").value="0.014";$("luki-n").disabled=true;
  $("luki-n-hint").textContent="Для самопливного каналу приймається n = 0,014.";
 }else{
  $("luki-n").disabled=false;
  if(!["0.013","0.014"].includes($("luki-n").value))$("luki-n").value="0.014";
  $("luki-n-hint").textContent="Оберіть n = 0,014 для самопливної мережі або n = 0,013 для напірного сталевого / чавунного трубопроводу.";
 }
 if(k==="rect"){$("luki-fill-label").textContent="Наповнення h/b";$("luki-fill").max=2;}
 else{$("luki-fill-label").textContent="Наповнення h/D";$("luki-fill").max=1;}
 if(k!=="dyker"&&Number($("luki-fill").value)>(k==="rect"?2:1))$("luki-fill").value=0.55;
}
$("luki-calc").addEventListener("click",lukiRun);$("luki-mode").addEventListener("change",lukiModeUI);$("luki-kind").addEventListener("change",function(){lukiKindUI();lukiRun();});
$("luki-reset").addEventListener("click",function(){$("luki-kind").value="circle";$("luki-size").value=250;$("luki-fill").value=.55;$("luki-n").value=.014;$("luki-mode").value="slope";$("luki-slope").value=4;$("luki-q").value=20.7;$("luki-length").value=100;$("luki-zeta").value=0;lukiKindUI();lukiModeUI();lukiRun();});
lukiKindUI();lukiModeUI();lukiRun();

/* SHEVELEV */
const SHEV_V=[.2,.25,.3,.35,.4,.45,.5,.6,.7,.8,.9,1,1.2,1.5,1.8,2,2.5,3,4];
function shevLam(k,d,v,nu){
 if(k==="steel-new")return .312/Math.pow(d,.226)*Math.pow(1.9e-6+nu/v,.226);
 if(k==="cast-new"||k==="cast-la"||k==="cast-a")return .863/Math.pow(d,.284)*Math.pow(.55e-6+nu/v,.284);
 if(k==="steel-old"||k==="cast-old-la"||k==="cast-old-a")return v/nu>=9.2e5?.0210/Math.pow(d,.3):Math.pow(1.5e-6+nu/v,.3)/Math.pow(d,.3);
 if(k==="asbestos")return .184/Math.pow(d,.190)*Math.pow(.37e-6+nu/v,.190);
 if(k==="plastic")return .25*1.15/Math.pow(v*d/nu,.226);
 if(k==="glass")return .25*1.25/Math.pow(v*d/nu,.226);
 throw new Error("Unknown Shevelev method");
}
function shevAt(k,d,v,nu){const A=Math.PI*d*d/4,q=A*v*1000,re=v*d/nu,lam=shevLam(k,d,v,nu),g=lam*v*v/(2*9.80665*d);return{v:v,q:q,re:re,lambda:lam,grad:g,unit:g*1000};}
const SHEV_WATER_NU={0:1.791e-6,5:1.520e-6,10:1.308e-6,15:1.140e-6,20:1.004e-6,25:0.892e-6,30:0.800e-6};
function updateShevNuUI(){
 const t=$("shev-temp").value,manual=t==="manual",field=$("shev-nu");
 field.disabled=!manual;
 if(!manual)field.value=String(SHEV_WATER_NU[t]);
}
function shevRun(){const k=$("shev-kind").value,dmm=val("shev-d"),q=val("shev-q"),nu=val("shev-nu"),L=val("shev-length");if(!(dmm>=5&&dmm<=1600&&q>0&&nu>0&&L>=0)){status("shev-status","Перевірте dₚ (5–1600 мм), Q>0, ν>0 і L≥0.","bad");return;}const d=dmm/1000,grid=SHEV_V.map(v=>shevAt(k,d,v,nu)).sort((a,b)=>a.q-b.q);let r,br; if($("shev-interp").value==="linear"){r=interpolateRows(grid,q,"q",["v","re","lambda","grad","unit"]);if(!r){status("shev-status","Q поза швидкісним табличним рядом. Екстраполяція не виконується; оберіть прямий розрахунок за формулою.","bad");return;}br=r.bracket;}else{const v=q/1000/(Math.PI*d*d/4);r=shevAt(k,d,v,nu);}put("shev-out-v",r.v,3);put("shev-out-i",r.unit,3);put("shev-out-lambda",r.lambda,5);put("shev-out-re",r.re,0);put("shev-out-h",r.grad*L,3);let m=$("shev-interp").value==="linear"?"Лінійна інтерполяція між Q="+fmt(br[0],3)+" і "+fmt(br[1],3)+" л/с.":"Прямий розрахунок за формулою відповідного матеріалу.";
if($("shev-temp").value==="manual")m+=" ν введено вручну.";
else m+=" ν для води при "+$("shev-temp").value+" °C за таблицею властивостей води (IEC 63461:2024, табл. B.3; pабс = 10⁵ Па).";
if(r.re<4000)m+=" Re<4000: перевірте режим течії та застосовність історичної формули.";$("shev-table-head").innerHTML="<tr><th rowspan='2'>Q, л/с</th><th colspan='2' class='group-head'>dₚ = "+fmt(dmm,1)+" мм</th></tr><tr><th>v, м/с</th><th>1000i, мм/м</th></tr>";
status("shev-status",m,"success");
fillTable("shev-table-body",grid.map(x=>({q:x.q,v:x.v,i:x.unit})),[{f:x=>fmt(x.q,3)},{f:x=>fmt(x.v,3)},{f:x=>fmt(x.i,3)}]);}
const CAST_LA_DP=[51.6,82.6,102.0,127.2,152.4,202.6];
const CAST_A_DP=[253.0,304.4,352.4,401.4,450.6,500.8,600.2,699.4,799.8,899.2,998.4,1199.2];
function shevPreset(){
 const k=$("shev-kind").value,sel=$("shev-d"),old=Number(sel.value);
 let list=(k==="steel-new"||k==="steel-old")?[5.2,8.1,11.6,14.7,20.2,26.1,34.9,40,52,64,66.5,70,79.5,83,92.3,95,104,114,130,133,155,158,170,209,260,311,363,414,466,516,616,706,804,904,1004,1202,1400,1500,1600]:(k==="cast-la"||k==="cast-old-la")?CAST_LA_DP:(k==="cast-a"||k==="cast-old-a")?CAST_A_DP:k==="asbestos"?[50,75,100,125,150,200,250,300,350,400,450,500,600,700,800,900,1000]:k==="plastic"?[16,20,25,32,40,50,63,75,90,110,140,160,225,280,315]:k==="glass"?[45,68,93,122]:[];
 list=[...new Set(list)].sort((a,b)=>a-b);
 const preferred=(k==="steel-new"||k==="steel-old")?104:(k==="cast-la"||k==="cast-old-la")?CAST_LA_DP[0]:(k==="cast-a"||k==="cast-old-a")?CAST_A_DP[0]:k==="glass"?68:k==="plastic"?90:k==="asbestos"?100:list[0];
 sel.innerHTML=list.map(x=>"<option value='"+x+"'>"+fmt(x,1)+" мм</option>").join("");
 sel.value=String(list.includes(old)?old:preferred);
}
$("shev-kind").addEventListener("change",function(){shevPreset();shevRun();});
$("shev-temp").addEventListener("change",function(){updateShevNuUI();shevRun();});
$("shev-calc").addEventListener("click",shevRun);
$("shev-reset").addEventListener("click",function(){$("shev-kind").value="steel-old";shevPreset();$("shev-q").value=10;$("shev-temp").value="10";updateShevNuUI();$("shev-length").value=100;$("shev-interp").value="linear";shevRun();});
["shev-d","shev-q","shev-nu","shev-length","shev-interp"].forEach(id=>$(id).addEventListener("change",shevRun));
updateShevNuUI();shevPreset();shevRun();

/* DOBROMYSLOV / COLEBROOK-WHITE */
const DP={
 C:[[16,2],[20,2.2],[25,2.7],[32,3.5],[40,4.3],[50,5.4],[63,6.8],[110,11.8],[125,13.4]],
 T:[[12,2],[16,2.7],[20,3.4],[25,4.2],[32,5.4],[40,6.7]],
 PPR10:[[20,2.2],[25,2.3],[32,2.9],[40,3.7],[50,4.6],[63,5.8],[75,6.8],[90,8.2],[110,10.0],[125,11.4]],
 PPR16:[[16,2.2],[20,2.8],[25,3.5],[32,4.4],[40,5.5],[50,6.9],[63,8.6],[75,10.3],[90,12.3],[110,15.1],[125,17.1]],
 PPR20:[[16,2.7],[20,3.4],[25,4.2],[32,5.4],[40,6.7],[50,8.3],[63,10.5],[75,12.5],[90,15.0],[110,18.3],[125,20.8]],
 REHAU:[[16,2.2],[20,2.8],[25,3.5],[32,4.4],[40,5.5]]
};
const DP_META={
 C:{label:"Поліетилен низької густини (PE-LD), тип C",defaultIndex:5,note:"Тип C із поліетилену високого тиску (ПВД / PE-LD), табл. 1 Добромислова. Доступні типорозміри — за наявним набором таблиці."},
 T:{label:"Поліетилен низької густини (PE-LD), тип T",defaultIndex:5,note:"Тип T із поліетилену високого тиску (ПВД / PE-LD), табл. 2 Добромислова. Доступні типорозміри — за наявним набором таблиці."},
 PPR10:{label:"PP-R PN10 · S5 / SDR11",defaultIndex:2,note:"Wavin Ekoplastik PP-R PN10, S5 / SDR11. OD та товщини стінок за каталогом Wavin 2024."},
 PPR16:{label:"PP-R PN16 · S3,2 / SDR7,4",defaultIndex:3,note:"Wavin Ekoplastik PP-R PN16, S3,2 / SDR7,4. OD та товщини стінок за каталогом Wavin 2024."},
 PPR20:{label:"PP-R PN20 · S2,5 / SDR6",defaultIndex:3,note:"Wavin Ekoplastik PP-R PN20, S2,5 / SDR6. OD та товщини стінок за каталогом Wavin 2024."},
 REHAU:{label:"REHAU RAUTITAN flex · PE-Xa",defaultIndex:4,note:"REHAU RAUTITAN flex — зшитий поліетилен PE-Xa. OD та товщини стінок за технічною інформацією REHAU (редакція 2023)."}
};
function dobroLambda(Re,d,ke){
 if(Re<2300)return 64/Re;
 const lgA=Math.log10(3.7*d/ke),lgRe=Math.log10(Re),reKv=500*d/ke,lgReKv=Math.log10(reKv);
 const b=Math.min(2,1+lgRe/lgReKv),den=lgRe-1;
 const root=(0.5*(b/2+1.312*(2-b)*lgA/den))/lgA;
 if(!Number.isFinite(root)||root<=0)throw new Error("Не вдалося визначити λ за залежністю СП 40-102-2000.");
 return root*root;
}
function dobroAt(d,v,ke,nu){const A=Math.PI*d*d/4,q=A*v*1000,re=v*d/nu,lam=dobroLambda(re,d,ke),g=lam*v*v/(2*9.80665*d);return{v:v,q:q,re:re,lambda:lam,grad:g,unit:g*1000};}
function dobroPreset(){
 const t=$("dobro-type").value,arr=DP[t],meta=DP_META[t];
 $("dobro-pipe").innerHTML=arr.map((x,i)=>"<option value='"+i+"'>OD "+x[0]+" × e "+fmt(x[1],2)+" мм (ID "+fmt(x[0]-2*x[1],2)+" мм)</option>").join("");
 $("dobro-pipe").value=String(meta.defaultIndex);
 $("dobro-pipe-note").textContent=meta.note+" Внутрішній діаметр ID = OD − 2e.";
}
function dobroRun(){const t=$("dobro-type").value,row=DP[t][Number($("dobro-pipe").value)||0],d=(row[0]-2*row[1])/1000,q=val("dobro-q"),ke=val("dobro-ke")/1000,nu=val("dobro-nu"),L=val("dobro-length");if(!(d>0&&q>0&&ke>0&&nu>0&&L>=0)){status("dobro-status","Перевірте Q, kₑ, ν та L.","bad");return;}const speeds=[.2,.3,.4,.5,.75,1,1.2,1.5,2,2.5,3,4],grid=speeds.map(v=>dobroAt(d,v,ke,nu)).sort((a,b)=>a.q-b.q);let r,br;if($("dobro-interp").value==="linear"){r=interpolateRows(grid,q,"q",["v","re","lambda","grad","unit"]);if(!r){status("dobro-status","Q поза табличним рядом; екстраполяція не виконується. Оберіть прямий розрахунок або змініть витрату.","bad");return;}br=r.bracket;}else{const v=q/1000/(Math.PI*d*d/4);r=dobroAt(d,v,ke,nu);}put("dobro-out-d",d*1000,2);put("dobro-out-v",r.v,3);put("dobro-out-i",r.unit,3);put("dobro-out-lambda",r.lambda,5);put("dobro-out-re",r.re,0);put("dobro-out-h",r.grad*L,3);let m=$("dobro-interp").value==="linear"?"Лінійна інтерполяція між Q="+fmt(br[0],3)+" і "+fmt(br[1],3)+" л/с.":"Прямий розрахунок за залежністю СП 40-102-2000, формули (2)–(6).";
if(r.re<2300)m+=" Re<2300: застосовано ламінарну залежність λ=64/Re як окреме інженерне доповнення.";
else if(r.re<4000)m+=" Перехідна область Re=2300–4000: потрібна окрема інженерна перевірка.";
$("dobro-table-head").innerHTML="<tr><th rowspan='2'>Q, л/с</th><th colspan='2' class='group-head'>OD "+fmt(row[0],1)+" × "+fmt(row[1],2)+" мм · ID "+fmt(d*1000,2)+" мм</th></tr><tr><th>v, м/с</th><th>1000i, мм/м</th></tr>";
status("dobro-status",m,"success");
fillTable("dobro-table-body",grid.map(x=>({q:x.q,v:x.v,i:x.unit})),[{f:x=>fmt(x.q,3)},{f:x=>fmt(x.v,3)},{f:x=>fmt(x.i,3)}]);}
$("dobro-type").addEventListener("change",function(){dobroPreset();dobroRun();});$("dobro-pipe").addEventListener("change",dobroRun);$("dobro-calc").addEventListener("click",dobroRun);$("dobro-reset").addEventListener("click",function(){$("dobro-type").value="C";dobroPreset();$("dobro-pipe").value="5";$("dobro-q").value=1;$("dobro-ke").value=.02;$("dobro-nu").value=.00000131;$("dobro-length").value=100;$("dobro-interp").value="linear";dobroRun();});["dobro-q","dobro-ke","dobro-nu","dobro-length","dobro-interp"].forEach(id=>$(id).addEventListener("change",dobroRun));dobroPreset();dobroRun();
})();