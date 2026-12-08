/* books-db.js — TutinBooks storage in Supabase tables (bk_*).
   Turns the app's in-memory `state` object into rows and back, and saves only what changed.
   Needs the global Supabase client `sb` (from tutin-data.js). */
const BooksDB=(function(){
const LIST_KEYS=['contacts','accounts','transactions','notes','cashbooks','qboRowsCY','qboRowsPY','qboMappingCY','qboMappingPY','tbImports'];
const TXN_KNOWN=['id','date','desc','ref','source','fy','payee','lines'];
const LINE_KNOWN=['account','debit','credit','classId','payee'];
const ACC_KNOWN=['name','cat','cfTag','_id'];
const isDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
const J=o=>JSON.stringify(o);
const clone=o=>JSON.parse(JSON.stringify(o));
function omit(o,keys){const r={};for(const k in o)if(!keys.includes(k))r[k]=o[k];return r}
const num=x=>{const n=Number(x);return isFinite(n)?n:0};
const nn=v=>v===undefined?null:v;
const chunk=(a,n)=>{const r=[];for(let i=0;i<a.length;i+=n)r.push(a.slice(i,i+n));return r};
const must=r=>{if(r&&r.error)throw new Error(r.error.message);return r};

/* ---------- state -> rows ---------- */
function txnRow(t){
  const x=omit(t,TXN_KNOWN);let d=t.date;
  if(d!=null&&!isDate(d)){x._date=d;d=null}
  return{legacy_id:String(t.id),txn_date:d||null,description:nn(t.desc)==null?null:String(t.desc),ref:nn(t.ref)==null?null:String(t.ref),
    source:nn(t.source),fy:(t.fy==null||t.fy==='')?null:(parseInt(t.fy,10)||null),payee:nn(t.payee),extra:x};
}
function lineRow(l,i,accId){
  return{account_id:accId,debit:num(l.debit!==undefined?l.debit:l.dr),credit:num(l.credit!==undefined?l.credit:l.cr),
    class_id:nn(l.classId),payee:nn(l.payee),sort:i,extra:omit(l,LINE_KNOWN)};
}
function accRow(a,i){return{name:a.name,cat:nn(a.cat),cf_tag:nn(a.cfTag),sort:i,extra:omit(a,ACC_KNOWN)}}
function tbPieces(s){return{rows_cy:s.qboRowsCY||[],rows_py:s.qboRowsPY||[],map_cy:s.qboMappingCY||{},map_py:s.qboMappingPY||{},imports:s.tbImports||{}}}
function settingsOf(s){return omit(s,LIST_KEYS)}

/* ---------- rows -> state ---------- */
function joinState(book,accs,txns,lines,cons,notes,cbs,tbs){
  const accName={};
  const accounts=accs.slice().sort((a,b)=>a.sort-b.sort).map(r=>{
    accName[r.id]=r.name;
    const a=Object.assign({name:r.name},r.cat!=null?{cat:r.cat}:{},r.cf_tag!=null?{cfTag:r.cf_tag}:{},r.extra||{});
    a._id=r.id;return a;
  });
  const byTxn={};
  lines.forEach(r=>{(byTxn[r.txn_id]||(byTxn[r.txn_id]=[])).push(r)});
  const transactions=txns.map(r=>{
    const x=Object.assign({},r.extra||{});
    const t={id:r.legacy_id||r.id};
    const date=x._date!==undefined?x._date:r.txn_date;delete x._date;
    if(date!=null)t.date=date;
    if(r.description!=null)t.desc=r.description;
    if(r.ref!=null)t.ref=r.ref;
    if(r.source!=null)t.source=r.source;
    if(r.fy!=null)t.fy=r.fy;
    if(r.payee!=null)t.payee=r.payee;
    Object.assign(t,x);
    t.lines=(byTxn[r.id]||[]).sort((a,b)=>a.sort-b.sort).map(l=>{
      const o={account:accName[l.account_id],debit:num(l.debit),credit:num(l.credit)};
      if(l.class_id!=null)o.classId=l.class_id;
      if(l.payee!=null)o.payee=l.payee;
      return Object.assign(o,l.extra||{});
    });
    return t;
  });
  const tb={};tbs.forEach(r=>{tb[r.kind]=r.data});
  const state=Object.assign({},clone(book.settings||{}),{
    accounts,transactions,
    contacts:cons.map(r=>r.data),
    notes:notes.slice().sort((a,b)=>a.sort-b.sort).map(r=>r.data),
    cashbooks:cbs.map(r=>r.data),
    qboRowsCY:tb.rows_cy||[],qboRowsPY:tb.rows_py||[],qboMappingCY:tb.map_cy||{},qboMappingPY:tb.map_py||{},tbImports:tb.imports||{}});
  return state;
}

/* ---------- snapshot of what is in the database ---------- */
function snapshot(state,ids){
  const s={acc:new Map(),tx:new Map(),con:new Map(),notes:new Map(),cb:new Map(),settings:J(settingsOf(state)),tb:{}};
  (state.accounts||[]).forEach((a,i)=>{if(a._id)s.acc.set(a._id,J(omit(a,['_id']))+'|'+i)});
  (state.transactions||[]).forEach(t=>s.tx.set(String(t.id),J(t)));
  (state.contacts||[]).forEach(c=>s.con.set(String(c.id),J(c)));
  (state.notes||[]).forEach((n,i)=>s.notes.set(String(n.id),J(n)+'|'+i));
  (state.cashbooks||[]).forEach(c=>s.cb.set(String(c.id),J(c)));
  const tb=tbPieces(state);for(const k in tb)s.tb[k]=J(tb[k]);
  s.uuid={tx:ids.tx,};
  return s;
}

/* ---------- reading ---------- */
async function pageAll(make){
  const PAGE=1000;
  const head=must(await make().select('*',{count:'exact',head:true}));
  const total=head.count||0;if(!total)return[];
  const pages=Math.ceil(total/PAGE),out=new Array(pages);let next=0;
  async function worker(){
    while(next<pages){
      const p=next++;
      const r=must(await make().select('*').range(p*PAGE,p*PAGE+PAGE-1));
      out[p]=r.data;
    }
  }
  await Promise.all([worker(),worker(),worker(),worker()]);
  return[].concat(...out);
}

async function listBooks(clientId){
  const r=must(await sb.from('bk_books').select('id,client_id,name,copied_from,fy_end_month,locked_through_fy,created_by,created_at,updated_at,settings').eq('client_id',clientId).order('created_at'));
  return r.data;
}

/* one request: the database returns the whole book in one go (function bk_load_book); falls back to paging if it is not there */
async function loadFast(bookId){
  const r=await sb.rpc('bk_load_book',{p_book:bookId});
  if(r.error)return undefined;            // function missing or failed: use the paged route
  const d=r.data;
  if(!d||!d.book)return null;             // no such book or no access
  const state=joinState(d.book,d.accounts||[],d.txns||[],d.lines||[],d.contacts||[],d.notes||[],d.cashbooks||[],d.tbs||[]);
  const txUuid={};(d.txns||[]).forEach(t=>{txUuid[t.legacy_id||t.id]=t.id});
  return{book:d.book,state,snap:snapshot(state,{tx:txUuid})};
}

async function load(bookId){
  const fast=await loadFast(bookId);
  if(fast)return fast;
  if(fast===null)throw new Error('Book not found or no access');
  const book=must(await sb.from('bk_books').select('*').eq('id',bookId).maybeSingle()).data;
  if(!book)throw new Error('Book not found or no access');
  async function all(table,order){
    return pageAll(()=>({select:(c,o)=>{let x=sb.from(table).select(c,o).eq('book_id',bookId);return(o&&o.head)?x:x.order(order)}}));
  }
  const [accs,txns,lines,cons,notes,cbs,tbs]=await Promise.all([
    all('bk_accounts','sort'),all('bk_transactions','seq'),all('bk_lines','id'),
    all('bk_contacts','seq'),all('bk_notes','sort'),all('bk_cashbooks','seq'),
    must(await sb.from('bk_tb_data').select('*').eq('book_id',bookId)).data]);
  const state=joinState(book,accs,txns,lines,cons,notes,cbs,tbs);
  const txUuid={};txns.forEach(r=>{txUuid[r.legacy_id||r.id]=r.id});
  return{book,state,snap:snapshot(state,{tx:txUuid})};
}

/* ---------- writing: only what changed ---------- */
async function save(ctx,state,who){
  const B=ctx.book.id,snap=ctx.snap,stats={tx:0,txDel:0,acc:0,other:0};
  // 1. accounts (names used by journal lines that are not in the chart get added)
  const accounts=state.accounts||[];
  const names=new Set(accounts.map(a=>a.name));
  const extraNames=new Set();
  (state.transactions||[]).forEach(t=>(t.lines||[]).forEach(l=>{if(l.account&&!names.has(l.account))extraNames.add(l.account)}));
  const accIns=[],accUpd=[];
  accounts.forEach((a,i)=>{
    const sig=J(omit(a,['_id']))+'|'+i;
    if(!a._id)accIns.push({a,row:Object.assign({book_id:B},accRow(a,i))});
    else if(snap.acc.get(a._id)!==sig)accUpd.push({a,i});
  });
  let sortMax=accounts.length;
  extraNames.forEach(n=>accIns.push({a:null,row:{book_id:B,name:n,cat:null,cf_tag:null,sort:sortMax++,extra:{}}}));
  for(const part of chunk(accIns,200)){
    const r=must(await sb.from('bk_accounts').upsert(part.map(p=>p.row),{onConflict:'book_id,name'}).select('id,name'));
    const m={};r.data.forEach(x=>m[x.name]=x.id);
    part.forEach(p=>{if(p.a)p.a._id=m[p.a.name]});
    stats.acc+=part.length;
  }
  for(const u of accUpd){must(await sb.from('bk_accounts').update(accRow(u.a,u.i)).eq('id',u.a._id));stats.acc++}
  const accId={};
  {
    const r=must(await sb.from('bk_accounts').select('id,name').eq('book_id',B));
    r.data.forEach(x=>accId[x.name]=x.id);
  }
  // 2. transactions
  const cur=new Map();(state.transactions||[]).forEach(t=>cur.set(String(t.id),t));
  const changed=[];
  cur.forEach((t,id)=>{if(snap.tx.get(id)!==J(t))changed.push(t)});
  const gone=[...snap.tx.keys()].filter(id=>!cur.has(id));
  for(const part of chunk(changed,200)){
    const rows=part.map(t=>Object.assign({book_id:B},txnRow(t),snap.tx.has(String(t.id))?{}:{created_by:who||null}));
    // new and existing rows are written separately so created_by is not overwritten
    const isNew=r=>!snap.tx.has(r.legacy_id);
    const groups=[rows.filter(isNew),rows.filter(r=>!isNew(r))];
    const uuids={};
    for(const g of groups){
      if(!g.length)continue;
      const r=must(await sb.from('bk_transactions').upsert(g,{onConflict:'book_id,legacy_id'}).select('id,legacy_id'));
      r.data.forEach(x=>uuids[x.legacy_id]=x.id);
    }
    const ids=Object.values(uuids);
    for(const idp of chunk(ids,100))must(await sb.from('bk_lines').delete().in('txn_id',idp));
    const lrows=[];
    part.forEach(t=>(t.lines||[]).forEach((l,i)=>{
      const aid=accId[l.account];
      if(!aid)throw new Error('Account missing for line: '+l.account);
      lrows.push(Object.assign({txn_id:uuids[String(t.id)],book_id:B},lineRow(l,i,aid)));
    }));
    for(const lp of chunk(lrows,500))must(await sb.from('bk_lines').insert(lp));
    part.forEach(t=>{snap.tx.set(String(t.id),J(t));snap.uuid.tx[String(t.id)]=uuids[String(t.id)]});
    stats.tx+=part.length;
  }
  for(const gp of chunk(gone,100)){
    must(await sb.from('bk_transactions').delete().eq('book_id',B).in('legacy_id',gp));
    gp.forEach(id=>{snap.tx.delete(id)});stats.txDel+=gp.length;
  }
  // 3. accounts removed in the app
  const keep=new Set(accounts.map(a=>a._id).filter(Boolean));
  const dead=[...snap.acc.keys()].filter(id=>!keep.has(id));
  for(const dp of chunk(dead,100)){must(await sb.from('bk_accounts').delete().in('id',dp));stats.acc+=dp.length}
  accounts.forEach((a,i)=>snap.acc.set(a._id,J(omit(a,['_id']))+'|'+i));
  dead.forEach(id=>snap.acc.delete(id));
  // 4. contacts, notes, cashbooks
  async function docs(table,list,map,mk){
    const curM=new Map();list.forEach((o,i)=>{if(o.id==null)o.id=Date.now().toString(36)+Math.random().toString(36).slice(2,6);curM.set(String(o.id),{o,i})});
    const ch=[];curM.forEach(({o,i},id)=>{const sig=mk.sig(o,i);if(map.get(id)!==sig)ch.push({id,o,i,sig})});
    const del=[...map.keys()].filter(id=>!curM.has(id));
    for(const part of chunk(ch,200)){
      must(await sb.from(table).upsert(part.map(p=>Object.assign({book_id:B,legacy_id:p.id},mk.row(p.o,p.i))),{onConflict:'book_id,legacy_id'}));
      part.forEach(p=>map.set(p.id,p.sig));stats.other+=part.length;
    }
    for(const dp of chunk(del,100)){must(await sb.from(table).delete().eq('book_id',B).in('legacy_id',dp));dp.forEach(id=>map.delete(id));stats.other+=dp.length}
  }
  await docs('bk_contacts',state.contacts||[],snap.con,{sig:o=>J(o),row:o=>({data:o})});
  await docs('bk_notes',state.notes||[],snap.notes,{sig:(o,i)=>J(o)+'|'+i,row:(o,i)=>({data:o,fy:o.fy==null?null:(parseInt(o.fy,10)||null),type:nn(o.type),sort:i})});
  await docs('bk_cashbooks',state.cashbooks||[],snap.cb,{sig:o=>J(o),row:o=>({data:o})});
  // 5. trial balance imports and the book's own settings
  const tb=tbPieces(state);
  for(const k in tb){
    const sig=J(tb[k]);
    if(snap.tb[k]!==sig){must(await sb.from('bk_tb_data').upsert({book_id:B,kind:k,data:tb[k]},{onConflict:'book_id,kind'}));snap.tb[k]=sig;stats.other++}
  }
  const ssig=J(settingsOf(state));
  if(snap.settings!==ssig){must(await sb.from('bk_books').update({settings:settingsOf(state)}).eq('id',B));snap.settings=ssig;stats.other++}
  return stats;
}

/* ---------- import a whole JSON state as a new book ---------- */
function normalise(state,fyEndMonth){
  // same forward-migration the app does when it opens an old file
  state.client=state.client||{};
  ['notes','cashbooks','contacts','accounts','transactions','qboRowsCY','qboRowsPY'].forEach(k=>{if(!Array.isArray(state[k]))state[k]=[]});
  ['qboMappingCY','qboMappingPY','tbImports'].forEach(k=>{if(!state[k]||typeof state[k]!=='object')state[k]={}});
  const fy=(d)=>{if(!d||!fyEndMonth)return null;const[y,m]=d.split('-').map(Number);return m>fyEndMonth?y+1:y};
  if(!state.client.selectedCY&&state.client.reportDate)state.client.selectedCY=fy(state.client.reportDate)||null;
  if(!state.client.selectedPY&&state.client.priorYearDate)state.client.selectedPY=fy(state.client.priorYearDate)||null;
  state.transactions.forEach(t=>{
    if(t.fy)return;const s=t.source||'';
    if(s==='qbo_import_cy'||s==='sage_import_cy')t.fy=state.client.selectedCY||null;
    else if(s==='qbo_import_py'||s==='sage_import_py')t.fy=state.client.selectedPY||null;
    else t.fy=fy(t.date)||null;
  });
  state.notes.forEach(n=>{if(!n.fy)n.fy=state.client.selectedCY||null});
  state.transactions.forEach(t=>{ // old doc_ journals used dr/cr
    if((t.source||'').startsWith('doc_'))(t.lines||[]).forEach(l=>{
      if(l.dr!==undefined){l.debit=l.dr;delete l.dr}if(l.cr!==undefined){l.credit=l.cr;delete l.cr}});
  });
  // unique ids
  [['transactions'],['contacts'],['notes'],['cashbooks']].forEach(([k])=>{
    const seen=new Set();let dup=0;
    state[k].forEach(o=>{
      if(o.id==null)o.id=Date.now().toString(36)+Math.random().toString(36).slice(2,8);
      let id=String(o.id);if(seen.has(id)){let n=2;while(seen.has(id+'~'+n))n++;id=id+'~'+n;o.id=id;dup++}
      seen.add(id);
    });
  });
  return state;
}

function totals(state){
  let lines=0,dr=0,cr=0;const per={};
  (state.transactions||[]).forEach(t=>(t.lines||[]).forEach(l=>{
    lines++;const d=num(l.debit!==undefined?l.debit:l.dr),c=num(l.credit!==undefined?l.credit:l.cr);
    dr+=d;cr+=c;const p=per[l.account]||(per[l.account]={d:0,c:0});p.d+=d;p.c+=c;
  }));
  return{txns:(state.transactions||[]).length,lines,dr:Math.round(dr*100)/100,cr:Math.round(cr*100)/100,accounts:(state.accounts||[]).length,
    notes:(state.notes||[]).length,contacts:(state.contacts||[]).length,cashbooks:(state.cashbooks||[]).length,per};
}

async function importState(clientId,name,state,fyEndMonth,who,onProgress){
  const say=m=>{if(onProgress)onProgress(m)};
  normalise(state,fyEndMonth);
  const book=must(await sb.from('bk_books').insert({client_id:clientId,name,fy_end_month:fyEndMonth||2,settings:settingsOf(state),created_by:who||null}).select('id').single()).data;
  const B=book.id;
  try{
    // accounts: chart plus any account name that only appears in journals
    const accs=state.accounts.map(accRow);const have=new Set(accs.map(a=>a.name));const added=[];
    state.transactions.forEach(t=>(t.lines||[]).forEach(l=>{if(l.account&&!have.has(l.account)){have.add(l.account);added.push(l.account);accs.push({name:l.account,cat:null,cf_tag:null,sort:accs.length,extra:{}})}}));
    // duplicate account names cannot be stored twice
    const seenN=new Set();const dupAcc=[];
    const accRows=accs.filter(a=>{if(seenN.has(a.name)){dupAcc.push(a.name);return false}seenN.add(a.name);return true}).map(a=>Object.assign({book_id:B},a));
    say('Accounts…');
    const accId={};
    for(const part of chunk(accRows,200)){must(await sb.from('bk_accounts').insert(part).select('id,name')).data.forEach(x=>accId[x.name]=x.id)}
    say('Journals 0 / '+state.transactions.length);
    let done=0;
    for(const part of chunk(state.transactions,250)){
      const rows=part.map(t=>Object.assign({book_id:B,created_by:who||null},txnRow(t)));
      const ids={};must(await sb.from('bk_transactions').insert(rows).select('id,legacy_id')).data.forEach(x=>ids[x.legacy_id]=x.id);
      const lrows=[];part.forEach(t=>(t.lines||[]).forEach((l,i)=>lrows.push(Object.assign({txn_id:ids[String(t.id)],book_id:B},lineRow(l,i,accId[l.account])))));
      for(const lp of chunk(lrows,500))must(await sb.from('bk_lines').insert(lp));
      done+=part.length;say('Journals '+done+' / '+state.transactions.length);
    }
    say('Contacts, notes, cashbooks…');
    for(const part of chunk(state.contacts,200))must(await sb.from('bk_contacts').insert(part.map(o=>({book_id:B,legacy_id:String(o.id),data:o}))));
    for(const part of chunk(state.notes.map((o,i)=>({o,i})),100))must(await sb.from('bk_notes').insert(part.map(({o,i})=>({book_id:B,legacy_id:String(o.id),data:o,fy:o.fy==null?null:(parseInt(o.fy,10)||null),type:nn(o.type),sort:i}))));
    for(const part of chunk(state.cashbooks,100))must(await sb.from('bk_cashbooks').insert(part.map(o=>({book_id:B,legacy_id:String(o.id),data:o}))));
    const tb=tbPieces(state);
    must(await sb.from('bk_tb_data').insert(Object.keys(tb).map(k=>({book_id:B,kind:k,data:tb[k]}))));
    return{bookId:B,addedAccounts:added,dupAccounts:dupAcc};
  }catch(e){
    await sb.from('bk_books').delete().eq('id',B); // do not leave a half-imported book behind
    throw e;
  }
}

/* ---------- book actions ---------- */
async function copyBook(id,name){return must(await sb.rpc('bk_copy_book',{p_book:id,p_name:name})).data}
async function setLock(id,fy){must(await sb.from('bk_books').update({locked_through_fy:fy}).eq('id',id))}
async function renameBook(id,name){must(await sb.from('bk_books').update({name}).eq('id',id))}
async function setFyEndMonth(id,m){must(await sb.from('bk_books').update({fy_end_month:m}).eq('id',id))}
async function deleteBook(id){must(await sb.from('bk_books').delete().eq('id',id))}

return{listBooks,load,save,importState,normalise,totals,copyBook,setLock,renameBook,setFyEndMonth,deleteBook,_split:{txnRow,lineRow,accRow,joinState,snapshot}};
})();
