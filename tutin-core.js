/* Tutin shared core: Supabase login, client picker, client documents. Used by every Tutin app. */
(function(){
  const URL_='https://iqcjukcptpzgenqnkokk.supabase.co';
  const KEY_='sb_publishable_o5JBdoJRv3Gk-sZJbvriJA_NdlPpLIX';
  const sb=supabase.createClient(URL_,KEY_,{auth:{persistSession:true,autoRefreshToken:true,storageKey:'tutin-auth'}});
  const T={sb,user:null,profile:null};
  const css='position:fixed;inset:0;background:rgba(15,23,42,.6);z-index:99999;display:flex;align-items:center;justify-content:center;font-family:system-ui,Segoe UI,sans-serif;';
  const box='background:#fff;color:#1d2433;border-radius:12px;padding:24px;box-shadow:0 10px 40px rgba(0,0,0,.3);';
  const inp='width:100%;box-sizing:border-box;padding:10px;margin-bottom:10px;border:1px solid #cbd5e1;border-radius:6px;font-size:14px;';
  const btn='padding:10px 14px;border:0;border-radius:6px;background:#840811;color:#fff;font-size:14px;font-weight:600;cursor:pointer;';
  const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  function overlay(html){const o=document.createElement('div');o.style.cssText=css;o.innerHTML='<div style="'+box+'">'+html+'</div>';document.body.appendChild(o);return o;}
  async function profileFor(session){
    const email=(session.user.email||'').toLowerCase();
    const p=await sb.from('profiles').select('full_name,role,active').eq('email',email).maybeSingle();
    if(p.error||!p.data||p.data.active===false)return null;
    return {email,name:p.data.full_name||email,role:p.data.role};
  }
  T.ready=function(){
    if(T._ready)return T._ready;
    T._ready=new Promise(async resolve=>{
      const done=async session=>{const p=await profileFor(session);if(!p){await sb.auth.signOut();return false;}T.user=session.user;T.profile=p;resolve(p);return true;};
      const g=await sb.auth.getSession();
      if(g.data&&g.data.session&&await done(g.data.session))return;
      const o=overlay('<div style="width:320px"><h2 style="margin:0 0 14px;font-size:20px">Sign in</h2><input id="tc-e" type="email" placeholder="Email" autocomplete="username" style="'+inp+'"><input id="tc-p" type="password" placeholder="Password" autocomplete="current-password" style="'+inp+'"><div id="tc-m" style="color:#dc2626;font-size:13px;min-height:18px;margin-bottom:8px"></div><button id="tc-go" style="'+btn+'width:100%">Sign in</button></div>');
      const go=async()=>{
        const m=o.querySelector('#tc-m');m.textContent='';
        const r=await sb.auth.signInWithPassword({email:o.querySelector('#tc-e').value.trim(),password:o.querySelector('#tc-p').value});
        if(r.error){m.textContent=r.error.message;return;}
        if(await done(r.data.session))o.remove();else m.textContent='This account has no access.';
      };
      o.querySelector('#tc-go').onclick=go;
      o.querySelector('#tc-p').addEventListener('keydown',e=>{if(e.key==='Enter')go();});
    });
    return T._ready;
  };
  T.clients=async function(){
    let rows=[],from=0;
    for(;;){const r=await sb.from('clients').select('id,client_key,name,active').order('name').range(from,from+999);if(r.error)throw new Error(r.error.message);rows=rows.concat(r.data);if(r.data.length<1000)break;from+=1000;}
    return rows;
  };
  T.docClientIds=async function(app){
    const r=await sb.from('client_documents').select('client_id').eq('app',app);
    if(r.error)throw new Error(r.error.message);
    return new Set(r.data.map(x=>x.client_id));
  };
  T.docLoad=async function(app,clientId){
    const r=await sb.from('client_documents').select('data').eq('app',app).eq('client_id',clientId).maybeSingle();
    if(r.error)throw new Error(r.error.message);
    return r.data?r.data.data:null;
  };
  T.docSave=async function(app,clientId,data){
    const r=await sb.from('client_documents').upsert({app,client_id:clientId,data,updated_at:new Date().toISOString(),updated_by:T.profile?T.profile.email:null},{onConflict:'app,client_id'});
    if(r.error)throw new Error(r.error.message);
  };
  // Shows a searchable client list. opts: {title, onlyIds:Set, hint:string(prefill search), extra:{label,fn}}
  T.pickClient=async function(opts){
    opts=opts||{};
    const all=await T.clients();
    const list=opts.onlyIds?all.filter(c=>opts.onlyIds.has(c.id)):all;
    return new Promise(resolve=>{
      const o=overlay('<div style="width:420px;max-width:90vw"><h2 style="margin:0 0 12px;font-size:18px">'+esc(opts.title||'Choose a client')+'</h2><input id="pc-s" placeholder="Search clients" style="'+inp+'"><div id="pc-l" style="max-height:340px;overflow:auto;border:1px solid #e3e6ec;border-radius:6px"></div><div style="display:flex;gap:8px;justify-content:space-between;margin-top:12px"><button id="pc-x" style="'+btn+'background:#e5e7eb;color:#1d2433">Cancel</button>'+(opts.extra?'<button id="pc-ex" style="'+btn+'background:#e5e7eb;color:#1d2433">'+esc(opts.extra.label)+'</button>':'')+'</div></div>');
      const s=o.querySelector('#pc-s'),l=o.querySelector('#pc-l');
      const draw=()=>{
        const q=s.value.trim().toLowerCase();
        const rows=list.filter(c=>!q||(c.name||'').toLowerCase().includes(q)||(c.client_key||'').toLowerCase().includes(q)).slice(0,200);
        l.innerHTML=rows.length?rows.map(c=>'<div data-id="'+c.id+'" style="padding:10px 12px;border-bottom:1px solid #eef0f4;cursor:pointer;font-size:14px">'+esc(c.name)+'</div>').join(''):'<div style="padding:12px;color:#6b7280;font-size:14px">No clients found</div>';
      };
      s.value=opts.hint||'';draw();s.addEventListener('input',draw);
      l.addEventListener('click',e=>{const d=e.target.closest('[data-id]');if(!d)return;o.remove();resolve(list.find(c=>c.id===d.dataset.id));});
      o.querySelector('#pc-x').onclick=()=>{o.remove();resolve(null);};
      if(opts.extra)o.querySelector('#pc-ex').onclick=()=>{o.remove();resolve(null);opts.extra.fn();};
      s.focus();
    });
  };
  // Current client, shared by every app and the hub (same browser, same site)
  T.currentClientId=()=>{try{return localStorage.getItem('tutin-client')||null}catch(e){return null}};
  T.setCurrentClient=id=>{try{if(id)localStorage.setItem('tutin-client',id);else localStorage.removeItem('tutin-client')}catch(e){}};
  T.onClientChange=fn=>window.addEventListener('storage',e=>{if(e.key==='tutin-client')fn(e.newValue)});
  window.Tutin=T;
})();
