/* Mack's Money — all data stays in this browser (localStorage). */
(function () {
  'use strict';
  const { CATEGORIES, GROUP_OF, categorize, merchantKey } = window.Categorizer;
  const KEY = 'macksMoney.v1';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, dec) => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: dec ?? 0, maximumFractionDigits: dec ?? 0 });
  const fmt2 = (n) => fmt(n, 2);
  const r2 = (n) => Math.round(n * 100) / 100;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthLabel = (m) => MONTHS[+m.slice(5) - 1] + ' ' + m.slice(0, 4);
  const SPEND_GROUPS = ['fixed', 'variable'];
  const catsIn = (g) => CATEGORIES.filter((c) => c[0] === g).map((c) => c[1]);

  // ---------------- state ----------------
  function defaultState() {
    return {
      version: 1,
      accounts: {},
      statements: [],
      transactions: [],
      rules: [],
      settings: {
        startMonth: '',
        budget: {},
        income: { netPerCheck: 0, checksPerMonth: 2, dadMonthly: 0 },
        payroll: { grossPerCheck: 0, eligiblePerCheck: 0, pretaxPct: 5, rothPct: 0, checksPerYear: 24, annualMax: 24500 },
        carFund: { startBalance: 0, startDate: '' },
        flow: { savings1Transfer: 0, fixedAccount: '', spendingAccount: '', cardAccount: '' },
        cancelled: [],
      },
    };
  }
  let S;
  function load() {
    try { S = JSON.parse(localStorage.getItem(KEY)) || defaultState(); } catch (e) { S = defaultState(); }
    const d = defaultState();
    S.settings = Object.assign(d.settings, S.settings || {});
    for (const k of ['income', 'payroll', 'carFund', 'flow']) S.settings[k] = Object.assign(d.settings[k], S.settings[k] || {});
    if (!Array.isArray(S.settings.cancelled)) S.settings.cancelled = [];
    // renamed categories from older versions
    const RENAMED = { 'Dad – Car Fund': 'Car Fund Deposit' };
    for (const t of S.transactions || []) if (RENAMED[t.category]) t.category = RENAMED[t.category];
    for (const r of S.rules || []) if (RENAMED[r.category]) r.category = RENAMED[r.category];
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { alert('Could not save in this browser: ' + e.message); }
  }

  // ---------------- derived data ----------------
  const acctName = (a) => (S.accounts[a] && S.accounts[a].name) || ('Account ·' + a);
  function allMonths() {
    const set = new Set(S.transactions.map((t) => t.date.slice(0, 7)));
    let ms = [...set].sort();
    if (S.settings.startMonth) ms = ms.filter((m) => m >= S.settings.startMonth);
    return ms;
  }
  const monthEnd = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const shortDate = (iso) => MONTHS[+iso.slice(5, 7) - 1] + ' ' + (+iso.slice(8, 10));

  // Which accounts fully cover a month? Returns {complete, missing:[text]}
  function coverage(m) {
    const first = m + '-01', last = m + '-' + String(monthEnd(m)).padStart(2, '0');
    const missing = [];
    const byAcct = {};
    for (const st of S.statements) { if (st.account) (byAcct[st.account] = byAcct[st.account] || []).push([st.periodStart, st.periodEnd]); }
    for (const [a, periods] of Object.entries(byAcct)) {
      periods.sort((x, y) => x[0].localeCompare(y[0]));
      const minS = periods[0][0];
      if (minS > last) continue; // account didn't exist yet
      // walk days covered
      let cursor = first;
      for (const [s, e] of periods) {
        if (e < cursor) continue;
        if (s > cursor) break;
        cursor = addDays(e, 1);
        if (cursor > last) break;
      }
      if (cursor <= last) {
        if (cursor === first) missing.push(`${acctName(a)} (nothing for this month yet)`);
        else missing.push(`${acctName(a)} after ${shortDate(addDays(cursor, -1))}`);
      }
    }
    return { complete: missing.length === 0, missing };
  }

  function monthData(m) {
    const by = {};
    let n = 0;
    for (const c of CATEGORIES) by[c[1]] = { amt: 0, txs: [] };
    for (const t of S.transactions) {
      if (t.date.slice(0, 7) !== m) continue;
      const b = by[t.category] || (by[t.category] = { amt: 0, txs: [] });
      const g = GROUP_OF[t.category] || 'variable';
      b.amt += g === 'income' ? t.amount : -t.amount;
      b.txs.push(t); n++;
    }
    for (const k in by) by[k].amt = r2(by[k].amt);
    const sum = (g) => r2(catsIn(g).reduce((a, c) => a + by[c].amt, 0));
    const income = sum('income'), fixed = sum('fixed'), variable = sum('variable'), savings = sum('savings'), car = sum('car');
    const cf = S.settings.carFund;
    const carCovered = cf.startDate && (m + '-28') >= cf.startDate;
    const carOOP = carCovered ? 0 : car;
    const paychecks = by['Paycheck'].txs.filter((t) => t.amount > 0).length;
    return { m, by, n, income, fixed, variable, spent: r2(fixed + variable), savings, car, carCovered, carOOP, paychecks, left: r2(income - fixed - variable - savings - carOOP) };
  }

  function budgetFor(cat) { return +S.settings.budget[cat] || 0; }
  const budgetGroup = (g) => catsIn(g).reduce((a, c) => a + budgetFor(c), 0);
  function budgetIncome() { const i = S.settings.income; return r2(i.netPerCheck * i.checksPerMonth + (+i.dadMonthly || 0)); }

  function completeMonths() { return allMonths().filter((m) => coverage(m).complete); }
  function avgFor(cat) {
    const ms = completeMonths();
    if (!ms.length) return null;
    return r2(ms.reduce((a, m) => a + monthData(m).by[cat].amt, 0) / ms.length);
  }

  function payroll() {
    const p = S.settings.payroll;
    const base = +p.eligiblePerCheck || +p.grossPerCheck || 0;
    const pre = base * p.pretaxPct / 100, roth = base * p.rothPct / 100;
    const total = +p.pretaxPct + +p.rothPct;
    const matchPct = Math.min(total, 3) + 0.5 * Math.max(0, Math.min(total - 3, 2)); // 100% of first 3% + 50% of next 2%
    const match = base * matchPct / 100;
    const perMonth = p.checksPerYear / 12;
    return { pre, roth, match, matchPct, perMonth, annualEmployee: (pre + roth) * p.checksPerYear, annualMatch: match * p.checksPerYear };
  }

  function carFundBalance(asOf) {
    const cf = S.settings.carFund;
    if (!cf.startDate) return null;
    let bal = +cf.startBalance || 0;
    for (const t of S.transactions) {
      if (t.date < cf.startDate || (asOf && t.date > asOf)) continue;
      if (t.category === 'Car Fund Deposit') bal += t.amount;
      if (GROUP_OF[t.category] === 'car') bal += t.amount; // negative
    }
    return r2(bal);
  }

  // ---------------- importing ----------------
  function txKey(t) { return [t.account, t.date, t.amount.toFixed(2), t.description].join('|'); }
  function ensureAccount(st) {
    if (!st.account) return;
    if (!S.accounts[st.account]) {
      const label = st.accountType === 'credit' ? 'Visa' : st.accountType === 'checking' ? 'Checking' : 'Savings';
      S.accounts[st.account] = { name: `${label} ·${st.account}`, type: st.accountType };
    }
  }
  function addStatement(parsed, fileName) {
    ensureAccount(parsed);
    const id = [parsed.source, parsed.account, parsed.periodStart, parsed.periodEnd].join(':');
    const old = S.transactions.filter((t) => t.statementId === id);
    const manual = new Map(old.filter((t) => t.manual).map((t) => [txKey(t), t.category]));
    S.transactions = S.transactions.filter((t) => t.statementId !== id);
    S.statements = S.statements.filter((s) => s.id !== id);
    let added = 0, dup = 0;
    const existing = new Set(S.transactions.filter((t) => t.account === parsed.account).map((t) => t.account + '|' + t.date + '|' + t.amount.toFixed(2)));
    parsed.transactions.forEach((t, i) => {
      const tx = { id: id + '#' + i, statementId: id, account: parsed.account, date: t.date, description: t.description, amount: t.amount };
      if (parsed.source === 'csv' && existing.has(tx.account + '|' + tx.date + '|' + tx.amount.toFixed(2))) { dup++; return; }
      const k = txKey(tx);
      if (manual.has(k)) { tx.category = manual.get(k); tx.manual = true; }
      else tx.category = categorize(tx, S.rules);
      S.transactions.push(tx); added++;
    });
    S.statements.push({ id, file: fileName, source: parsed.source, accountType: parsed.accountType, account: parsed.account, periodStart: parsed.periodStart, periodEnd: parsed.periodEnd, beginBalance: parsed.beginBalance, endBalance: parsed.endBalance, count: added });
    S.transactions.sort((a, b) => a.date.localeCompare(b.date));
    return { added, dup, replaced: old.length > 0 };
  }

  async function handleFiles(files) {
    const log = $('#import-log');
    for (const f of files) {
      const line = document.createElement('div');
      line.textContent = `Reading ${f.name}…`; log.prepend(line);
      try {
        let parsed;
        if (/\.csv$/i.test(f.name)) {
          parsed = window.StatementParser.parseCSV(await f.text());
          const a = $('#csv-account').value;
          if (!a) throw new Error('Pick which account the CSV belongs to first.');
          parsed.account = a; parsed.accountType = (S.accounts[a] || {}).type || 'checking';
        } else {
          const lines = await window.StatementParser.pdfToLines(window.pdfjsLib, new Uint8Array(await f.arrayBuffer()));
          parsed = window.StatementParser.parseStatementLines(lines);
          // sanity check: transactions should explain the balance change
          if (parsed.beginBalance != null && parsed.endBalance != null) {
            const net = parsed.transactions.reduce((a, t) => a + t.amount, 0);
            const expect = parsed.accountType === 'credit' ? -(parsed.endBalance - parsed.beginBalance) : parsed.endBalance - parsed.beginBalance;
            parsed.reconciled = Math.abs(net - expect) < 0.02;
          }
        }
        const res = addStatement(parsed, f.name);
        line.innerHTML = `✅ <b>${esc(f.name)}</b> — ${esc(acctName(parsed.account))}, ${shortDate(parsed.periodStart)}–${shortDate(parsed.periodEnd)}: ${res.added} transactions${res.replaced ? ' (replaced earlier copy)' : ''}${res.dup ? `, ${res.dup} duplicates skipped` : ''}${parsed.reconciled === false ? ' <span class="pill warn">⚠ totals don\'t match the statement balance — check this one</span>' : parsed.reconciled ? ' <span class="pill good">✓ balances reconcile</span>' : ''}`;
      } catch (e) {
        line.innerHTML = `❌ <b>${esc(f.name)}</b>: ${esc(e.message)}`;
      }
    }
    save(); renderAll();
  }

  // ---------------- rendering: dashboard ----------------
  let curMonth = null;
  function monthOptions(sel, withAll) {
    const ms = allMonths().slice().reverse();
    sel.innerHTML = (withAll ? '<option value="">All months</option>' : '') + ms.map((m) => `<option value="${m}">${monthLabel(m)}${coverage(m).complete ? '' : ' (partial)'}</option>`).join('');
  }

  function renderDashboard() {
    const ms = allMonths();
    $('#empty-state').classList.toggle('hidden', ms.length > 0);
    $('#dash-body').classList.toggle('hidden', ms.length === 0);
    if (!ms.length) return;
    monthOptions($('#month-select'));
    if (!curMonth || !ms.includes(curMonth)) {
      const comp = ms.filter((m) => coverage(m).complete);
      curMonth = comp.length ? comp[comp.length - 1] : ms[ms.length - 1];
    }
    $('#month-select').value = curMonth;
    const m = curMonth, d = monthData(m), cov = coverage(m);
    $('#coverage-badge').innerHTML = cov.complete ? '<span class="pill good">✓ Complete month</span>' : '<span class="pill warn">◐ Partial month</span>';
    $('#coverage-note').innerHTML = cov.complete ? '' : `<div class="banner warn"><b>Some of ${monthLabel(m)} isn't uploaded yet:</b> ${cov.missing.map(esc).join('; ')}. Numbers below will grow when you add the next statements.</div>`;

    const bInc = budgetIncome(), bSpend = budgetGroup('fixed') + budgetGroup('variable'), bSav = budgetGroup('savings');
    const pr = payroll();
    const pct = bSpend ? Math.round(d.spent / bSpend * 100) : 0;
    $('#kpis').innerHTML = [
      kpi('Take-home income', fmt(d.income), `Budget ${fmt(bInc)} · ${d.paychecks} paycheck${d.paychecks === 1 ? '' : 's'}`),
      kpi('Spent', fmt(d.spent), `${pct}% of ${fmt(bSpend)} budget ${d.spent > bSpend ? '<span class="pill bad">▲ over</span>' : cov.complete ? '<span class="pill good">✓ under</span>' : '<span class="pill warn">so far</span>'}`),
      kpi('Saved & invested', fmt(d.savings + (pr.pre + pr.roth + pr.match) * d.paychecks), `Schwab/savings ${fmt(d.savings)} + 401(k) via payroll ${fmt((pr.pre + pr.roth + pr.match) * d.paychecks)}`),
      kpi('Left over', fmt(d.left), d.carOOP ? `after ${fmt(d.carOOP)} of car costs you covered` : 'income − spending − savings'),
    ].join('');

    // budget vs actual
    const groups = [['fixed', 'Fixed'], ['variable', 'Variable'], ['savings', 'Savings & investing']];
    let html = '';
    let maxV = 1;
    for (const [g] of groups) for (const c of catsIn(g)) maxV = Math.max(maxV, d.by[c].amt, budgetFor(c));
    for (const [g, label] of groups) {
      const cats = catsIn(g).filter((c) => budgetFor(c) > 0 || Math.abs(d.by[c].amt) > 0.004);
      if (!cats.length) continue;
      const tot = cats.reduce((a, c) => a + d.by[c].amt, 0), btot = cats.reduce((a, c) => a + budgetFor(c), 0);
      html += `<div class="bva-group"><h4><span>${label}</span><span>${fmt(tot)} of ${fmt(btot)}</span></h4>`;
      for (const c of cats) {
        const v = d.by[c].amt, b = budgetFor(c);
        const over = g !== 'savings' && b >= 0 && v > b + 0.5;
        const w = Math.max(0, v) / maxV * 100, bl = b / maxV * 100;
        const tip = `<b>${esc(c)}</b><br>Spent ${fmt2(v)}<br>Budget ${fmt2(b)}${avgFor(c) != null ? `<br>Your avg ${fmt(avgFor(c))}` : ''}<br>${d.by[c].txs.length} transaction(s)`;
        html += `<div class="bva-row" data-tip="${esc(tip)}" data-cat="${esc(c)}">
          <div class="bva-name">${esc(c)}</div>
          <div class="bva-track"><div class="bva-bar ${over ? 'over' : ''}" style="width:${w}%"></div>${b ? `<div class="bva-budget" style="left:calc(${bl}% - 1px)"></div>` : ''}</div>
          <div class="bva-val">${fmt(v)} <span class="of">/ ${fmt(b)}</span> ${over ? `<span class="pill bad">+${fmt(v - b)}</span>` : ''}</div></div>`;
      }
      html += '</div>';
    }
    html += '<p class="sub">Bar = spent · black tick = budget · red = over budget. Click a row to see its transactions.</p>';
    $('#bva').innerHTML = html;

    $('#insights').innerHTML = insights(m, d, cov).map(([k, t]) => `<li><span class="ico ${k}">${{ bad: '▲', good: '✓', warn: '!', info: 'i' }[k]}</span><span>${t}</span></li>`).join('');
    renderCarFund(m, d);
    renderPayroll(d);
    const big = S.transactions.filter((t) => t.date.slice(0, 7) === m && ['fixed', 'variable'].includes(GROUP_OF[t.category]) && t.amount < 0 && !['Rent'].includes(t.category))
      .sort((a, b) => a.amount - b.amount).slice(0, 6);
    $('#topbuys').innerHTML = big.length ? `<table>${big.map((t) => `<tr><td>${shortDate(t.date)}</td><td>${esc(pretty(t.description))}<div class="desc2">${esc(t.category)}</div></td><td class="num">${fmt2(-t.amount)}</td></tr>`).join('')}</table>` : '<p class="sub">Nothing yet.</p>';
  }
  const pretty = (desc) => desc.split('|')[0].replace(/^(SQ|TST|SP|FH|PY|AWX) ?\*\s*/i, '').replace(/[*#]?\b[\w-]*\d{3,}[\w-]*\b/g, '').replace(/\s+[A-Z]{2}\s*$/, '').replace(/\s+/g, ' ').trim();
  const kpi = (l, v, f) => `<div class="kpi"><div class="label">${l}</div><div class="value">${v}</div><div class="foot">${f}</div></div>`;

  function insights(m, d, cov) {
    const out = [];
    if (!cov.complete) out.push(['warn', `Partial month — still need: ${cov.missing.map(esc).join('; ')}.`]);
    const overs = [...catsIn('fixed'), ...catsIn('variable')].map((c) => [c, d.by[c].amt - budgetFor(c)]).filter(([, x]) => x > 5).sort((a, b) => b[1] - a[1]);
    for (const [c, x] of overs.slice(0, 4)) out.push(['bad', `<b>${esc(c)}</b> is ${fmt(x)} over budget (${fmt(d.by[c].amt)} vs ${fmt(budgetFor(c))}).`]);
    const unders = [...catsIn('fixed'), ...catsIn('variable')].filter((c) => budgetFor(c) > 50 && d.by[c].amt < budgetFor(c) * 0.6);
    if (cov.complete && unders.length) out.push(['good', `Well under budget on ${unders.slice(0, 4).map((c) => `<b>${esc(c)}</b>`).join(', ')}.`]);
    const v = d.by['Venmo / Splits'];
    if (v && v.txs.length) {
      const inn = v.txs.filter((t) => t.amount > 0).reduce((a, t) => a + t.amount, 0), outt = -v.txs.filter((t) => t.amount < 0).reduce((a, t) => a + t.amount, 0);
      out.push(['info', `Venmo/Zelle: sent ${fmt(outt)}, received ${fmt(inn)} → net ${inn >= outt ? `<b>+${fmt(inn - outt)}</b> back to you (friends paying you back for things on your card)` : `<b>${fmt(outt - inn)}</b> out`}.`]);
    }
    // card payoff check
    const card = S.settings.flow.cardAccount;
    if (card) {
      const cardSpend = -S.transactions.filter((t) => t.account === card && t.date.slice(0, 7) === m && GROUP_OF[t.category] !== 'excluded').reduce((a, t) => a + t.amount, 0);
      const cap = cardCapacity();
      if (cap && cov.complete) out.push([cardSpend > cap ? 'bad' : 'good', `Card spending this month was <b>${fmt(cardSpend)}</b> — ${cardSpend > cap ? `${fmt(cardSpend - cap)} more than the ${fmt(cap)} you have for it (mid-month leftover + end-of-month paycheck)` : `fits in the ${fmt(cap)} you have for it (mid-month leftover + end-of-month paycheck), with ${fmt(cap - cardSpend)} to spare`}.`]);
    }
    const oneOffs = S.transactions.filter((t) => t.date.slice(0, 7) === m && t.amount <= -250 && GROUP_OF[t.category] === 'variable');
    if (oneOffs.length) out.push(['info', `Big one-offs: ${oneOffs.map((t) => `${esc(pretty(t.description))} ${fmt(-t.amount)}`).join(' · ')}.`]);
    const flow = flowCheck();
    if (flow && flow.short > 0) out.push(['warn', `Your ${fmt(flow.transfer)} monthly transfer to ${esc(acctName(S.settings.flow.fixedAccount))} is <b>${fmt2(flow.short)} short</b> of what comes out of it (${flow.items.map((x) => `${esc(x[0])} ${fmt2(x[1])}`).join(' + ')}).`]);
    const misc = d.by['Misc / Other'];
    if (misc && misc.txs.length) out.push(['info', `${misc.txs.length} transaction(s) landed in Misc / Other — re-tag them in Transactions if they belong somewhere.`]);
    return out;
  }

  function renderCarFund(m, d) {
    const cf = S.settings.carFund;
    const monthly = budgetFor('Car Payment') + budgetFor('Car Insurance');
    let html = `<div class="kv"><span class="k">Car payment + insurance this month</span><span class="v">${fmt2(d.car)}</span>
      <span class="k">Budgeted per month</span><span class="v">${fmt2(monthly)}</span>`;
    const bal = carFundBalance();
    if (bal == null) {
      html += `</div><p class="sub">When the next 6-month car deposit lands, set the fund start date &amp; amount under <b>Budget &amp; Plan → Income</b>. Until then, car costs count against your own money (${fmt(d.carOOP)} this month).</p>`;
    } else {
      const months = monthly ? bal / monthly : 0;
      html += `<span class="k">Fund balance now</span><span class="v strong">${fmt2(bal)}</span>
        <span class="k">Covers about</span><span class="v strong">${months > 0 ? months.toFixed(1) + ' months' : '—'}</span></div>
        ${months > 0 && months < 1.5 ? '<p class="pill warn">⚠ Car fund running low — next 6-month deposit due soon</p>' : ''}
        ${bal < 0 ? '<p class="pill bad">▲ You\'re fronting car costs from your own money</p>' : ''}`;
    }
    $('#carfund').innerHTML = html;
  }

  function renderPayroll(d) {
    const p = S.settings.payroll, pr = payroll();
    if (!p.grossPerCheck) { $('#payroll').innerHTML = '<p class="sub">Add your paycheck details under Budget &amp; Plan.</p>'; return; }
    const usedPct = Math.min(100, pr.annualEmployee / p.annualMax * 100);
    $('#payroll').innerHTML = `<div class="kv">
      <span class="k">Pre-tax 401(k) · ${p.pretaxPct}%</span><span class="v">${fmt2(pr.pre)}/check · ${fmt(pr.pre * pr.perMonth)}/mo</span>
      <span class="k">Roth 401(k) · ${p.rothPct}%</span><span class="v">${fmt2(pr.roth)}/check · ${fmt(pr.roth * pr.perMonth)}/mo</span>
      <span class="k">Employer match · ${pr.matchPct}% (est.)</span><span class="v">${fmt2(pr.match)}/check · ${fmt(pr.match * pr.perMonth)}/mo</span>
      <span class="k"><b>Total going to retirement</b></span><span class="v strong">${fmt((pr.pre + pr.roth + pr.match) * pr.perMonth)}/mo</span></div>
      <div class="meter"><div style="width:${usedPct}%"></div></div>
      <div class="sub">Your contributions: ${fmt(pr.annualEmployee)}/yr of the ${fmt(p.annualMax)} limit (${usedPct.toFixed(0)}%). These come out before your paycheck hits the bank, so they're not in your statements.</div>`;
  }

  // ---------------- money flow ----------------
  // money available for the card autopay on the 2nd: what's left of the mid-month check after the transfer + the whole end-of-month check
  function cardCapacity() {
    const net = +S.settings.income.netPerCheck || 0;
    return net ? r2(net - (+S.settings.flow.savings1Transfer || 0) + net) : 0;
  }

  function flowCheck() {
    const f = S.settings.flow;
    if (!f.fixedAccount || !f.savings1Transfer) return null;
    const items = [];
    if (budgetFor('Rent')) {
      // actual rent ACH amount if we've seen it
      const rents = S.transactions.filter((t) => t.account === f.fixedAccount && t.category === 'Rent' && t.amount < 0);
      items.push(['Rent', rents.length ? -rents[rents.length - 1].amount : budgetFor('Rent')]);
    }
    if (budgetFor('Schwab (VTI)')) items.push(['Schwab', budgetFor('Schwab (VTI)')]);
    // anything else recurring that hits the fixed account (e.g. gym)
    const gym = S.transactions.filter((t) => t.account === f.fixedAccount && t.category === 'Gym / Health' && t.amount < 0 && t.amount > -40);
    if (gym.length) items.push(['Planet Fitness', -gym[gym.length - 1].amount]);
    const need = r2(items.reduce((a, x) => a + x[1], 0));
    return { transfer: +f.savings1Transfer, need, short: r2(need - f.savings1Transfer), items };
  }

  function renderFlow() {
    const f = S.settings.flow, inc = S.settings.income;
    const accOpts = (v) => '<option value="">—</option>' + Object.keys(S.accounts).map((a) => `<option value="${a}" ${a === v ? 'selected' : ''}>${esc(acctName(a))}</option>`).join('');
    const fc = flowCheck();
    const cardBudget = budgetGroup('variable') + budgetFor('Subscriptions');
    const car = budgetFor('Car Payment') + budgetFor('Car Insurance');
    $('#flow').innerHTML = `
      <div class="kv" style="margin-bottom:10px">
        <span class="k">Fixed-expense account</span><span class="v"><select data-flow="fixedAccount">${accOpts(f.fixedAccount)}</select></span>
        <span class="k">Spending / paycheck account</span><span class="v"><select data-flow="spendingAccount">${accOpts(f.spendingAccount)}</select></span>
        <span class="k">Credit card</span><span class="v"><select data-flow="cardAccount">${accOpts(f.cardAccount)}</select></span>
        <span class="k">Monthly transfer to fixed account</span><span class="v"><input type="number" step="1" data-flow="savings1Transfer" value="${f.savings1Transfer}"></span>
      </div>
      <div class="flowstep"><span class="n">1</span><span><b>Mid-month paycheck (${fmt2(inc.netPerCheck)})</b> → transfer <b>${fmt(f.savings1Transfer)}</b> to ${esc(acctName(f.fixedAccount))}.
        ${fc ? `It needs ${fmt2(fc.need)}/mo (${fc.items.map((x) => `${esc(x[0])} ${fmt2(x[1])}`).join(' + ')}). ${fc.short > 0 ? `<span class="pill bad">${fmt2(fc.short)} short</span>` : '<span class="pill good">✓ covered</span>'}` : ''}
        Leaves ~${fmt(inc.netPerCheck - f.savings1Transfer)} in spending.</span></div>
      <div class="flowstep"><span class="n">2</span><span><b>Car payment + insurance (${fmt2(car)})</b> come out of the fixed account, paid from the car fund (${fmt(car * 6)} covers 6 months).</span></div>
      <div class="flowstep"><span class="n">3</span><span><b>Card autopay on the 2nd</b> is covered by the ~${fmt(inc.netPerCheck - f.savings1Transfer)} left from the mid-month check + the full end-of-month check (${fmt2(inc.netPerCheck)}) = <b>${fmt(cardCapacity())}</b>. Your budgeted card spending is ${fmt(cardBudget)}/mo ${cardBudget > cardCapacity() ? `<span class="pill bad">${fmt(cardBudget - cardCapacity())} over what you have</span>` : `<span class="pill good">✓ fits, ${fmt(cardCapacity() - cardBudget)} to spare</span>`}.</span></div>
      <div class="flowstep"><span class="n">4</span><span><b>The spare</b> covers your checking-account items (Adobe, Venmo) and the ${fmt(budgetFor('Other Savings'))} to savings — move that over as soon as the card is paid.</span></div>`;
  }

  // ---------------- budget tab ----------------
  function renderBudget() {
    const groups = [['income', 'Income (take-home)'], ['fixed', 'Fixed'], ['variable', 'Variable'], ['savings', 'Savings & investing (from your bank)'], ['car', 'Car fund']];
    const ms = allMonths(), comp = completeMonths();
    const lastComp = comp[comp.length - 1];
    let html = `<tr><th>Category</th><th class="num">Budget / mo</th><th class="num">Avg (${comp.length} mo)</th><th class="num">${lastComp ? monthLabel(lastComp) : 'Last'}</th></tr>`;
    for (const [g, label] of groups) {
      if (g === 'income') {
        const i = S.settings.income;
        html += `<tr class="grouphead"><td colspan="4">${label}</td></tr>
          <tr><td>Paychecks (${i.checksPerMonth} × ${fmt2(i.netPerCheck)}) + Dad ${fmt(i.dadMonthly)}</td><td class="num"><b>${fmt2(budgetIncome())}</b></td><td class="num">${avgIncome(comp)}</td><td class="num">${lastComp ? fmt(monthData(lastComp).income) : ''}</td></tr>`;
        continue;
      }
      html += `<tr class="grouphead"><td colspan="4">${label}</td></tr>`;
      for (const c of catsIn(g)) {
        if (g === 'excluded') continue;
        const a = avgFor(c), last = lastComp ? monthData(lastComp).by[c].amt : null;
        html += `<tr><td>${esc(c)}</td><td class="num"><input type="number" step="5" data-budget="${esc(c)}" value="${budgetFor(c)}"></td>
          <td class="num">${a == null ? '' : fmt(a)}</td><td class="num">${last == null ? '' : fmt(last)}</td></tr>`;
      }
      html += `<tr class="total"><td>Total ${label.split(' ')[0].toLowerCase()}</td><td class="num">${fmt(budgetGroup(g))}</td><td class="num">${comp.length ? fmt(catsIn(g).reduce((s, c) => s + (avgFor(c) || 0), 0)) : ''}</td><td></td></tr>`;
    }
    const unalloc = budgetIncome() - budgetGroup('fixed') - budgetGroup('variable') - budgetGroup('savings');
    html += `<tr class="total"><td>Unallocated (income − fixed − variable − savings)</td><td class="num">${unalloc < 0 ? `<span class="pill bad">${fmt(unalloc)}</span>` : fmt(unalloc)}</td><td></td><td></td></tr>`;
    $('#budget-table').innerHTML = html;

    const i = S.settings.income, p = S.settings.payroll, cf = S.settings.carFund;
    const field = (path, label, v, step = '0.01', type = 'number') => `<span class="k">${label}</span><span class="v"><input type="${type}" step="${step}" data-set="${path}" value="${v}"></span>`;
    $('#income-form').innerHTML = `<div class="kv">
      ${field('income.netPerCheck', 'Net pay per paycheck', i.netPerCheck)}
      ${field('income.checksPerMonth', 'Paychecks per month', i.checksPerMonth, '1')}
      ${field('income.dadMonthly', 'Monthly from Dad', i.dadMonthly, '1')}
      ${field('payroll.grossPerCheck', 'Gross pay per check', p.grossPerCheck)}
      ${field('payroll.eligiblePerCheck', '401(k)-eligible pay per check', p.eligiblePerCheck)}
      ${field('payroll.pretaxPct', 'Pre-tax 401(k) %', p.pretaxPct, '0.5')}
      ${field('payroll.rothPct', 'Roth 401(k) %', p.rothPct, '0.5')}
      ${field('payroll.annualMax', 'Annual 401(k) limit', p.annualMax, '500')}
      ${field('carFund.startDate', 'Car fund start date', cf.startDate, '', 'date')}
      ${field('carFund.startBalance', 'Car fund amount on that date', cf.startBalance, '1')}
      </div>`;
    renderFlow();
  }
  function avgIncome(comp) { return comp.length ? fmt(comp.reduce((a, m) => a + monthData(m).income, 0) / comp.length) : ''; }

  // ---------------- transactions tab ----------------
  function renderTxFilters() {
    monthOptions($('#tx-month'), true);
    $('#tx-account').innerHTML = '<option value="">All accounts</option>' + Object.keys(S.accounts).map((a) => `<option value="${a}">${esc(acctName(a))}</option>`).join('');
    $('#tx-category').innerHTML = '<option value="">All categories</option><option value="__counted">Everything except transfers</option>' + CATEGORIES.map((c) => `<option>${esc(c[1])}</option>`).join('');
    $('#tx-month').value = curMonth || '';
    $('#tx-category').value = '__counted';
  }
  const catSelect = (cur) => {
    let h = '', g0 = null;
    for (const [g, n] of CATEGORIES) {
      if (g !== g0) { if (g0) h += '</optgroup>'; h += `<optgroup label="${g}">`; g0 = g; }
      h += `<option ${n === cur ? 'selected' : ''}>${esc(n)}</option>`;
    }
    return h + '</optgroup>';
  };
  function renderTransactions() {
    const m = $('#tx-month').value, a = $('#tx-account').value, c = $('#tx-category').value, q = $('#tx-search').value.toLowerCase();
    const start = S.settings.startMonth;
    const rows = S.transactions.filter((t) => (!m || t.date.startsWith(m)) && (m || !start || t.date.slice(0, 7) >= start) && (!a || t.account === a)
      && (!c || (c === '__counted' ? GROUP_OF[t.category] !== 'excluded' : t.category === c)) && (!q || t.description.toLowerCase().includes(q) || t.category.toLowerCase().includes(q)))
      .slice().sort((x, y) => y.date.localeCompare(x.date));
    const net = rows.reduce((s, t) => s + t.amount, 0);
    $('#tx-summary').textContent = `${rows.length} transactions · net ${fmt2(net)} (money in is green, money out is plain)`;
    $('#tx-table').innerHTML = `<tr><th>Date</th><th>Account</th><th>Description</th><th>Category</th><th class="num">Amount</th></tr>` +
      rows.map((t) => {
        const [d1, ...rest] = t.description.split(' | ');
        return `<tr><td>${shortDate(t.date)}</td><td class="sub">${esc(acctName(t.account))}</td><td>${esc(d1)}${rest.length ? `<div class="desc2">${esc(rest.filter((x) => !/^\*{5,}|^#\d|CONF#/.test(x)).join(' · '))}</div>` : ''}</td>
        <td><select data-tx="${esc(t.id)}">${catSelect(t.category)}</select>${t.manual ? ' <span class="sub" title="You set this">✎</span>' : ''}</td>
        <td class="num ${t.amount > 0 ? 'pos' : ''}">${fmt2(t.amount)}</td></tr>`;
      }).join('');
  }
  function recategorize(id, cat) {
    const t = S.transactions.find((x) => x.id === id);
    if (!t) return;
    t.category = cat; t.manual = true;
    if ($('#tx-remember').checked) {
      const key = merchantKey(t.description);
      if (key) {
        S.rules = S.rules.filter((r) => r.match.toUpperCase() !== key.toUpperCase());
        S.rules.unshift({ match: key, category: cat });
        for (const x of S.transactions) if (!x.manual && x.description.toUpperCase().includes(key.toUpperCase())) x.category = cat;
      }
    }
    save(); renderAll(true);
  }

  // ---------------- trends ----------------
  function renderTrends() {
    const ms = allMonths();
    if (!ms.length) { $('#trend-bars').innerHTML = '<p class="sub">No data yet.</p>'; $('#trend-table').innerHTML = ''; return; }
    const data = ms.map((m) => ({ m, d: monthData(m), c: coverage(m).complete }));
    const b = budgetGroup('fixed') + budgetGroup('variable');
    const max = Math.max(b, ...data.map((x) => x.d.spent)) * 1.1;
    $('#trend-bars').innerHTML = `<div class="tbars">${b ? `<div class="budgetline" style="bottom:${b / max * 100}%"><span>Budget ${fmt(b)}</span></div>` : ''}
      ${data.map((x) => `<div class="tbar-col" data-tip="${esc(`<b>${monthLabel(x.m)}</b>${x.c ? '' : ' (partial)'}<br>Fixed ${fmt(x.d.fixed)}<br>Variable ${fmt(x.d.variable)}<br>Income ${fmt(x.d.income)}`)}"><div class="tbar-val">${fmt(x.d.spent)}</div><div class="tbar ${x.c ? '' : 'partial'}" style="height:${x.d.spent / max * 100}%"></div></div>`).join('')}</div>
      <div class="tlabels">${data.map((x) => `<div>${monthLabel(x.m)}${x.c ? '' : '<br>partial'}</div>`).join('')}</div>
      <p class="sub">Spending = fixed + variable (excludes car costs, savings and transfers). Striped = month not fully uploaded.</p>`;
    let html = `<tr><th>Category</th>${data.map((x) => `<th class="num">${monthLabel(x.m)}${x.c ? '' : '*'}</th>`).join('')}<th class="num">Budget</th></tr>`;
    for (const [g, label] of [['income', 'Income'], ['fixed', 'Fixed'], ['variable', 'Variable'], ['savings', 'Savings'], ['car', 'Car fund']]) {
      html += `<tr class="grouphead"><td colspan="${data.length + 2}">${label}</td></tr>`;
      for (const c of catsIn(g)) {
        const vals = data.map((x) => x.d.by[c].amt);
        if (vals.every((v) => Math.abs(v) < 0.01) && !budgetFor(c)) continue;
        const mx = Math.max(1, ...vals.map(Math.abs), budgetFor(c));
        html += `<tr><td>${esc(c)}</td>${vals.map((v, i) => {
          const over = g !== 'income' && g !== 'savings' && budgetFor(c) && v > budgetFor(c) + 0.5 && data[i].c;
          const alpha = Math.min(1, Math.abs(v) / mx) * 0.55;
          return `<td class="num heat ${over ? 'over' : ''}" style="background:rgba(37,125,224,${alpha.toFixed(2)})">${Math.abs(v) < 0.01 ? '–' : fmt(v)}</td>`;
        }).join('')}<td class="num sub">${budgetFor(c) ? fmt(budgetFor(c)) : ''}</td></tr>`;
      }
    }
    $('#trend-table').innerHTML = html + `<tr><td colspan="${data.length + 2}" class="sub">* partial month</td></tr>`;
  }

  // ---------------- recurring ----------------
  function renderRecurring() {
    const groups = {};
    for (const t of S.transactions) {
      const g = GROUP_OF[t.category];
      if (t.amount >= 0 || g === 'excluded' || g === 'income') continue;
      if (!['fixed', 'car', 'savings'].includes(g)) continue; // subscriptions, memberships, bills
      const k = merchantKey(t.description);
      if (!k) continue;
      (groups[k] = groups[k] || []).push(t);
    }
    const lastData = {};
    for (const st of S.statements) if (!lastData[st.account] || st.periodEnd > lastData[st.account]) lastData[st.account] = st.periodEnd;
    const rows = [];
    for (const [k, txs] of Object.entries(groups)) {
      const months = new Set(txs.map((t) => t.date.slice(0, 7)));
      if (months.size < 2 || txs.length > months.size + 1) continue;
      const amts = txs.map((t) => -t.amount).sort((a, b) => a - b);
      const med = amts[Math.floor(amts.length / 2)];
      const regular = txs.filter((t) => Math.abs(-t.amount - med) <= med * 0.15);
      if (regular.length < 2) continue;
      const last = regular[regular.length - 1];
      const gap = (new Date(lastData[last.account]) - new Date(last.date)) / 864e5;
      const cancelled = S.settings.cancelled.includes(k);
      rows.push({ k, med, n: regular.length, last, cat: last.category, active: !cancelled && gap <= 35, cancelled });
    }
    rows.sort((a, b) => (b.active - a.active) || (a.cancelled - b.cancelled) || b.med - a.med);
    const activeTotal = rows.filter((r) => r.active && ['Subscriptions', 'Gym / Health'].includes(r.cat)).reduce((a, r) => a + r.med, 0);
    $('#recurring-table').innerHTML = rows.length ? `<tr><th>Merchant</th><th>Category</th><th>Account</th><th class="num">Typical</th><th class="num">Times</th><th>Last seen</th><th>Status</th><th></th></tr>` +
      rows.map((r) => `<tr><td>${esc(r.k)}</td><td class="sub">${esc(r.cat)}</td><td class="sub">${esc(acctName(r.last.account))}</td><td class="num">${fmt2(r.med)}</td><td class="num">${r.n}</td><td>${shortDate(r.last.date)}</td>
        <td>${r.cancelled ? '<span class="pill">✕ you cancelled</span>' : r.active ? '<span class="pill good">● active</span>' : '<span class="pill warn">○ not seen lately — cancelled?</span>'}</td>
        <td>${['fixed', 'savings', 'car'].includes(GROUP_OF[r.cat]) ? `<button data-cancel="${esc(r.k)}">${r.cancelled ? 'Undo' : 'Mark cancelled'}</button>` : ''}</td></tr>`).join('') +
      `<tr class="total"><td colspan="3">Active subscriptions &amp; memberships</td><td class="num">${fmt2(activeTotal)}/mo</td><td colspan="4"></td></tr>` : '<tr><td class="sub">Upload at least two months to detect recurring charges.</td></tr>';
  }

  // ---------------- import tab ----------------
  function renderImport() {
    const accs = Object.keys(S.accounts);
    $('#csv-account').innerHTML = '<option value="">— choose —</option>' + accs.map((a) => `<option value="${a}">${esc(acctName(a))}</option>`).join('');
    $('#accounts').innerHTML = accs.length ? `<table><tr><th>Last 4</th><th>Name (editable)</th><th>Type</th></tr>${accs.map((a) => `<tr><td>${esc(a)}</td><td><input type="text" data-acct="${esc(a)}" value="${esc(acctName(a))}" style="width:100%"></td><td class="sub">${esc(S.accounts[a].type || '')}</td></tr>`).join('')}</table>` : '<p class="sub">Accounts appear here after your first upload.</p>';
    const sts = S.statements.slice().sort((a, b) => (a.account || '').localeCompare(b.account || '') || a.periodStart.localeCompare(b.periodStart));
    $('#stmt-table').innerHTML = sts.length ? `<tr><th>Account</th><th>Period</th><th>File</th><th class="num">Transactions</th><th class="num">Ending balance</th><th></th></tr>` +
      sts.map((s) => `<tr><td>${esc(acctName(s.account))}</td><td>${shortDate(s.periodStart)} – ${shortDate(s.periodEnd)} ${s.periodEnd.slice(0, 4)}</td><td class="sub">${esc(s.file)}</td><td class="num">${s.count}</td><td class="num">${s.endBalance != null ? fmt2(s.endBalance) : ''}</td><td><button data-delstmt="${esc(s.id)}">Remove</button></td></tr>`).join('') : '<tr><td class="sub">No statements yet.</td></tr>';
    $('#start-month').value = S.settings.startMonth || '';
  }

  // ---------------- glue ----------------
  function renderAll(keepTxFilters) {
    renderDashboard();
    if (!keepTxFilters) renderTxFilters();
    renderTransactions(); renderBudget(); renderTrends(); renderRecurring(); renderImport();
  }

  function setPath(path, val) {
    const [a, b] = path.split('.');
    S.settings[a][b] = typeof S.settings[a][b] === 'number' || /^-?\d+(\.\d+)?$/.test(val) ? (val === '' ? 0 : +val) : val;
  }

  function wire() {
    document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
      window.scrollTo(0, 0);
    }));
    $('#month-select').addEventListener('change', (e) => { curMonth = e.target.value; renderDashboard(); });
    ['#tx-month', '#tx-account', '#tx-category'].forEach((s) => $(s).addEventListener('change', renderTransactions));
    $('#tx-search').addEventListener('input', renderTransactions);
    document.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.tx) recategorize(t.dataset.tx, t.value);
      else if (t.dataset.budget) { S.settings.budget[t.dataset.budget] = +t.value || 0; save(); renderAll(true); }
      else if (t.dataset.set) { setPath(t.dataset.set, t.value); save(); renderAll(true); }
      else if (t.dataset.flow) { S.settings.flow[t.dataset.flow] = t.dataset.flow === 'savings1Transfer' ? +t.value || 0 : t.value; save(); renderAll(true); }
      else if (t.dataset.acct) { S.accounts[t.dataset.acct].name = t.value; save(); renderAll(true); }
    });
    $('#bva').addEventListener('click', (e) => {
      const row = e.target.closest('.bva-row'); if (!row) return;
      document.querySelector('#tabs button[data-tab=transactions]').click();
      $('#tx-month').value = curMonth; $('#tx-account').value = ''; $('#tx-category').value = row.dataset.cat; $('#tx-search').value = '';
      renderTransactions();
    });
    $('#recurring-table').addEventListener('click', (e) => {
      const k = e.target.dataset.cancel; if (!k) return;
      const c = S.settings.cancelled;
      S.settings.cancelled = c.includes(k) ? c.filter((x) => x !== k) : [...c, k];
      save(); renderAll(true);
    });
    $('#start-month').addEventListener('change', (e) => { S.settings.startMonth = e.target.value; save(); renderAll(); });
    // tooltips
    const tip = $('#tooltip');
    document.addEventListener('mousemove', (e) => {
      const el = e.target.closest('[data-tip]');
      if (!el) { tip.classList.add('hidden'); return; }
      tip.innerHTML = el.dataset.tip; tip.classList.remove('hidden');
      const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
      tip.style.left = x + 'px'; tip.style.top = (e.clientY + 14) + 'px';
    });
    // import
    const drop = $('#drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => handleFiles([...e.dataTransfer.files]));
    $('#file-input').addEventListener('change', (e) => { handleFiles([...e.target.files]); e.target.value = ''; });
    $('#stmt-table').addEventListener('click', (e) => {
      const id = e.target.dataset.delstmt; if (!id) return;
      if (!confirm('Remove this statement and its transactions?')) return;
      S.statements = S.statements.filter((s) => s.id !== id); S.transactions = S.transactions.filter((t) => t.statementId !== id);
      save(); renderAll();
    });
    $('#btn-export').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `macks-money-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    $('#restore-input').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data || !Array.isArray(data.transactions)) throw new Error('Not a backup file');
        if (S.transactions.length && !confirm('Replace the data currently in this browser with the backup?')) return;
        localStorage.setItem(KEY, JSON.stringify(data)); load(); curMonth = null; renderAll();
        $('#import-log').innerHTML = `<div>✅ Restored ${data.transactions.length} transactions from ${esc(f.name)}</div>`;
      } catch (err) { alert('Could not restore: ' + err.message); }
      e.target.value = '';
    });
    $('#btn-clear').addEventListener('click', () => {
      if (!confirm('Erase ALL data from this browser? (Download a backup first!)')) return;
      localStorage.removeItem(KEY); load(); curMonth = null; renderAll();
    });
  }

  load(); wire(); renderAll();
  window.__macksMoney = { get state() { return S; }, monthData, coverage };
})();
