(function(){
  'use strict';
  const revisionKey='residped_cadastros_revisao_v1',legacyKey='residped_fila_legada_v1';
  let verified='',loginAttempt=0;
  const unlocked=()=>!!verified&&verified===token()&&healthy();
  let revision=localStorage.getItem(revisionKey)||'',running=null,loginAction='',lastError='',review=null,reviewLoading=false,progress=null;
  const clone=v=>JSON.parse(JSON.stringify(v)),isCadastro=t=>['residentes','preceptores','cadastros_admin'].includes(t);
  const token=()=>typeof AUTOAVAL_ADMIN_TOKEN==='string'?AUTOAVAL_ADMIN_TOKEN:'';
  function setRevision(value){revision=value||'';if(revision)localStorage.setItem(revisionKey,revision);else localStorage.removeItem(revisionKey);}
  function readList(key){
    const raw=localStorage.getItem(key),items=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(items)||items.some(x=>!x||typeof x!=='object'||Array.isArray(x)))throw Error('Cópia local inválida.');
    return items;
  }
  function healthy(){
    try{
      for(const key of ['residped_pendentes',legacyKey,'avaliacoes','autoavaliacoes'])readList(key);
      const local=localStorage.getItem(KEY);
      if(local!==null&&!JSON.parse(local)?.residentes)return false;
      return true;
    }catch{return false;}
  }
  function queue(){try{return readList('residped_pendentes');}catch{return [];}}
  function saveQueue(a){readList('residped_pendentes');localStorage.setItem('residped_pendentes',JSON.stringify(a));status();}
  function archive(items){if(!items.length)return;const old=readList(legacyKey);localStorage.setItem(legacyKey,JSON.stringify([...old,...items]));}
  function archiveCadastros(){const a=queue();archive(a.filter(x=>isCadastro(x.tipo)));saveQueue(a.filter(x=>!isCadastro(x.tipo)));}
  function migrateQueue(){
    const kept=[],legacy=[];
    queue().forEach(item=>{
      if(item.securityVersion===1){kept.push(item);return;}
      // A fila anterior não registra a revisão que originou cada cadastro.
      // Preservá-la para conferência, sem transformar o estado antigo em uma escrita atual.
      if(isCadastro(item.tipo)||item.tipo==='ponto'||item.tipo==='batch'){legacy.push(item);return;}
      kept.push({...item,securityVersion:1,queueId:crypto.randomUUID()});
    });archive(legacy);saveQueue(kept);if(legacy.length)status('Alterações da versão anterior foram preservadas para conferência. Use Baixar cópia administrativa local e confira o cadastro central.');
  }
  function status(message){
    if(message!==undefined)lastError=message;
    const button=document.getElementById('btn-sync'),text=document.getElementById('security-sync-status'),signedIn=!!verified&&verified===token(),busy=!!running||reviewLoading;
    if(button){button.textContent=!signedIn?'Entrar para sincronizar':running?'Enviando…':reviewLoading?'Consultando…':queue().length?queue().length+' pendente(s)':'Sincronizar';button.disabled=busy;button.onclick=sync;}
    if(text)text.textContent=running?(progress?'Enviando alteração '+Math.min(progress.done+1,progress.total)+' de '+progress.total+'. Aguarde a confirmação.':'Enviando alterações. Aguarde a confirmação.'):reviewLoading?'Consultando o cadastro central. Nenhuma alteração será publicada.':lastError||(!signedIn?'Entre com a conta da coordenação.':!revision?'Confira o cadastro central antes de publicar alterações deste aparelho.':queue().length?queue().length+' alteração(ões) neste aparelho aguardam envio.':'Cadastro conferido. Nenhum envio pendente.');
    const login=document.getElementById('security-login'),logout=document.getElementById('security-logout'),check=document.getElementById('security-review');
    if(login){login.hidden=signedIn;login.disabled=busy;}
    if(logout)logout.hidden=!signedIn;
    if(check)check.disabled=busy;
  }
  async function api(tipo,dados,rev){
    const credential=token();if(!credential){const e=new Error('Entre com a conta da coordenação.');e.codigo='ACESSO_NEGADO';throw e;}
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
    try{
      const response=await fetch(getScriptUrl(),{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({tipo,dados,token:credential,...(rev?{revisao:rev}:{})}),signal:controller.signal});
      const result=await response.json();
      if(token()!==credential){const e=new Error('A sessão foi encerrada. Entre novamente para conferir o resultado.');e.codigo='SESSAO_ENCERRADA';throw e;}
      if(!result.ok||(result.erros&&result.erros.length)){const e=new Error(result.erro||'Parte do envio não foi concluída. Confira os registros.');e.codigo=result.codigo||'ENVIO_INCOMPLETO';throw e;}
      return result;
    }finally{clearTimeout(timer);}
  }
  function enqueue(tipo,dados){
    if(!unlocked()){status('Confira a sessão e os dados locais antes de sincronizar.');return null;}
    if(tipo==='ponto'){status('O ponto deve ser registrado no Portal do Residente.');return null;}
    const a=queue(),entry={tipo:isCadastro(tipo)?'cadastros_admin':tipo,dados:clone(isCadastro(tipo)?APP:dados),revisao:revision,securityVersion:1,queueId:crypto.randomUUID(),ts:Date.now()};
    if(isCadastro(tipo)){const older=a.filter(x=>isCadastro(x.tipo));archive(older);saveQueue([...a.filter(x=>!isCadastro(x.tipo)),entry]);}
    else saveQueue([...a,entry]);
    return entry.queueId;
  }
  function reasonFor(old,next){
    const corrections=[];
    for(const year of ['R1','R2','R3'])for(const [id,r] of Object.entries(old.residentes?.[year]||{})){
      const newer=next.residentes?.[year]?.[id]?.attendance||{};
      for(const [day,turns] of Object.entries(r.attendance||{}))for(const shift of ['morning','afternoon']){
        const before=turns?.[shift],after=newer[day]?.[shift];
        if(before&&before!==after)corrections.push(year+' · '+r.name+' · '+day+' · '+(shift==='morning'?'Manhã':'Tarde')+' '+before+' → '+(after||'sem registro'));
      }
    }
    if(!corrections.length)return '';
    if(corrections.length>15&&!review)throw Error('Confira as alterações de frequência em Conferir cadastros.');
    const motivo=prompt(corrections.length+' retificação(ões). Informe o motivo sem dados de pacientes. Até 240 caracteres.\n'+corrections.slice(0,15).join('\n'))?.trim();
    if(!motivo||motivo.length>240)throw Error('Envio cancelado. Confira o motivo e tente novamente.');
    return motivo;
  }
  async function flush(){
    if(running)return running;if(!unlocked())return false;
    progress={done:0,total:queue().length};
    running=(async()=>{
      let complete=true;
      while(queue().length){
        const first=queue()[0];progress.total=Math.max(progress.total,progress.done+queue().length);status();
        try{
          if(first.tipo==='cadastros_admin'){
            if(!first.revisao){const e=new Error('Confira os cadastros antes de publicar as alterações locais.');e.codigo='CONFLITO_REVISAO';throw e;}
            const snapshot=await api('cadastros_admin',{acao:'consultar'});
            if(!snapshot.app||snapshot.revisao!==first.revisao){const e=Error('Cadastro alterado. Confira as diferenças.');e.codigo='CONFLITO_REVISAO';throw e;}
            const motivo=reasonFor(snapshot.app,first.dados);
            const result=await api('cadastros_admin',{acao:'salvar',app:first.dados,revisao:first.revisao,motivo});
            setRevision(result.revisao);
            const next=queue().filter(x=>x.queueId!==first.queueId);
            next.forEach(x=>{if(x.tipo==='cadastros_admin'&&x.revisao===first.revisao)x.revisao=revision;});
            saveQueue(next);
          }else{
            await api(first.tipo,first.dados);
            saveQueue(queue().filter(x=>x.queueId!==first.queueId));
          }
          progress.done++;lastError='';status();
        }catch(error){
          complete=false;
          if(error.codigo==='ACESSO_NEGADO'){window.signOutSupervision();return false;}
          if(error.codigo==='CONFLITO_REVISAO')setRevision('');
          status(error.name==='AbortError'?'O envio não foi confirmado. Confira o cadastro central antes de tentar novamente.':error.message);
          break;
        }
      }
      return complete;
    })();
    status();try{return await running;}finally{running=null;progress=null;status();}
  }
  async function sync(){
    if(verified&&!healthy()){status('Preserve os dados locais e solicite conferência.');return false;}
    if(!unlocked()){loginAction='sync';abrirLoginAutoavaliacoes();status();return false;}
    if(!revision){await reviewCadastros();return false;}
    if(!queue().length){
      enqueue('residentes',APP);
      const avaliacoes=loadArr('avaliacoes'),autoavaliacoes=loadArr('autoavaliacoes');
      if(avaliacoes.length||autoavaliacoes.length)enqueue('batch',{avaliacoes,autoavaliacoes});
    }
    const ok=await flush();showToast(ok?'Sincronização concluída.':lastError,ok?'s':'e');return ok;
  }
  function flatten(app){
    const result=new Map();
    ['R1','R2','R3'].forEach(ano=>{
      const p=(app.programas||{})[ano]||{};
      result.set(ano+' — módulo',[p.moduloName||'Sem módulo',p.startDate||'',p.endDate||'',p.morning||'',p.afternoon||''].join(' · '));
      Object.entries((app.residentes||{})[ano]||{}).forEach(([id,r])=>{
        const name=ano+' — '+id;result.set(name,[r.name||'',r.email||'Sem e-mail'].join(' · '));
        Object.entries(r.attendance||{}).forEach(([day,a])=>result.set(name+' — frequência '+day,'Manhã: '+(a.morning||'sem registro')+'; tarde: '+(a.afternoon||'sem registro')));
      });
    });
    result.set('Vínculos de preceptores',String(app.preceptores||'').split(/\r?\n/).filter(Boolean).sort().join('\n')||'Nenhum');
    return result;
  }
  function closeReview(){if(review){review.remove();review=null;}}
  function addText(parent,tag,text){const el=document.createElement(tag);el.textContent=text;parent.appendChild(el);return el;}
  async function reviewCadastros(){
    if(verified&&!healthy()){status('Preserve os dados locais e solicite conferência.');return;}
    if(!unlocked()){loginAction='review';abrirLoginAutoavaliacoes();return;}
    if(running){status('Aguarde o envio em andamento antes de conferir o cadastro.');return;}
    if(reviewLoading)return;
    reviewLoading=true;status();
    try{
      const central=await api('cadastros_admin',{acao:'consultar'});
      if(!central.app||typeof central.revisao!=='string')throw new Error('O serviço precisa ser atualizado para a sincronização protegida.');
      const local=clone(APP),localText=JSON.stringify(local),left=flatten(central.app),right=flatten(local),keys=[...new Set([...left.keys(),...right.keys()])].filter(k=>left.get(k)!==right.get(k));
      closeReview();review=document.createElement('div');review.className='modal-ov show';review.setAttribute('role','dialog');review.setAttribute('aria-modal','true');review.setAttribute('aria-label','Conferir cadastros');
      const box=document.createElement('div');box.className='modal';box.style.cssText='max-width:780px;max-height:90vh;overflow:auto';review.appendChild(box);
      addText(box,'h2','Conferir cadastros');
      addText(box,'p',keys.length?keys.length+' diferença(s) entre o cadastro central e este aparelho. Confira antes de escolher qual versão usar.':'Os cadastros de identificação e frequência conferidos são equivalentes.');
      const list=document.createElement('div');list.style.cssText='max-height:45vh;overflow:auto;margin:12px 0';box.appendChild(list);
      keys.forEach(k=>{const item=document.createElement('section');item.style.cssText='padding:10px;border-bottom:1px solid #ddd;white-space:pre-wrap;overflow-wrap:anywhere';addText(item,'strong',k);addText(item,'p','Central: '+(left.get(k)||'Não consta'));addText(item,'p','Neste aparelho: '+(right.get(k)||'Não consta'));list.appendChild(item);});
      const message=addText(box,'p','As versões locais substituídas e os envios anteriores ficam preservados neste aparelho para conferência.');message.setAttribute('role','status');
      const use=addText(box,'button','Usar cadastro central');use.className='btn btn-primary';
      const publish=addText(box,'button','Publicar as alterações locais conferidas');publish.className='btn btn-secondary';
      const cancel=addText(box,'button','Voltar sem alterar');cancel.className='btn btn-secondary';cancel.onclick=closeReview;
      use.onclick=()=>{
        if(JSON.stringify(APP)!==localText){message.textContent='O cadastro local mudou. Feche e confira novamente.';return;}
        archive([{tipo:'cadastro_local_antes_da_conferencia',dados:local,ts:Date.now()}]);archiveCadastros();
        const updated={...APP,...clone(central.app)};
        try{localStorage.setItem(KEY,JSON.stringify(updated));setRevision(central.revisao);APP=updated;}
        catch{message.textContent='A cópia não foi confirmada. Confira o espaço disponível e recarregue os dados.';return;}
        closeReview();status('Cadastro central carregado.');location.reload();
      };
      publish.onclick=async()=>{
        if(JSON.stringify(APP)!==localText){message.textContent='O cadastro local mudou. Feche e confira novamente.';return;}
        use.disabled=publish.disabled=cancel.disabled=true;
        try{
          const result=await api('cadastros_admin',{acao:'salvar',app:local,revisao:central.revisao,motivo:reasonFor(central.app,local)});
          archiveCadastros();setRevision(result.revisao);closeReview();status('Alterações conferidas e publicadas.');showToast('Cadastro sincronizado.','s');
        }catch(e){if(e.codigo==='CONFLITO_REVISAO')setRevision('');message.textContent=e.message;use.disabled=publish.disabled=cancel.disabled=false;}
      };
      document.body.appendChild(review);
    }catch(e){status(e.message);showToast(e.message,'e');}
    finally{reviewLoading=false;status();}
  }
  function exportPreserved(){
    if(!unlocked()||running||reviewLoading)return;
    if(!confirm('O arquivo contém cadastros, frequência, avaliações e envios preservados. É uma cópia administrativa local sem criptografia. Salvar somente em armazenamento institucional protegido?'))return;
    try{
      const extract=key=>{
        const list=JSON.parse(localStorage.getItem(key)||'[]');
        if(!Array.isArray(list))throw Error('Dados locais inconsistentes.');
        return list;
      };
      const backup={formato:'residped-local-v30',salvoEm:new Date().toISOString(),cadastroLocal:APP,
        avaliacoes:extract('avaliacoes'),autoavaliacoes:extract('autoavaliacoes'),
        filaAtual:extract('residped_pendentes'),preservados:extract(legacyKey)};
      const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
      const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;
      a.download='residped-local-'+backup.salvoEm.replace(/[:.]/g,'-')+'.json';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),2000);
    }catch{status('Não foi possível preparar a cópia. Preserve os dados e confira o armazenamento.');}
  }
  function logoutSync(){
    AUTOAVAL_ADMIN_TOKEN='';AUTOAVAL_ADMIN_DATA=[];loginAction='';closeReview();
    if(typeof signOutSupervision==='function')signOutSupervision();
    if(window.google&&google.accounts)google.accounts.id.disableAutoSelect();
    status('Sessão encerrada. As alterações locais permanecem preservadas.');
  }
  const originalSignOut=signOutSupervision;
  window.signOutSupervision=()=>{
    loginAttempt++;verified='';originalSignOut();loginAction='';closeReview();
    document.getElementById('security-preserved').disabled=true;
    document.body.style.visibility='hidden';location.reload();
  };
  window.receberLoginAutoavaliacoes=async response=>{
    const action=loginAction,attempt=++loginAttempt;loginAction='';
    fecharModal('modal-auto-login');
    if(verified){window.signOutSupervision();return;}
    const candidate=response.credential;
    AUTOAVAL_ADMIN_TOKEN=candidate;
    try{
      const result=await api('cadastros_admin',{acao:'consultar'});
      if(attempt!==loginAttempt||candidate!==token())return;
      if(!result.app?.residentes)throw Error('Cadastro central indisponível.');
      verified=candidate;
      if(healthy()){
        loadApp();migrateQueue();updateResidentesList();renderHome();
        document.getElementById('security-preserved').disabled=false;
        status('Conta autorizada. Verifique as diferenças antes de publicar.');
      }else status('Dados locais inconsistentes. Preserve este aparelho. Apenas consultas e operações centrais estão disponíveis.');
      if(document.getElementById('screen-supervisao').classList.contains('active'))await loadSupervision();
      if(!unlocked())return;
      if(action==='review')await reviewCadastros();else if(action==='sync')await sync();
    }catch(error){
      if(attempt!==loginAttempt)return;
      if(verified){window.signOutSupervision();return;}
      AUTOAVAL_ADMIN_TOKEN='';status(error.message);showToast(error.message,'e');
    }
  };

  window.getPendentes=queue;window.setPendentes=saveQueue;window.addPendente=enqueue;
  window.atualizarStatusSync=status;window.processarFila=flush;window.syncData=sync;
  window.enviarParaSheets=async(tipo,dados)=>{const id=enqueue(tipo,dados);if(!id)return false;await flush();return !queue().some(x=>x.queueId===id);};
  window.sincronizarAuto=window.enviarParaSheets;
  window.registrarPonto=async()=>showToast('Registre o ponto no Portal do Residente, com sua conta Google.','e');
  window.ResidPedSecurity={unlocked,busy:()=>!!running||reviewLoading,review:reviewCadastros,sync,logout:logoutSync,exportPreserved,status,flatten,invalidateRevision(){setRevision('');status('Frequência central atualizada. Confira o cadastro central antes de sincronizar alterações deste aparelho.');}};
  function init(){[['security-review',reviewCadastros],['security-login',()=>{loginAction='review';abrirLoginAutoavaliacoes();}],['security-logout',logoutSync],['security-preserved',exportPreserved]].forEach(([id,fn])=>{const b=document.getElementById(id);if(b)b.onclick=fn;});status();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
