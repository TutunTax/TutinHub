/* Adapter: builds the original CIPC tool's `state` from the client database and drives its document renderers. */
const $d=id=>document.getElementById(id);
let CL=[],CID=null,EXTRA={},saveT=null;
const SAVED=['legalRepName','legalRepId','publicOfficerName','publicOfficerId','sarsResolutionDate','sarsSigningPlace','representativePersonalTaxNo','companyIncomeTaxNo','vatRef','payeRef','incomeTaxRef','poaMonths','repId'];
const TITLES={dashboard:['Overview','Directors, shareholders and the documents available for this company.'],
 register:['Securities Register','Generated from the client\'s share transactions.'],certificates:['Share Certificates','Active certificates, ready to print.'],
 organogram:['Ownership Organogram','Ownership structure and beneficial ownership chain.'],mandate:['Mandate','Authority / mandate document for signature.'],
 cipc:['BO Upload Pack','Beneficial ownership details for the CIPC upload.'],sars:['SARS Representative / Public Officer','Resolution, power of attorney and supporting-document request.'],
 companypack:['Company Pack','Registers, certificates, mandate and organogram in one print run.'],annual:['Annual Return','Information request for the annual return.'],
 boform:['Beneficial Ownership','Beneficial ownership information request.'],directorform:['Director Change','Appointment, resignation, removal or details update.'],
 registration:['Company Registration','Client registration information and authority form.']};
let cur='dashboard';

// stubs for the original tool's form layer (data now lives in the database)
readForm=function(){};writeForm=function(){};refreshSelectors=function(){};refreshSelectorsV122=function(){};
v12HasFile=true;v12UpdateCompanyLabel=function(){};
render=function(){go(cur,true)};
v12Go=function(k){go(k)};
v12OpenEditorAt=function(){parent&&parent.open_&&parent.open_('Clients')};
function persist(){clearTimeout(saveT);saveT=setTimeout(async()=>{
  const c=state.company,data={company:{},sarsDocsHeld:c.sarsDocsHeld,requestEntity:state.requestEntity,meta:state.meta};
  SAVED.forEach(k=>data.company[k]=c[k]);
  try{await Tutin.docSave('cipc',CID,data)}catch(e){console.error(e)}},500)}
setCompanyField=function(k,v){state.company[k]=v;persist()};
setSarsDocHeld=function(k,v){sarsHeld()[k]=!!v;persist();render()};

async function load(id){
  CID=id;const sb=Tutin.sb;
  const q=t=>sb.from(t).select('*').eq('client_id',id);
  const [c,st,cc,dr,pa,tx,bo,ex]=await Promise.all([sb.from('clients').select('*').eq('id',id).single(),q('client_cipc_settings').maybeSingle(),q('cipc_company').maybeSingle(),
    sb.from('directors').select('*').eq('client_id',id).order('name'),q('client_parties').order('name'),q('client_share_transactions').order('tx_date'),q('client_bo_links'),Tutin.docLoad('cipc',id)]);
  for(const r of [c,st,cc,dr,pa,tx,bo])if(r.error)throw new Error(r.error.message);
  const cl=c.data,s=st.data||{},reg=cc.data||{};EXTRA=ex||{};
  state=structuredClone(BLANK);
  Object.assign(state.company,{name:cl.name||'',regNo:cl.reg_no||'',companyIncomeTaxNo:cl.tax_ref||'',vatRef:cl.vat_no||'',payeRef:cl.paye_no||'',
    authorisedShares:s.authorised_shares??1000,defaultClass:s.default_class||'Ordinary shares',registeredOffice:s.registered_office||cl.business_address||'',
    mandatePrincipal:s.mandate_principal||'',mandateExpiry:s.mandate_expiry||'',registrationDate:reg.registration_date||''},Object.fromEntries(Object.entries(EXTRA.company||{}).filter(([k,v])=>v!==''&&v!=null)));
  state.company.sarsDocsHeld=Object.assign({},BLANK.company.sarsDocsHeld,EXTRA.sarsDocsHeld||{});
  if(EXTRA.requestEntity)state.requestEntity=EXTRA.requestEntity;
  state.directors=(dr.data||[]).map(d=>({id:d.id,name:d.name||'',idNo:d.id_number||'',taxNo:d.personal_tax_no||'',title:d.role||'Director',occupation:d.occupation||'',cell:d.phone||'',email:d.email||'',address:d.address||'',appointed:d.appointed||'',resigned:d.resigned||'',signatory:!!d.signatory,status:d.status||'Active'}));
  state.parties=(pa.data||[]).map(p=>({id:p.id,name:p.name||'',type:p.party_type||'Natural person',idNo:p.id_no||'',taxNo:p.tax_no||'',email:p.email||'',address:p.address||'',cell:p.cell||''}));
  state.transactions=(tx.data||[]).map(t=>({id:t.id,date:t.tx_date||'',type:t.tx_type,fromId:t.from_party_id||'',toId:t.to_party_id||'',shares:t.shares,shareClass:t.share_class||'',certificateNo:t.certificate_no||'',price:t.price||'',notes:t.notes||''}));
  state.boLinks=(bo.data||[]).map(l=>({id:l.id,entityId:l.entity_party_id,ownerId:l.owner_party_id,pct:l.pct,basis:l.basis||''}));
  $d('cInfo').textContent=(cl.reg_no||'');
}

function go(k,keep){
  cur=k;const t=TITLES[k]||[k,''];
  document.querySelectorAll('.v12Nav button').forEach(b=>b.classList.toggle('active',b.dataset.k===k));
  $d('v12PageTitle').textContent=t[0];$d('v12PageHelp').textContent=t[1];
  active=k==='dashboard'?'dashboard':k;
  const fn={dashboard:docOverview,register:renderRegister,certificates:renderCertificates,organogram:renderOrganogram,mandate:renderMandate,cipc:renderCipc,sars:renderSarsClean,
    companypack:renderCompanyPack,annual:renderAnnualReturn,boform:renderBOInfoForm,directorform:renderDirectorForm,registration:renderRegistration}[k];
  try{$d('v12Workspace').innerHTML=fn()}catch(e){console.error(e);$d('v12Workspace').innerHTML='<div class="notice"><b>Unable to display this page.</b><br>'+esc(e.message)+'</div>'}
  if(!keep)window.scrollTo({top:0});
}
function docOverview(){
  const rows=currentRows(),issued=rows.reduce((a,r)=>a+num(r.shares),0),bos=effectiveBO().filter(x=>x.pct>=5),w=warnings();
  const dirs=state.directors;
  return `<div class="summaryCards"><div class="card"><span>Company</span><br><b style="font-size:14px">${esc(state.company.name)}</b></div><div class="card"><span>Issued shares</span><br><b>${issued}</b></div><div class="card"><span>Active directors</span><br><b>${dirs.filter(d=>d.status==='Active').length}</b></div><div class="card"><span>Reportable BOs</span><br><b>${bos.length}</b></div></div>
  <div class="doc" style="min-height:0"><h3>Data check</h3>${w.length?'<ul>'+w.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'<p>No obvious data warnings detected.</p>'}
  <p class="tiny">Directors, shareholders, share transactions and ownership links are maintained under Clients. Change them there; these documents update automatically.</p>
  <button class="smallBtn" onclick="parent.open_&&parent.open_('Clients')">Open Clients</button></div>`;
}
function printCur(){
  if(cur==='sars'){alert('For SARS, use “Open Resolution only” or “Open POA only”. Each opens as a separate clean A4 document for Print / Save as PDF.');return}
  window.print();
}
document.querySelectorAll('.v12Nav button').forEach(b=>b.onclick=()=>go(b.dataset.k));

async function pick(id){
  if(!id)return;Tutin.setCurrentClient(id);$d('cSel').value=id;
  try{await load(id);go(cur,true)}catch(e){$d('v12Workspace').innerHTML='<div class="notice">Could not load: '+esc(e.message)+'</div>'}
}
(async function(){
  await Tutin.ready();
  const r=await Tutin.sb.from('clients').select('id,name,active').order('name');
  CL=r.data||[];
  $d('cSel').innerHTML='<option value="">Choose a client…</option>'+CL.map(c=>'<option value="'+c.id+'">'+esc(c.name)+(c.active===false?' (inactive)':'')+'</option>').join('');
  $d('cSel').onchange=e=>pick(e.target.value);
  Tutin.onClientChange(id=>{if(id&&id!==CID)pick(id)});
  const c=Tutin.currentClientId();
  if(c&&CL.some(x=>x.id===c))pick(c);else $d('v12Workspace').innerHTML='<div class="v12Empty">Choose a client above.</div>';
})();
