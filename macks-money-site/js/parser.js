/* Statement parser — runs entirely in the browser (and in Node for testing).
 * Supports: USAA bank statements (savings / checking), USAA Visa statements,
 * and generic CSV exports (Date, Description, Amount columns).
 * Amount convention: negative = money leaving the account, positive = money coming in.
 */
(function (root) {
  'use strict';

  const money = (s) => parseFloat(String(s).replace(/[$,\s]/g, ''));
  const r2 = (n) => Math.round(n * 100) / 100;

  // ---------- PDF -> text lines (uses pdf.js) ----------
  async function pdfToLines(pdfjsLib, data) {
    const doc = await pdfjsLib.getDocument({ data }).promise;
    const lines = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const rows = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const y = it.transform[5], x = it.transform[4];
        let row = rows.find((r) => Math.abs(r.y - y) < 2.5);
        if (!row) { row = { y, items: [] }; rows.push(row); }
        row.items.push({ x, s: it.str });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const row of rows) {
        row.items.sort((a, b) => a.x - b.x);
        lines.push(row.items.map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim());
      }
      lines.push('<<PAGE BREAK>>');
    }
    return lines;
  }

  // ---------- helpers ----------
  function yearFor(mm, periodStart, periodEnd) {
    // Pick the year so that the date falls inside (or right next to) the statement period.
    const m = parseInt(mm, 10);
    const sy = periodStart.getFullYear(), ey = periodEnd.getFullYear();
    if (sy === ey) return sy;
    return m >= periodStart.getMonth() + 1 ? sy : ey;
  }
  const iso = (y, mm, dd) => `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  function parseUSDate(s) { // 10/31/2026 or 10/31/26
    const [m, d, y] = s.split('/').map(Number);
    return new Date(y < 100 ? 2000 + y : y, m - 1, d);
  }

  // ---------- USAA bank statement (savings / checking) ----------
  const BANK_NOISE = [
    /^0( 0)?$/, /^Online: usaa\.com/i, /^\d{9} \d+-\d+$/, /^Page \d+ of \d+/i, /^USAA (SAVINGS|CLASSIC CHECKING|.*CHECKING|.*SAVINGS)$/i,
    /^for Account Number/i, /^Statement Period/i, /^Transactions \(continued\)/i, /^Date Description/i, /^<<PAGE BREAK>>$/,
  ];

  function parseUSAABank(lines, text) {
    const acct = (text.match(/Account Number:\s*(\d+)/) || [])[1];
    const per = text.match(/Statement Period:\s*(\d\d\/\d\d\/\d{4}) to (\d\d\/\d\d\/\d{4})/);
    if (!acct || !per) throw new Error('Could not find account number / statement period');
    const start = parseUSDate(per[1]), end = parseUSDate(per[2]);
    const isChecking = /CHECKING/i.test(text.slice(0, 2000));
    const begin = money((text.match(/Beginning Balance \$([\d,]+\.\d\d)/) || [])[1]);
    const ending = money((text.match(/Ending Balance \$([\d,]+\.\d\d)/) || [])[1]);

    const txs = [];
    let inTx = false, prevBal = begin, cur = null;
    const txRe = /^(\d\d)\/(\d\d) (.*?) \$([\d,]+\.\d\d) \$([\d,]+\.\d\d)$/;
    for (const raw of lines) {
      const line = raw.trim();
      if (!inTx) { if (/^Transactions$/.test(line)) inTx = true; continue; }
      if (/^Interest Paid Information/i.test(line) || /^\d\d\/\d\d Ending Balance/.test(line)) break;
      if (/^\d\d\/\d\d Beginning Balance/.test(line)) continue;
      const m = line.match(txRe);
      if (m) {
        const amt = money(m[4]), bal = money(m[5]);
        let signed = r2(bal - prevBal);
        if (Math.abs(Math.abs(signed) - amt) > 0.011) {
          // Fallback if the running balance can't tell us (shouldn't happen)
          signed = /DEP|CREDIT|\bCR\b|TRANSFER IN|INTEREST PAID/i.test(m[3]) ? amt : -amt;
        }
        prevBal = bal;
        cur = { date: iso(yearFor(m[1], start, end), m[1], m[2]), raw: m[3], detail: [], amount: signed, balance: bal };
        txs.push(cur);
        continue;
      }
      if (BANK_NOISE.some((re) => re.test(line))) continue;
      if (cur && cur.detail.length < 3) cur.detail.push(line);
    }
    for (const t of txs) {
      t.description = [t.raw, ...t.detail].join(' | ');
      delete t.raw; delete t.detail;
    }
    return {
      source: 'usaa-bank', accountType: isChecking ? 'checking' : 'savings', account: acct.slice(-4),
      periodStart: iso(start.getFullYear(), start.getMonth() + 1, start.getDate()),
      periodEnd: iso(end.getFullYear(), end.getMonth() + 1, end.getDate()),
      beginBalance: begin, endBalance: ending, transactions: txs,
    };
  }

  // ---------- USAA Visa ----------
  function parseUSAAVisa(lines, text) {
    const acct = (text.match(/XXXX XXXX (\d{4})/) || [])[1];
    const close = (text.match(/Statement Closing Date (\d\d\/\d\d\/\d\d)/) || [])[1];
    if (!acct || !close) throw new Error('Could not find card number / closing date');
    const closeD = parseUSDate(close);
    const startD = new Date(closeD); startD.setDate(startD.getDate() - 32); // cycles are ~30-31 days; a little overlap is harmless
    const newBal = money((text.match(/New Balance \$([\d,]+\.\d\d)/) || [])[1]);
    const prevBal = money((text.match(/Previous Balance \$([\d,]+\.\d\d)/) || [])[1]);
    const txRe = /^(\d\d)\/(\d\d) (\d\d)\/(\d\d) ([A-Z0-9]{15,20}) (.*?) \$([\d,]+\.\d\d)(-)?$/;
    const intRe = /^(\d\d)\/(\d\d) \d\d\/\d\d (Interest Charge on .*?) \$([\d,]+\.\d\d)$/;
    const feeRe = /^(\d\d)\/(\d\d) \d\d\/\d\d (?:[A-Z0-9]{15,20} )?(.*FEE.*?) \$([\d,]+\.\d\d)$/i;
    const seen = new Set();
    const txs = [];
    for (const line of lines) {
      let m = line.match(txRe);
      if (m) {
        if (seen.has(m[5])) continue; // reference numbers are unique
        seen.add(m[5]);
        const amt = money(m[7]);
        txs.push({
          date: iso(yearFor(m[1], startD, closeD), m[1], m[2]),
          description: m[6].trim(), amount: m[8] ? amt : -amt, ref: m[5],
        });
        continue;
      }
      m = line.match(intRe) || line.match(feeRe);
      if (m && money(m[4]) > 0) {
        txs.push({ date: iso(yearFor(m[1], startD, closeD), m[1], m[2]), description: m[3], amount: -money(m[4]) });
      }
    }
    return {
      source: 'usaa-visa', accountType: 'credit', account: acct,
      periodStart: iso(startD.getFullYear(), startD.getMonth() + 1, startD.getDate()),
      periodEnd: iso(closeD.getFullYear(), closeD.getMonth() + 1, closeD.getDate()),
      beginBalance: prevBal, endBalance: newBal, transactions: txs,
    };
  }

  function parseStatementLines(lines) {
    const text = lines.join('\n');
    if (/USAA/i.test(text) && /Statement Closing Date/.test(text) && /XXXX XXXX/.test(text)) return parseUSAAVisa(lines, text);
    if (/USAA/i.test(text) && /Statement Period:/.test(text)) return parseUSAABank(lines, text);
    throw new Error('Unrecognised statement format (supported: USAA savings, checking, Visa PDFs or CSV).');
  }

  // ---------- CSV (generic: needs Date + Description + Amount, or Debit/Credit) ----------
  function splitCSV(line) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out.map((s) => s.trim());
  }
  function parseCSV(text) {
    const rows = text.split(/\r?\n/).filter((l) => l.trim());
    const head = splitCSV(rows[0]).map((h) => h.toLowerCase());
    const col = (...names) => head.findIndex((h) => names.some((n) => h === n || h.includes(n)));
    const di = col('date', 'posted'), de = head.findIndex((h) => h === 'description') >= 0 ? head.findIndex((h) => h === 'description') : col('description', 'payee', 'merchant', 'name');
    const ai = col('amount'), dbi = col('debit'), cri = col('credit');
    if (di < 0 || de < 0 || (ai < 0 && dbi < 0)) throw new Error('CSV needs Date, Description and Amount (or Debit/Credit) columns.');
    const txs = [];
    for (const r of rows.slice(1)) {
      const c = splitCSV(r);
      if (!c[di]) continue;
      let d = c[di];
      if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(d)) { const x = parseUSDate(d); d = iso(x.getFullYear(), x.getMonth() + 1, x.getDate()); }
      let amt;
      if (ai >= 0) amt = money(c[ai].replace(/[()]/g, (p) => (p === '(' ? '-' : '')));
      else amt = (cri >= 0 && c[cri] ? money(c[cri]) : 0) - (c[dbi] ? Math.abs(money(c[dbi])) : 0);
      if (isNaN(amt)) continue;
      txs.push({ date: d.slice(0, 10), description: c[de], amount: r2(amt) });
    }
    txs.sort((a, b) => a.date.localeCompare(b.date));
    return {
      source: 'csv', accountType: null, account: null,
      periodStart: txs.length ? txs[0].date : null, periodEnd: txs.length ? txs[txs.length - 1].date : null,
      transactions: txs,
    };
  }

  const api = { pdfToLines, parseStatementLines, parseCSV };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StatementParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
