// Gera fichas reais localmente com dados fictícios; não chama o serviço.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const vm = require('node:vm');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
require('../shared/academic-year.js');
globalThis.PDFLib = require('../portal-preceptor/vendor/pdf-lib.min.js');
require('../portal-preceptor/evaluation-pdf.js');
const html = fs.readFileSync(path.join(__dirname,'../portal-preceptor/index.html'),'utf8');
const criteria = Function('return '+html.match(/const EVALUATION_ITEMS=(\[.*\]);/)[1])();
const logo = fs.readFileSync(path.join(__dirname,'../portal-preceptor/assets/uea-logo-verde.pdf'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'residped-aggregate-'));
const fixture = (values, overrides={}) => ({
  residente:'Residente fictício', ano:'R2', data:'2026-12-01', modulo:'Pediatria', periodo:'2026',
  conhecimentos:values[0], habilidades:values[1], atitudes:null, media:null, conceito:'Bom',
  itens:criteria.map((criterion,i)=>({codigo:'I'+String(i+1).padStart(2,'0'),texto:criterion[1],escore:values[i]})).reverse(),
  ...overrides
});
async function pdfText(evaluation, filename) {
  const bytes=await EvaluationPDF.create([evaluation],criteria,logo,{preceptor:{nome:'Preceptor de teste',email:'teste@example.test'}});
  const file=path.join(tmp,filename+'.pdf');
  fs.writeFileSync(file,bytes);
  const pdf=await PDFLib.PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(),1);
  assert.equal(pdf.getForm().getFields().length,1);
  return execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8'});
}
(async()=>{
  const first=fixture([8,9,8,9,9,8,9,9,8]);
  const snapshot=JSON.stringify(first);
  const firstText=await pdfText(first,'first');
  assert.match(firstText,/Atitudes:\s*8,6/,'Atitudes deve ser a média dos sete critérios registrados');
  assert.match(firstText,/8,5 \/ 10/,'Média final deve ponderar igualmente os três domínios');
  assert.equal(JSON.stringify(first),snapshot,'Não modificar o registro recebido');
  const second=fixture([7,7,7,8,8,8,8,8,7],{atitudes:'',media:''});
  const text2=await pdfText(second,'second');
  assert.match(text2,/Atitudes:\s*7,7/);
  assert.match(text2,/7,2 \/ 10/);
  const edge=fixture([7,7,7,7,7,7,7,7,6],{conceito:'Regular'});
  const edgeText=await pdfText(edge,'corte');
  assert.match(edgeText,/6,952 \/ 10/);
  assert.match(edgeText,/Regular/);
  const zero=fixture([0,0,0,0,0,0,0,0,0],{conceito:'Insatisfatório'});
  const zeroText=await pdfText(zero,'zero');
  assert.match(zeroText,/Atitudes:\s*0,0/);
  assert.match(zeroText,/0,0 \/ 10/);
  const incomplete=fixture([7,7,7,8,8,8,8,8,undefined]);
  const incompleteText=await pdfText(incomplete,'incomplete');
  assert.match(incompleteText,/Atitudes:\s*-/);
  assert.match(incompleteText,/- \/ 10/);
  const legacy=fixture([7,7,7,8,8,8,8,8,7],{atitudes:'8,0',media:7.3,itens:[]});
  const legacyText=await pdfText(legacy,'legacy');
  assert.match(legacyText,/Atitudes:\s*8,0/);
  assert.match(legacyText,/7,3 \/ 10/);
  // Exercita também os dois consumidores reais sem iniciar navegador ou API.
  const nodes=new Map(), getElementById=id=>{
    if (!nodes.has(id)) nodes.set(id,{value:'',innerHTML:'',textContent:'',hidden:false});
    return nodes.get(id);
  };
  let csvRows;
  const ui=vm.createContext({
    document:{getElementById,querySelectorAll:()=>[]},
    window:{EvaluationPDF,addEventListener:()=>{}},
    EvaluationPDF,EVALUATION_ITEMS:criteria,
    baixarCsv:(_name,_header,rows)=>{csvRows=rows;},manausDate:()=> '2026-12-01',
    escapeDashboardHtml:value=>String(value??''),
    first,second
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../portal-preceptor/evaluation-exports.js'),'utf8'),ui);
  vm.runInContext('savedEvaluations=[first,second];exportarAvaliacoes();',ui);
  assert.equal(csvRows[0][7].toFixed(1),'8.6');
  assert.equal(csvRows[0][8].toFixed(1),'8.5');
  assert.equal(csvRows[1][7].toFixed(1),'7.7');
  assert.equal(csvRows[1][8].toFixed(1),'7.2');
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../shared/academic-year.js'),'utf8'),ui);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../residentes/admin-evaluations.js'),'utf8'),ui);
  vm.runInContext('supervisionState.data=[first,second];filterSupervision(false);',ui);
  const rendered=getElementById('supervisionList').innerHTML;
  assert.match(rendered,/Atitudes:<\/b> 8,6/);
  assert.match(rendered,/Atitudes:<\/b> 7,7/);
  assert.match(rendered,/8,5 \/ 10/);
  assert.match(rendered,/7,2 \/ 10/);
  const duplicate=fixture([7,7,7,8,8,8,8,8,7]);
  duplicate.itens.push({codigo:'I03',escore:8});
  assert.equal(EvaluationPDF.resolveScores(duplicate).atitudes,null);
  assert.equal(EvaluationPDF.resolveScores(duplicate).media,null);
  console.log('OK: PDF, CSV e Supervisão; médias completas e zero; dados incompletos, duplicados e registros legados preservados.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
