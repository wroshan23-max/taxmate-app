// ═══════════════════════════════════════════════════════════════════════════
//  V89 — TaxMate Books: currencies and exchange rates
//  Rates are "Rs. per 1 unit" (LKR = 1). The database keeps one row of daily rates (fx_rates,
//  filled by the fx-rates Edge Function); books_rates() returns the ones a client needs.
// ═══════════════════════════════════════════════════════════════════════════
import { supabase } from './supabase';

// Currencies offered for accounts — Korea first (most TaxMate clients abroad), then the Gulf, then others
export const CURRENCIES = {
  LKR: { flag: '🇱🇰', sym: 'Rs.', en: 'Sri Lankan rupee', dp: 2 },
  KRW: { flag: '🇰🇷', sym: '₩', en: 'Korean won', dp: 0 },
  USD: { flag: '🇺🇸', sym: '$', en: 'US dollar', dp: 2 },
  EUR: { flag: '🇪🇺', sym: '€', en: 'Euro', dp: 2 },
  GBP: { flag: '🇬🇧', sym: '£', en: 'British pound', dp: 2 },
  JPY: { flag: '🇯🇵', sym: '¥', en: 'Japanese yen', dp: 0 },
  AED: { flag: '🇦🇪', sym: 'AED', en: 'UAE dirham', dp: 2 },
  QAR: { flag: '🇶🇦', sym: 'QAR', en: 'Qatari riyal', dp: 2 },
  SAR: { flag: '🇸🇦', sym: 'SAR', en: 'Saudi riyal', dp: 2 },
  KWD: { flag: '🇰🇼', sym: 'KWD', en: 'Kuwaiti dinar', dp: 3 },
  OMR: { flag: '🇴🇲', sym: 'OMR', en: 'Omani rial', dp: 3 },
  BHD: { flag: '🇧🇭', sym: 'BHD', en: 'Bahraini dinar', dp: 3 },
  ILS: { flag: '🇮🇱', sym: '₪', en: 'Israeli shekel', dp: 2 },
  AUD: { flag: '🇦🇺', sym: 'A$', en: 'Australian dollar', dp: 2 },
  NZD: { flag: '🇳🇿', sym: 'NZ$', en: 'New Zealand dollar', dp: 2 },
  CAD: { flag: '🇨🇦', sym: 'C$', en: 'Canadian dollar', dp: 2 },
  SGD: { flag: '🇸🇬', sym: 'S$', en: 'Singapore dollar', dp: 2 },
  MYR: { flag: '🇲🇾', sym: 'RM', en: 'Malaysian ringgit', dp: 2 },
  INR: { flag: '🇮🇳', sym: '₹', en: 'Indian rupee', dp: 2 },
  CNY: { flag: '🇨🇳', sym: 'CN¥', en: 'Chinese yuan', dp: 2 },
  CHF: { flag: '🇨🇭', sym: 'CHF', en: 'Swiss franc', dp: 2 },
  MVR: { flag: '🇲🇻', sym: 'MVR', en: 'Maldivian rufiyaa', dp: 2 },
};
export const CURRENCY_CODES = Object.keys(CURRENCIES);
export const curInfo = (c) => CURRENCIES[c] || { flag: '💱', sym: c, en: c, dp: 2 };

const rnd = (n, dp) => { const f = 10 ** dp; return Math.round((Number(n) + Number.EPSILON) * f) / f; };

/** "₩1,250,000" · "Rs. 12,500" · "AED 120.50" — dp follows the currency (won has no decimals) */
export function money(n, cur = 'LKR', { dp, sign = false, short = false } = {}) {
  const c = curInfo(cur);
  const v = Number(n) || 0;
  const d = dp ?? (short ? 0 : c.dp);
  let body;
  if (short && Math.abs(v) >= 1e6) body = `${rnd(Math.abs(v) / 1e6, 1).toLocaleString('en-US')}M`;
  else if (short && Math.abs(v) >= 1e4) body = `${rnd(Math.abs(v) / 1e3, 0).toLocaleString('en-US')}k`;
  else body = rnd(Math.abs(v), d).toLocaleString('en-US', { minimumFractionDigits: short ? 0 : Math.min(d, 2), maximumFractionDigits: d });
  const sp = /[A-Za-z.]$/.test(c.sym) ? ' ' : '';
  const pre = v < 0 ? '−' : sign && v > 0 ? '+' : '';
  return `${pre}${c.sym}${sp}${body}`;
}
/** plain number for a currency, no symbol */
export const num0 = (n, cur = 'LKR') => rnd(Number(n) || 0, curInfo(cur).dp).toLocaleString('en-US', { maximumFractionDigits: curInfo(cur).dp });

/** A readable rate: "1 KRW = Rs. 0.2174" (small units) or "1 USD = Rs. 296.40" */
export function rateText(cur, rate) {
  if (!rate || cur === 'LKR') return '';
  const r = Number(rate);
  return `1 ${cur} = Rs. ${r < 1 ? r.toFixed(4) : r < 10 ? r.toFixed(3) : r.toFixed(2)}`;
}
/** For won and yen people think "Rs. per 1,000" too */
export function rateHint(cur, rate) {
  if (!rate || cur === 'LKR') return '';
  const r = Number(rate);
  return r < 1 ? `1,000 ${cur} = Rs. ${(r * 1000).toFixed(2)}` : `Rs. 1,000 = ${cur} ${(1000 / r).toFixed(2)}`;
}

/** Rupees of an entry (the stored amount_lkr, or amount × rate) */
export const lkrOf = (e) => (e.amount_lkr != null ? Number(e.amount_lkr) : rnd((Number(e.amount) || 0) * (Number(e.fx_rate) || 1), 2));
/** Transfer fee in rupees */
export const feeLkr = (e) => rnd((Number(e.fee) || 0) * (Number(e.fx_rate) || 1), 2);

/**
 * fx = { latest: { KRW: 0.2174, … }, days: { '2027-03-31': { KRW: … } }, latest_day, fetched_at }
 * rateOf(fx, 'KRW', '2027-03-31') → the rate for that day if loaded, else the latest. LKR → 1.
 */
export function rateOf(fx, cur, day) {
  if (!cur || cur === 'LKR') return 1;
  const d = day && fx?.days?.[day]?.[cur];
  return Number(d || fx?.latest?.[cur]) || null;
}
/** Rupees → display currency (at the latest rate unless a day is given) */
export function fromLkr(lkr, cur, fx, day) {
  if (!cur || cur === 'LKR') return Number(lkr) || 0;
  const r = rateOf(fx, cur, day);
  return r ? (Number(lkr) || 0) / r : 0;
}
/** Value of an entry in the display currency: its own amount when it is already in that currency */
export function valueIn(e, cur, fx) {
  if (e.currency === cur) return Number(e.amount) || 0;
  return fromLkr(lkrOf(e), cur, fx);
}

// ─── Loading ─────────────────────────────────────────────
let refreshTried = 0;
/** Rates for these currencies (latest + the given days). Asks the server to refresh when they are a day old. */
export async function loadRates(curs = [], days = []) {
  const want = [...new Set(curs.filter((c) => c && c !== 'LKR'))];
  if (!want.length) return { latest: {}, days: {}, latest_day: null };
  const get = async () => {
    const { data, error } = await supabase.rpc('books_rates', { p_curs: want, p_days: [...new Set(days.filter(Boolean))] });
    if (error) throw new Error(/books_rates|schema cache/.test(error.message) ? 'Run the V89 script (multi-currency) in Supabase first.' : error.message);
    return data || { latest: {}, days: {} };
  };
  let fx = await get();
  const old = !fx.fetched_at || Date.now() - Date.parse(fx.fetched_at) > 20 * 3600 * 1000;
  if (old && Date.now() - refreshTried > 10 * 60 * 1000) {
    refreshTried = Date.now();
    try { const { data } = await supabase.functions.invoke('fx-rates', { body: { action: 'refresh' } }); if (data?.fresh) fx = await get(); } catch { /* function not deployed yet — the stored rates are used */ }
  }
  return fx;
}
/** One rate for a day (entry form default) */
export async function rateFor(cur, day) {
  if (!cur || cur === 'LKR') return 1;
  const { data, error } = await supabase.rpc('books_fx', { p_cur: cur, p_day: day || null });
  if (error) return null;
  return data == null ? null : Number(data);
}
