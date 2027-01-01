(function(){
  'use strict';
  const years=['R1','R2','R3'];

  const today=()=>new Intl.DateTimeFormat('sv-SE',{
    timeZone:'America/Manaus',year:'numeric',month:'2-digit',day:'2-digit'
  }).format(new Date());
  const shiftDate=(day,delta)=>{
    const date=new Date(day+'T12:00:00Z');
    date.setUTCDate(date.getUTCDate()+delta);
    return date.toISOString().slice(0,10);
  };
  function week(day){
    const weekday=new Date(day+'T12:00:00Z').getUTCDay();
    const start=shiftDate(day,-((weekday+6)%7));
    return [start,shiftDate(start,6)];
  }
  function attendanceCount(attendance,start,end){
    const totals={P:0,A:0,T:0};
    for(const [date,shifts] of Object.entries(attendance||{})){
      if(!ResidAcademic.valid(date)||date<start||date>end)continue;
      for(const shift of ['morning','afternoon']){
        const value=shifts?.[shift];
        if(Object.hasOwn(totals,value))totals[value]++;
      }
    }
    return totals;
  }
  function residentEvaluations(resident,evaluations){
    return evaluations.filter(e=>e.ano===resident.year&&(
      e.residenteId?e.residenteId===resident.id:e.residente===resident.name
    ));
  }
  function attendanceText(totals){
    if(!totals.P&&!totals.A&&!totals.T)return 'Sem registros salvos no período';
    return totals.P+' presença(s) · '+totals.A+' falta(s) · '+totals.T+' atraso(s)';
  }

  function termDetails(r,span,y,q,now,results,extra){
    const own=x=>x.residenteId===r.id&&x.ano===r.year;
    const inside=x=>ResidAcademic.valid(x.data)&&x.data>=span.start&&x.data<=span.end&&x.data<=now;
    const scored=results?.filter(x=>own(x)&&inside(x))||[];
    const keys=x=>[...new Set((String(x.periodo||'')+' '+String(x.modulo||'')).toUpperCase().match(/\bP[12]\b/g)||[])];
    const proofs=['P1','P2'].map(k=>k+' '+(scored.some(x=>keys(x).length===1&&keys(x)[0]===k)?'registrada':'sem identificação'));
    const other=scored.filter(x=>keys(x).length!==1).length;
    const proof=results?proofs.join(' · ')+(other?' · '+other+' sem classificação':''):'Consulta indisponível';
    const receipt=extra?.ciclos?.find(x=>own(x)&&x.anoLetivo===y&&x.ciclo===q);
    const auto=!Array.isArray(extra?.ciclos)?'Consulta indisponível':receipt&&(receipt.revisar||!ResidAcademic.valid(receipt.enviadaEm))?'Conferir com a supervisão':receipt?'Recebida em '+supervisionDate(receipt.enviadaEm):now>span.end?'Pendente de conferência':'Sem registro até agora';
    const obs=extra?.epas?.filter(x=>own(x)&&inside(x))||[];
    const real=obs.filter(x=>x.tipo==='real').length;
    const next=obs.map(x=>x.reobservar).filter(x=>ResidAcademic.valid(x)&&x>=now).sort()[0];
    const epas=!Array.isArray(extra?.epas)?'Consulta indisponível':obs.length?real+' real(is) · '+(obs.length-real)+' simulação(ões)'+(next?' · Reobservação prevista em '+supervisionDate(next):''):'Sem observação registrada';
    const pending=[];
    if(span.start<=now){
      if(extra?.ciclos&&(!receipt||receipt.revisar||!ResidAcademic.valid(receipt.enviadaEm)))pending.push('auto');
      if(results&&(!proofs.every(v=>v.endsWith('registrada'))||other))pending.push('prova');
      if(extra?.epas&&!real)pending.push('epa');
      if(!r.term.P&&!r.term.T&&!r.term.A)pending.push('turnos');
    }
    if(!results||!extra?.epas||!extra?.ciclos)pending.push('falha');
    return {auto,proof,epas,pending};
  }
  window.addEventListener('DOMContentLoaded',()=>{
    const root=supervisionEl('supervisionDashboardPanel');
    if(!root)return;
    root.innerHTML=`
      <div class="sec-hdr verde"><h2>Painel da Residência de Pediatria</h2><p>Semana e trimestre letivo</p></div>
      <section class="card residency-overview">
        <div data-login><p>Entre com a conta Google autorizada para consultar o cadastro e os registros da residência.</p>
          <button type="button" class="btn btn-primary">Entrar com Google</button></div>
        <div data-controls hidden>
          <div class="supervision-toolbar"><button type="button" class="btn btn-primary" data-refresh>Atualizar</button>
            <button type="button" class="btn btn-secondary" data-logout>Sair da supervisão</button></div>
          <div class="supervision-filters">
            <div class="fg"><label for="residencyWeek">Data na semana</label><input id="residencyWeek" type="date"></div>
            <div class="fg"><label for="residencyYear">Ano</label><select id="residencyYear"><option value="">Todos os anos</option><option>R1</option><option>R2</option><option>R3</option></select></div>
            <div class="fg"><label for="termChoice">Trimestre do ano letivo</label><select id="termChoice"><option value="">Da semana escolhida</option><option value="1">T1 · mar–mai</option><option value="2">T2 · jun–ago</option><option value="3">T3 · set–nov</option><option value="4">T4 · dez–fev</option></select></div>
            <div class="fg"><label for="termFilter">A conferir no trimestre</label><select id="termFilter"><option value="">Todos</option><option value="auto">Autoavaliação sem confirmação</option><option value="prova">Identificação de P1 ou P2</option><option value="epa">Sem EPA real observada</option><option value="turnos">Sem turnos registrados</option><option value="falha">Consulta indisponível</option></select></div>
            <div class="fg"><label for="residencySearch">Residente</label><input id="residencySearch" type="search" placeholder="Buscar por nome"></div>
            <div class="fg"><label for="residencyAttendance">Frequência na semana</label><select id="residencyAttendance"><option value="">Todas as situações</option><option value="absent">Com falta registrada</option><option value="empty">Sem registros salvos</option></select></div>
          </div>
          <p data-period role="status"></p><details><summary>Como interpretar os registros</summary><p class="supervision-muted">As provas aparecem pela data da avaliação e pela indicação explícita de P1 ou P2 no período ou módulo. Confira se cada prova se aplica. Só registros com identificação individual entram nos indicadores trimestrais. A EPA da SBP é formativa e não inclui a ficha específica da UTIN.</p>
          <p class="supervision-muted">Frequência do cadastro central por turno salvo. Confira a escala e as fichas do preceptor antes de concluir que houve falta. A semana e o mês seguem a data escolhida. O trimestre usa o ano letivo dessa data.</p></details>
        </div>
        <p data-status role="status"></p>
        <p data-summary role="status" hidden></p>
        <p data-epa class="supervision-muted" hidden><strong>Meta formativa do R2</strong> · uma EPA por mês, com progressão planejada de 1 a 5 pacientes conforme avaliação do preceptor.</p>
      </section>
      <div data-cards class="residency-grid"></div>`;

    const find=selector=>root.querySelector(selector);
    const date=supervisionEl('residencyWeek'),year=supervisionEl('residencyYear');
    const search=supervisionEl('residencySearch'),attendance=supervisionEl('residencyAttendance');
    const cards=find('[data-cards]'),summary=find('[data-summary]'),epa=find('[data-epa]');
    const status=find('[data-status]'),refresh=find('[data-refresh]');
    let request=0,app=null,evaluations=null,extra=null;
    const choice=find('#termChoice'),filter=find('#termFilter'),caption=find('[data-period]');
    date.value=date.max=today();

    function reset(){
      request++;
      app=null;
      evaluations=null;extra=null;caption.textContent='';
      cards.replaceChildren();
      epa.hidden=summary.hidden=true;
      summary.textContent=status.textContent='';
      find('[data-login]').hidden=!!AUTOAVAL_ADMIN_TOKEN;
      find('[data-controls]').hidden=!AUTOAVAL_ADMIN_TOKEN;
      refresh.disabled=false;
    }

    async function load(){
      reset();
      const token=AUTOAVAL_ADMIN_TOKEN;
      if(!token)return;
      const version=request;
      refresh.disabled=true;
      status.textContent='Carregando cadastro, frequência e avaliações…';
      const [roster,results,tracking]=await Promise.allSettled([
        supervisionApi({acao:'consultar'},'cadastros_admin'),
        supervisionApi({acao:'listar'}),
        supervisionApi({acao:'listar'},'residped_v30_painel')
      ]);
      if(version!==request||token!==AUTOAVAL_ADMIN_TOKEN)return;
      refresh.disabled=false;
      if([roster,results,tracking].some(result=>result.reason?.accessDenied)){
        signOutSupervision();
        status.textContent='A conta precisa de acesso à supervisão.';
        return;
      }
      if(!roster.value?.app?.residentes){
        status.textContent='Não foi possível carregar o cadastro central. Use Atualizar para tentar novamente.';
        return;
      }
      app=roster.value.app;
      evaluations=Array.isArray(results.value?.avaliacoes)?results.value.avaliacoes:null;
      const t=tracking.value;
      extra={epas:Array.isArray(t?.epas)?t.epas:null,ciclos:Array.isArray(t?.ciclos)?t.ciclos:null};
      status.textContent='Consulta às bases centrais em '+new Date().toLocaleString('pt-BR',{timeZone:'America/Manaus'})+' (Manaus).'+(!extra.epas||!extra.ciclos||!evaluations?' Há consultas indisponíveis. Use Atualizar para tentar novamente.':'');
      render();
    }

    function render(){
      if(!app||!AUTOAVAL_ADMIN_TOKEN)return;
      const now=today();
      date.max=now;
      if(!ResidAcademic.valid(date.value)||date.value>now)date.value=now;
      const [start,end]=week(date.value);
      const through=end<now?end:now;
      const y=ResidAcademic.year(date.value),q=Number(choice.value)||ResidAcademic.quarter(date.value);
      const span=ResidAcademic.period(y,q),limit=span.end<now?span.end:now;
      caption.textContent='Ano letivo '+y+'/'+(y+1)+' · '+span.label+(span.start>now?' · Ainda não iniciado':'');
      const query=search.value.trim().toLocaleLowerCase('pt-BR');
      const roster=years.flatMap(group=>Object.entries(app.residentes[group]||{})
        .filter(([,resident])=>String(resident?.name||'').trim())
        .map(([id,resident])=>({id,year:group,name:resident.name,
          term:attendanceCount(resident.attendance,span.start,limit),
          week:attendanceCount(resident.attendance,start,through),
          month:attendanceCount(resident.attendance,date.value.slice(0,7)+'-01',
            date.value.slice(0,7)===now.slice(0,7)?now:date.value.slice(0,7)+'-31')
        })));
      for(const r of roster)r.detail=termDetails(r,span,y,q,now,evaluations,extra);
      const visible=roster.filter(item=>(!filter.value||item.detail.pending.includes(filter.value))&&(!year.value||item.year===year.value)
        &&item.name.toLocaleLowerCase('pt-BR').includes(query)
        &&(attendance.value!=='absent'||item.week.A>0)
        &&(attendance.value!=='empty'||!item.week.P&&!item.week.A&&!item.week.T))
        .sort((a,b)=>a.year.localeCompare(b.year)||a.name.localeCompare(b.name,'pt-BR'));
      epa.hidden=year.value!==''&&year.value!=='R2';
      summary.hidden=false;
      summary.textContent=supervisionDate(start)+' a '+supervisionDate(end)+' · '+visible.length+' de '+roster.length+
        ' residentes · '+visible.filter(item=>item.week.A>0).length+' com falta registrada na semana';

      cards.innerHTML=visible.length?visible.map((resident,index)=>{
        const records=residentEvaluations(resident,evaluations||[]);
        const last=records.filter(e=>ResidAcademic.valid(e.data)&&e.data<=through)
          .sort((a,b)=>b.data.localeCompare(a.data))[0];
        const module=app.programas?.[resident.year];
        const scheduled=module?.moduloName&&module.startDate&&module.endDate&&module.startDate<=end&&module.endDate>=start;
        const dateLabel=last?supervisionDate(last.data):evaluations?'Sem avaliação datada até o fim do período':'Consulta indisponível';
        return `<article class="card"><h3>${supervisionEscape(resident.name)} · ${resident.year}</h3>
          <dl>
            <dt>Frequência · T${q}</dt><dd>${span.start>now?'Ainda não iniciado':attendanceText(resident.term)}</dd>
            <dt>Provas · T${q}</dt><dd>${span.start>now?'Ainda não iniciado':supervisionEscape(resident.detail.proof)}</dd>
            <dt>Autoavaliação · T${q}</dt><dd>${span.start>now?'Ainda não iniciado':supervisionEscape(resident.detail.auto)}</dd>
            <dt>EPAs da SBP · T${q}</dt><dd>${span.start>now?'Ainda não iniciado':supervisionEscape(resident.detail.epas)}</dd>
            <dt>Módulo programado para a turma</dt><dd>${scheduled?supervisionEscape(module.moduloName):'Sem módulo confirmado para a semana'}</dd>
            <dt>Frequência na semana</dt><dd>${attendanceText(resident.week)}</dd>
            <dt>Frequência no mês selecionado</dt><dd>${attendanceText(resident.month)}</dd>
            <dt>Última avaliação até a semana consultada</dt><dd>${dateLabel}${last?.preceptor?' · '+supervisionEscape(last.preceptor):''}</dd>
          </dl>
          <div class="supervision-actions">
            <button type="button" class="btn btn-primary" data-frequency="${index}">Frequência e PDF</button>
            ${records.length?'<button type="button" class="btn btn-secondary" data-evaluations="'+index+'">Avaliações</button>':''}
          </div></article>`;
      }).join(''):'<p class="supervision-muted">Nenhum residente corresponde aos filtros.</p>';

      cards.querySelectorAll('[data-frequency]').forEach(button=>{
        button.onclick=async()=>{
          const resident=visible[Number(button.dataset.frequency)],month=date.value.slice(0,7);
          const token=AUTOAVAL_ADMIN_TOKEN;
          await selectSupervisionDocument('frequencia');
          if(supervisionDocument==='frequencia'&&token===AUTOAVAL_ADMIN_TOKEN){
            window.supervisionAttendanceEditor?.selectResident(JSON.stringify([resident.year,resident.id]),month);
          }
        };
      });
      cards.querySelectorAll('[data-evaluations]').forEach(button=>{
        button.onclick=async()=>{
          const resident=visible[Number(button.dataset.evaluations)],token=AUTOAVAL_ADMIN_TOKEN;
          await selectSupervisionDocument('avaliacoes');
          if(supervisionDocument!=='avaliacoes'||token!==AUTOAVAL_ADMIN_TOKEN)return;
          const records=residentEvaluations(resident,supervisionState.data);
          const record=records.find(e=>e.residenteId)||records[0];
          resetSupervisionFilters();
          if(record){
            supervisionEl('supervisionResident').value=supervisionResidentKey(record);
            supervisionEl('supervisionYear').value=resident.year;
            filterSupervision();
          }else{
            supervisionEl('supervisionYear').value=resident.year;
            filterSupervision();
            supervisionEl('supervisionStatus').textContent='Nenhuma avaliação disponível para o residente selecionado na nova consulta.';
          }
        };
      });
    }
    find('[data-login] button').onclick=abrirLoginAutoavaliacoes;
    find('[data-logout]').onclick=()=>signOutSupervision();
    refresh.onclick=load;
    for(const field of [date,year,attendance,choice,filter])field.onchange=render;
    search.oninput=render;
    window.residencyDashboard={load,reset};
  });
})();
