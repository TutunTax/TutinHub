/* Finance deal engine: rebuilds a lender's amortisation from statement figures + the prime rate history.
   Model (reverse-engineered from ABSA Vehicle & Asset Finance statements):
   - interest per instalment = opening capital x annual rate / 12, rounded to cents
   - rate = prime + margin; a prime change applies from the lag-th instalment date after the change (ABSA: 2nd)
   - when the rate changes the instalment is re-cut over the instalments still to pay
   - the first statement ("anchor") supplies the starting capital, rate, instalment and instalments outstanding */
const Fin = (() => {
  const r2 = x => Math.round((x + 1e-9) * 100) / 100;
  const pmt = (i, n, B) => (i === 0 ? B / n : B * i / (1 - Math.pow(1 + i, -n)));
  const pad = n => String(n).padStart(2, '0');
  const ymd = iso => { const [y, m, d] = iso.split('-').map(Number); return { y, m, d }; };
  const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(Math.min(d, dim(y, m)))}`;
  const addMonths = (s, k, day) => { const { y, m, d } = ymd(s); const t = (y * 12 + (m - 1)) + k; return iso(Math.floor(t / 12), (t % 12) + 1, day || d); };
  const days = (a, b) => { const x = ymd(a), y = ymd(b); return Math.round((Date.UTC(y.y, y.m - 1, y.d) - Date.UTC(x.y, x.m - 1, x.d)) / 864e5); };
  const monthEnd = s => { const { y, m } = ymd(s); return iso(y, m, 31); };

  // first instalment date strictly after a prime change, then + (lag-1) instalments
  function applyDate(change, day, lag) {
    const { y, m } = ymd(change); let first = iso(y, m, day); if (first <= change) first = addMonths(first, 1, day);
    return addMonths(first, lag - 1, day);
  }
  function primeFor(prime, date, day, lag) {
    let r = prime.length ? prime[0].rate : 0;
    for (const p of prime) { if (applyDate(p.from, day, lag) <= date) r = p.rate; }
    return r;
  }
  const anchorCapital = a => r2(a.interest / (a.rate / 1200));   // capital before the instalment shown on the statement

  function build(deal, anchors, prime, opts) {
    opts = opts || {};
    const A = anchors.slice().sort((x, y) => x.stmt_date < y.stmt_date ? -1 : 1);
    if (!A.length) return { rows: [], checks: [], error: 'Add at least one statement first.' };
    const A0 = A[0], day = deal.instalment_day || ymd(A0.next_date).d, lag = deal.lag_instalments || 2;
    const rateFor = d => deal.rate_basis === 'fixed' ? +(deal.fixed_rate != null ? deal.fixed_rate : A0.rate) : r2(primeFor(prime, d, day, lag) + (+deal.margin || 0));
    let B = anchorCapital(A0), n = A0.outstanding_months, rows = [], rate = null, P = null;
    for (let k = 0; k < A0.outstanding_months; k++, n--) {
      const date = addMonths(A0.next_date, k, day);
      const r = k === 0 ? +A0.rate : rateFor(date);
      if (k === 0) P = +A0.instalment; else if (r !== rate) P = r2(pmt(r / 1200, n, B));
      if (n === 1) P = r2(B * (1 + r / 1200));
      rate = r;
      const interest = r2(B * r / 1200), capital = r2(P - interest), closing = r2(B - capital);
      rows.push({ date, rate: r, opening: B, instalment: P, interest, capital, closing, n });
      B = closing;
    }
    // earlier instalments, assuming the first statement's rate and instalment applied before it
    if (opts.backTo) {
      const i0 = +A0.rate / 1200, P0 = +A0.instalment; let Bn = anchorCapital(A0), back = [], k = 1;
      for (; k < 60; k++) {
        const date = addMonths(A0.next_date, -k, day); if (date <= opts.backTo) break;
        const open = r2((Bn + P0) / (1 + i0)), interest = r2(open * i0), capital = r2(P0 - interest);
        back.unshift({ date, rate: +A0.rate, opening: open, instalment: P0, interest, capital, closing: r2(open - capital), n: A0.outstanding_months + k, estimated: true }); Bn = open;
      }
      rows = back.concat(rows);
    }
    // each later statement is a check on the model
    const checks = A.map(a => {
      const row = rows.find(r => r.date === a.next_date); if (!row) return { a, none: true };
      const cap = anchorCapital(a);
      return { a, row, capDiff: r2(row.opening - cap), instDiff: r2(row.instalment - a.instalment), intDiff: r2(row.interest - a.interest), rateDiff: r2(row.rate - a.rate) };
    });
    return { rows, checks };
  }

  // position at a date: capital, interest accrued since the last instalment, and the current / non-current split
  function position(rows, asAt) {
    if (!rows.length) return null;
    const past = rows.filter(r => r.date <= asAt), nxt = rows.find(r => r.date > asAt);
    const last = past[past.length - 1];
    const capital = last ? last.closing : rows[0].opening;
    let accrued = 0;
    if (last && nxt) accrued = r2(capital * nxt.rate / 1200 * days(last.date, asAt) / days(last.date, nxt.date));
    const lim = addMonths(asAt, 12, ymd(asAt).d);
    const cur = r2(rows.filter(r => r.date > asAt && r.date <= lim).reduce((s, r) => s + r.capital, 0));
    return { asAt, capital, accrued, current: cur, nonCurrent: r2(capital - cur), lastDate: last ? last.date : null };
  }

  // classify what TutinBooks holds on the two loan accounts
  function classify(lines) {
    const loanNames = new Set(lines.map(l => l.acct));
    return lines.map(l => {
      const others = (l.counter || '').split(' | ').filter(x => x && !loanNames.has(x));
      let kind;
      if (/^qbo_import/.test(l.source || '')) kind = 'opening';
      else if (others.some(x => /interest/i.test(x))) kind = 'interest';
      else if (!others.length) kind = 'reclass';
      else kind = 'payment';
      return Object.assign({}, l, { kind, net: r2((+l.credit || 0) - (+l.debit || 0)) });
    });
  }
  const tbBalance = (cl, to) => r2(cl.filter(l => l.txn_date <= to).reduce((s, l) => s + l.net, 0));

  // compare one period of postings with the model
  function reconcile(deal, rows, cl, from, to) {
    const inP = l => l.txn_date >= from && l.txn_date <= to;
    const sum = k => r2(cl.filter(l => inP(l) && l.kind === k).reduce((s, l) => s + l.net, 0));
    const dayBefore = (() => { const { y, m, d } = ymd(from); const t = new Date(Date.UTC(y, m - 1, d - 1)); return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); })();
    const pay = r2(-sum('payment')), intr = sum('interest'), other = r2(sum('opening') + sum('reclass'));
    const payCount = cl.filter(l => inP(l) && l.kind === 'payment' && l.net < 0).length;
    const mrows = rows.filter(r => r.date >= from && r.date <= to);
    const modInst = r2(mrows.reduce((s, r) => s + r.instalment, 0)), modInt = r2(mrows.reduce((s, r) => s + r.interest, 0));
    const tbOpen = tbBalance(cl, dayBefore), tbClose = tbBalance(cl, to);
    const mp = rows.filter(r => r.date < from), modOpen = mp.length ? mp[mp.length - 1].closing : (mrows.length ? mrows[0].opening : 0);
    const mc = rows.filter(r => r.date <= to), modClose = mc.length ? mc[mc.length - 1].closing : modOpen;
    const feeVat = r2((+deal.fee || 0) + (+deal.fee_vat || 0));
    return { from, to, payCount, mrows: mrows.length, tbOpen, tbClose, modOpen, modClose, pay, modInst, payDiff: r2(pay - modInst), expectedFee: r2(payCount * feeVat),
      postedInt: intr, modInt, intDiff: r2(modInt - intr), openDiff: r2(tbOpen - modOpen), other,
      closeDiff: r2(tbClose - modClose) };
  }
  return { build, position, classify, tbBalance, reconcile, addMonths, monthEnd, r2, anchorCapital, applyDate, ymd };
})();
if (typeof module !== 'undefined') module.exports = Fin;
