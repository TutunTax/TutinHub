/* Finance deals — test version. Rebuilds a lender's amortisation from statements + the prime history and compares it with what TutinBooks holds. Nothing here writes to TutinBooks. */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => { n = Number(n) || 0; const s = Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); return (n < 0 && Math.abs(n) >= 0.005 ? '-' : '') + s; };
const fdate = s => { if (!s) return ''; const [y, m, d] = String(s).split('-'); return `${d}/${m}/${y}`; };
const sb = window.Tutin.sb;
const ok = async q => { const { data, error } = await q; if (error) throw new Error(error.message || String(error)); return data; };
const api = {
  deals: id => ok(sb.from('fd_deals').select('*').eq('client_id', id).order('created_at')),
  anchors: id => ok(sb.from('fd_anchors').select('*').eq('deal_id', id).order('stmt_date')),
  prime: () => ok(sb.from('dl_prime').select('effective_from,rate').order('effective_from')),
  posted: id => ok(sb.rpc('fd_posted', { p_deal: id })),
  saveDeal: (id, p) => ok(sb.from('fd_deals').update(p).eq('id', id)),
  addAnchor: row => ok(sb.from('fd_anchors').insert(row)),
  delAnchor: id => ok(sb.from('fd_anchors').delete().eq('id', id)),
  tbAccounts: id => ok(sb.rpc('fd_tb_accounts', { p_deal: id })),
  setAccounts: (id, i, f, v) => ok(sb.rpc('fd_set_accounts', { p_deal: id, p_interest: i || null, p_fee: f || null, p_vat: v || null })),
  post: (id, date, rows) => ok(sb.rpc('fd_post', { p_deal: id, p_date: date, p_rows: rows }))
};
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
let clients = [], client = null, deals = [], deal = null, anchors = [], prime = [], posted = [], model = null, cl = [];
let tab = 'deal', asAt = '', busy = '', notes = [], tbAccts = [], posting = false;

const fyeMonth = c => { const i = MON.indexOf(String((c && c.fy_end) || '').trim().slice(0, 3).toLowerCase()); return i < 0 ? 2 : i + 1; };
function defaultAsAt() {
  const m = fyeMonth(client), t = new Date(); let y = t.getFullYear(); const last = new Date(Date.UTC(y, m, 0));
  if (last > t) y--; return Fin.monthEnd(`${y}-${String(m).padStart(2, '0')}-01`);
}
async function init() {
  busy = 'Loading…'; render();
  try {
    await window.Tutin.ready(); clients = await window.Tutin.clients();
    window.Tutin.onClientChange(() => location.reload());
    const id = window.Tutin.currentClientId() || new URLSearchParams(location.search).get('client');
    client = clients.find(c => c.id === id) || null;
    if (client) { deals = await api.deals(client.id); prime = (await api.prime()).map(p => ({ from: p.effective_from, rate: +p.rate })); asAt = defaultAsAt(); if (deals.length) await pick(deals[0].id); }
  } catch (e) { notes = ['Could not load: ' + e.message]; }
  busy = ''; render();
}
async function pick(id) {
  deal = deals.find(d => d.id === id); anchors = (await api.anchors(id)).map(a => ({ ...a, rate: +a.rate, instalment: +a.instalment, interest: +a.interest, capital: a.capital == null ? null : +a.capital, settlement: a.settlement == null ? null : +a.settlement }));
  try { tbAccts = await api.tbAccounts(id); } catch (e) { tbAccts = []; }
  await loadPosted(); recompute();
}
async function loadPosted() { try { posted = (await api.posted(deal.id)).map(l => ({ ...l, debit: +l.debit, credit: +l.credit })); } catch (e) { posted = []; notes = ['Could not read TutinBooks: ' + e.message]; } cl = Fin.classify(posted); }
function recompute() {
  if (!deal) { model = null; return; }
  const first = posted.length ? posted.map(l => l.txn_date).sort()[0] : null;
  model = Fin.build(deal, anchors, prime, { backTo: first || undefined });
}

// ---------------------------------------------------------------- views
const TABS = [['deal', 'Deal & statements'], ['sched', 'Schedule'], ['year', 'Year-end reconciliation']];
function render() {
  const sc = window.scrollY; try { const ae = document.activeElement; if (ae && ae !== document.body && ae.blur) ae.blur(); } catch (e) { }
  if (busy) { $('#nav').innerHTML = ''; $('#app').innerHTML = `<div class="note info">${esc(busy)}</div>`; return; }
  if (!client) { $('#nav').innerHTML = ''; $('#app').innerHTML = `<div class="card"><h2>Finance deals</h2><div class="muted">Choose a client at the top of the Hub first.</div>${noteHtml()}</div>`; return; }
  if (!deal) { $('#nav').innerHTML = ''; $('#app').innerHTML = `<div class="card"><h2>${esc(client.name)} — finance deals</h2><div class="muted">No finance deals saved for this client yet.</div>${noteHtml()}</div>`; return; }
  $('#nav').innerHTML = TABS.map(([k, t]) => `<button data-a="tab" data-k="${k}" class="${tab === k ? 'on' : ''}">${esc(t)}</button>`).join('');
  $('#app').innerHTML = (deals.length > 1 ? `<div class="card"><select data-a="deal">${deals.map(d => `<option value="${d.id}"${d.id === deal.id ? ' selected' : ''}>${esc(d.label)}</option>`).join('')}</select></div>` : '') + noteHtml() + (tab === 'deal' ? vDeal() : tab === 'sched' ? vSched() : vYear());
  window.scrollTo(0, sc);
}
const noteHtml = () => notes.map(n => `<div class="note bad">${esc(n)}</div>`).join('');

function vDeal() {
  const d = deal;
  let h = `<div class="card"><h2>${esc(d.label)}</h2>
  <div class="kv"><div><span>Lender</span><b>${esc(d.lender)}</b></div><div><span>Account</span><b>${esc(d.account_no)}</b></div><div><span>Asset</span><b>${esc(d.asset)}</b></div><div><span>Amount financed</span><b>${fmt(d.financed_amount)}</b></div><div><span>Term</span><b>${d.term_months} months</b></div></div>
  <div class="muted">Linked TutinBooks accounts: ${esc([...new Set(posted.map(l => l.acct))].join(' · ') || 'none')}</div></div>
  <div class="card"><h2>Rate and charges</h2><div class="muted" style="margin-bottom:8px">The rate is prime plus the margin. Prime comes from the same table as the Directors Loan app. A prime change applies from the chosen instalment after the change (ABSA has applied it from the 2nd).</div>
  <div class="row">
  <label>Margin over prime (%) <input type="number" step="0.01" data-a="dset" data-f="margin" value="${d.margin}"></label>
  <label>Applies from instalment no. <input type="number" step="1" min="1" data-a="dset" data-f="lag_instalments" value="${d.lag_instalments}"></label>
  <label>Instalment day <input type="number" step="1" min="1" max="31" data-a="dset" data-f="instalment_day" value="${d.instalment_day}"></label>
  <label>Monthly fee (excl. VAT) <input type="number" step="0.01" data-a="dset" data-f="fee" value="${d.fee}"></label>
  <label>VAT on the fee <input type="number" step="0.01" data-a="dset" data-f="fee_vat" value="${d.fee_vat}"></label></div></div>`;
  h += `<div class="card"><h2>Statements</h2><div class="muted" style="margin-bottom:8px">Each statement's "Analysis of amount payable" gives the instalment, capital and interest for the next instalment, plus the current rate and the months outstanding. The first statement starts the schedule; later ones check it.</div>
  <div class="scroll"><table class="sm"><tr><th>Statement</th><th>Next instalment</th><th class="n">Rate %</th><th class="n">Instalment</th><th class="n">Interest</th><th class="n">Capital</th><th class="n">Months left</th><th class="n">Settlement</th><th></th></tr>
  ${anchors.map(a => `<tr><td>${fdate(a.stmt_date)}</td><td>${fdate(a.next_date)}</td><td class="n">${a.rate.toFixed(2)}</td><td class="n">${fmt(a.instalment)}</td><td class="n">${fmt(a.interest)}</td><td class="n">${a.capital == null ? '' : fmt(a.capital)}</td><td class="n">${a.outstanding_months}</td><td class="n">${a.settlement == null ? '' : fmt(a.settlement)}</td><td><button class="x" data-a="adel" data-i="${a.id}" title="Delete">×</button></td></tr>`).join('')}
  <tr id="newa"><td><input type="date" data-n="stmt_date" class="w-m"></td><td><input type="date" data-n="next_date" class="w-m"></td><td><input type="number" step="0.01" data-n="rate"></td><td><input type="number" step="0.01" data-n="instalment"></td><td><input type="number" step="0.01" data-n="interest"></td><td><input type="number" step="0.01" data-n="capital"></td><td><input type="number" step="1" data-n="outstanding_months"></td><td><input type="number" step="0.01" data-n="settlement"></td><td></td></tr></table></div>
  <div style="margin-top:8px"><button class="btn" data-a="aadd">Add statement</button></div></div>`;
  h += `<div class="card"><h2>How well the model matches each statement</h2>`;
  if (model && model.error) h += `<div class="note warn">${esc(model.error)}</div>`;
  else if (model) h += `<div class="scroll"><table class="sm"><tr><th>Statement</th><th class="n">Capital: model less statement</th><th class="n">Instalment difference</th><th class="n">Interest difference</th><th class="n">Rate difference</th></tr>
  ${model.checks.map(c => c.none ? `<tr><td>${fdate(c.a.stmt_date)}</td><td colspan="4" class="muted">Outside the schedule</td></tr>` : `<tr><td>${fdate(c.a.stmt_date)}</td><td class="n">${fmt(c.capDiff)}</td><td class="n">${fmt(c.instDiff)}</td><td class="n">${fmt(c.intDiff)}</td><td class="n">${fmt(c.rateDiff)}</td></tr>`).join('')}</table></div>
  <div class="muted" style="margin-top:6px">The capital on a statement is worked back from its interest figure, so it can be out by about 40 cents.${anchors.some(a => a.settlement != null) ? ' The settlement figure is not used: it runs about 4% above the capital plus accrued interest.' : ''}</div>`;
  return h + '</div>';
}

function vSched() {
  if (!model || model.error) return `<div class="card"><div class="note warn">${esc((model && model.error) || 'Nothing to show yet.')}</div></div>`;
  const p = Fin.position(model.rows, asAt);
  const tot = model.rows.reduce((s, r) => ({ i: s.i + r.instalment, n: s.n + r.interest, c: s.c + r.capital }), { i: 0, n: 0, c: 0 });
  let h = `<div class="card"><div class="row"><h2 class="grow">Schedule</h2><button class="btn sec" data-a="print">Print schedule</button></div><div class="muted">Rows in italics before the first statement are worked back, assuming that statement's rate and instalment applied. The instalment is before the monthly fee and VAT. A line marks the year-end ${fdate(asAt)}.</div>
  <div class="scroll" style="margin-top:10px"><table class="sm"><tr><th>Date</th><th class="n">Rate %</th><th class="n">Opening</th><th class="n">Instalment</th><th class="n">Interest</th><th class="n">Capital</th><th class="n">Closing</th></tr>`;
  let marked = false;
  model.rows.forEach(r => { if (!marked && r.date > asAt) { marked = true; h += `<tr><td colspan="7" style="background:#f6e7e7;color:var(--maroon);font-weight:600">Year-end ${fdate(asAt)} — capital ${fmt(p.capital)}</td></tr>`; }
    h += `<tr${r.estimated ? ' style="font-style:italic;color:#666"' : ''}><td>${fdate(r.date)}</td><td class="n">${r.rate.toFixed(2)}</td><td class="n">${fmt(r.opening)}</td><td class="n">${fmt(r.instalment)}</td><td class="n">${fmt(r.interest)}</td><td class="n">${fmt(r.capital)}</td><td class="n">${fmt(r.closing)}</td></tr>`; });
  return h + `<tr class="tot"><td>Total</td><td></td><td></td><td class="n">${fmt(tot.i)}</td><td class="n">${fmt(tot.n)}</td><td class="n">${fmt(tot.c)}</td><td></td></tr></table></div></div>`;
}

const acctName = k => { const id = { int: deal.tb_interest_id, fee: deal.tb_fee_id, vat: deal.tb_vat_id }[k]; const a = tbAccts.find(x => x.id === id); return a ? a.name : null; };
const loanName = re => { const l = posted.find(x => re.test(x.acct)); return l ? l.acct : ''; };
const JN = k => ({ cur: loanName(/^Current Portion/i) || 'Current portion', nc: loanName(/^Non Current/i) || 'Non-current portion', int: acctName('int') || 'Interest expense (choose account)', fee: acctName('fee') || 'Bank charges (choose account)', vat: acctName('vat') || 'VAT (choose account)' }[k]);
const selAcct = (k, label, cats) => { const id = { int: deal.tb_interest_id, fee: deal.tb_fee_id, vat: deal.tb_vat_id }[k]; return `<label>${label}<select data-a="tbacct" data-k="${k}" style="min-width:230px"><option value="">— choose —</option>${tbAccts.filter(a => !cats || cats.test(a.cat)).map(a => `<option value="${a.id}"${a.id === id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>`; };

function vYear() {
  if (!model || model.error) return `<div class="card"><div class="note warn">${esc((model && model.error) || 'Nothing to show yet.')}</div></div>`;
  const to = asAt, from2 = Fin.addMonths(to.slice(0, 8) + '01', -11, 1);
  const pr = Fin.propose(deal, model.rows, cl, to), p = pr.p, r = pr.r;
  let h = `<div class="card"><div class="row"><div class="grow"><h2>Year-end reconciliation</h2><div class="muted">Compares the rebuilt schedule with what TutinBooks holds on the two loan accounts.</div></div>
  <label>Year-end <input type="date" data-a="asat" value="${asAt}"></label><button class="btn sec" data-a="reload">Reload from TutinBooks</button></div></div>`;
  const ok0 = Math.abs(pr.diff) < 1 && Math.abs(pr.curDiff) < 1 && Math.abs(pr.ncDiff) < 1;
  h += `<div class="card"><h2>Position at ${fdate(to)} ${ok0 ? '<span class="pill ok">agrees</span>' : '<span class="pill todo">does not agree</span>'}</h2><div class="scroll"><table class="sm"><tr><th></th><th class="n">Schedule</th><th class="n">TutinBooks</th><th class="n">Difference</th></tr>
  <tr><td>Current portion account</td><td class="n">${fmt(r2(p.current + p.accrued))}</td><td class="n">${fmt(pr.curTb)}</td><td class="n">${fmt(pr.curDiff)}</td></tr>
  <tr><td>Non-current portion account</td><td class="n">${fmt(p.nonCurrent)}</td><td class="n">${fmt(pr.ncTb)}</td><td class="n">${fmt(pr.ncDiff)}</td></tr>
  <tr class="tot"><td>Total owed to the lender</td><td class="n">${fmt(pr.target)}</td><td class="n">${fmt(pr.tb)}</td><td class="n">${fmt(pr.diff)}</td></tr></table></div>
  <div class="kv"><div><span>Capital after the ${fdate(p.lastDate)} instalment</span><b>${fmt(p.capital)}</b></div><div><span>Interest accrued to ${fdate(to)}</span><b>${fmt(p.accrued)}</b></div><div><span>Capital due within 12 months</span><b>${fmt(p.current)}</b></div><div><span>Capital due later</span><b>${fmt(p.nonCurrent)}</b></div></div>
  <div class="muted">A negative figure in TutinBooks is a debit balance. The schedule counts the accrued interest as current.</div></div>`;
  const row = (l, v, note) => `<tr><td>${l}</td><td class="n">${fmt(v)}</td><td class="muted">${note || ''}</td></tr>`;
  h += `<div class="card"><h2>What was posted — ${fdate(from2)} to ${fdate(to)}</h2><div class="scroll"><table class="sm"><tr><th></th><th class="n">Amount</th><th></th></tr>
  ${row('Debit orders posted to the loan (' + r.payCount + ')', r.pay)}${row('Instalments per schedule', r.modInst)}${row('Posted more than the instalments', r.payDiff, 'the monthly fee and VAT would be ' + fmt(r.expectedFee))}
  ${row('Interest posted', r.postedInt)}${row('Interest per schedule', r.modInt)}</table></div></div>`;
  h += `<div class="card"><h2>Journals to post</h2>`;
  if (!pr.journals.length) h += `<div class="note info">Nothing to post: TutinBooks agrees with the schedule at ${fdate(to)}.</div>`;
  else {
    h += `<div class="muted" style="margin-bottom:8px">Choose the TutinBooks accounts the journals use. The loan accounts are the ones already linked to this deal.</div><div class="row">${selAcct('int', 'Interest expense', /Expense/i)}${selAcct('fee', 'Bank charges', /Expense/i)}${selAcct('vat', 'VAT control account', /Liab|Asset/i)}</div>`;
    pr.journals.forEach((j, i) => {
      h += `<div style="margin:14px 0 4px"><b>${i + 1}. ${esc(j.t)}</b> <span class="muted">dated ${fdate(to)}</span></div><table class="sm"><tr><th>Account</th><th class="n">Debit</th><th class="n">Credit</th></tr>${j.lines.filter(x => x.debit || x.credit).map(x => `<tr><td>${esc(JN(x.acct))}</td><td class="n">${x.debit ? fmt(x.debit) : ''}</td><td class="n">${x.credit ? fmt(x.credit) : ''}</td></tr>`).join('')}</table>`;
      if (j.key === 'int' && pr.parts) h += `<div class="muted" style="margin-top:4px">Made up of: ${pr.parts.filter(x => Math.abs(x[1]) >= 0.005).map(x => esc(x[0]) + ' ' + fmt(x[1])).join('; ')}.</div>`;
    });
    const need = pr.journals.some(j => j.lines.some(l => ({ int: 1, fee: 1, vat: 1 })[l.acct] && !acctName(l.acct)));
    h += `<div style="margin-top:14px"><button class="btn" data-a="post"${need || posting ? ' disabled' : ''}>${posting ? 'Posting…' : 'Post ' + pr.journals.length + ' journal' + (pr.journals.length > 1 ? 's' : '') + ' to TutinBooks'}</button> ${need ? '<span class="muted">Choose the accounts above first.</span>' : ''}</div>`;
  }
  return h + '</div>';
}
const r2 = Fin.r2;

function printSchedule() {
  if (!model || model.error) return;
  const p = Fin.position(model.rows, asAt), d = deal;
  const tr = model.rows.map(x => `<tr${x.estimated ? ' class="e"' : ''}><td>${fdate(x.date)}</td><td class="n">${x.rate.toFixed(2)}</td><td class="n">${fmt(x.opening)}</td><td class="n">${fmt(x.instalment)}</td><td class="n">${fmt(x.interest)}</td><td class="n">${fmt(x.capital)}</td><td class="n">${fmt(x.closing)}</td></tr>`).join('');
  const tot = model.rows.reduce((s, x) => ({ i: s.i + x.instalment, n: s.n + x.interest, c: s.c + x.capital }), { i: 0, n: 0, c: 0 });
  const used = anchors.map(a => `${fdate(a.stmt_date)}`).join(', ');
  const w = window.open('', '_blank'); if (!w) { notes = ['Allow pop-ups for this site to print.']; render(); return; }
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Amortisation schedule - ${esc(d.label)}</title><style>
  body{font:11px/1.4 Arial,Helvetica,sans-serif;color:#222;margin:18mm 14mm}h1{font-size:16px;margin:0 0 2px}h2{font-size:12px;margin:14px 0 4px}.m{color:#555}
  table{border-collapse:collapse;width:100%}th{text-align:left;border-bottom:1.5px solid #333;padding:3px 5px;font-size:10px}td{padding:2px 5px;border-bottom:1px solid #ddd}.n{text-align:right;font-variant-numeric:tabular-nums}
  tr.e td{font-style:italic;color:#666}tr.t td{font-weight:bold;border-top:1.5px solid #333;border-bottom:0}.kv td{border:0;padding:1px 5px}
  @media print{thead{display:table-header-group}tr{page-break-inside:avoid}}</style></head><body>
  <h1>Amortisation schedule</h1><div class="m">${esc(client.name)} — ${esc(d.label)} — ${esc(d.lender)}, account ${esc(d.account_no)}</div>
  <h2>Position at ${fdate(asAt)}</h2><table class="kv"><tr><td>Capital after the ${fdate(p.lastDate)} instalment</td><td class="n">${fmt(p.capital)}</td></tr><tr><td>Interest accrued to ${fdate(asAt)}</td><td class="n">${fmt(p.accrued)}</td></tr><tr><td><b>Total owed to the lender</b></td><td class="n"><b>${fmt(p.capital + p.accrued)}</b></td></tr><tr><td>Of which due within 12 months (capital plus accrued interest)</td><td class="n">${fmt(p.current + p.accrued)}</td></tr><tr><td>Due after 12 months</td><td class="n">${fmt(p.nonCurrent)}</td></tr></table>
  <h2>Basis</h2><div class="m">Rebuilt from the lender's statements dated ${esc(used)}. Interest is charged monthly at the annual rate divided by 12. The rate is prime plus ${d.margin}%; a prime change applies from instalment ${d.lag_instalments} after the change. The instalment is recalculated over the instalments still to pay when the rate changes. Instalments exclude the monthly fee of ${fmt(d.fee)} and VAT of ${fmt(d.fee_vat)}. Original amount financed ${fmt(d.financed_amount)} over ${d.term_months} months. Prepared ${fdate(new Date().toISOString().slice(0, 10))}.</div>
  <h2>Schedule</h2><table><thead><tr><th>Date</th><th class="n">Rate %</th><th class="n">Opening</th><th class="n">Instalment</th><th class="n">Interest</th><th class="n">Capital</th><th class="n">Closing</th></tr></thead><tbody>${tr}<tr class="t"><td>Total</td><td></td><td></td><td class="n">${fmt(tot.i)}</td><td class="n">${fmt(tot.n)}</td><td class="n">${fmt(tot.c)}</td><td></td></tr></tbody></table>
  <div class="m" style="margin-top:8px">Instalments in italics fall before the first statement and are worked back from it.</div>
  <script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>`);
  w.document.close();
}

// ---------------------------------------------------------------- events
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-a]'); if (!t) return; const a = t.dataset.a;
  try {
    if (a === 'tab') { tab = t.dataset.k; render(); }
    else if (a === 'reload') { busy = 'Reading TutinBooks…'; render(); await loadPosted(); recompute(); busy = ''; render(); }
    else if (a === 'print') printSchedule();
    else if (a === 'post') {
      const pr = Fin.propose(deal, model.rows, cl, asAt); if (!pr.journals.length || posting) return;
      if (!confirm(`Post ${pr.journals.length} journal(s) dated ${fdate(asAt)} to TutinBooks for ${client.name}?`)) return;
      posting = true; render();
      try { const n = await api.post(deal.id, asAt, pr.journals.map(j => ({ key: j.key, desc: j.desc, lines: j.lines }))); await loadPosted(); recompute(); notes = []; alert('Posted ' + n + ' journal(s) to TutinBooks. Reload TutinBooks to see them.'); }
      catch (err) { notes = ['Could not post: ' + err.message]; }
      posting = false; render();
    }
    else if (a === 'aadd') {
      const row = { deal_id: deal.id }; let bad = '';
      document.querySelectorAll('#newa [data-n]').forEach(i => { const k = i.dataset.n; let v = i.value; if (v === '') { if (!['capital', 'settlement'].includes(k)) bad = 'Fill in every field except capital and settlement.'; row[k] = null; } else row[k] = (k === 'stmt_date' || k === 'next_date') ? v : Number(v); });
      if (bad) { notes = [bad]; render(); return; }
      await api.addAnchor(row); notes = []; await pick(deal.id); render();
    }
    else if (a === 'adel') { if (!confirm('Delete this statement?')) return; await api.delAnchor(t.dataset.i); await pick(deal.id); render(); }
  } catch (err) { notes = ['Could not save: ' + err.message]; render(); }
});
document.addEventListener('change', async e => {
  const t = e.target.closest('[data-a]'); if (!t) return; const a = t.dataset.a;
  try {
    if (a === 'deal') { await pick(t.value); render(); }
    else if (a === 'asat') { if (t.value) { asAt = t.value; render(); } }
    else if (a === 'tbacct') { const k = t.dataset.k, m = { int: 'tb_interest_id', fee: 'tb_fee_id', vat: 'tb_vat_id' }; deal[m[k]] = t.value || null; await api.setAccounts(deal.id, deal.tb_interest_id, deal.tb_fee_id, deal.tb_vat_id); notes = []; render(); }
    else if (a === 'dset') { const v = Number(t.value); const f = t.dataset.f; await api.saveDeal(deal.id, { [f]: v }); deal[f] = v; recompute(); notes = []; render(); }
  } catch (err) { notes = ['Could not save: ' + err.message]; render(); }
});
init();
})();
