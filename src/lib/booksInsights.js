// ═══════════════════════════════════════════════════════════════════════════
//  V89 — TaxMate Books: daily-use helpers
//  streak · periods · budgets · savings goals · repeating entries · insights in simple words (EN + SI)
//  Everything here is pure (no database) so it can be unit-tested.
//  settings.data: { budgets: [{ id, category, amount, currency }], goals: [{ id, name, emoji, target, currency,
//    account_ids: [], saved: '', by: 'YYYY-MM-DD' }], recurring: [{ id, every: 'month'|'week', day, next, active, template }],
//    checkins: ['YYYY-MM-DD'], reminders: { daily, hour, monthly, tz }, display_currency, reports: [...] }
// ═══════════════════════════════════════════════════════════════════════════
import { lkrOf, feeLkr, fromLkr, valueIn, money, rateOf } from './booksFx';
import { catOf, balances, isRemit, curOf, r2 } from './books';

const DAY = 86400000;
export const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const monthStart = (iso) => `${iso.slice(0, 7)}-01`;
export const monthEnd = (iso) => { const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
export const addMonths = (iso, n, day) => {
  const [y, m] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day || Number(iso.slice(8, 10)), last));
  return t.toISOString().slice(0, 10);
};
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (iso, long) => `${MON[Number(iso.slice(5, 7)) - 1]}${long ? ` ${iso.slice(0, 4)}` : ''}`;
export const newId = () => Math.random().toString(36).slice(2, 10);

/** Local date of a timestamp in a time zone (default the browser's) */
export function localDay(ts, tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts)); }
  catch { return String(ts).slice(0, 10); }
}
export const browserTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Colombo'; } catch { return 'Asia/Colombo'; } };

// ─── Streak: days in a row with something recorded (or "no spending today" ticked) ──
export function streak(entries, checkins = [], today, tz) {
  const days = new Set(checkins);
  for (const e of entries) { if (e.created_at) days.add(localDay(e.created_at, tz)); }
  const has = (d) => days.has(d);
  let d = has(today) ? today : addDays(today, -1);
  let n = 0;
  while (has(d)) { n += 1; d = addDays(d, -1); }
  // best streak in the last year
  let best = 0, run = 0;
  for (let i = 365; i >= 0; i -= 1) { if (has(addDays(today, -i))) { run += 1; best = Math.max(best, run); } else run = 0; }
  const last7 = Array.from({ length: 7 }, (_, i) => { const x = addDays(today, i - 6); return { day: x, done: has(x) }; });
  return { days: n, today: has(today), best, last7 };
}

// ─── Periods for reports ─────────────────────────────────
export const PERIODS = [
  ['this_month', 'This month'], ['last_month', 'Last month'], ['last_3', 'Last 3 months'], ['last_6', 'Last 6 months'],
  ['this_ya', 'This tax year'], ['last_ya', 'Last tax year'], ['this_year', 'This calendar year'], ['custom', 'Custom dates'],
];
const yaStartOf = (iso) => { const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)); return `${m >= 4 ? y : y - 1}-04-01`; };
export function periodRange(p, today, custom = {}) {
  switch (p) {
    case 'this_month': return { from: monthStart(today), to: today, group: 'day' };
    case 'last_month': { const s = addMonths(monthStart(today), -1, 1); return { from: s, to: monthEnd(s), group: 'day' }; }
    case 'last_3': return { from: addMonths(monthStart(today), -2, 1), to: today, group: 'month' };
    case 'last_6': return { from: addMonths(monthStart(today), -5, 1), to: today, group: 'month' };
    case 'this_ya': return { from: yaStartOf(today), to: today, group: 'month' };
    case 'last_ya': { const s = addMonths(yaStartOf(today), -12, 1); return { from: s, to: addDays(yaStartOf(today), -1), group: 'month' }; }
    case 'this_year': return { from: `${today.slice(0, 4)}-01-01`, to: today, group: 'month' };
    default: {
      const from = custom.from || monthStart(today), to = custom.to || today;
      return { from, to, group: daysBetween(from, to) > 62 ? 'month' : daysBetween(from, to) > 21 ? 'week' : 'day' };
    }
  }
}
/** Buckets between two dates: [{ key, from, to, label }] */
export function buckets(from, to, group) {
  const out = [];
  if (group === 'month') {
    for (let s = monthStart(from); s <= to; s = addMonths(s, 1, 1)) out.push({ key: s.slice(0, 7), from: s < from ? from : s, to: monthEnd(s) > to ? to : monthEnd(s), label: monthLabel(s, s.slice(0, 4) !== to.slice(0, 4)) });
  } else if (group === 'week') {
    for (let s = from; s <= to; s = addDays(s, 7)) { const e = addDays(s, 6) > to ? to : addDays(s, 6); out.push({ key: s, from: s, to: e, label: `${Number(s.slice(8, 10))} ${monthLabel(s)}` }); }
  } else {
    for (let s = from; s <= to; s = addDays(s, 1)) out.push({ key: s, from: s, to: s, label: String(Number(s.slice(8, 10))) });
  }
  return out;
}

// ─── Flows for a period, in one display currency ─────────
/** Spending and income lines (fees included as spending), converted to cur. filter(e) narrows (scope / accounts). */
export function flows(entries, from, to, cur, fx, filter = () => true) {
  const out = [];
  for (const e of entries) {
    if (e.entry_date < from || e.entry_date > to || !filter(e)) continue;
    if (e.kind === 'income' || e.kind === 'expense') out.push({ e, kind: e.kind, category: e.category, date: e.entry_date, v: valueIn(e, cur, fx), lkr: lkrOf(e) });
    if (e.kind === 'transfer' && Number(e.fee) > 0) {
      const lk = feeLkr(e);
      out.push({ e, kind: 'expense', category: 'transfer_fee', date: e.entry_date, v: e.currency === cur ? Number(e.fee) : fromLkr(lk, cur, fx), lkr: lk });
    }
  }
  return out;
}
export const sumV = (xs) => xs.reduce((s, x) => s + x.v, 0);

// ─── Budgets (monthly, per spending category) ────────────
export function budgetStatus(budgets = [], entries, today, fx, custom = []) {
  const from = monthStart(today);
  const dim = Number(monthEnd(today).slice(8, 10)), dayN = Number(today.slice(8, 10));
  return budgets.filter((b) => Number(b.amount) > 0).map((b) => {
    const cur = b.currency || 'LKR';
    const spent = sumV(flows(entries, from, today, cur, fx).filter((x) => x.kind === 'expense' && x.category === b.category));
    const pct = spent / Number(b.amount);
    const pace = dayN / dim;                       // share of the month gone
    const state = pct >= 1 ? 'over' : pct > pace + 0.15 && pct >= 0.5 ? 'fast' : 'ok';
    return { ...b, cur, spent: r2(spent), left: r2(Number(b.amount) - spent), pct, pace, state, cat: catOf(b.category, custom) };
  }).sort((a, b) => b.pct - a.pct);
}

// ─── Savings goals ───────────────────────────────────────
export function goalStatus(goals = [], accounts, entries, today, fx) {
  const bal = balances(accounts, entries, today);
  return goals.map((g) => {
    const cur = g.currency || 'LKR';
    let saved = Number(String(g.saved ?? '').replace(/,/g, '')) || 0;
    for (const id of g.account_ids || []) {
      const a = accounts.find((x) => x.id === id);
      if (!a) continue;
      const native = bal[id] || 0, ac = curOf(a);
      saved += ac === cur ? native : fromLkr(native * (rateOf(fx, ac) || 0), cur, fx);
    }
    const target = Number(g.target) || 0;
    const pct = target ? Math.max(0, saved / target) : 0;
    let perMonth = null;
    if (g.by && g.by > today && target > saved) { const months = Math.max(1, daysBetween(today, g.by) / 30.44); perMonth = (target - saved) / months; }
    return { ...g, cur, saved: r2(saved), target, pct, perMonth, done: target > 0 && saved >= target };
  });
}

// ─── Repeating entries ───────────────────────────────────
/** next date after `from` for a rule { every: 'month'|'week'|'year', day } */
export function nextDate(rule, from) {
  if (rule.every === 'week') return addDays(from, 7);
  if (rule.every === 'year') return addMonths(from, 12, Number(rule.day) || Number(from.slice(8, 10)));
  return addMonths(from, 1, Number(rule.day) || Number(from.slice(8, 10)));
}
export const recurringDue = (recurring = [], today) => recurring.filter((r) => r.active !== false && r.next && r.next <= today).sort((a, b) => a.next.localeCompare(b.next));
export const recurringSoon = (recurring = [], today, days = 3) => recurring.filter((r) => r.active !== false && r.next > today && r.next <= addDays(today, days));
export const EVERY = { month: 'Every month', week: 'Every week', year: 'Every year' };

// ─── Insights in simple words ────────────────────────────
/**
 * → [{ icon, en, si, tone: 'good'|'warn'|'info' }] — at most `max`, most useful first.
 * cur = the client's display currency (KRW for a worker in Korea).
 */
export function insights({ entries, accounts, settings = {}, fx, cur = 'LKR', today, custom = [], max = 5 }) {
  const out = [];
  const m0 = monthStart(today), dayN = Number(today.slice(8, 10));
  const pm0 = addMonths(m0, -1, 1);
  const pmSame = addDays(pm0, Math.min(dayN, Number(monthEnd(pm0).slice(8, 10))) - 1);
  const thisM = flows(entries, m0, today, cur, fx), lastSame = flows(entries, pm0, pmSame, cur, fx), lastFull = flows(entries, pm0, monthEnd(pm0), cur, fx);
  const spend = sumV(thisM.filter((x) => x.kind === 'expense')), spendLast = sumV(lastSame.filter((x) => x.kind === 'expense'));
  const inc = sumV(thisM.filter((x) => x.kind === 'income'));
  const fmt = (v) => money(v, cur);

  // 1. nothing recorded lately
  const lastEntry = entries.reduce((m, e) => (e.created_at && e.created_at > m ? e.created_at : m), '');
  if (entries.length && lastEntry) {
    const gap = daysBetween(localDay(lastEntry), today);
    if (gap >= 3) out.push({ icon: '⏰', tone: 'warn', w: 9, en: `Nothing recorded for ${gap} days — add what you spent so your books stay right.`, si: `දින ${gap}ක් කිසිවක් සටහන් කර නැත — වියදම් ඇතුළත් කරන්න.` });
  }
  // 2. spending vs last month (same days)
  if (spend > 0 && spendLast > 0) {
    const ch = (spend - spendLast) / spendLast;
    if (Math.abs(ch) >= 0.1) out.push(ch > 0
      ? { icon: '📈', tone: 'warn', w: 7, en: `You spent ${Math.round(ch * 100)}% more this month than by this day last month (${fmt(spend)} vs ${fmt(spendLast)}).`, si: `පසුගිය මාසයේ මේ දිනට වඩා ${Math.round(ch * 100)}% වැඩියෙන් වියදම් කර ඇත.` }
      : { icon: '👏', tone: 'good', w: 7, en: `Well done — you spent ${Math.round(-ch * 100)}% less than by this day last month.`, si: `හොඳයි — පසුගිය මාසයට වඩා ${Math.round(-ch * 100)}% අඩුවෙන් වියදම් කර ඇත.` });
  }
  // 3. biggest spending category this month
  const byCat = {};
  for (const x of thisM.filter((y) => y.kind === 'expense')) byCat[x.category] = (byCat[x.category] || 0) + x.v;
  const top = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
  if (top && spend > 0 && Object.keys(byCat).length > 1) {
    const c = catOf(top[0], custom);
    out.push({ icon: c.emoji || '🧾', tone: 'info', w: 5, en: `${c.en} is your biggest spending this month: ${fmt(top[1])} (${Math.round((top[1] / spend) * 100)}% of all spending).`, si: `මේ මාසයේ වැඩිම වියදම: ${c.si || c.en} — ${Math.round((top[1] / spend) * 100)}%.` });
  }
  // 4. a category much higher than its 3-month average
  for (const [k, v] of Object.entries(byCat)) {
    const prev = [1, 2, 3].map((i) => { const s = addMonths(m0, -i, 1); return sumV(flows(entries, s, monthEnd(s), cur, fx).filter((x) => x.kind === 'expense' && x.category === k)); });
    const avg = prev.reduce((a, b) => a + b, 0) / 3;
    if (avg > 0 && v > avg * 1.4 && v - avg > (cur === 'KRW' ? 50000 : cur === 'LKR' ? 5000 : 50)) {
      const c = catOf(k, custom);
      out.push({ icon: '🔎', tone: 'warn', w: 6, en: `${c.en} is ${fmt(v)} so far — higher than your usual ${fmt(avg)} a month.`, si: `${c.si || c.en} සාමාන්‍යයට වඩා වැඩියි (${fmt(v)}).` });
      break;
    }
  }
  // 5. saving this month
  if (inc > 0) {
    const rate = (inc - spend) / inc;
    out.push(rate >= 0
      ? { icon: '💰', tone: 'good', w: 6, en: `You kept ${Math.round(rate * 100)}% of this month's income (${fmt(inc - spend)}).`, si: `මේ මාසයේ ආදායමෙන් ${Math.round(rate * 100)}%ක් ඉතිරි කර ඇත.` }
      : { icon: '⚠️', tone: 'warn', w: 8, en: `Spending is ${fmt(spend - inc)} more than income this month.`, si: `මේ මාසයේ වියදම ආදායමට වඩා ${fmt(spend - inc)} වැඩියි.` });
  }
  // 6. money sent home + today's rate vs your average
  const foreign = [...new Set(accounts.filter((a) => curOf(a) !== 'LKR').map(curOf))];
  for (const fc of foreign.slice(0, 2)) {
    const yr0 = addMonths(m0, -11, 1);
    const sent = entries.filter((e) => e.entry_date >= yr0 && e.currency === fc && isRemit(e, accounts));
    const now = rateOf(fx, fc);
    if (sent.length && now) {
      const amt = sent.reduce((s, e) => s + Number(e.amount), 0), avg = sent.reduce((s, e) => s + lkrOf(e), 0) / amt;
      const diff = (now - avg) / avg;
      if (Math.abs(diff) >= 0.01) out.push(diff > 0
        ? { icon: '🇱🇰', tone: 'good', w: 6, en: `Today's ${fc} rate (Rs. ${now.toFixed(now < 1 ? 4 : 2)}) is ${(diff * 100).toFixed(1)}% better than your average when sending money home.`, si: `අද ${fc} අනුපාතය ඔබේ සාමාන්‍යයට වඩා ${(diff * 100).toFixed(1)}% හොඳයි.` }
        : { icon: '🇱🇰', tone: 'info', w: 4, en: `Today's ${fc} rate is ${(-diff * 100).toFixed(1)}% lower than your average — if you can wait, you may get more rupees later.`, si: `අද ${fc} අනුපාතය ඔබේ සාමාන්‍යයට වඩා අඩුයි.` });
      const mSent = sent.filter((e) => e.entry_date >= m0);
      if (mSent.length) out.push({ icon: '✈️', tone: 'info', w: 5, en: `Sent home this month: ${money(mSent.reduce((s, e) => s + Number(e.amount), 0), fc)} → Rs. ${Math.round(mSent.reduce((s, e) => s + Number(e.to_amount || lkrOf(e)), 0)).toLocaleString('en-US')}.`, si: `මේ මාසයේ ලංකාවට යැවූ මුදල.` });
    }
  }
  // 7. budgets
  for (const b of budgetStatus(settings.budgets, entries, today, fx, custom).slice(0, 2)) {
    if (b.state === 'over') out.push({ icon: '🚨', tone: 'warn', w: 9, en: `${b.cat.en} budget is over by ${money(-b.left, b.cur)}.`, si: `${b.cat.si || b.cat.en} අයවැය ඉක්මවා ඇත.` });
    else if (b.state === 'fast') out.push({ icon: '🐢', tone: 'warn', w: 7, en: `${b.cat.en}: ${Math.round(b.pct * 100)}% of the budget used and the month is ${Math.round(b.pace * 100)}% gone — slow down a little.`, si: `${b.cat.si || b.cat.en} අයවැයෙන් ${Math.round(b.pct * 100)}% දැනටමත් වියදම් වී ඇත.` });
  }
  // 8. goals
  for (const g of goalStatus(settings.goals, accounts, entries, today, fx)) {
    if (g.done) out.push({ icon: '🎉', tone: 'good', w: 8, en: `Goal reached: ${g.name}! ${money(g.saved, g.cur)} saved.`, si: `ඉලක්කය සපුරා ඇත: ${g.name}!` });
    else if (g.pct >= 0.75) out.push({ icon: '🎯', tone: 'good', w: 5, en: `${g.name}: ${Math.round(g.pct * 100)}% there — ${money(g.target - g.saved, g.cur)} to go.`, si: `${g.name}: ${Math.round(g.pct * 100)}% සම්පූර්ණයි.` });
  }
  // 9. repeating entries coming up
  const soon = recurringSoon(settings.recurring, today, 3);
  if (soon.length) out.push({ icon: '🔁', tone: 'info', w: 4, en: `Coming up: ${soon.map((r) => catOf(r.template?.category, custom).en).join(', ')} (${soon[0].next}).`, si: 'ඉදිරියේදී එන පුනරාවර්තන ගනුදෙනු.' });
  // 10. last month in one line (first days of the month)
  if (dayN <= 5 && lastFull.length) {
    const li = sumV(lastFull.filter((x) => x.kind === 'income')), le = sumV(lastFull.filter((x) => x.kind === 'expense'));
    out.push({ icon: '📊', tone: 'info', w: 6, en: `${monthLabel(pm0, true)}: income ${fmt(li)}, spent ${fmt(le)} — ${li >= le ? `saved ${fmt(li - le)}` : `over by ${fmt(le - li)}`}.`, si: `${monthLabel(pm0, true)} සාරාංශය.` });
  }
  return out.sort((a, b) => b.w - a.w).slice(0, max);
}
