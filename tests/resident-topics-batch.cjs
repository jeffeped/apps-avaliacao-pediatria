const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const path = require('node:path');

function setup() {
  const listeners = new Map();
  const win = { addEventListener:(k,v)=>listeners.set(k,v), removeEventListener:(k,v)=>{if(listeners.get(k)===v)listeners.delete(k);} };
  const doc = { defaultView:win, createElement:tag=>new Node(tag) };
  class Node {
    constructor(tag){this.tag=tag;this.ownerDocument=doc;this.children=[];this.events={};this.attrs={};this.textContent='';this.disabled=false;}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;}
    setAttribute(k,v){this.attrs[k]=v;}
    addEventListener(k,v){this.events[k]=v;}
    click(){if(!this.disabled)return this.events.click?.();}
  }
  const root=doc.createElement('div'), calls=[];
  const initial = [{id:'a',area:'Pediatria',titulo:'Tema A',li:true,discuti:false},{id:'b',area:'Neonatologia',titulo:'Tema B',li:false,discuti:false}];
  const stored=structuredClone(initial);
  const fixture = { fail:null, after:null };
  const create=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../portal-residente/resident-topics.js'),'utf8')+'\ncreateResidentTopics');
  const view=create(root,async (route, payload)=>{
    assert.equal(route,'temas_residente');
    calls.push({...payload});
    if(!payload.acao)return {ano:'R1',temas:structuredClone(stored)};
    assert.equal(payload.acao,'salvar_lote');
    if(payload.alteracoes.some(v=>v.tema===fixture.fail))throw Error('Sem conexão');
    if(fixture.after)await fixture.after;
    for(const change of payload.alteracoes)stored.find(t=>t.id===change.tema)[change.campo]=change.valor;
    if(fixture.lost)throw Error('A confirmação não chegou');
    return {confirmadas:stored.filter(t=>payload.alteracoes.some(x=>x.tema===t.id)).map(t=>({tema:t.id,li:t.li,discuti:t.discuti}))};
  });
  function all(node=root){return [node,...node.children.flatMap(x=>all(x))];}
  const save=()=>all().find(x=>x.tag==='button' && x.textContent==='Salvar marcações');
  const item=(field,title)=>all().find(x=>x.attrs['aria-label']===field+': '+title);
  const status=()=>all().find(x=>x.attrs.role==='status');
  return {root,view,calls,fixture,stored,save,item,status,listeners};
}

test('ativa vários itens sem enviar, mantém o rascunho entre abas e salva só as mudanças',async()=>{
  const f=setup();await f.view.load();
  assert.equal(f.save().disabled,true);
  f.item('Li','Tema A').click();
  f.item('Li','Tema A').click(); // revert, keep original and do not send
  f.item('Discuti','Tema A').click();
  f.item('Li','Tema B').click();
  assert.equal(f.item('Li','Tema B').attrs['aria-pressed'],'true');
  assert.equal(f.calls.length,1);
  assert.ok(f.listeners.has('beforeunload'));
  await f.view.load(); // user comes back to the tab
  assert.equal(f.calls.length,1);
  await f.save().click();
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.slice(1))),[{acao:'salvar_lote',alteracoes:[
    {tema:'a',campo:'discuti',valor:true},{tema:'b',campo:'li',valor:true}
  ]}]);
  assert.equal(f.stored[0].li,true);
  assert.equal(f.save().disabled,true);
  assert.match(f.status().textContent,/salv/i);
  assert.equal(f.listeners.has('beforeunload'),false);
});

test('preserva o lote recusado e tenta de novo sem gravação parcial',async()=>{
  const f=setup();await f.view.load();
  f.item('Li','Tema A').click();f.item('Li','Tema B').click();
  f.fixture.fail='b';
  await f.save().click();
  assert.equal(f.stored[0].li,true);
  assert.equal(f.item('Li','Tema B').attrs['aria-pressed'],'true');
  assert.match(f.status().textContent,/não|pendent/i);
  f.fixture.fail=null;
  await f.save().click();
  assert.deepEqual(f.calls.slice(1).map(x=>x.alteracoes.map(t=>t.tema).join(',')),['a,b','a,b']);
  assert.equal(f.stored[1].li,true);
});

test('não continua os envios antigos após reset da sessão',async()=>{
  const f=setup();await f.view.load();
  f.item('Li','Tema A').click();f.item('Li','Tema B').click();
  let release; f.fixture.after=new Promise(resolve=>{release=resolve;});
  const pending=f.save().click();
  f.view.reset();release();await pending;
  assert.equal(f.calls.length,2);
  assert.equal(f.root.children.length,0);
  assert.equal(f.listeners.has('beforeunload'),false);
});


test('se a confirmação se perde e o usuário desfaz, envia explicitamente o novo valor',async()=>{
  const f=setup();await f.view.load();
  f.item('Li','Tema B').click();
  f.fixture.lost=true;await f.save().click();
  assert.equal(f.stored[1].li,true); // server wrote but client never got the response
  f.item('Li','Tema B').click();
  assert.equal(f.save().disabled,false);
  f.fixture.lost=false;await f.save().click();
  assert.equal(f.stored[1].li,false);
  assert.deepEqual(f.calls.slice(1).map(x=>x.alteracoes[0].valor),[true,false]);
});
