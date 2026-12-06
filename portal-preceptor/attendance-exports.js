let attendanceMonthlyData=null,attendanceMonthlyRequest=0,attendanceMonthlyBusy=false;

function attendanceMonthResidentsForYear(){
  const year=document.getElementById('attendancePdfYear').value;
  return (attendanceMonthlyData?.residentes||[]).filter(r=>String(r.ano||'').trim().toUpperCase()===year);
}

function renderAttendanceMonthResidents(previous=''){
  const select=document.getElementById('attendancePdfResident'),year=document.getElementById('attendancePdfYear').value;
  const eligible=year?attendanceMonthResidentsForYear():[];
  const placeholder=year?(eligible.length?'Selecione o residente':'Nenhum residente disponível neste ano'):'Escolha o ano primeiro';
  select.innerHTML='<option value="">'+placeholder+'</option>'+eligible.map(r=>'<option value="'+escAttr(r.id)+'">'+esc(r.nome)+(r.modulo?' · '+esc(r.modulo):'')+'</option>').join('');
  if(eligible.some(r=>r.id===previous))select.value=previous;
  select.disabled=attendanceMonthlyBusy||!eligible.length;
  attendanceMonthStatus();
}

function attendanceMonthStatus(){
  const select=document.getElementById('attendancePdfResident'),button=document.getElementById('exportAttendancePdf'),status=document.getElementById('attendancePdfStatus');
  button.disabled=true;
  if(attendanceMonthlyBusy)return;
  if(!attendanceMonthlyData){status.textContent='Escolha o mês e atualize a consulta.';return;}
  const year=document.getElementById('attendancePdfYear').value;
  const eligible=attendanceMonthResidentsForYear();
  const ambiguidade=attendanceMonthlyData.cadastrosAmbiguos?' Cadastros ambíguos foram excluídos; procure a coordenação.':'';
  if(!attendanceMonthlyData.residentes.length){status.textContent='Nenhum residente disponível para esta conta.'+ambiguidade;return;}
  if(!year){status.textContent='Selecione o ano da residência.'+ambiguidade;return;}
  if(!eligible.length){status.textContent='Nenhum residente disponível neste ano.'+ambiguidade;return;}
  if(!eligible.some(r=>r.id===select.value)){status.textContent='Selecione o residente para emitir a ficha mensal.'+ambiguidade;return;}
  if(attendanceMonthlyData.escopo==='supervisao'){
    status.textContent='A ficha da supervisão consulta os registros salvos de todos os módulos do residente selecionado.'+ambiguidade;
    button.disabled=false;return;
  }
  try{
    const sheet=AttendancePDF.prepare(attendanceMonthlyData,select.value);
    status.textContent=sheet.records?sheet.totals.dias+' dia(s) com frequência salva no mês. O PDF será identificado pelo preceptor conectado.':'Não há frequência salva para este residente no mês selecionado.';
    button.disabled=!sheet.records;
  }catch(error){status.textContent=error.message;}
}

async function loadAttendanceMonth(){
  if(attendanceMonthlyBusy)return;
  const month=document.getElementById('attendancePdfMonth'),year=document.getElementById('attendancePdfYear'),select=document.getElementById('attendancePdfResident'),status=document.getElementById('attendancePdfStatus');
  if(!month.value)month.value=manausDate().slice(0,7);
  const request=++attendanceMonthlyRequest,previous=select.value;
  attendanceMonthlyData=null;year.disabled=true;select.disabled=true;document.getElementById('exportAttendancePdf').disabled=true;
  status.textContent='Consultando a frequência mensal salva…';
  try{
    AttendancePDF.monthInfo(month.value);
    const result=await api('frequencia_mensal_preceptor',{mes:month.value,seletor:'frequencia-coordenacao-v1'});
    if(request!==attendanceMonthlyRequest)return;
    if(result.mes!==month.value||!Array.isArray(result.residentes)||!Array.isArray(result.registros))throw new Error('A consulta mensal retornou dados incompletos. Atualize novamente.');
    attendanceMonthlyData=result;
    year.disabled=false;
    renderAttendanceMonthResidents(previous);
  }catch(error){
    if(request!==attendanceMonthlyRequest)return;
    select.innerHTML='<option value="">Consulta indisponível</option>';status.textContent='Não foi possível carregar a frequência. '+error.message;
  }
}

async function exportAttendancePdf(){
  if(attendanceMonthlyBusy)return;
  const month=document.getElementById('attendancePdfMonth'),year=document.getElementById('attendancePdfYear'),select=document.getElementById('attendancePdfResident'),button=document.getElementById('exportAttendancePdf'),status=document.getElementById('attendancePdfStatus');
  const mes=month.value,residenteId=select.value;
  if(!residenteId||!year.value||!attendanceMonthResidentsForYear().some(r=>r.id===residenteId))return;
  const label=button.textContent;attendanceMonthlyBusy=true;
  [month,year,select,button,document.getElementById('refreshAttendanceMonth')].forEach(el=>el.disabled=true);
  status.textContent='Conferindo os registros salvos e gerando a ficha…';button.textContent='Gerando PDF…';
  try{
    if(!profile||profile.papel!=='preceptor')throw new Error('Entre novamente com a conta do preceptor.');
    // Reconsulta no momento da emissão: alterações ainda não salvas na grade não entram no documento.
    const result=await api('frequencia_mensal_preceptor',{mes,residenteId,seletor:'frequencia-coordenacao-v1'});
    if(result.mes!==mes||result.preceptor?.email!==profile.email)throw new Error('A identificação da emissão mudou. Entre novamente no portal.');
    if(!AttendancePDF.prepare(result,residenteId).records)throw new Error('Não há frequência salva para este residente no mês selecionado.');
    const response=await fetch('./assets/uea-logo-verde.pdf');if(!response.ok)throw new Error('Não foi possível carregar a logo da UEA.');
    const bytes=await AttendancePDF.create(result,residenteId,await response.arrayBuffer());
    const resident=result.residentes.find(r=>r.id===residenteId),name=String(resident.nome).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase().slice(0,80);
    let publicationError='';
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
    status.textContent='Disponibilizando a cópia ao residente e à supervisão…';
    try{
      const pdfBase64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('Não foi possível preparar a cópia.'));reader.readAsDataURL(new Blob([bytes],{type:'application/pdf'}));});
      const saved=await api('publicar_frequencia_preceptor',{mes,residenteId,seletor:'frequencia-coordenacao-v1',referencia:result.referencia,pdfBase64},controller.signal);
      if(!saved.disponivel)throw new Error('O serviço não confirmou a disponibilização da cópia.');
    }catch(error){publicationError=error.name==='AbortError'?'O serviço demorou para confirmar a cópia.':error.message;}finally{clearTimeout(timeout);}
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),link=document.createElement('a');link.href=url;link.download='frequencia-'+name+'-'+mes+'.pdf';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    status.textContent=publicationError?'PDF gerado. Cópia pendente para o residente e a supervisão. '+publicationError+' Emita novamente para tentar disponibilizar a cópia.':'Ficha mensal emitida por '+result.preceptor.nome+' e disponível no portal do residente e na Supervisão do ADM.';
    toast(publicationError?'PDF gerado; cópia pendente nos portais.':'Ficha disponível para o residente e a supervisão.',!!publicationError);
  }catch(error){status.textContent='Não foi possível emitir a ficha. '+error.message;toast(error.message,true);}
  finally{attendanceMonthlyBusy=false;button.textContent=label;[month,year,document.getElementById('refreshAttendanceMonth')].forEach(el=>el.disabled=false);select.disabled=!attendanceMonthResidentsForYear().length;button.disabled=!attendanceMonthResidentsForYear().some(r=>r.id===select.value);}
}
