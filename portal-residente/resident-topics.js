function createResidentTopics(root, request) {
  const doc=root.ownerDocument, win=doc.defaultView;
  const pending=new Map(), uncertain=new Map();
  let revision=0, loaded=false, loading=false, saving=false;
  function element(tag,text,cls){const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;}
  const warn=e=>{e.preventDefault();e.returnValue=true;};
  function sync(){if(pending.size)win?.addEventListener('beforeunload',warn);else win?.removeEventListener('beforeunload',warn);}
  async function load(){
    if(loaded||loading)return;
    loading=true;const version=++revision;
    root.replaceChildren(element('p','Carregando os temas…','note'));
    let data;
    try{data=await request('temas_residente',{});if(!Array.isArray(data?.temas))throw Error('Resposta inválida');}
    catch{if(version!==revision)return;loading=false;const retry=element('button','Tentar de novo','ghost');retry.type='button';retry.addEventListener('click',load);root.replaceChildren(element('p','Não foi possível carregar os temas. Se a sessão expirou, entre novamente.','error'),retry);return;}
    if(version!==revision)return;loading=false;loaded=true;
    const title=element('h3','Conteúdos do '+data.ano),stats=element('p','','note'),toolbar=element('div','','theme-save'),save=element('button','Salvar marcações','primary'),status=element('p','','theme-status');
    save.type='button';status.setAttribute('role','status');toolbar.append(save,status);root.replaceChildren(title,stats,toolbar);
    const sections=new Map(),controls=[];
    const value=(t,f)=>pending.get(t)?.get(f)??(t[f]===true);
    function update(){const total=data.temas.length;stats.textContent=data.temas.filter(t=>value(t,'li')).length+' de '+total+' lidos · '+data.temas.filter(t=>value(t,'discuti')).length+' de '+total+' discutidos';save.disabled=saving||!pending.size;for(const {t,f,b} of controls){b.disabled=saving;b.setAttribute('aria-pressed',String(value(t,f)));}sync();}
    for(const t of data.temas){if(!sections.has(t.area)){const g=element('details','','theme-group');g.open=sections.size===0;g.append(element('summary',t.area));root.append(g);sections.set(t.area,g);}const row=element('div','','theme-row'),actions=element('div','','theme-actions');for(const [f,label] of [['li','Li'],['discuti','Discuti']]){const b=element('button',label);b.type='button';b.setAttribute('aria-label',label+': '+t.titulo);controls.push({t,f,b});actions.append(b);b.addEventListener('click',()=>{if(version!==revision||saving)return;const next=!value(t,f),changed=pending.get(t)||new Map();if(next===(t[f]===true)&&!uncertain.get(t)?.has(f))changed.delete(f);else changed.set(f,next);if(changed.size)pending.set(t,changed);else pending.delete(t);status.textContent=pending.size?'Há mudanças ainda não salvas.':'Nenhuma mudança pendente.';update();});}row.append(element('span',t.titulo),actions);sections.get(t.area).append(row);}
    save.addEventListener('click',async()=>{
      if(version!==revision||saving||!pending.size)return;
      const queue=[...pending].flatMap(([t,fields])=>[...fields].map(([campo,valor])=>({t,campo,valor})));
      saving=true;update();status.textContent='Salvando '+queue.length+' mudanças…';
      try{
        for(const {t,campo} of queue){if(!uncertain.has(t))uncertain.set(t,new Set());uncertain.get(t).add(campo);}
        const result=await request('temas_residente',{acao:'salvar_lote',alteracoes:queue.map(({t,campo,valor})=>({tema:t.id,campo,valor}))});
        if(version!==revision)return;
        const expected=new Set(queue.map(x=>x.t.id)), rows=result?.confirmadas;
        if(!Array.isArray(rows)||rows.length!==expected.size)throw Error('Confirmação incompleta');
        const confirmed=new Map();for(const r of rows){if(!expected.has(r?.tema)||confirmed.has(r.tema)||typeof r.li!=='boolean'||typeof r.discuti!=='boolean')throw Error('Confirmação inválida');confirmed.set(r.tema,r);}
        for(const {t,campo,valor} of queue)if(confirmed.get(t.id)?.[campo]!==valor)throw Error('Marcação não confirmada');
        for(const t of pending.keys()){const r=confirmed.get(t.id);t.li=r.li;t.discuti=r.discuti;}
        pending.clear();uncertain.clear();status.textContent='Marcações salvas.';
      }catch{if(version===revision)status.textContent='Não foi possível confirmar todas as mudanças. Tente salvar de novo.';}
      finally{if(version===revision){saving=false;update();}}
    });
    status.textContent='Marque os temas que quiser e salve quando terminar.';update();
  }
  return {load,hasUnsaved(){return pending.size>0;},reset(){++revision;loading=loaded=saving=false;pending.clear();uncertain.clear();sync();root.replaceChildren();}};
}
