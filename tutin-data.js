/* tutin-data.js — shared sign-in + SharePoint-style data layer served from Supabase.
   Used by Time.html (and the other split pages). Same session as the Hub (storageKey 'tutin-auth'). */
let _account=null;
const SB_URL='https://iqcjukcptpzgenqnkokk.supabase.co';
const SB_KEY='sb_publishable_o5JBdoJRv3Gk-sZJbvriJA_NdlPpLIX';
const sb=supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,storageKey:'tutin-auth'}});
async function initAuth(){
  try{
    const{data}=await sb.auth.getSession();
    if(data&&data.session)await onSignedIn(data.session);
    else{showLogin();}
  }catch(e){console.warn('Auth error',e);showLogin('Auth error: '+e.message);}
}
async function onSignedIn(session){
  const email=(session.user.email||'').toLowerCase();
  const p=await sb.from('profiles').select('full_name,active').eq('email',email).maybeSingle();
  if(p.error||!p.data||p.data.active===false){await sb.auth.signOut();showLogin('This account has no access.');return;}
  _account={username:email,name:p.data.full_name||email};
  hideLogin();
  if(typeof onTutinReady==='function')await onTutinReady();
}
function showLogin(msg){
  let o=document.getElementById('sb-login');
  if(!o){
    o=document.createElement('div');o.id='sb-login';
    o.style.cssText='position:fixed;inset:0;background:rgba(15,23,42,.6);z-index:99999;display:flex;align-items:center;justify-content:center;';
    o.innerHTML='<div style="background:#fff;border-radius:12px;padding:28px;width:340px;font-family:inherit;box-shadow:0 10px 40px rgba(0,0,0,.3)"><h2 style="margin:0 0 16px;font-size:20px;">Sign in to Tutin</h2><input id="sb-email" type="email" placeholder="Email" autocomplete="username" style="width:100%;box-sizing:border-box;padding:10px;margin-bottom:10px;border:1px solid #cbd5e1;border-radius:6px;font-size:14px;"><input id="sb-pass" type="password" placeholder="Password" autocomplete="current-password" style="width:100%;box-sizing:border-box;padding:10px;margin-bottom:10px;border:1px solid #cbd5e1;border-radius:6px;font-size:14px;"><div id="sb-msg" style="color:#dc2626;font-size:13px;min-height:18px;margin-bottom:8px;"></div><button id="sb-go" style="width:100%;padding:10px;border:0;border-radius:6px;background:#1e3a5f;color:#fff;font-size:15px;font-weight:600;cursor:pointer;">Sign in</button></div>';
    document.body.appendChild(o);
    const go=async()=>{
      const m=document.getElementById('sb-msg');m.textContent='';
      const r=await sb.auth.signInWithPassword({email:document.getElementById('sb-email').value.trim(),password:document.getElementById('sb-pass').value});
      if(r.error){m.textContent=r.error.message;return;}
      await onSignedIn(r.data.session);
    };
    document.getElementById('sb-go').onclick=go;
    document.getElementById('sb-pass').addEventListener('keydown',e=>{if(e.key==='Enter')go();});
  }
  o.style.display='flex';
  if(msg)document.getElementById('sb-msg').textContent=msg;
}
function hideLogin(){const o=document.getElementById('sb-login');if(o)o.style.display='none';}
async function getToken(){return _account?'supabase':null;}

// ── Data layer: SharePoint-style calls served from Supabase ───────────────
// Each list = a Supabase table. f: [displayName, column, kind]
// kinds: t text, n number, b boolean, d date, ts timestamp, ck client key (via client_id), cl client label (time rows), ref uuid, role
const _L=(t,f,o)=>Object.assign({t,f},o||{});
const SB_LISTS={
  Tutin_Users:_L('profiles',[['Email','email','t'],['Role','role','role'],['Active','active','b']],{title:'full_name'}),
  Tutin_Client_Register:_L('clients',[['ClientKey','client_key','t'],['ClientStatus','status','t'],['AssignedTo','assigned_to','t'],['RegistrationNumber','reg_no','t'],['CIPCRenewalMonth','cipc_renewal_month','t'],['NatureOfBusiness','nature_of_business','t'],['BusinessAddress','business_address','t'],['TaxNumber','tax_ref','t'],['VATNumber','vat_no','t'],['PAYENumber','paye_no','t'],['CustomsCode','customs_code','t'],['SICCode','sic_code','t'],['ProfitCode','profit_code','t'],['UIFNumber','uif_no','t'],['COIDANumber','coida_no','t'],['COIDAClass','coida_class','t'],['BusinessTel','business_tel','t'],['BankDetails','bank_details','t'],['Notes','notes','t'],['TaxClearance','tax_clearance','t'],['ProvisionalTaxPayer','provisional_taxpayer','t'],['EntityType','entity_type','t'],['FinancialYearEnd','fy_end','t'],['ContactPerson','contact_person','t'],['Employer','employer','t'],['VatVendor','vat_vendor','t']],{title:'name'}),
  Tutin_Directors_Register:_L('directors',[['ClientKey','client_key','ck'],['ClientName','client_name','t'],['Role','role','t'],['Interest','interest','n'],['Phone','phone','t'],['Email','email','t'],['IDNumber','id_number','t'],['PersonalTaxNo','personal_tax_no','t'],['Address','address','t'],['Notes','notes','t']],{title:'name',extraCols:[['Address',false],['Notes',true]]}),
  Tutin_Client_ProTaxReturns:_L('client_returns',[['ClientKey','client_key','ck'],['ReturnType','return_type','t'],['ReturnPeriod','return_period','t'],['Status','status','t'],['DueDate','due_date','t'],['AssignedTo','assigned_to','t'],['ReturnData','return_data','t']],{title:'title'}),
  Tutin_ProTax_ReturnTypes:_L('return_types',[['ReturnType','return_type','t'],['DefaultDueDate','default_due_date','t']],{title:'title'}),
  Tutin_Assignment_Templates:_L('assignment_templates',[['TemplateName','template_name','t'],['ClientKey','client_id','ckid'],['Category','category','t'],['Description','description','t'],['Recurring','recurring','b'],['Frequency','frequency','t'],['DefaultAssignee','default_assignee','t'],['DefaultDueRule','default_due_rule','t'],['Active','active','b']],{title:'template_name'}),
  Tutin_Template_Steps:_L('template_steps',[['Step','step','t'],['Template','template_id','ref'],['Sequence','sequence','n'],['Instruction','instruction','t'],['Active','active','b']],{title:'step'}),
  Tutin_Assignments:_L('assignments',[['AssignmentID','assignment_ref','t'],['ClientKey','client_id','ckid'],['AssignedTo','assigned_to','t'],['DueDate','due_date','t'],['Status','status','t'],['Category','category','t'],['Period','period','t'],['CurrentNote','current_note','t'],['WaitingOn','waiting_on','t'],['SourceTemplate','source_template','t'],['DeploymentKey','deployment_key','t'],['CompletedDate','completed_date','t'],['CompletedBy','completed_by','t']],{title:'title'}),
  Tutin_Assignment_Steps:_L('assignment_steps',[['Step','step','t'],['Assignment','assignment_id','ref'],['Sequence','sequence','n'],['Instruction','instruction','t'],['Completed','completed','b'],['CompletedDate','completed_date','t'],['CompletedBy','completed_by','t']],{title:'step'}),
  Tutin_Client_Notes:_L('client_notes',[['ClientKey','client_id','ckid'],['Notes','notes','t']],{}),
  Tutin_Time_Entries:_L('time_entries',[['UserName','user_name','t'],['ClientKey','client_label','cl'],['EntryDate','entry_date','d'],['StartTime','start_time','t'],['EndTime','end_time','t'],['Duration','duration','t'],['Hours','hours','n'],['Description','description','t'],['Billable','billable','t']],{title:'title'}),
  Tutin_Running_Timers:_L('running_timers',[['UserEmail','user_email','t'],['ClientKey','client_label','cl'],['Description','description','t'],['StartTime','start_time','ts'],['Billable','billable','t']],{}),
  Tutin_User_Phrases:_L('user_phrases',[['UserEmail','user_email','t'],['Phrase','phrase','t'],['SortOrder','sort_order','n'],['UseCount','use_count','n']],{}),
  Tutin_Anomalies:_L('time_anomalies',[['UserEmail','user_email','t'],['UserName','user_name','t'],['ClientKey','client_label','cl'],['EntryDate','entry_date','d'],['HoursLogged','hours_logged','n'],['StopReason','stop_reason','t'],['Description','description','t'],['Reviewed','reviewed','b'],['ReviewedBy','reviewed_by','t'],['ReviewNotes','review_notes','t'],['TimeEntryId','time_entry_ref','t']],{title:'title'}),
  Tutin_Audit_Log:_L('audit_log',[['ClientKey','client_key','t'],['EntityType','entity_type','t'],['EntityID','entity_id','t'],['Action','action','t'],['OldValue','old_value','t'],['NewValue','new_value','t'],['PerformedBy','performed_by','t'],['Timestamp','logged_at','ts']],{})
};
let _cl=null,_clP=null; // client lookup cache
async function _pagedRows(table,cols){
  // first page with the total count, then every remaining page at the same time
  const first=await sb.from(table).select(cols,{count:'exact'}).order('id').range(0,999);
  if(first.error)throw new Error(first.error.message);
  let rows=first.data;const total=first.count||rows.length;
  if(total>rows.length){
    const jobs=[];for(let from=1000;from<total;from+=1000)jobs.push(sb.from(table).select(cols).order('id').range(from,from+999));
    const res=await Promise.all(jobs);
    res.forEach(r=>{if(r.error)throw new Error(r.error.message);rows=rows.concat(r.data)});
  }
  return rows;
}
async function _clients(force){
  if(_cl&&!force)return _cl;
  if(_clP&&!force)return _clP;
  _clP=(async()=>{
    const rows=await _pagedRows('clients','id,client_key,name');
    const byId={},byKey={},byName={};
    rows.forEach(c=>{byId[c.id]=c;byKey[c.client_key]=c;const n=(c.name||'').trim().toLowerCase();if(n&&!(n in byName))byName[n]=c;});
    _cl={byId,byKey,byName};return _cl;
  })();
  try{return await _clP}finally{_clP=null}
}
const _isTrue=v=>v===true||v==='true'||v==='Yes'||v==='yes';
function _rowToItem(spec,row,cl){
  const f={};
  if(spec.title&&row[spec.title]!=null)f.Title=row[spec.title];
  spec.f.forEach(([d,c,k])=>{
    let v=row[c];
    if(k==='ck'){v=row.client_id&&cl.byId[row.client_id]?cl.byId[row.client_id].client_key:row.client_key;}
    else if(k==='ckid'){v=v&&cl.byId[v]?cl.byId[v].client_key:'';}
    else if(k==='cl'){v=row.client_id&&cl.byId[row.client_id]?cl.byId[row.client_id].client_key:row.client_label;}
    else if(k==='d'){v=v?String(v).slice(0,10)+'T00:00:00Z':null;}
    else if(k==='role'){v=v==='admin'?'Admin':'Staff';}
    if(v!==null&&v!==undefined)f[d]=v;
  });
  if(row.updated_at&&['assignments','clients','client_notes'].includes(spec.t))f.Modified=row.updated_at;
  return{id:row.id,fields:f};
}
function _itemToRow(spec,fields,cl,isNew){
  const row={};
  Object.keys(fields||{}).forEach(key=>{
    const val=fields[key];
    if(key==='Title'){if(spec.title)row[spec.title]=val;return;}
    const def=spec.f.find(x=>x[0]===key);if(!def)return;
    const[,c,k]=def;
    if(k==='b')row[c]=_isTrue(val);
    else if(k==='n'){const x=(val===''||val==null)?null:Number(val);row[c]=(x===null||isNaN(x))?null:x;}
    else if(k==='d'){row[c]=val?String(val).slice(0,10):null;}
    else if(k==='ts'){row[c]=val||null;}
    else if(k==='role'){row[c]=String(val).toLowerCase()==='admin'?'admin':'staff';}
    else if(k==='ref'){row[c]=val||null;}
    else if(k==='ck'){const s=String(val||'');row.client_key=s||null;const cc=cl.byKey[s];row.client_id=cc?cc.id:null;}
    else if(k==='ckid'){const cc=cl.byKey[String(val||'')];row.client_id=cc?cc.id:null;}
    else if(k==='cl'){const s=String(val||'');row.client_label=s||null;const cc=cl.byKey[s]||cl.byName[s.trim().toLowerCase()];row.client_id=cc?cc.id:null;}
    else{row[c]=(val===''||val==null)?null:val;}
  });
  if(spec.t==='clients'){
    if('status' in row)row.active=row.status!=='Inactive';
    if(isNew&&!row.client_key)row.client_key='_sp_'+Math.random().toString(36).slice(2,10);
    if(isNew&&!row.name)row.name='New Client';
  }
  if(spec.t==='client_notes'&&isNew&&!row.client_id)throw new Error('Client not found for note');
  return row;
}
function _parse(url){
  const u=url.replace('https://graph.microsoft.com/v1.0','');
  const [path,qs='']=u.split('?');
  const m=path.match(/^\/sites\/[^/]+\/lists(?:\/([^/]+)(?:\/(items|columns)(?:\/([^/]+))?(?:\/(fields))?)?)?$/);
  return{path,qs,list:m&&m[1],kind:m&&m[2],id:m&&m[3],fields:m&&m[4]};
}
function _filterOf(qs){
  const m=decodeURIComponent(qs).match(/\$filter=fields\/(\w+) eq '((?:[^']|'')*)'/);
  return m?{field:m[1],value:m[2].replace(/''/g,"'")}:null;
}
async function _fetchAll(spec){return _pagedRows(spec.t,'*');}
async function gGet(url){
  if(!_account)throw new Error('Not authenticated');
  if(/\/sites\/[^/]+:/.test(url))return{id:'supabase'};
  const p=_parse(url);
  if(!p.list&&/\/lists/.test(p.path))return{value:Object.keys(SB_LISTS).map(n=>({name:n,displayName:n}))};
  const spec=SB_LISTS[p.list];if(!spec)throw new Error('Unknown list '+p.list);
  if(p.kind==='columns'){
    const names=['Title'].concat(spec.f.map(x=>x[0]));
    const value=names.map(n=>({name:n,displayName:n,text:{}}));
    (spec.extraCols||[]).forEach(([n,ml])=>{const c=value.find(v=>v.name===n);if(c)c.text={allowMultipleLines:ml};});
    return{value};
  }
  const cl=await _clients();
  if(p.kind==='items'&&p.id){
    const r=await sb.from(spec.t).select('*').eq('id',p.id).maybeSingle();
    if(r.error)throw new Error(r.error.message);
    if(!r.data)throw new Error('404: item not found');
    return _rowToItem(spec,r.data,cl);
  }
  let items=(await _fetchAll(spec)).map(r=>_rowToItem(spec,r,cl));
  const flt=_filterOf(p.qs);
  if(flt)items=items.filter(i=>String(i.fields[flt.field]||'')===flt.value);
  return{value:items};
}
async function gPost(url,body){
  if(!_account)throw new Error('Not authenticated');
  const p=_parse(url);
  if(p.kind==='columns')return{};
  if(p.list===undefined&&/\/lists$/.test(p.path))return{id:(body&&body.displayName)||'list'};
  const spec=SB_LISTS[p.list];if(!spec)throw new Error('Unknown list '+p.list);
  const cl=await _clients();
  const row=_itemToRow(spec,(body&&body.fields)||{},cl,true);
  const r=await sb.from(spec.t).insert(row).select('*').single();
  if(r.error)throw new Error(r.error.message);
  if(spec.t==='clients')await _clients(true);
  return _rowToItem(spec,r.data,await _clients());
}
async function gPatch(url,body){
  if(!_account)throw new Error('Not authenticated');
  const p=_parse(url);
  const spec=SB_LISTS[p.list];if(!spec||!p.id)throw new Error('Unknown item');
  const cl=await _clients();
  const row=_itemToRow(spec,(body&&body.fields)||body||{},cl,false);
  if(!Object.keys(row).length)return;
  if(spec.t==='assignments'||spec.t==='clients'||spec.t==='client_notes')row.updated_at=new Date().toISOString();
  const r=await sb.from(spec.t).update(row).eq('id',p.id).select('id');
  if(r.error)throw new Error(r.error.message);
  if(!r.data||!r.data.length)throw new Error('Save failed: no permission or item not found');
  if(spec.t==='clients')await _clients(true);
}
async function gDelete(url){
  if(!_account)throw new Error('Not authenticated');
  const p=_parse(url);
  const spec=SB_LISTS[p.list];if(!spec||!p.id)throw new Error('Unknown item');
  const r=await sb.from(spec.t).delete().eq('id',p.id);
  if(r.error)throw new Error(r.error.message);
  if(spec.t==='clients')await _clients(true);
}

// Route any direct Graph fetch() to the Supabase data layer
const _origFetch=window.fetch.bind(window);
window.fetch=async function(u,o){
  if(typeof u==='string'&&u.indexOf('graph.microsoft.com')>-1){
    try{
      const m=((o&&o.method)||'GET').toUpperCase();
      let d;
      if(m==='GET')d=await gGet(u);
      else if(m==='POST')d=await gPost(u,JSON.parse(o.body));
      else if(m==='PATCH')d=await gPatch(u,JSON.parse(o.body));
      else if(m==='DELETE')d=await gDelete(u);
      return{ok:true,status:200,json:async()=>d||{},text:async()=>JSON.stringify(d||{})};
    }catch(e){return{ok:false,status:500,json:async()=>({}),text:async()=>e.message};}
  }
  return _origFetch(u,o);
};
async function getSiteId(){return 'supabase';}
async function getAll(listName,sel){
  const d=await gGet('https://graph.microsoft.com/v1.0/sites/supabase/lists/'+listName+'/items');
  return d.value||[];
}

// Clients, shaped the way the page code expects (DB.clients[].companyName)
async function tutinLoadClients(){
  const d=await gGet('https://graph.microsoft.com/v1.0/sites/supabase/lists/Tutin_Client_Register/items');
  return (d.value||[]).map(i=>({_spId:i.id,clientKey:i.fields.ClientKey||('_sp_'+i.id),companyName:i.fields.Title||'',status:i.fields.ClientStatus||'Active'}))
    .sort((a,b)=>a.companyName.localeCompare(b.companyName));
}
