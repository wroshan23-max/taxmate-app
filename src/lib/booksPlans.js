// V94 — TaxMate Books for everyone: Free + paid plans (Personal / Global / Business), prepaid packs, sign-up at /books
import { supabase } from './supabase';

const errMsg = (e) => (e?.message || String(e)).replace(/^.*?ERROR:\s*/, '');
const rpc = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(/function .* does not exist|schema cache|PGRST202/i.test(`${error.code} ${error.message}`) ? 'Run the V94 script (TaxMate Books plans) in Supabase first.' : errMsg(error));
  return data;
};

export const PLAN_LOOK = {
  free:     { emoji: '🌱', grad: 'from-slate-500 to-slate-700', ring: 'ring-slate-300', chip: 'bg-slate-100 text-slate-700' },
  personal: { emoji: '💙', grad: 'from-sky-500 to-blue-700', ring: 'ring-sky-300', chip: 'bg-sky-100 text-sky-800' },
  global:   { emoji: '🌏', grad: 'from-violet-500 to-indigo-700', ring: 'ring-violet-300', chip: 'bg-violet-100 text-violet-800' },
  family:   { emoji: '👪', grad: 'from-pink-500 to-rose-600', ring: 'ring-pink-300', chip: 'bg-pink-100 text-pink-800' },
  business: { emoji: '🏪', grad: 'from-amber-500 to-orange-600', ring: 'ring-amber-300', chip: 'bg-amber-100 text-amber-900' },
  full:     { emoji: '⭐', grad: 'from-emerald-500 to-teal-700', ring: 'ring-emerald-300', chip: 'bg-emerald-100 text-emerald-800' },
};
export const look = (k) => PLAN_LOOK[k] || PLAN_LOOK.personal;

// the same defaults as the V94 script — shown before the script is run
export const DEFAULT_BOOKS_PLANS = {
  signup_open: true, trial_days: 14, trial_plan: 'global', free_for_clients: true, terms_url: '',
  free: { name: 'Free', si: 'නොමිලේ', accounts: 1, entries_month: 50, multi_currency: false },
  plans: [
    { key: 'personal', name: 'Personal', si: 'පුද්ගලික', price: 490, annual: 4900, accounts: 5, entries_month: 0, multi_currency: false, active: true,
      tagline: 'For your own money — every rupee in and out', features: ['Up to 5 money accounts', 'Unlimited entries', 'Budgets, savings goals and charts', 'Repeating entries and reminders', 'Backup to Excel any time'] },
    { key: 'global', name: 'Global', si: 'විදේශ', price: 990, annual: 9900, accounts: 15, entries_month: 0, multi_currency: true, active: true,
      tagline: 'Working abroad? Dollars, dirhams, euros and rupees together', features: ['Everything in Personal', 'Up to 15 accounts in any currency', 'Daily exchange rates', 'Money sent home — amount, rate and fee', 'Reports in the currency you choose'] },
    { key: 'family', name: 'Family', si: 'පවුල', price: 1490, annual: 14900, accounts: 20, entries_month: 0, multi_currency: true, members: 4, active: true,
      tagline: 'The whole family records in one place — you see who spent what', features: ['Everything in Global', 'You + 4 family members', 'Choose which accounts each one sees', 'Monthly limits and big-spend alerts', 'Family savings goals'] },
    { key: 'business', name: 'Business', si: 'ව්‍යාපාරික', price: 2490, annual: 24900, accounts: 50, entries_month: 0, multi_currency: true, active: true,
      tagline: 'Your shop or business: invoices, customers and books in one place', features: ['Everything in Global', 'Invoices, receipts and customers', 'Payments go into Books by themselves', 'Up to 50 accounts', 'Business and personal kept separate'] },
  ],
  packs: [1, 3, 12],
};

export const FREE_FEATURES = ['1 money account', '50 entries a month', 'Charts, budgets and goals', 'Sinhala & English help guide'];

/** price of a pack: 12 months = the yearly price (when set), otherwise monthly × months */
export const packPrice = (plan, months) => (months === 12 && Number(plan?.annual) > 0 ? Number(plan.annual) : Number(plan?.price || 0) * months);
export const yearSaving = (plan) => Math.max(0, Number(plan?.price || 0) * 12 - Number(plan?.annual || 0));
export const daysLeft = (iso, today) => {
  if (!iso) return null;
  const t = today ? new Date(`${today}T00:00:00Z`) : new Date(new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) + 'T00:00:00Z');
  return Math.round((new Date(`${iso}T00:00:00Z`) - t) / 864e5) + 1;
};
export const planName = (cfg, key) => (key === 'free' ? cfg?.free?.name || 'Free' : key === 'full' ? 'TaxMate client' : (cfg?.plans || []).find((p) => p.key === key)?.name || key);

export async function publicBooksPlans() {
  const { data, error } = await supabase.rpc('public_books_plans');
  if (error || !data) return { ...DEFAULT_BOOKS_PLANS, preview: true };
  return { ...DEFAULT_BOOKS_PLANS, ...data };
}
export const myBooksPlan = () => rpc('my_books_plan');
export const buyBooksPack = (plan, months) => rpc('buy_books_pack', { p_plan: plan, p_months: months });
export const cancelBooksOrder = (id) => rpc('cancel_my_books_order', { p_order: id });
// V96: switch plan now — downgrade free (days moved by price), upgrade = pay the difference for the days left
export const switchQuote = (plan) => rpc('books_switch_quote', { p_plan: plan }).catch((e) => { if (/V94/.test(e.message)) throw new Error('Run the V96 script (switch plan) in Supabase first.'); throw e; });
export const switchPlan = (plan) => rpc('books_switch_plan', { p_plan: plan });

/** Sign up at /books (portal-admin function creates the login), then sign in */
export async function booksSignup(p) {
  const { data, error } = await supabase.functions.invoke('portal-admin', { body: { action: 'books_signup', p } });
  if (error) throw new Error('The sign-up service is not reachable right now. Please try again, or WhatsApp TaxMate.');
  if (data?.error === 'Unknown action.') throw new Error('Sign-up opens soon. Please WhatsApp TaxMate and we will set it up for you.');
  if (data?.error) throw new Error(data.error);
  return data;
}

// ─── admin ───────────────────────────────────────────────
export const adminBooksSubs = () => rpc('admin_books_subs');
export const adminBooksGrant = (client, plan, months, note = null, trialDays = null) =>
  rpc('admin_books_grant', { p_client: client, p_plan: plan, p_months: months, p_note: note, p_trial_days: trialDays });
export const adminBooksConvert = (client, booksOnly) => rpc('admin_books_convert', { p_client: client, p_books_only: booksOnly });
export async function loadBooksPlansCfg() {
  const { data, error } = await supabase.from('app_settings').select('value').eq('key', 'books_plans').maybeSingle();
  if (error) throw new Error(errMsg(error));
  return { ...DEFAULT_BOOKS_PLANS, ...(data?.value || {}) };
}
export async function saveBooksPlansCfg(cfg) {
  const { error } = await supabase.from('app_settings').upsert({ key: 'books_plans', value: cfg, updated_at: new Date().toISOString() });
  if (error) throw new Error(/row-level/.test(error.message) ? 'Only a full admin can change Books plans.' : errMsg(error));
}

export const COUNTRIES = [
  ['Sri Lanka', 'LKR', '🇱🇰'], ['South Korea', 'KRW', '🇰🇷'], ['Japan', 'JPY', '🇯🇵'], ['United Arab Emirates', 'AED', '🇦🇪'], ['Qatar', 'QAR', '🇶🇦'],
  ['Saudi Arabia', 'SAR', '🇸🇦'], ['Kuwait', 'KWD', '🇰🇼'], ['Oman', 'OMR', '🇴🇲'], ['Israel', 'ILS', '🇮🇱'], ['Italy', 'EUR', '🇮🇹'], ['Cyprus', 'EUR', '🇨🇾'],
  ['United Kingdom', 'GBP', '🇬🇧'], ['Australia', 'AUD', '🇦🇺'], ['New Zealand', 'NZD', '🇳🇿'], ['Canada', 'CAD', '🇨🇦'], ['United States', 'USD', '🇺🇸'],
  ['Maldives', 'MVR', '🇲🇻'], ['Singapore', 'SGD', '🇸🇬'], ['Malaysia', 'MYR', '🇲🇾'], ['Other', 'USD', '🌍'],
];
