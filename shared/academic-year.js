// Ano letivo da residência. Manter o mês inicial alinhado ao serviço privado.
(function(root){
  'use strict';
  const firstMonth=3;
  const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Manaus',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  function valid(date){
    if(!/^20\d{2}-\d\d-\d\d$/.test(date))return false;
    const t=new Date(date+'T12:00:00Z');
    return Number.isFinite(t.getTime())&&t.toISOString().slice(0,10)===date;
  }
  function year(date=today()){
    if(!valid(date))throw Error('Data inválida.');
    return Number(date.slice(0,4))-(Number(date.slice(5,7))<firstMonth?1:0);
  }
  function quarter(date=today()){
    if(!valid(date))throw Error('Data inválida.');
    return Math.floor(((Number(date.slice(5,7))-firstMonth+12)%12)/3)+1;
  }
  function period(y,q){
    if(!Number.isInteger(y)||y<2000||y>2099||![1,2,3,4].includes(q))throw Error('Período inválido.');
    const m=firstMonth-1+3*(q-1);
    const iso=(month,day)=>new Date(Date.UTC(y,month,day)).toISOString().slice(0,10);
    const start=iso(m,1),end=iso(m+3,0);
    const br=d=>d.split('-').reverse().join('/');
    return {start,end,label:'T'+q+' • '+br(start)+' a '+br(end)};
  }
  function grade(value){
    if(value==null||String(value).trim()===''||!Number.isFinite(+value)||+value<0||+value>10)return '—';
    const n=+value;
    // A faixa usa a média integral. Evitar exibir um corte que não foi alcançado.
    const close=[5,7,9].find(c=>n<c&&Number(n.toFixed(1))===c);
    if(close)return n.toFixed(3)*1<close?n.toFixed(3).replace('.',','):'< '+close+',0';
    return n.toFixed(1).replace('.',',');
  }
  root.ResidAcademic={today,valid,year,quarter,period,grade};
})(globalThis);
