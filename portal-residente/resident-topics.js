function createResidentTopics(root, request) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const pending = new Map();
  const uncertain = new Map();
  let revision = 0;
  let loaded = false;
  let loading = false;
  let saving = false;

  function element(tag, text, className) {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  const warnBeforeLeaving = event => {
    event.preventDefault();
    event.returnValue = true;
  };
  function syncUnloadWarning() {
    if (pending.size) win?.addEventListener('beforeunload',warnBeforeLeaving);
    else win?.removeEventListener('beforeunload',warnBeforeLeaving);
  }

  async function load() {
    // Returning to this tab must not replace unsaved selections.
    if (loaded || loading) return;
    loading = true;
    const version = ++revision;
    root.replaceChildren(element('p','Carregando os temas…','note'));
    let data;
    try { data = await request('temas_residente',{}); }
    catch {
      if (version !== revision) return;
      loading = false;
      const retry = element('button','Tentar de novo','ghost');
      retry.type = 'button';
      retry.addEventListener('click',load);
      root.replaceChildren(element('p','Não foi possível carregar os temas. Se a sessão expirou, entre novamente.','error'),retry);
      return;
    }
    if (version !== revision) return;
    loading = false;
    loaded = true;
    const title = element('h3','Conteúdos do '+data.ano);
    const stats = element('p','','note');
    const toolbar = element('div','','theme-save');
    const saveButton = element('button','Salvar marcações','primary');
    saveButton.type = 'button';
    const status = element('p','','theme-status');
    status.setAttribute('role','status');
    toolbar.append(saveButton,status);
    root.replaceChildren(title,stats,toolbar);

    const sections = new Map();
    const controls = [];
    const value = (topic,field) => pending.get(topic)?.get(field) ?? (topic[field]===true);
    const update = () => {
      const total = data.temas.length;
      stats.textContent = data.temas.filter(t=>value(t,'li')).length+' de '+total+' lidos · '+
        data.temas.filter(t=>value(t,'discuti')).length+' de '+total+' discutidos';
      saveButton.disabled = saving || !pending.size;
      for (const {topic,field,button} of controls) {
        button.disabled = saving;
        button.setAttribute('aria-pressed',String(value(topic,field)));
      }
      syncUnloadWarning();
    };

    for (const topic of data.temas) {
      if (!sections.has(topic.area)) {
        const group = element('details','','theme-group');
        group.open = sections.size === 0;
        group.append(element('summary',topic.area));
        root.append(group);
        sections.set(topic.area,group);
      }
      const row = element('div','','theme-row');
      const actions = element('div','','theme-actions');
      for (const [field,label] of [['li','Li'],['discuti','Discuti']]) {
        const button = element('button',label);
        button.type = 'button';
        button.setAttribute('aria-label',label+': '+topic.titulo);
        controls.push({topic,field,button});
        actions.append(button);
        button.addEventListener('click',()=>{
          if (version !== revision || saving) return;
          const next = !value(topic,field);
          const changed = pending.get(topic) || new Map();
          if (next === (topic[field]===true) && !uncertain.get(topic)?.has(field)) changed.delete(field);
          else changed.set(field,next);
          if (changed.size) pending.set(topic,changed);
          else pending.delete(topic);
          status.textContent = pending.size ? 'Há mudanças ainda não salvas.' : 'Nenhuma mudança pendente.';
          update();
        });
      }
      row.append(element('span',topic.titulo),actions);
      sections.get(topic.area).append(row);
    }

    saveButton.addEventListener('click',async ()=>{
      if (version !== revision || saving || !pending.size) return;
      const queue = [...pending].flatMap(([topic,fields])=>[...fields].map(([field,valor])=>({topic,field,valor})));
      let done = 0;
      saving = true;
      update();
      try {
        for (const {topic,field,valor} of queue) {
          if (version !== revision) return;
          status.textContent = 'Salvando… '+done+' de '+queue.length+' mudanças confirmadas.';
          // Reuse the deployed endpoint. Explicit values are safe to retry after a lost confirmation.
          if (!uncertain.has(topic)) uncertain.set(topic,new Set());
          uncertain.get(topic).add(field);
          const result = await request('temas_residente',{acao:'salvar',tema:topic.id,campo:field,valor});
          if (version !== revision) return;
          if (result?.[field] !== valor) throw new Error('Marcação não confirmada.');
          for (const key of ['li','discuti']) if (typeof result[key]==='boolean') topic[key]=result[key];
          const inDoubt = uncertain.get(topic);
          inDoubt.delete(field);
          if (!inDoubt.size) uncertain.delete(topic);
          const fields = pending.get(topic);
          fields.delete(field);
          if (!fields.size) pending.delete(topic);
          done++;
        }
        status.textContent = 'Marcações salvas.';
      } catch {
        if (version === revision) status.textContent = 'Não foi possível confirmar todas as mudanças. O que falta continua marcado: tente salvar de novo.';
      } finally {
        if (version === revision) {
          saving = false;
          update();
        }
      }
    });

    status.textContent = 'Marque os temas que quiser e salve quando terminar.';
    update();
  }
  return {
    load,
    hasUnsaved(){return pending.size>0;},
    reset(){
      ++revision;
      loading = loaded = saving = false;
      pending.clear();
      uncertain.clear();
      syncUnloadWarning();
      root.replaceChildren();
    }
  };
}
