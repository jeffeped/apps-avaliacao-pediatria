const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(process.argv[2]||path.join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('function exportarFrequencia(){'),end=html.indexOf('\nfunction renderEvaluation()',start);
assert.ok(start>=0&&end>start);
const resident={id:'fake',nome:'Residente fictício',ano:'R3',modulo:'Ambulatório',modulosPorData:{'2026-11-23':'Enfermaria','2026-11-24':'UTIN','2026-11-25':''}};
const collective={id:'col',nome:'Outro fictício',ano:'R2',modulo:'Consultório'};
const days=['2026-11-23','2026-11-24','2026-11-25','2026-11-26'];
const signature=(...k)=>JSON.stringify(k);
let list,head;
vm.runInNewContext(html.slice(start,end)+'\nexportarFrequencia();',{
 attendanceVisibleResidents:()=>[resident,collective],attendanceWeekStart:days[0],weekDays:()=>days,afTurnos:['Manhã','Tarde'],
 attendanceKey:signature,attendanceLabels:{P:'Presente'},attendanceSaved:k=>{const [,d,t]=JSON.parse(k);return t==='Manhã'&&d!==days[3]?'P':'';},
 baixarCsv:(_name,h,l)=>{head=Array.from(h);list=Array.from(l,line=>[line[2],line[3],line[4],line[5]]);}
});
assert.equal(head[2],'Módulo');
assert.deepEqual(list.map(l=>l[0]),['Enfermaria','UTIN','Módulo a conferir','Consultório','Consultório','Consultório']);
assert.deepEqual(list.slice(0,3).map(l=>l[1]),days.slice(0,3));
assert.ok(list.every(l=>l[2]==='Manhã'&&l[3]==='Presente'));
console.log('OK: troca de módulo na semana, data ambígua, modo coletivo e apenas registros salvos.');