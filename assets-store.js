/* Asset Register storage: the register lives in proper tables; the app still works on one in-memory `db` object.
   toRows(db) flattens it, fromRows(rows) rebuilds it, save() writes only what changed. */
(function(){
  const T=['asset_settings','asset_groups','assets','asset_ledger','asset_month_status','asset_closed_years','asset_overrides','asset_tax_accum','asset_history','asset_leases','asset_cost_lines'];
  const KEY={
    asset_settings:r=>'s',
    asset_groups:r=>r.id,
    assets:r=>r.id,
    asset_ledger:r=>r.asset_id+'|'+r.fy,
    asset_month_status:r=>r.fy+'|'+r.month,
    asset_closed_years:r=>String(r.fy),
    asset_overrides:r=>r.asset_id+'|'+r.fy+'|'+r.month,
    asset_tax_accum:r=>r.asset_id+'|'+r.fy,
    asset_history:r=>r.asset_id+'|'+r.fy,
    asset_leases:r=>r.id,
    asset_cost_lines:r=>r.id
  };
  const CONFLICT={asset_settings:'client_id',asset_groups:'client_id,id',assets:'client_id,id',asset_ledger:'client_id,asset_id,fy',asset_month_status:'client_id,fy,month',asset_closed_years:'client_id,fy',asset_overrides:'client_id,asset_id,fy,month',asset_tax_accum:'client_id,asset_id,fy',asset_history:'client_id,asset_id,fy',asset_leases:'client_id,id',asset_cost_lines:'client_id,id'};
  const nz=v=>v===''||v===undefined?null:v;
  const num=v=>{if(v===''||v==null)return null;const n=Number(v);return isFinite(n)?n:null};
  const ASSET_KNOWN=['id','description','serialNo','groupId','acquisitionDate','cost','accRate','residual','taxMethod','s11ePeriod','customPeriod','disposed','disposalDate','disposalProceeds','disposalReason','notes'];
  const GROUP_KNOWN=['id','name','rate','s11ePeriod','taxMethod','residual'];
  const CLIENT_KNOWN=['name','taxRef','vatNo','fyEnd','currentYear','taxRate','capitalThreshold','preparedBy','reviewer','notes'];
  const META_KNOWN=['accumDeprSemantic','firstLedgerFY','created'];
  const TOP_KNOWN=['client','groups','assets','leases','costLines','monthlyConfirmations','closedYears','yearlyHistory','overrides','ledger','meta','openings','taxSummary'];
  const rest=(o,known)=>{const x={};Object.keys(o||{}).forEach(k=>{if(!known.includes(k))x[k]=o[k]});return x};

  function toRows(cid,db){
    const R={};T.forEach(t=>R[t]=[]);
    const c=db.client||{},m=db.meta||{};
    const topExtra=rest(db,TOP_KNOWN);
    R.asset_settings.push({client_id:cid,tax_rate:num(c.taxRate),capital_threshold:num(c.capitalThreshold),fy_end:nz(c.fyEnd),current_year:num(c.currentYear),
      prepared_by:nz(c.preparedBy),reviewer:nz(c.reviewer),notes:nz(c.notes),vat_no:nz(c.vatNo),tax_ref:nz(c.taxRef),
      first_ledger_fy:num(m.firstLedgerFY),accum_depr_semantic:nz(m.accumDeprSemantic),created_at_src:nz(m.created),
      extra:{client:rest(c,CLIENT_KNOWN),meta:rest(m,META_KNOWN),top:topExtra}});
    (db.groups||[]).forEach(g=>R.asset_groups.push({client_id:cid,id:String(g.id),name:g.name||'',rate:num(g.rate),s11e_period:num(g.s11ePeriod),tax_method:nz(g.taxMethod),residual:num(g.residual),extra:rest(g,GROUP_KNOWN)}));
    const open=db.openings||{};
    (db.assets||[]).forEach(a=>R.assets.push({client_id:cid,id:String(a.id),group_id:a.groupId==null||a.groupId===''?null:String(a.groupId),description:nz(a.description),serial_no:nz(a.serialNo),
      acquisition_date:nz(a.acquisitionDate),cost:num(a.cost),acc_rate:num(a.accRate),residual:num(a.residual),tax_method:nz(a.taxMethod),s11e_period:num(a.s11ePeriod),custom_period:num(a.customPeriod),
      disposed:!!a.disposed,disposal_date:nz(a.disposalDate),disposal_proceeds:num(a.disposalProceeds),disposal_reason:nz(a.disposalReason),notes:nz(a.notes),
      opening_accum_depr:num(open[a.id]),extra:rest(a,ASSET_KNOWN)}));
    // openings for ids that are not (or no longer) assets are kept in settings.extra so nothing is lost
    const ids=new Set((db.assets||[]).map(a=>String(a.id)));
    const orphanOpen={};Object.keys(open).forEach(k=>{if(!ids.has(k))orphanOpen[k]=open[k]});
    if(Object.keys(orphanOpen).length)R.asset_settings[0].extra.orphanOpenings=orphanOpen;
    Object.keys(db.ledger||{}).forEach(aid=>Object.keys(db.ledger[aid]||{}).forEach(fy=>{const arr=db.ledger[aid][fy];if(Array.isArray(arr))R.asset_ledger.push({client_id:cid,asset_id:aid,fy:+fy,amounts:arr.map(v=>Number(v)||0)})}));
    Object.keys(db.monthlyConfirmations||{}).forEach(fy=>Object.keys(db.monthlyConfirmations[fy]||{}).forEach(mo=>{const v=db.monthlyConfirmations[fy][mo]||{};
      R.asset_month_status.push({client_id:cid,fy:+fy,month:mo,locked:!!v.locked,posted_by:nz(v.by),journal_ref:nz(v.journalRef),posted_at:nz(v.date)})}));
    (db.closedYears||[]).forEach(fy=>R.asset_closed_years.push({client_id:cid,fy:+fy}));
    Object.keys(db.overrides||{}).forEach(k=>{const p=k.split('|'),mo=p.pop(),fy=p.pop(),aid=p.join('|'),v=db.overrides[k]||{};
      R.asset_overrides.push({client_id:cid,asset_id:aid,fy:+fy,month:mo,amount:Number(v.amount)||0,note:nz(v.note)})});
    Object.keys(db.taxSummary||{}).forEach(aid=>Object.keys(db.taxSummary[aid]||{}).forEach(fy=>R.asset_tax_accum.push({client_id:cid,asset_id:aid,fy:+fy,accum:Number(db.taxSummary[aid][fy])||0})));
    Object.keys(db.yearlyHistory||{}).forEach(fy=>Object.keys(db.yearlyHistory[fy]||{}).forEach(aid=>R.asset_history.push({client_id:cid,asset_id:aid,fy:+fy,data:db.yearlyHistory[fy][aid]})));
    (db.leases||[]).forEach(l=>R.asset_leases.push({client_id:cid,id:String(l.id),address:nz(l.address),lessor:nz(l.lessor),lease_start:nz(l.start),lease_end:nz(l.end),opening_date:nz(l.opening),extension:nz(l.extension),cap:num(l.cap),notes:nz(l.notes),extra:{}}));
    (db.costLines||[]).forEach(c=>R.asset_cost_lines.push({client_id:cid,id:String(c.id),asset_id:c.assetId==null||c.assetId===''?null:String(c.assetId),line_date:nz(c.date),supplier:nz(c.supplier),description:nz(c.desc),amount:Number(c.amount)||0,extra:{}}));
    return R;
  }
  const drop=(o)=>{Object.keys(o).forEach(k=>{if(o[k]===null||o[k]===undefined)delete o[k]});return o};
  function fromRows(R){
    const s=(R.asset_settings||[])[0]||{},ex=s.extra||{};
    const db=Object.assign({},ex.top||{});
    db.client=Object.assign({},ex.client||{},{name:s.name||'',taxRef:s.tax_ref||'',vatNo:s.vat_no||'',fyEnd:s.fy_end||'02-28',currentYear:s.current_year==null?new Date().getFullYear():s.current_year,
      taxRate:s.tax_rate==null?27:s.tax_rate,capitalThreshold:s.capital_threshold==null?5000:s.capital_threshold,preparedBy:s.prepared_by||'',reviewer:s.reviewer||'',notes:s.notes||''});
    db.meta=Object.assign({},ex.meta||{});
    if(s.accum_depr_semantic)db.meta.accumDeprSemantic=s.accum_depr_semantic;
    if(s.first_ledger_fy!=null)db.meta.firstLedgerFY=s.first_ledger_fy;
    if(s.created_at_src)db.meta.created=s.created_at_src;
    db.groups=(R.asset_groups||[]).map(g=>Object.assign({},g.extra||{},{id:g.id,name:g.name,rate:g.rate??0,s11ePeriod:g.s11e_period??0,taxMethod:g.tax_method||'',residual:g.residual??0}));
    db.openings=Object.assign({},ex.orphanOpenings||{});
    db.assets=(R.assets||[]).map(a=>{
      if(a.opening_accum_depr!=null)db.openings[a.id]=a.opening_accum_depr;
      return Object.assign({},a.extra||{},{id:a.id,description:a.description||'',serialNo:a.serial_no||'',groupId:a.group_id||'',acquisitionDate:a.acquisition_date||'',cost:a.cost??0,accRate:a.acc_rate??0,residual:a.residual??0,
        taxMethod:a.tax_method||'',s11ePeriod:a.s11e_period??0,customPeriod:a.custom_period??0,disposed:!!a.disposed,disposalDate:a.disposal_date||'',disposalProceeds:a.disposal_proceeds??0,disposalReason:a.disposal_reason||'',notes:a.notes||''})});
    if(!Object.keys(db.openings).length)delete db.openings;
    if((R.asset_ledger||[]).length){db.ledger={};R.asset_ledger.forEach(l=>{(db.ledger[l.asset_id]=db.ledger[l.asset_id]||{})[String(l.fy)]=l.amounts.map(Number)})}
    db.monthlyConfirmations={};(R.asset_month_status||[]).forEach(m=>{(db.monthlyConfirmations[String(m.fy)]=db.monthlyConfirmations[String(m.fy)]||{})[m.month]=m.locked?drop({locked:true,by:m.posted_by,journalRef:m.journal_ref,date:m.posted_at}):{locked:false}});
    db.closedYears=(R.asset_closed_years||[]).map(r=>r.fy).sort((a,b)=>a-b);
    db.overrides={};(R.asset_overrides||[]).forEach(o=>{db.overrides[o.asset_id+'|'+o.fy+'|'+o.month]={amount:o.amount,note:o.note||''}});
    if((R.asset_tax_accum||[]).length){db.taxSummary={};R.asset_tax_accum.forEach(t=>{(db.taxSummary[t.asset_id]=db.taxSummary[t.asset_id]||{})[String(t.fy)]=t.accum})}
    db.yearlyHistory={};(R.asset_history||[]).forEach(h=>{(db.yearlyHistory[String(h.fy)]=db.yearlyHistory[String(h.fy)]||{})[h.asset_id]=h.data});
    db.leases=(R.asset_leases||[]).map(l=>({id:l.id,address:l.address||'',lessor:l.lessor||'',start:l.lease_start||'',end:l.lease_end||'',opening:l.opening_date||'',extension:l.extension||'',cap:l.cap==null?'':l.cap,notes:l.notes||''}));
    db.costLines=(R.asset_cost_lines||[]).map(c=>({id:c.id,assetId:c.asset_id||'',date:c.line_date||'',supplier:c.supplier||'',desc:c.description||'',amount:Number(c.amount)||0}));
    return db;
  }
  async function fetchAll(sb,t,cid){
    const out=[];for(let from=0;;from+=1000){
      const r=await sb.from(t).select('*').eq('client_id',cid).range(from,from+999);
      if(r.error)throw new Error(t+': '+r.error.message);
      out.push(...r.data);if(r.data.length<1000)break}
    return out;
  }
  const norm=r=>{const o={};Object.keys(r).sort().forEach(k=>o[k]=r[k]);return JSON.stringify(o)};
  const index=(t,rows)=>{const m=new Map();rows.forEach(r=>m.set(KEY[t](r),norm(r)));return m};
  async function load(sb,cid){
    const R={};await Promise.all(T.map(async t=>R[t]=await fetchAll(sb,t,cid)));
    return R;
  }
  const chunks=(a,n)=>{const o=[];for(let i=0;i<a.length;i+=n)o.push(a.slice(i,i+n));return o};
  /* write only the rows that differ from `prev` (the rows as last loaded/saved). Returns the new rows. */
  async function save(sb,cid,db,prev){
    const next=toRows(cid,db);
    // settings first so a brand-new client has its settings row before the rest
    for(const t of T){
      const pi=index(t,(prev&&prev[t])||[]),ni=index(t,next[t]);
      const up=next[t].filter(r=>pi.get(KEY[t](r))!==ni.get(KEY[t](r)));
      for(const c of chunks(up,500)){const r=await sb.from(t).upsert(c,{onConflict:CONFLICT[t]});if(r.error)throw new Error(t+': '+r.error.message)}
      const gone=((prev&&prev[t])||[]).filter(r=>!ni.has(KEY[t](r)));
      for(const g of gone){
        let q=sb.from(t).delete().eq('client_id',cid);
        if(t==='asset_groups'||t==='assets'||t==='asset_leases'||t==='asset_cost_lines')q=q.eq('id',g.id);
        else if(t==='asset_ledger'||t==='asset_tax_accum'||t==='asset_history')q=q.eq('asset_id',g.asset_id).eq('fy',g.fy);
        else if(t==='asset_month_status')q=q.eq('fy',g.fy).eq('month',g.month);
        else if(t==='asset_closed_years')q=q.eq('fy',g.fy);
        else if(t==='asset_overrides')q=q.eq('asset_id',g.asset_id).eq('fy',g.fy).eq('month',g.month);
        const r=await q;if(r.error)throw new Error(t+': '+r.error.message)}
    }
    return next;
  }
  window.AssetStore={toRows,fromRows,load,save,tables:T};
})();
