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
  delAnchor: id => ok(sb.from('fd_anchors').delete().eq('id', id))
};
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
let clients = [], client = null, deals = [], deal = null, anchors = [], prime = [], posted = [], model = null, cl = [];
let tab = 'deal', asAt = '', busy = '', notes = [];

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
  let h = `<div class="card"><h2>Schedule</h2><div class="muted">Rows in italics before the first statement are worked back, assuming that statement's rate and instalment applied. The instalment is before the monthly fee and VAT. A line marks the year-end ${fdate(asAt)}.</div>
  <div class="scroll" style="margin-top:10px"><table class="sm"><tr><th>Date</th><th class="n">Rate %</th><th class="n">Opening</th><th class="n">Instalment</th><th class="n">Interest</th><th class="n">Capital</th><th class="n">Closing</th></tr>`;
  let marked = false;
  model.rows.forEach(r => { if (!marked && r.date > asAt) { marked = true; h += `<tr><td colspan="7" style="background:#f6e7e7;color:var(--maroon);font-weight:600">Year-end ${fdate(asAt)} — capital ${fmt(p.capital)}</td></tr>`; }
    h += `<tr${r.estimated ? ' style="font-style:italic;color:#666"' : ''}><td>${fdate(r.date)}</td><td class="n">${r.rate.toFixed(2)}</td><td class="n">${fmt(r.opening)}</td><td class="n">${fmt(r.instalment)}</td><td class="n">${fmt(r.interest)}</td><td class="n">${fmt(r.capital)}</td><td class="n">${fmt(r.closing)}</td></tr>`; });
  return h + `<tr class="tot"><td>Total</td><td></td><td></td><td class="n">${fmt(tot.i)}</td><td class="n">${fmt(tot.n)}</td><td class="n">${fmt(tot.c)}</td><td></td></tr></table></div></div>`;
}

function acctBal(name, to) { return Fin.r2(cl.filter(l => /^Current Portion/i.test(name) ? /^Current Portion/i.test(l.acct) && l.txn_date <= to : /^Non Current/i.test(l.acct) && l.txn_date <= to).reduce((s, l) => s + l.net, 0)); }
function vYear() {
  if (!model || model.error) return `<div class="card"><div class="note warn">${esc((model && model.error) || 'Nothing to show yet.')}</div></div>`;
  const to = asAt, from2 = Fin.addMonths(to.slice(0, 8) + '01', -11, 1);
  const p = Fin.position(model.rows, to), r = Fin.reconcile(deal, model.rows, cl, from2, to);
  const curTb = acctBal('Current Portion', to), ncTb = acctBal('Non Current', to), tb = Fin.r2(curTb + ncTb);
  const total = Fin.r2(p.capital + p.accrued);
  let h = `<div class="card"><div class="row"><div class="grow"><h2>Year-end reconciliation</h2><div class="muted">Compares the rebuilt schedule with what TutinBooks holds on the two loan accounts. Nothing is posted from this page.</div></div>
  <label>Year-end <input type="date" data-a="asat" value="${asAt}"></label><button class="btn sec" data-a="reload">Reload from TutinBooks</button></div></div>`;
  h += `<div class="card"><h2>Position at ${fdate(to)}</h2><div class="scroll"><table class="sm"><tr><th></th><th class="n">Schedule</th><th class="n">TutinBooks</th><th class="n">Difference</th></tr>
  <tr><td>Current portion account</td><td class="n">${fmt(Fin.r2(p.current + p.accrued))}</td><td class="n">${fmt(curTb)}</td><td class="n">${fmt(Fin.r2(curTb - p.current - p.accrued))}</td></tr>
  <tr><td>Non-current portion account</td><td class="n">${fmt(p.nonCurrent)}</td><td class="n">${fmt(ncTb)}</td><td class="n">${fmt(Fin.r2(ncTb - p.nonCurrent))}</td></tr>
  <tr class="tot"><td>Total owed to the lender</td><td class="n">${fmt(total)}</td><td class="n">${fmt(tb)}</td><td class="n">${fmt(Fin.r2(tb - total))}</td></tr></table></div>
  <div class="kv"><div><span>Capital after the ${fdate(p.lastDate)} instalment</span><b>${fmt(p.capital)}</b></div><div><span>Interest accrued to ${fdate(to)}</span><b>${fmt(p.accrued)}</b></div><div><span>Capital due within 12 months</span><b>${fmt(p.current)}</b></div><div><span>Capital due later</span><b>${fmt(p.nonCurrent)}</b></div></div>
  <div class="muted">In TutinBooks the current portion shows as a debit when it is negative. The schedule counts the accrued interest as current.</div></div>`;
  const row = (l, v, note) => `<tr><td>${l}</td><td class="n">${fmt(v)}</td><td class="muted">${note || ''}</td></tr>`;
  h += `<div class="card"><h2>Why TutinBooks differs — ${fdate(from2)} to ${fdate(to)}</h2><div class="scroll"><table class="sm"><tr><th></th><th class="n">Amount</th><th></th></tr>
  ${row('Loan per TutinBooks at the start', r.tbOpen)}${row('Loan per schedule at the start', r.modOpen)}${row('Difference at the start', r.openDiff, 'carried from earlier years')}
  ${row('Debit orders posted to the loan (' + r.payCount + ')', r.pay)}${row('Instalments per schedule', r.modInst)}${row('Posted more than the instalments', r.payDiff, 'expected ' + fmt(r.expectedFee) + ' for the monthly fee and VAT')}
  ${row('Interest posted', r.postedInt)}${row('Interest per schedule', r.modInt)}${row('Interest posted too high (-) or too low (+)', r.intDiff)}
  ${row('Loan per TutinBooks at the end', r.tbClose)}${row('Capital per schedule at the end', r.modClose)}${row('Difference at the end', r.closeDiff)}</table></div></div>`;
  h += vJournals(r, p, curTb, ncTb);
  return h;
}

function vJournals(r, p, curTb, ncTb) {
  const J = [];
  const fee = Fin.r2(r.payCount * (+deal.fee || 0)), vat = Fin.r2(r.payCount * (+deal.fee_vat || 0));
  if (Math.abs(r.intDiff) >= 0.005) J.push({ t: 'Correct the interest to the schedule', l: r.intDiff > 0 ? [['Interest Paid', r.intDiff, 0], ['Current Portion', 0, r.intDiff]] : [['Current Portion', -r.intDiff, 0], ['Interest Paid', 0, -r.intDiff]], c: r.intDiff });
  if (fee + vat > 0) J.push({ t: 'Take the monthly fee and VAT out of the repayments', l: [['Bank charges (choose account)', fee, 0], ['Input VAT', vat, 0], ['Current Portion', 0, fee + vat]], c: fee + vat });
  if (p.accrued > 0.004) J.push({ t: 'Accrue interest from the last instalment to the year-end', l: [['Interest Paid', p.accrued, 0], ['Current Portion', 0, p.accrued]], c: p.accrued });
  const curAfter = Fin.r2(curTb + J.reduce((s, j) => s + j.c, 0)), need = Fin.r2(p.current + p.accrued), mv = Fin.r2(need - curAfter);
  if (Math.abs(mv) >= 0.005) J.push({ t: 'Split the loan between current and non-current', l: mv > 0 ? [['Non Current Portion', mv, 0], ['Current Portion', 0, mv]] : [['Current Portion', -mv, 0], ['Non Current Portion', 0, -mv]], c: 0 });
  const after = Fin.r2(curTb + ncTb + J.reduce((s, j) => s + j.c, 0)), total = Fin.r2(p.capital + p.accrued);
  let h = `<div class="card"><h2>Journals this would propose</h2><div class="note info">For review only — none of these is posted. Posting to TutinBooks comes after you agree the numbers.</div>`;
  J.forEach((j, i) => { h += `<div style="margin:12px 0 4px"><b>${i + 1}. ${esc(j.t)}</b> <span class="muted">dated ${fdate(asAt)}</span></div><table class="sm"><tr><th>Account</th><th class="n">Debit</th><th class="n">Credit</th></tr>${j.l.map(x => `<tr><td>${esc(x[0])}</td><td class="n">${x[1] ? fmt(x[1]) : ''}</td><td class="n">${x[2] ? fmt(x[2]) : ''}</td></tr>`).join('')}</table>`; });
  h += `<div class="muted" style="margin-top:12px">After these the loan would be ${fmt(after)} against ${fmt(total)} per the schedule. The ${fmt(Fin.r2(total - after))} left is the difference carried from earlier years plus cents of rounding in the instalments.</div></div>`;
  return h;
}

// ---------------------------------------------------------------- events
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-a]'); if (!t) return; const a = t.dataset.a;
  try {
    if (a === 'tab') { tab = t.dataset.k; render(); }
    else if (a === 'reload') { busy = 'Reading TutinBooks…'; render(); await loadPosted(); recompute(); busy = ''; render(); }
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
    else if (a === 'dset') { const v = Number(t.value); const f = t.dataset.f; await api.saveDeal(deal.id, { [f]: v }); deal[f] = v; recompute(); notes = []; render(); }
  } catch (err) { notes = ['Could not save: ' + err.message]; render(); }
});
init();
})();
