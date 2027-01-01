'use strict';
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'..');
require('../shared/academic-year.js');globalThis.PDFLib=require('../portal-preceptor/vendor/pdf-lib.min.js');
require('../portal-preceptor/evaluation-pdf.js');
const {PDFDocument,PDFName,PDFArray,decodePDFRawStream,StandardFonts}=globalThis.PDFLib;
const html=fs.readFileSync(path.join(root,'portal-preceptor','index.html'),'utf8');const criteria=Function('return '+html.match(/const EVALUATION_ITEMS=(\[.*\]);/)[1])();
const logo=fs.readFileSync(path.join(root,'portal-preceptor','assets','uea-logo-verde.pdf'));const evidence=path.resolve(root,'..','PDFs_regressao');
const fixture=(notas,obs='')=>({residente:'Residente fictício',ano:'R2',data:'2026-12-30',modulo:'Módulo fictício',periodo:'P1',observacoes:obs,itens:criteria.map((r,i)=>({codigo:'I0'+(i+1),texto:r[1],escore:notas[i]}))});
function show(page,doc){
 const contents=page.node.Contents();
 const s=contents instanceof PDFArray?Array.from({length:contents.size()},(_,i)=>doc.context.lookup(contents.get(i))):[contents];
 const data=s.map(v=>Buffer.from(decodePDFRawStream(v).decode()).toString('latin1')).join('\n');
 return [...data.matchAll(/\/([^\s]+) ([\d.]+) Tf\n[\s\S]*?1 0 0 1 ([\d.]+) ([\d.]+) Tm\n<([0-9A-Fa-f]+)> Tj/g)].map(m=>({font:m[1],size:+m[2],x:+m[3],y:+m[4],text:Buffer.from(m[5],'hex').toString('latin1')}));
}
const options={preceptor:{nome:'Preceptor fictício',email:'teste@example.test'},example:true};
async function check(not,obs,name){
 const bytes=await EvaluationPDF.create([fixture(not,obs)],criteria,logo,options),doc=await PDFDocument.load(bytes);
 const texts=doc.getPages().flatMap(p=>show(p,doc));const fields=doc.getForm().getFields();assert.equal(fields.length,1);
 const f=fields[0];assert.equal(f.acroField.dict.get(PDFName.of('V')),undefined);assert(doc.getPage(doc.getPageCount()-1).node.Annots().asArray().map(String).includes(f.ref.toString()));
 const box=f.acroField.getWidgets()[0].getRectangle();const font=await doc.embedFont(StandardFonts.Helvetica);
 if(obs){let i=texts.findIndex(v=>v.text==='OBSERVAÇÕES DO PRECEPTOR'),end=texts.findIndex((v,k)=>k>i&&v.text.startsWith('Manaus, '));assert(i>=0&&end>i);let lines=texts.slice(i+1,end);assert.equal(lines.map(x=>x.text.trim()).join(obs.includes(' ')?' ':''),obs);for(let v of lines){assert(v.x+font.widthOfTextAtSize(v.text,v.size)<=doc.getPage(0).getWidth()-42+.02);assert(v.y>box.y+box.height);}}
 fs.mkdirSync(evidence,{recursive:true});fs.writeFileSync(path.join(evidence,name+'.pdf'),bytes);return {doc,texts};
}
test('300 caracteres largos íntegros; assinatura vazia na página final',async()=>{const {doc,texts}=await check(Array(9).fill(8),'W'.repeat(300),'300_W');assert.equal(doc.getPageCount(),2);assert(texts.some(x=>x.text==='8,0 / 10'));});
test('nota junto ao corte e conceito sem arredondamento; assinatura única',async()=>{const {doc,texts}=await check([7,7,7,7,7,7,7,7,6],'Comentário fictício.','corte_7');assert.equal(doc.getPageCount(),1);assert(texts.some(x=>x.text==='6,952 / 10'));assert(texts.some(x=>x.text==='Regular'));});
test('301 caracteres não geram PDF',async()=>{await assert.rejects(()=>EvaluationPDF.create([fixture(Array(9).fill(8),'A'.repeat(301))],criteria,logo,options),/300 caracteres/);});
