const fs=require('fs');eval(fs.readFileSync('../mockup/calculation.js','utf8')+fs.readFileSync('../mockup/samples.js','utf8')+fs.readFileSync('../mockup/presets.js','utf8')+fs.readFileSync('../mockup/controls.js','utf8').replace('__WANT__',fs.readFileSync('expected.json','utf8'))+';globalThis.CO=CONTROLS;globalThis.cc=checkControl;globalThis.C=Core;globalThis.P=PRESETS');
let ok=0,all=0;for(const x of CO)for(const q of cc(x)){all++;if(q.ok)ok++;else console.log(x.no,q.name,q.want,q.got)}console.log('controls',ok,'of',all);
// Сітка п. 6.2.12 для окремої перевірки
const g=[];for(const N of [1,999,1000,1001,5000,5001,9999,10000,10001,24999,25000,25001,50000,50001,100001])for(const ha of [1,149.9,150,150.1,151,900])for(const hi of [false,true])for(const [a,b] of [[10,10],[20,15],[35,30],[60,null],[110,60]]){const f={inner:5,time:3,custom:null},r=C.fireDemand(f,N,hi,[{name:'П',fire:{place:'out',area:ha,outer:a,inner:5,twin:b}}]);g.push([N,ha,hi,a,b,r.ok?r.q:null,r.count])}
// Рік
const Y=[];for(const y of [2024,2027,2028,2100,2000])for(const c of [{from:1,to:12,week:7},{from:9,to:5,week:5,stops:'25.12-08.01; 24.03'},{from:11,to:2,week:6},{from:4,to:9,week:7,stops:'10.07–24.07,29.02'},{from:2,to:2,week:1},{from:1,to:12,week:5,stops:'29.02;01.05-09.05'}])Y.push([y,c,C.workDays(c,y)]);
fs.writeFileSync('grid.json',JSON.stringify({g,Y}));
console.log('bad stops',C.readStops('31.02; 5; 01.13; 10.07-',2027).bad.length,'short',[[500,5000],[501,5000],[500,5001],[null,100]].map(([l,p])=>C.shortLine(l,p,[]).exempt),[40,40.1,null].map(o=>C.shortLine(500,0,[{fire:{outer:o}}]).exempt));
