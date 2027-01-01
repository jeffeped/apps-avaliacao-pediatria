// Ensaios locais de lógica, DOM simulado e nenhuma chamada de rede.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict'),test=require('node:test');
const read=p=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');
const a=read('residentes/index.html'),p=read('portal-preceptor/index.html'),r=read('portal-residente/index.html');
const between=(s,x,y)=>{const i=s.indexOf(x),j=s.indexOf(y,i);assert.ok(i>=0&&j>i,x);return s.slice(i,j)+'\n'};
const one=(s,x)=>between(s,x,'\n');
const instant='2026-12-30T21:30:00-04:00',Local=class extends Date{constructor(...args){super(...(args.length?args:[instant]));}};
function env(extra={}){
  const els={},events={},storage=new Map(),msgs=[];
  const el=id=>els[id]??={value:'',textContent:'',classList:{add(){},remove(){},toggle(){}},checked:false,disabled:false,
    selectedOptions:[{textContent:'Ambulatório'}],before(){},add(){},append(){},elements:[],replaceChildren(){this.value='';},addEventListener(k,f){events[id+'_'+k]=f}};
  const world={document:{getElementById:el,createElement:()=>el('fake'),addEventListener(){},querySelectorAll(){return []}},
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    Date:Local,confirm:()=>true,esc:String,escHtml:String,period:String,toast:x=>msgs.push(x),showToast:x=>msgs.push(x),addEventListener(){},...extra};
  world.window=world;vm.createContext(world);
  const run=s=>vm.runInContext(s,world);
  run(read('shared/academic-year.js'));
  return {el,world,run,events,storage,msgs};
}
test('01 · A data de Manaus é a mesma após as 20h nos três portais',()=>{
 const e=env();e.run(one(a,'function isoToday()')+between(p,'function manausDate()', 'function setDefaultPeriod()')+one(r,'function nowManaus()'));
 for(const x of ['isoToday()','manausDate()','nowManaus().data'])assert.equal(e.run(x),'2026-12-30');
});
test('02 · Semana local preserva falta e atraso, não preenche o futuro e reverte se o disco falhar',()=>{
 const e=env({APP:{residentes:{R2:{x:{name:'Exemplo',attendance:{'2026-12-28':{morning:'A',afternoon:'T'}}}}},programas:{R2:{}}},KEY:'k',currentDay:'2026-12-30',homeYear:'R2',renderHome(){}});
 e.run(['isoToday','fmtBR','addDays','startOfWeek','currentWeekDays','isModuleDay'].map(f=>one(a,'function '+f+'(')).join('')+between(a,'function editLocalSlots','function renderDayLabel'));
 e.run("markAllWeek('P')");
 const att=JSON.parse(e.storage.get('k')).residentes.R2.x.attendance;
 assert.equal(Object.keys(att).length,3);assert.equal(att['2026-12-28'].morning,'A');assert.equal(att['2026-12-28'].afternoon,'T');assert.equal(att['2026-12-30'].morning,'P');
 e.world.localStorage.setItem=()=>{throw Error('Disco cheio')};
 e.run("editLocalSlots(['x'],['2026-12-28'],'P','morning')");assert.equal(e.world.APP.residentes.R2.x.attendance['2026-12-28'].morning,'A');
});
test('03 · Preceptor preenche 6 turnos até quarta, sem incluir quinta ou sexta',()=>{
 const e=env({attendanceWeekStart:'2026-12-28',attendanceBusy:false,attendanceReady:true,attendanceMode:'week',attendanceVisibleResidents:()=>[{id:'x'}],attendanceRecords:{},attendanceDraft:{},renderAttendance(){}});
 e.run(one(p,'function weekDays(')+between(p,'const afTurnos=', 'async function loadAttendance()')+between(p,'function attendanceIcon(', "af('afControls').addEventListener")+between(p,'function manausDate()', 'function setDefaultPeriod()'));
 e.run("attendanceFillResidentWeek('x')");const keys=Object.keys(e.world.attendanceDraft);
 assert.equal(keys.length,6);assert.ok(keys.every(k=>JSON.parse(k)[1]<='2026-12-30'));assert.equal(e.run("attendanceIcon('T')"),'T');
});
test('04 · Limpeza não apaga fila pendente, corrompida ou sem autorização',()=>{
 let yes=false,reload=0;
 const e=env({KEY:'k',PONTO_KEY:'p',ResidPedSecurity:{busy:()=>false,unlocked:()=>yes},prompt:()=> 'REMOVER',location:{reload(){reload++}}});
 e.run(between(a,'function limparTodosDados()', '// ===='));
 e.storage.set('k','teste');e.run('limparTodosDados()');yes=true;
 for(const data of ['xyz','[1]']){e.storage.set('residped_pendentes',data);e.run('limparTodosDados()');assert.ok(e.storage.has('k'));}
 e.storage.set('residped_pendentes','[]');e.storage.set('residped_fila_legada_v1','teste');e.run('limparTodosDados()');assert.equal(reload,1);assert.equal(e.storage.size,0);
});
function evaluation(){
 const sent=[],e=env({profile:{},api:async(t,d)=>sent.push(d),loadEvaluationExports:async()=>{}});
 e.run(one(p,'let evaluationResidents=')+one(p,'const EVALUATION_ITEMS=')+one(p,'const af=id=>')+between(p,'function evaluationDirty()', 'function setDefaultPeriod()')+"evaluationResidents=[{id:'a',nome:'A',ano:'R2'},{id:'b',nome:'B',ano:'R2'}];evaluationModuleReady=true;");
 e.el('evalYear').value='R2';e.el('evalModule').value='Ambulatório';e.el('evalResident').value='a';e.run('changeEvaluationTarget(false)');e.el('evalPeriod').value='P1';
 return {...e,sent};
}
test('05 · Nove notas explícitas, incluindo zero. Campo vazio bloqueia o envio',async()=>{
 const e=evaluation();await e.run('saveEvaluation()');assert.equal(e.sent.length,0);assert.equal(e.run('evaluationScores.filter(n=>n===null).length'),9);
 e.run("for(let i=0;i<9;i++)setEvaluationScore(i,'0')");await e.run('saveEvaluation()');assert.equal(e.sent.length,1);assert.ok(e.sent[0].itens.every(t=>t.escore===0));
});
test('06 · Média 6,952 permanece Regular e a troca de pessoa exige decisão',()=>{
 const e=evaluation();e.run("for(let i=0;i<9;i++)setEvaluationScore(i,i===8?'6':'7')");assert.equal(e.el('evalFinal').textContent,'6,952');assert.equal(e.el('evalConcept').textContent,'Regular');
 e.el('evalObs').value='Pessoa A';e.world.confirm=()=>false;e.el('evalResident').value='b';e.run('changeEvaluationTarget(false)');assert.equal(e.el('evalResident').value,'a');assert.equal(e.el('evalObs').value,'Pessoa A');
 e.world.confirm=()=>true;e.el('evalResident').value='b';e.run('changeEvaluationTarget(false)');assert.equal(e.el('evalObs').value,'');assert.equal(e.run('evaluationScores.every(n=>n===null)'),true);
});
test('07 · EPA limpa observação, devolutiva, nível e ciência na troca de residente',async()=>{
 const e=env({Image:class{},Option:class{}});e.run(read('portal-preceptor/epa-piloto.js'));
 const api=async(t,d)=>d.acao==='preparar'?{catalogo:'SBP-71-2026',seletor:'ano-v1',modulos:['Cenário'],preceptor:{nome:'Exemplo'}}:d.acao==='residentes'?{ano:'R2',residentes:[{id:'a',nome:'A'},{id:'b',nome:'B'}]}:{registros:[]};
 e.el('fe-ano').value='R2';await e.world.residPedFichaEpa.abrir(api);e.el('fe-res').value='a';e.events['fe-res_change']();
 for(const k of ['obs','feedback','nivel','pacto','contexto'])e.el('fe-'+k).value='A';
 e.el('fe-ciencia').checked=true;e.el('fe-res').value='b';e.world.confirm=()=>false;e.events['fe-res_change']();assert.equal(e.el('fe-res').value,'a');assert.equal(e.el('fe-ciencia').checked,true);
 e.el('fe-res').value='b';e.world.confirm=()=>true;e.events['fe-res_change']();assert.equal(e.el('fe-ciencia').checked,false);assert.equal(e.world.residPedFichaEpa.dirty(),false);
});
function resident(api){
 const e=env({api,TOKEN:'teste',PROFILE:{ano:'R2',id:'x',email:'x@example.test'},COMP:{R2:['Exemplo']},AUTO_CYCLE:1,ANSWERS:{0:4}});
 e.run(between(r,'const autoDrafts=', 'function renderModule()')+"autoYear=2026;receiptState='ready';");
 e.el('periodo').value='Etapa 1';e.el('reflexao').value='Reflexão';return e;
}
test('08 · Resposta tardia não muda a conclusão de T1 para T2',async()=>{
 let release;const e=resident(()=>new Promise(res=>{release=res}));const pending=e.run('salvarAuto()');
 e.run('selectCycle(2)');assert.equal(e.world.AUTO_CYCLE,1);
 release({anoLetivo:2026,ciclo:1,enviadaEm:'2026-12-30'});await pending;
 assert.equal(e.run('autoReceipts.has(1)&&!autoReceipts.has(2)'),true);assert.equal(e.storage.size,0);
});
test('09 · Confirmação perdida exige releitura e a consulta central recupera o comprovante',async()=>{
 const e=resident(async()=>{throw Error('Rede')});await e.run('salvarAuto()');assert.equal(e.run('receiptState'),'unknown');assert.equal(e.el('save-auto').disabled,true);
 e.world.api=async()=>({anoLetivo:2026,ciclos:[{ciclo:1,enviadaEm:'2026-12-30'}]});await e.run('loadReceipts()');
 assert.equal(e.run('autoDrafts.size'),0);assert.equal(e.run('autoReceipts.has(1)'),true);
});
test('10 · Cancelar a saída mantém perfil, tema pendente e sessão',async()=>{
 const e=env({TOKEN:'teste',PROFILE:{papel:'residente'},autoSaving:false,MODULE_ANSWERS:{},autoDrafts:new Map(),residentTopics:{hasUnsaved:()=>true},confirm:()=>false,start(){},logout(){throw Error('Não sair')}});
 e.run(read('portal-residente/point-security.js'));await e.run('logout()');assert.equal(e.world.TOKEN,'teste');assert.ok(e.world.PROFILE);
});
test('11 · Painel por data e identificador. Fonte indisponível difere de pendência',()=>{
 const e=env({supervisionDate:String});const source=read('residentes/admin-residency-dashboard.js');
 e.run(between(source,'function termDetails(', "window.addEventListener('DOMContentLoaded'"));
 const card=(data,results)=>e.world.termDetails({term:{P:1,A:0,T:0},id:'a',year:'R2'},e.world.ResidAcademic.period(2026,3),2026,3,'2026-12-30',results,data);
 const lost=card({},null);assert.equal(lost.auto,'Consulta indisponível');assert.equal(lost.pending.join(','),'falha');
 const own={ano:'R2',residenteId:'a',data:'2026-10-10'};
 const ok=card({ciclos:[],epas:[{...own,tipo:'simulacao'}]},[{...own,periodo:'P1'},{...own,periodo:'P2',residenteId:'b'},{...own,periodo:'P2',data:'2026-12-15'}]);assert.match(ok.proof,/P1 registrada · P2 sem identificação/);assert.match(ok.auto,/Pendente/);assert.match(ok.epas,/0 real/);
});
test('12 · Scripts compilam individualmente em cada portal. Recursos do cache existem',()=>{
 for(const folder of ['residentes','portal-preceptor','portal-residente']){
  const html=read(folder+'/index.html'),seen=new Set();
  for(const tag of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)){
   const url=tag[1].match(/src="([^"]+)"/)?.[1];if(url?.startsWith('https:'))continue;
   new vm.Script(url?read(folder+'/'+url.split('?')[0]):tag[2]);
  }
  const sw=read(folder+'/sw.js');new vm.Script(sw);
  for(const asset of vm.runInNewContext(sw.match(/const FILES=(\[.*?\]);/)[1])){
    if(asset!=='./')assert.ok(read(folder+'/'+asset.split('?')[0]).length>0,asset);
    assert.ok(!seen.has(asset));seen.add(asset);
  }
 }
});


test('13 · Recuperação isolada de cópia local de 17 residentes e recusa de fila corrompida',async()=>{
 const src=read('residentes/admin-security.js'),residentes={R1:{},R2:{},R3:{}};
 for(let i=0;i<17;i++)residentes['R'+(1+i%3)]['x'+i]={id:'x'+i,name:'Fictício '+i,attendance:{'2026-12-28':{morning:i%2?'A':'P',afternoon:i%3?'P':'T'}}};
 const app={residentes},files=[];
 const e=env({APP:app,unlocked:()=>true,running:null,reviewLoading:false,status(){},legacyKey:'legacy',setTimeout(){},Blob,URL:{createObjectURL:b=>files.push(b)}});
 e.el('fake').click=()=>{};
 e.storage.set('residped_pendentes','[{"tipo":"avaliacao"}]');e.storage.set('avaliacoes','[{"id":"t"}]');
 e.run(between(src,'  function exportPreserved()', '  function logoutSync()')+'exportPreserved()');
 const exported=JSON.parse(await files[0].text());
 const restored=env({APP:{}});restored.storage.set('k',JSON.stringify(exported.cadastroLocal));restored.world.KEY='k';restored.run(one(a,'function loadApp()')+'loadApp()');
 const totals=o=>Object.values(o).flatMap(group=>Object.values(group).map(r=>[r.id,...['P','A','T'].map(v=>Object.values(r.attendance).flatMap(t=>Object.values(t)).filter(x=>v===x).length)]));
 assert.equal(totals(restored.world.APP.residentes).length,17);
 assert.deepEqual(totals(restored.world.APP.residentes),totals(residentes));assert.equal(exported.filaAtual.length,1);assert.equal(exported.avaliacoes[0].id,'t');
 e.storage.set('residped_pendentes','[');e.run('exportPreserved()');assert.equal(files.length,1);
});
test('14 · Abertura administrativa verifica a autorização antes de expor dados locais. Fila ilegível bloqueia edição',async()=>{
 let accepted=false,loads=0;
 const e=env({KEY:'k',AUTOAVAL_ADMIN_TOKEN:'',signOutSupervision(){},fecharModal(){},getScriptUrl:()=>'',AbortController,setTimeout,clearTimeout,
   loadApp(){loads++},updateResidentesList(){},renderHome(){},fetch:async()=>({json:async()=>accepted?{ok:true,app:{residentes:{}}}:{ok:false,codigo:'ACESSO_NEGADO'}})});
 e.el('screen-supervisao').classList.contains=()=>false;
 e.run(read('residentes/admin-security.js'));
 const auth=e.world.receberLoginAutoavaliacoes,security=e.world.ResidPedSecurity;
 await auth({credential:'teste'});assert.equal(security.unlocked(),false);assert.equal(loads,0);
 accepted=true;await auth({credential:'teste'});assert.equal(security.unlocked(),true);assert.equal(loads,1);
 e.storage.set('residped_pendentes','[');assert.equal(security.unlocked(),false);assert.equal(e.world.addPendente('avaliacao',{}),null);assert.equal(e.storage.get('residped_pendentes'),'[');
});
test('15 · Retificação exige motivo, confirmação e releitura do turno salvo',async()=>{
 const sent=[],k=JSON.stringify(['x','2026-12-30','Tarde']);
 let stored='A',motivo='';
 const e=env({attendanceDraft:{[k]:'P'},attendanceBusy:false,attendanceReady:true,attendanceScope:{seletor:'lancamento-turnos-v1'},
   attendanceVisibleResidents:()=>[{id:'x',nome:'Exemplo',ano:'R2'}],attendanceCanEdit:()=>true,manausDate:()=> '2026-12-30',
   attendanceKey:(...keys)=>JSON.stringify(keys),attendanceSaved:()=>stored,attendanceStatusName:String,
   prompt:()=>motivo,renderAttendance(){},af:()=>({open:false}),api:async(t,d)=>sent.push(d),loadAttendance:async()=>{}});
 e.run(between(p,'async function saveAttendance()', 'function csvCell('));
 await e.run('saveAttendance()');assert.equal(sent.length,0);motivo='Conferência';
 await e.run('saveAttendance()');assert.equal(sent[0].motivo,motivo);assert.equal(e.world.attendanceDraft[k],'P');assert.match(e.msgs.at(-1),/conferência não terminou/);
 e.world.loadAttendance=async()=>{stored='P'};await e.run('saveAttendance()');assert.equal(e.world.attendanceDraft[k],undefined);assert.match(e.msgs.at(-1),/salva e conferida/);
});
