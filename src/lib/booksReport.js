// ═══════════════════════════════════════════════════════════════════════════
//  V89 — TaxMate Books: reports the client can customise
//  config = { name, period, from, to, scope: 'all'|'business'|'personal', accounts: [ids] (empty = all),
//             cur: display currency, sections: [section keys in order] }
//  buildReport(config, db, fx, today) → the numbers every section draws.
// ═══════════════════════════════════════════════════════════════════════════
import { periodRange, buckets, flows, sumV, monthStart } from './booksInsights';
import { catOf, balances, isRemit, curOf, KINDS, r2 } from './books';
import { lkrOf, fromLkr, rateOf } from './booksFx';

export const SECTIONS = [
  { key: 'cards', en: 'Summary cards', si: 'සාරාංශය', icon: '🔢' },
  { key: 'insights', en: 'Insights in simple words', si: 'සරල අදහස්', icon: '💡' },
  { key: 'trend', en: 'Income vs spending (bar chart)', si: 'ආදායම / වියදම', icon: '📊' },
  { key: 'categories', en: 'Where the money went (pie)', si: 'වියදම් බෙදීම', icon: '🥧' },
  { key: 'income_mix', en: 'Where the money came from (pie)', si: 'ආදායම් මූලාශ්‍ර', icon: '🍩' },
  { key: 'balance', en: 'Total money over time (line)', si: 'මුළු මුදල', icon: '📈' },
  { key: 'remit', en: 'Money sent home', si: 'ලංකාවට යැවූ මුදල', icon: '🇱🇰' },
  { key: 'budgets', en: 'Budgets this month', si: 'අයවැය', icon: '🎯' },
  { key: 'top', en: 'Biggest expenses', si: 'විශාලම වියදම්', icon: '🧾' },
  { key: 'table', en: 'Category table (by month / day)', si: 'වගුව', icon: '📋' },
  { key: 'tax', en: 'Tax preview & assets (tax year)', si: 'බදු පෙරදසුන', icon: '🧮' },
];
export const DEFAULT_SECTIONS = ['cards', 'insights', 'trend', 'categories', 'balance', 'remit', 'top', 'tax'];
export const defaultReport = (cur = 'LKR') => ({ name: 'My report', period: 'this_month', scope: 'all', accounts: [], cur, sections: DEFAULT_SECTIONS });

/** Ready-made reports a client can start from */
export const TEMPLATES = [
  { name: 'Monthly overview', period: 'this_month', sections: ['cards', 'insights', 'trend', 'categories', 'top'] },
  { name: 'Family budget', period: 'this_month', scope: 'personal', sections: ['cards', 'budgets', 'categories', 'top'] },
  { name: 'Money sent home', period: 'this_ya', sections: ['remit', 'cards', 'balance'] },
  { name: 'Business performance', period: 'last_6', scope: 'business', sections: ['cards', 'trend', 'categories', 'income_mix', 'table'] },
  { name: 'Tax year summary', period: 'this_ya', sections: ['cards', 'trend', 'table', 'tax'] },
];

const GROUP_CAP = 7;   // a pie shows the 7 biggest, the rest is "Other"

export function buildReport(cfg, db, fx, today) {
  const { from, to, group } = periodRange(cfg.period, today, { from: cfg.from, to: cfg.to });
  const cur = cfg.cur || 'LKR';
  const custom = db.settings?.categories || [];
  const accSet = cfg.accounts?.length ? new Set(cfg.accounts) : null;
  const accOk = (e) => !accSet || accSet.has(e.account_id) || (e.to_account_id && accSet.has(e.to_account_id));
  const filter = (e) => accOk(e) && (cfg.scope === 'all' || !cfg.scope || e.scope === cfg.scope);
  const fl = flows(db.entries, from, to, cur, fx, filter);
  const inc = fl.filter((x) => x.kind === 'income'), exp = fl.filter((x) => x.kind === 'expense');
  const B = buckets(from, to, group);
  const inB = (x, b) => x.date >= b.from && x.date <= b.to;

  const trend = B.map((b) => ({ label: b.label, key: b.key, from: b.from, to: b.to, income: r2(sumV(inc.filter((x) => inB(x, b)))), expense: r2(sumV(exp.filter((x) => inB(x, b)))) }));
  const pie = (xs) => {
    const m = {};
    for (const x of xs) m[x.category] = (m[x.category] || 0) + x.v;
    const all = Object.entries(m).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => { const c = catOf(k, custom); return { key: k, label: c.en, si: c.si, emoji: c.emoji, v: r2(v) }; });
    if (all.length <= GROUP_CAP) return all;
    const rest = all.slice(GROUP_CAP - 1);
    return [...all.slice(0, GROUP_CAP - 1), { key: '_other', label: `Other (${rest.length})`, emoji: '•', v: r2(rest.reduce((s, x) => s + x.v, 0)), parts: rest }];
  };

  // total money in the chosen accounts at the end of each bucket (today's rates)
  const accs = db.accounts.filter((a) => !accSet || accSet.has(a.id)).filter((a) => cfg.scope === 'all' || !cfg.scope || a.scope === cfg.scope);
  const balanceSeries = B.map((b) => {
    const bal = balances(accs, db.entries, b.to);
    const total = accs.reduce((s, a) => s + (curOf(a) === cur ? bal[a.id] : fromLkr(bal[a.id] * (rateOf(fx, curOf(a)) || 0), cur, fx)), 0);
    return { label: b.label, key: b.key, v: r2(total) };
  });

  // money sent home in the period
  const remitList = db.entries.filter((e) => e.entry_date >= from && e.entry_date <= to && accOk(e) && isRemit(e, db.accounts));
  const remit = B.map((b) => {
    const xs = remitList.filter((e) => e.entry_date >= b.from && e.entry_date <= b.to);
    return { label: b.label, key: b.key, lkr: r2(xs.reduce((s, e) => s + (Number(e.to_amount) || lkrOf(e)), 0)), sentBy: xs.reduce((m, e) => ({ ...m, [e.currency]: (m[e.currency] || 0) + Number(e.amount) }), {}) };
  });
  const remitTot = { lkr: r2(remitList.reduce((s, e) => s + (Number(e.to_amount) || lkrOf(e)), 0)), count: remitList.length, fees: r2(remitList.reduce((s, e) => s + (Number(e.fee) || 0) * (Number(e.fx_rate) || 1), 0)), by: {} };
  for (const e of remitList) {
    const c = e.currency || 'LKR', o = (remitTot.by[c] ||= { sent: 0, lkr: 0 });
    o.sent += Number(e.amount); o.lkr += Number(e.to_amount) || lkrOf(e);
  }
  for (const o of Object.values(remitTot.by)) o.avg = o.sent ? o.lkr / o.sent : null;

  const top = exp.filter((x) => x.e.kind === 'expense').sort((a, b) => b.v - a.v).slice(0, 8);

  // table: category × bucket (max 14 columns → months / weeks)
  const tGroup = B.length > 14 ? (group === 'day' ? 'week' : 'month') : group;
  const TB = tGroup === group ? B : buckets(from, to, tGroup);
  const tableRows = (xs, kind) => {
    const keys = [...new Set(xs.map((x) => x.category))];
    return keys.map((k) => { const c = catOf(k, custom); const vals = TB.map((b) => r2(sumV(xs.filter((x) => x.category === k && inB(x, b))))); return { kind, key: k, label: c.en, emoji: c.emoji, vals, total: r2(vals.reduce((a, b2) => a + b2, 0)) }; })
      .sort((a, b) => b.total - a.total);
  };

  const income = r2(sumV(inc)), expense = r2(sumV(exp));
  const days = Math.max(1, Math.round((Date.parse(`${to < today ? to : today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1);
  return {
    from, to, group, cur, buckets: B,
    cards: { income, expense, net: r2(income - expense), rate: income > 0 ? (income - expense) / income : null, perDay: r2(expense / days), count: fl.length, remit: remitTot.lkr },
    trend, categories: pie(exp), incomeMix: pie(inc), balance: balanceSeries, remit, remitTot, top,
    table: { cols: TB.map((b) => b.label), income: tableRows(inc, 'income'), expense: tableRows(exp, 'expense') },
    mixed: fl.some((x) => (x.e.currency || 'LKR') !== cur),
    accounts: accs,
    kinds: KINDS,
    monthStart: monthStart(today),
  };
}
