// Водоспоживання за ДБН В.2.5-64:2012: обчислення, перенесені зі сторінки калькулятора без зміни чисел.
// Тут немає полів сторінки й мережі. Умови розрахунку сторінка передає через connect(): ті самі функції працюють у браузері й у тестах.
const WaterConsumption = (() => {
"use strict";
// basis, sumMethod, residentialTable, cl, normOverride: об'єкти з полем value; items(), a3Item(): поточний перелік; tables: таблиці А.5–А.9.
let basis,sumMethod,residentialTable,cl,normOverride,wcdbn64=null,getItems=()=>[],getA3=()=>null;
function connect(x){({basis,sumMethod,residentialTable,cl,normOverride}=x);getItems=x.items;getA3=x.a3Item}
const setTables=x=>{wcdbn64=x};
const a3data=[[1,"Мийка зі змішувачем",[[4,6],[4,6],[8,12],[8,12],[6,9],[125,125],[125,125]],1],[2,"Мийка зі змішувачем, з аератором",[[3,5],[3,5],[6,9],[6,9],[5,7],[120,120],[120,120]],0.6],[3,"Мийка з краном гарячої та холодної води",[null,null,null,[50,50],[50,50],[150,150],[150,150]],1],[4,"Душ індивідуального користування",[[5,7],[150,150],null,null,[12,13],null,[12,13]],0.2],[5,"Сидяча ванна",[[6,9],[100,100],null,[160,160],[11,17],null,[11,17]],1.1],[6,"Ванна завдовжки 1500–1700 мм",[[9,13],[125,125],null,[160,160],[11,17],null,[11,17]],1.1],[7,"Гігієнічний душ (біде)",[[0.5,0.5],[0.5,0.5],[0.5,0.5],[0.5,0.5],[0.5,0.5],[0.5,0.5],[0.5,0.5]],0.15],[8,"Унітаз зі змивним бачком",[[4,0],[12,0],[14,0],[12,0],[12,0],[12,0],[90,0]],1.6],[9,"Унітаз зі змивним краном",[[4,0],[12,0],[14,0],[12,0],[12,0],[12,0],[90,0]],1.4],[10,"Ванна для ніг зі змішувачем",[null,[100,100],null,[100,100],[25,25],[25,25],[25,25]],0.5],[11,"Пісуар",[null,[10,0],[10,0],[10,0],[10,0],[10,0],[20,0]],0.1],[12,"Умивальник зі змішувачем",[[2,3],[10,10],[2,3],[5,7],[4,6],[20,20],[20,20]],0.15],[13,"Ванна медична Ду = 20 мм",[null,null,null,[250,200],null,null,null],2.3],[14,"Ванна медична зі змішувачем Ду = 25 мм",[null,null,null,[300,250],null,null,null],3],[15,"Ванна медична зі змішувачем Ду = 32 мм",[null,null,null,[330,270],null,null,null],3],[16,"Субаквальна ванна",[null,null,null,[200,200],null,null,null],3],[17,"Ванна з підводним масажем",[null,null,null,[300,200],null,null,null],3],[18,"Контрастна ванна",[null,null,null,[200,200],null,null,null],3],[19,"Раковина лабораторна, водорозбірна колонка",[[10,0],[20,0],[20,0],[20,0],[20,0],null,null],0.3],[20,"Раковина зі змішувачем",[[4,6],[8,12],[8,12],[8,12],[8,12],null,null],0.4],[21,"Посудомийна машина побутова",[[58,0],null,null,null,null,null,null],0.16],[22,"Посудомийна машина виробнича",[null,null,null,null,null,null,null],null],[23,"Пральна машина побутова",[[50,0],null,null,null,null,null,null],null],[24,"Пральна машина виробнича",[null,null,null,null,null,null,null],null]];

const data=[
[1,"Житлові будинки без ванн","мешканець",100,40,110,45,1,24,"A1"],
[2,"Житлові будинки без ванн, з газопостачанням","мешканець",120,48,135,55,1,24,"A1"],
[3,"Житлові будинки з ваннами, водопідігрівач на твердому паливі","мешканець",150,60,170,70,1,24,"A1"],
[4,"Житлові будинки з газовими водонагрівачами","мешканець",210,85,235,95,1,24,"A1"],
[5,"Житлові будинки з централізованим ГВП, сидячі ванни","мешканець",230,95,260,105,1,24,"A1"],
[6,"Житлові будинки з ваннами понад 1500 мм","мешканець",250,100,285,115,1,24,"A1"],
[7,"Гуртожитки із загальними душовими","мешканець",90,50,90,50,1.1,24,"A2"],
[8,"Гуртожитки з душовими при всіх житлових кімнатах","мешканець",140,80,140,80,1.15,24,"A2"],
[9,"Готелі категорії * з пральнею","мешканець",120,70,120,70,1.1,24,"A2"],
[10,"Готелі категорії ** з пральнею","мешканець",150,90,150,90,1.15,24,"A2"],
[11,"Готелі категорії *** з пральнею","мешканець",190,100,190,100,1.15,24,"A2"],
[12,"Готелі категорії **** з пральнею","мешканець",230,140,230,140,1.15,24,"A2"],
[13,"Готелі категорії ***** з пральнею","мешканець",300,180,300,180,1.15,24,"A2"],
[14,"Лікувальні заклади із загальними ваннами та душами","ліжко",120,75,120,75,1.1,24,"A2"],
[15,"Лікувальні заклади із санвузлами біля палат","ліжко",200,90,200,90,1.1,24,"A2"],
[16,"Інфекційні лікувальні заклади","ліжко",240,110,240,110,1.1,24,"A2"],
[17,"Санаторії із загальними душовими","ліжко",130,65,130,65,1.15,24,"A2"],
[18,"Санаторії з душовими при всіх житлових кімнатах","ліжко",150,75,150,75,1.15,24,"A2"],
[19,"Санаторії з ваннами при всіх житлових кімнатах","ліжко",200,100,200,100,1.15,24,"A2"],
[20,"Спортивні комплекси зі столовими на напівфабрикатах без пральні","місце",60,30,60,30,1.15,24,"A2"],
[21,"Спортивні комплекси зі столовими на сировині та пральнями","місце",200,100,200,100,1.1,24,"A2"],
[22,"Дошкільні заклади, денне перебування, їдальня на напівфабрикатах","дитина",40,20,40,20,1.1,10,"A2"],
[23,"Дошкільні заклади, денне перебування, їдальня на сировині та пральня","дитина",80,30,80,30,1.1,10,"A2"],
[24,"Дошкільні заклади, цілодобове перебування, їдальня на напівфабрикатах","дитина",60,30,60,30,1.15,24,"A2"],
[25,"Дошкільні заклади, цілодобове перебування, їдальня на сировині та пральня","дитина",120,40,120,40,1.15,24,"A2"],
[26,"Навчальні заклади з душовими при спортзалах та їдальнями","учень/студент і викладач",20,8,20,8,1.1,8,"A2"],
[27,"НДІ, проєктні організації, бібліотеки, музеї, вокзали","працівник",15,6,15,6,1.2,8,"A2"],
[28,"Підприємства харчування без приготування їжі","страва",2,1,2,1,1,null,"A2"],
[29,"Підприємства харчування з приготуванням їжі в обідньому залі","страва",12,4,12,4,1,null,"A2"],
[30,"Підприємства харчування з приготуванням їжі на реалізацію додому","страва",10,3,10,3,1,null,"A2"],
[31,"Продовольчі магазини без холодильних установок","працівник/зміну або 20 м² торговельної зали",250,65,250,65,1.1,8,"A2"],
[32,"Промтоварні магазини","працівник/зміну",20,8,20,8,1.1,8,"A2"],
[33,"Поліклініки та амбулаторії — хворі","хворий",10,4,10,4,1.1,10,"A2"],
[34,"Поліклініки та амбулаторії — працівники","працівник/зміну",30,12,30,12,1,10,"A2"],
[35,"Аптеки — торговельний зал і допоміжні приміщення","працівник",30,12,30,12,1,12,"A2"],
[36,"Аптеки — лабораторія приготування ліків","працівник",310,55,310,55,1,12,"A2"],
[37,"Перукарні","робоче місце/зміну",56,33,56,33,1.1,12,"A2"],
[38,"Кінотеатри, театри, клуби — глядачі","людина",8,3,8,3,1,4,"A2"],
[39,"Кінотеатри, театри, клуби — артисти","людина",40,25,40,25,1,8,"A2"],
[40,"Стадіони та спортзали — глядачі","місце",3,1,3,1,1,4,"A2"],
[41,"Стадіони та спортзали — фізкультурники з душем","людина",50,30,50,30,1.15,11,"A2"],
[42,"Стадіони та спортзали — спортсмени з душем","людина",100,60,100,60,1.15,11,"A2"],
[43,"Плавальні басейни — глядачі","місце",3,1,3,1,1,6,"A2"],
[44,"Плавальні басейни — спортсмени з душем","людина",100,60,100,60,1,8,"A2"],
[45,"Плавальні басейни — поповнення басейну (10 % місткості)","м³ місткості басейну",100,0,100,0,1,8,"POOL"],
[46,"Бані — миття в мильній з ополіскуванням у душі","відвідувач",180,120,180,120,1,3,"A2"],
[47,"Бані — миття з оздоровчими процедурами","відвідувач",290,190,290,190,1,3,"A2"],
[48,"Бані — душевая кабіна","відвідувач",360,240,360,240,1,3,"A2"],
[49,"Бані — ванна кабіна","відвідувач",540,360,540,360,1,3,"A2"],
[50,"Пральні немеханізовані","кг сухої білизни",40,15,40,15,1,null,"A2"],
[51,"Пральні механізовані","кг сухої білизни",75,25,75,25,1,null,"A2"],
[52,"Виробничі цехи звичайні","працівник/зміну",25,11,25,11,1.15,8,"A2"],
[53,"Виробничі цехи з тепловиділенням понад 85 кДж/(м³·год)","працівник/зміну",45,24,45,24,1,6,"A2"],
[54,"Душові в побутових приміщеннях промислових підприємств","душова сітка/зміну",500,270,500,270,1.1,null,"A2"],
[55,"Заливання поверхні ковзанки","м²",0.5,0,0.5,0,1,null,"DAILY"],
[56,"Поливання трав'яного покриття","м²",3,0,3,0,1.2,null,"DAILY"],
[57,"Поливання футбольного поля","м²",0.5,0,0.5,0,1.2,null,"DAILY"],
[58,"Поливання інших спортивних споруд","м²",1.5,0,1.5,0,1.2,null,"DAILY"],
[59,"Поливання удосконалених покриттів, тротуарів, майданів і проїздів","м²",0.5,0,0.5,0,1.2,null,"DAILY"],
[60,"Поливання зелених насаджень, газонів і квітників","м²",3,0,3,0,1.2,null,"RANGE"],
[61,"Поливання ґрунтових зимових теплиць","м²",15,0,15,0,1.2,null,"DAILY"],
[62,"Поливання стелажних зимових теплиць","м²",6,0,6,0,1.2,null,"DAILY"],
[63,"Поливання парників усіх типів","м²",6,0,6,0,1.2,null,"DAILY"],
[64,"Поливання утепленого ґрунту","м²",6,0,6,0,1.2,null,"DAILY"],
[65,"Поливання присадибних ділянок","м²",6,0,6,0,1.2,null,"DAILY"]
];

const kdRows=[
[49,1.77,1.61,1.53,1.41,1.17,1.10],
[200,1.53,1.44,1.36,1.28,1.13,1.10],
[500,1.53,1.38,1.31,1.24,1.13,1.10],
[1000,1.51,1.36,1.27,1.22,1.12,1.10],
[5000,1.47,1.32,1.26,1.20,1.12,null],
[10000,1.45,1.31,1.25,1.19,null,null],
[50000,1.40,1.28,1.23,1.18,null,null]
];

function fmt(v,n=3){return v===null||!Number.isFinite(v)?'—':Number(v).toLocaleString('uk-UA',{minimumFractionDigits:0,maximumFractionDigits:n})}

function chosen(d){const zone=+cl.value;let total=zone===1?d[3]:d[5],hot=zone===1?d[4]:d[6];if(d[0]>=7&&zone>=3){total=Math.round(total*d[7]*10)/10;hot=Math.round(hot*d[7]*10)/10}return {total,hot}}
function getNorm(d,rangeValue){let n=chosen(d);if(d[9]==='POOL')return {total:100,hot:0,unit:'м³ місткості басейну',note:'10 % місткості = 100 л на 1 м³ місткості за добу'};if(d[9]==='RANGE'){const v=rangeValue===undefined?Number(normOverride.value):Number(rangeValue),base=Number.isFinite(v)&&v>=3&&v<=6?v:3;return {total:base*(+cl.value>=3?d[7]:1),hot:0,unit:d[2],note:'Нормативний діапазон 3–6 л/(добу·м²); вибране значення множиться на коефіцієнт А.2 для III–IV районів'}}return {total:n.total,hot:n.hot,unit:d[2],note:''}}
function kdIndex(q){if(q<10)return 0;if(q<15)return 1;if(q<20)return 2;if(q<30)return 3;if(q<=80)return 4;return 5}
function kdFor(q,count){if(!(q>0)||!Number.isInteger(count)||!(count>0))return null;const i=kdIndex(q);let ri;if(count<50)ri=0;else if(count<=200)ri=1;else if(count<=500)ri=2;else if(count<=1000)ri=3;else if(count<=5000)ri=4;else if(count<=10000)ri=5;else if(count<=50000)ri=6;else return null;return kdRows[ri][i+1]}
function counts(it,stream){if(basis.value==='U')return it.qty;const v=stream==='tot'?it.nTot:stream==='hot'?it.nHot:it.nCold;return Number.isFinite(v)?v:it.qty}
function rowCalc(it){if(it.special==='A3'){const a=it.a3||{},streams={tot:a.cold+a.hot,hot:a.hot,cold:a.cold},out={};for(const [key,litres] of Object.entries(streams)){const count=key==='tot'?it.nTot:key==='hot'?it.nHot:it.nCold,qHour=litres/1000,specific=count>0?qHour*1000/count:null,unknown=a.invalid||(key==='tot'?(a.coldUnknown||a.hotUnknown):key==='hot'?a.hotUnknown:a.coldUnknown);out[key]={qDay:null,qHour:unknown?null:qHour,specific:unknown?null:specific,kd:null,qMax:null}}return {hasT:true,out}}const T=it.T,hasT=Number.isFinite(T)&&T>0,streams={tot:it.total,hot:it.hot,cold:it.total-it.hot},out={};for(const [key,litres] of Object.entries(streams)){const qDay=litres/1000,qHour=hasT?qDay/T:null,count=counts(it,key),specific=hasT&&count>0?qHour*1000/count:null,kd=((it.special==='A1'||it.special==='A2')&&hasT&&specific!==null)?kdFor(specific,count):null;out[key]={qDay,qHour,specific,kd,qMax:kd===null?null:qDay*kd}}return {hasT,out}}

function roundVba(v){return Math.floor(v*100+0.6)/100}
function lerp(x0,x1,y0,y1,x){if(x1===x0)return y0;return y0+(y1-y0)*(x-x0)/(x1-x0)}
function bracket(nodes,x){
  if(x<=nodes[0])return [0,0];
  const last=nodes.length-1;if(x>=nodes[last])return [last,last];
  for(let i=0;i<last;i++)if(x>=nodes[i]&&x<=nodes[i+1])return [i,i+1];
  return null;
}
// Клітинки А.5: у перших п'яти наші числа (з Excel) відрізняються від надрукованих, решта збігаються з ДБН, але порушують зростання ряду.
const a5Doubts=[
 {kind:'cold_m3h',n:60,q:35,dbn:5.58},{kind:'cold_m3h',n:900,q:26,dbn:34.5},{kind:'total_m3h',n:1500,q:26,dbn:64.2},{kind:'cold_ls',n:3500,q:55,dbn:73.8},{kind:'total_m3h',n:5000,q:60,dbn:395},
 {kind:'total_ls',n:100,q:40,pair:{kind:'total_ls',n:90,q:40}},{kind:'total_m3h',n:9,q:20,pair:{kind:'total_m3h',n:9,q:18}},{kind:'cold_ls',n:400,q:14,pair:{kind:'cold_ls',n:400,q:12}}
];
const a5Names={total_ls:'загальна або гаряча, л/с',total_m3h:'загальна або гаряча, м³/год',cold_ls:'холодна, л/с',cold_m3h:'холодна, м³/год'};
const a5Value=x=>{const t=wcdbn64.a5[x.kind];return t.v[t.n.indexOf(x.n)][t.q.indexOf(x.q)]};
const a5Cell=x=>'N = '+fmt(x.n)+', '+x.q+' л/год, '+a5Names[x.kind];

let edgeStreams=new Set();

let tableNotes=new Map(),noteSource='';
function note(type,detail){if(!tableNotes.has(type))tableNotes.set(type,new Set());if(detail)tableNotes.get(type).add(detail)}

const a6a9Source={150:'А.6',170:'інтерполяція А.6–А.7',210:'А.7',230:'інтерполяція А.7–А.8',235:'інтерполяція А.7–А.8',250:'А.8',260:'інтерполяція А.8–А.9',285:'А.9'};
const a6a9Method=norm=>norm<150?'А.6 (150 л/добу)':a6a9Source[Math.round(norm)]+(a6a9Source[Math.round(norm)].startsWith('і')?' ('+Math.round(norm)+' л/добу)':'');
const streamNames={tot:'загальна',hot:'гаряча',cold:'холодна'};
const a5Method=(av,count)=>{let edge=false;for(const s of ['tot','hot','cold']){const n=count(s),q=av[s]?.qHour*1000/n;if(Number.isInteger(n)&&n>0&&q>0&&(q<4||q>80))edge=true}return 'А.5'+(edge?', крайній стовпець':'')};
function a5Lookup(q,n,kind,stream){
  if(!wcdbn64||!Number.isFinite(q)||q<=0||!Number.isInteger(n)||n<1||n>18000)return null;
  const t=wcdbn64.a5[kind],bn=bracket(t.n,n),bq=bracket(t.q,q);if(!bn||!bq)return null;
  const at=(ri)=>{
    const q0=t.q[bq[0]],q1=t.q[bq[1]],v0=t.v[ri][bq[0]],v1=t.v[ri][bq[1]];
    if(v0===null||v1===null||v0===undefined||v1===undefined)return null;
    return bq[0]===bq[1]?v0:lerp(q0,q1,v0,v1,q);
  };
  const v0=at(bn[0]),v1=at(bn[1]);if(v0===null||v1===null)return null;
  const eps=1e-9,who=noteSource+', '+streamNames[stream]+' '+fmt(q,2)+' л/год';
  if(q<t.q[0]-eps){note('low',who);edgeStreams.add(stream)}if(q>t.q.at(-1)+eps){note('high',who);edgeStreams.add(stream)}
  if(bn[0]!==bn[1]&&n!==t.n[bn[0]]&&n!==t.n[bn[1]]||bq[0]!==bq[1]&&Math.min(q-t.q[bq[0]],t.q[bq[1]]-q)>eps)note('nodes');
  // Клітинку враховано, якщо вона має ненульову вагу в інтерполяції.
  const used=x=>bn.some(i=>t.n[i]===x.n&&(bn[0]===bn[1]||n!==t.n[bn[0]+bn[1]-i]))&&bq.some(j=>t.q[j]===x.q&&(bq[0]===bq[1]||Math.abs(q-t.q[bq[0]+bq[1]-j])>eps));
  for(const x of a5Doubts)if(x.kind===kind&&(used(x)||x.pair&&used(x.pair)))
    note('cell',a5Cell(x)+(x.dbn?': у калькуляторі '+fmt(a5Value(x))+', у ДБН надруковано '+fmt(x.dbn)+', розбіжність джерел не вирішено':': число '+fmt(a5Value(x))+' менше за сусіднє '+fmt(a5Value(x.pair))+' (N = '+fmt(x.pair.n)+', '+x.pair.q+' л/год), обидва як у ДБН'));
  const value=bn[0]===bn[1]?v0:lerp(t.n[bn[0]],t.n[bn[1]],v0,v1,n);
  return Number.isFinite(value)?roundVba(value):null;
}
function a6a9Lookup(q,u){
  if(!wcdbn64||!Number.isFinite(q)||!Number.isFinite(u)||u<1||u>40000)return null;
  const qKey=String(q<150?150:Math.round(q)),values=wcdbn64.a6a9.tables[qKey];
  if(!values)return null;
  const bu=bracket(wcdbn64.a6a9.u,u);if(!bu)return null;
  // Кожен рядок містить рівно шість показників: total/hot/cold
  // у л/с та м³/год. Вузол U зберігається окремо в a6a9.u.
  const result=[0,1,2,3,4,5].map(j=>{
    const a=values[bu[0]][j],b=values[bu[1]][j];
    if(a===null||b===null||a===undefined||b===undefined)return null;
    const v=bu[0]===bu[1]?a:lerp(wcdbn64.a6a9.u[bu[0]],wcdbn64.a6a9.u[bu[1]],a,b,u);
    return Number.isFinite(v)?roundVba(v):null;
  });
  // Таблиця А.8 PDF ДБН: U=1, загальна годинна витрата — 9,35 м³/год.
  if(qKey==='250'&&u===1){result[3]=9.35;note('a8')}
  if(q<150)note('below150',noteSource+' '+fmt(q)+' л/добу');
  if(['170','230','235','260'].includes(qKey))note('between',noteSource+' '+qKey+' л/добу, '+a6a9Source[qKey]);
  if(bu[0]!==bu[1]&&u!==wcdbn64.a6a9.u[bu[0]]&&u!==wcdbn64.a6a9.u[bu[1]])note('nodes');
  return result;
}
const kminNodes=[1,1.2,1.4,1.6,1.8,2,2.25,2.5,2.75,3];
const kminValues=[1,.74,.54,.40,.29,.21,.14,.10,.07,.04];
function kminFor(kmax){
  if(!Number.isFinite(kmax)||kmax<1)return null;
  if(kmax>3)return .02;
  const b=bracket(kminNodes,kmax);if(!b)return null;
  if(b[0]===b[1])return kminValues[b[0]];
  return roundVba(lerp(kminNodes[b[0]],kminNodes[b[1]],kminValues[b[0]],kminValues[b[1]],kmax));
}
function streamEnabled(s){return true}
function peakForItem(it){const d=data.find(x=>x[0]===it.code),av=rowCalc(it).out;if(!['A1','A2','A3'].includes(it.special))return null;const get=(stream,count,kindLS,kindH)=>{if(!streamEnabled(stream))return {ls:null,h:null};if(!Number.isInteger(count)||count<1||!av[stream]||!(av[stream].qHour>0))return {ls:null,h:null};const q=av[stream].qHour*1000/count;return {ls:a5Lookup(q,count,kindLS,stream),h:a5Lookup(q,count,kindH,stream)}};noteSource=it.name;if(it.special==='A1'&&residentialTable.value==='A6A9'){const vals=a6a9Lookup(getNorm(d,it.rangeNorm).total,it.qty);if(!vals)return null;return {method:a6a9Method(getNorm(d,it.rangeNorm).total),total:{ls:vals[0],h:vals[3]},hot:streamEnabled('hot')?{ls:vals[1],h:vals[4]}:{ls:null,h:null},cold:streamEnabled('cold')?{ls:vals[2],h:vals[5]}:{ls:null,h:null},av}}return {method:a5Method(av,s=>it.special==='A3'?(s==='tot'?it.nTot:s==='hot'?it.nHot:it.nCold):counts(it,s)),total:get('tot',it.special==='A3'?it.nTot:counts(it,'tot'),'total_ls','total_m3h'),hot:get('hot',it.special==='A3'?it.nHot:counts(it,'hot'),'total_ls','total_m3h'),cold:get('cold',it.special==='A3'?it.nCold:counts(it,'cold'),'cold_ls','cold_m3h'),av}}
function minHour(peak,stream){const key=stream==='tot'?'total':stream,average=peak.av[key==='total'?'tot':key]?.qHour,max=peak[key]?.h;if(!(average>0)||!(max>0)||!Number.isFinite(max))return null;const kmin=kminFor(max/average);return kmin===null?null:average*kmin}
function combinedPeak(){noteSource='Уся група разом';const all=allItems(),active=all.filter(it=>['A1','A2','A3'].includes(it.special));if(!active.length)return null;const av={tot:0,hot:0,cold:0},countsSum={tot:0,hot:0,cold:0},complete={tot:true,hot:true,cold:true};active.forEach(it=>{const o=rowCalc(it).out;for(const s of ['tot','hot','cold']){const n=it.special==='A3'?(s==='tot'?it.nTot:s==='hot'?it.nHot:it.nCold):counts(it,s);if(o[s].qHour!==null)av[s]+=o[s].qHour;else if(Number.isInteger(n)&&n>0)complete[s]=false;if(Number.isInteger(n)&&n>0)countsSum[s]+=n}});let vals=null,method='А.5 (спільний розрахунок)';const residential=active.every(it=>it.special==='A1'),norms=[...new Set(active.filter(it=>it.special==='A1').map(it=>getNorm(data.find(d=>d[0]===it.code),it.rangeNorm).total))];if(residential&&residentialTable.value==='A6A9'&&norms.length===1){const u=active.reduce((a,it)=>a+it.qty,0);vals=a6a9Lookup(norms[0],u);method='А.6–А.9 (спільний розрахунок)';if(vals){const total={ls:vals[0],h:vals[3]},hot=streamEnabled('hot')?{ls:vals[1],h:vals[4]}:{ls:null,h:null},cold=streamEnabled('cold')?{ls:vals[2],h:vals[5]}:{ls:null,h:null};return {method,total,hot,cold,av}}}
const get=(s,kindLS,kindH)=>{if(!streamEnabled(s)||!complete[s])return {ls:null,h:null};const n=countsSum[s],q=av[s];if(q===0)return {ls:0,h:0};if(!(q>0)||!Number.isInteger(n)||n<1)return {ls:null,h:null};const specific=q*1000/n;return {ls:a5Lookup(specific,n,kindLS,s),h:a5Lookup(specific,n,kindH,s)}};return {method,total:get('tot','total_ls','total_m3h'),hot:get('hot','total_ls','total_m3h'),cold:get('cold','cold_ls','cold_m3h'),av}}
function combinedDailyMax(){const src=getItems().filter(it=>it.special==='A1'||it.special==='A2'),out={tot:null,hot:null,cold:null};if(!src.length)return out;if(sumMethod.value==='ordinary'){for(const s of ['tot','hot','cold']){let sum=0,ok=true;src.forEach(it=>{const v=rowCalc(it).out[s].qMax;if(v===null||!Number.isFinite(v))ok=false;else sum+=v});out[s]=ok?sum:null}return out}for(const s of ['tot','hot','cold']){let day=0,hour=0,count=0,ok=true;src.forEach(it=>{const o=rowCalc(it).out[s],n=counts(it,s);if(o.qDay===0&&o.qHour===0)return;if(o.qDay===null||o.qHour===null||!Number.isInteger(n)||n<1){if(o.qDay>0||o.qHour>0)ok=false;return}day+=o.qDay;hour+=o.qHour;count+=n});const specific=count>0?hour*1000/count:null,kd=specific!==null?kdFor(specific,count):null;out[s]=ok?(count===0?0:kd!==null?day*kd:null):null}return out}

function allItems(){const a3=getA3();return [...getItems(),...(a3?[a3]:[])]}
// Сума максимумів окремих споживачів або спільний розрахунок групи.
function aggregatePeak(){const all=allItems();let aggregate;if(sumMethod.value==='ordinary'){const sums={total:{ls:0,h:0},hot:{ls:0,h:0},cold:{ls:0,h:0}},valid={total:true,hot:true,cold:true};all.forEach(it=>{const p=peakForItem(it);if(!p){for(const [s,key] of [['total','tot'],['hot','hot'],['cold','cold']])if(streamEnabled(key)&&rowCalc(it).out[key].qHour>0)valid[s]=false;return}for(const [s,key] of [['total','tot'],['hot','hot'],['cold','cold']]){if(!streamEnabled(key))continue;const active=p.av[key].qHour>0||p.av[key].qDay>0||(it.special==='A3'&&((key==='tot'?it.nTot:key==='hot'?it.nHot:it.nCold)>0));if(active&&(!Number.isFinite(p[s].ls)||!Number.isFinite(p[s].h)))valid[s]=false;if(Number.isFinite(p[s].ls))sums[s].ls+=p[s].ls;if(Number.isFinite(p[s].h))sums[s].h+=p[s].h}});aggregate={method:'Звичайне',total:{ls:valid.total?sums.total.ls:null,h:valid.total?sums.total.h:null},hot:{ls:valid.hot?sums.hot.ls:null,h:valid.hot?sums.hot.h:null},cold:{ls:valid.cold?sums.cold.ls:null,h:valid.cold?sums.cold.h:null},av:{tot:{qHour:all.reduce((a,it)=>a+(rowCalc(it).out.tot.qHour||0),0)},hot:{qHour:all.reduce((a,it)=>a+(rowCalc(it).out.hot.qHour||0),0)},cold:{qHour:all.reduce((a,it)=>a+(rowCalc(it).out.cold.qHour||0),0)}}}}else{aggregate=combinedPeak();if(aggregate)aggregate.method='За ДБН · '+aggregate.method}
return aggregate}

const resetNotes=()=>{tableNotes=new Map()},resetEdges=()=>{edgeStreams=new Set()};
return {connect,setTables,a3data,data,kdRows,fmt,getNorm,kdFor,counts,rowCalc,a5Doubts,a5Value,a5Cell,a5Lookup,a6a9Lookup,kminFor,peakForItem,minHour,combinedPeak,combinedDailyMax,aggregatePeak,allItems,note,resetNotes,resetEdges,notes:()=>tableNotes,edges:()=>edgeStreams};
})();
