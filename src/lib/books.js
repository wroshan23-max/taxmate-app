// ═══════════════════════════════════════════════════════════════════════════
//  V88 — TaxMate Books (Phase 1): daily bookkeeping for clients
//  Money accounts (cash / bank / card / mobile wallet), each Business or Personal; entries of six kinds:
//    income (money in) · expense (money out) · transfer (account → account) ·
//    asset (out = bought, in = sold) · investment (out = invested, in = withdrawn) · loan (in = borrowed, out = repaid)
//  Year of assessment: 1 April – 31 March. At year end the client shares the Y/A (locks it) and TaxMate
//  imports it into the Monthly Income & Business sheet and the Statement of Assets & Liabilities.
// ═══════════════════════════════════════════════════════════════════════════
import { supabase } from './supabase';
import { amountNum } from './numParse';

const num = (v) => amountNum(v);
export const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const rid = () => Math.random().toString(36).slice(2, 10);
export const MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];

// ─── Kinds ───────────────────────────────────────────────
export const KINDS = {
  income:     { en: 'Income', si: 'ආදායම', emoji: '💰', color: 'emerald', dir: 'in' },
  expense:    { en: 'Expense', si: 'වියදම', emoji: '🧾', color: 'rose', dir: 'out' },
  transfer:   { en: 'Transfer', si: 'මාරු කිරීම', emoji: '🔁', color: 'sky' },
  asset:      { en: 'Asset', si: 'වත්කම', emoji: '🏷️', color: 'violet', in: 'Sold', out: 'Bought', inSi: 'විකුණුවා', outSi: 'මිලදී ගත්තා' },
  investment: { en: 'Investment', si: 'ආයෝජනය', emoji: '📈', color: 'amber', in: 'Withdrawn / matured', out: 'Invested', inSi: 'ආපසු ගත්තා', outSi: 'ආයෝජනය කළා' },
  loan:       { en: 'Loan', si: 'ණය', emoji: '🏦', color: 'slate', in: 'Borrowed', out: 'Repaid', inSi: 'ණයට ගත්තා', outSi: 'ආපසු ගෙව්වා' },
};
export const ACCOUNT_KINDS = {
  cash: { en: 'Cash', emoji: '💵' }, bank: { en: 'Bank account', emoji: '🏦' }, card: { en: 'Credit card', emoji: '💳' },
  mobile: { en: 'Mobile wallet', emoji: '📱' }, other: { en: 'Other', emoji: '👛' },
};
export const SCOPES = { business: { en: 'Business', si: 'ව්‍යාපාරික', emoji: '🏪' }, personal: { en: 'Personal', si: 'පුද්ගලික', emoji: '🏠' } };

// ─── Categories ──────────────────────────────────────────
// scope: business | personal | any.  sheet = Monthly Income & Business sheet row (income sheet keys).
// tax = what it means for the return (shown in the tax preview).  wht = row for tax deducted at source.
export const CATEGORIES = [
  // income — business
  { key: 'sales', kind: 'income', scope: 'business', en: 'Sales / fees received', si: 'විකුණුම් / ගාස්තු', emoji: '🛒', sheet: 'bizSales', tax: 'Business income', wht: 'whtOther' },
  { key: 'other_biz', kind: 'income', scope: 'business', en: 'Other business income', si: 'වෙනත් ව්‍යාපාරික ආදායම', emoji: '➕', sheet: 'bizOtherIncome', tax: 'Business income', wht: 'whtOther' },
  { key: 'fx_services', kind: 'income', scope: 'business', en: 'Services to foreign clients (foreign currency)', si: 'විදේශ ගනුදෙනුකරුවන්ට සේවා', emoji: '🌍', sheet: 'fxServices', tax: 'Foreign-currency business income (max 15%)' },
  // income — personal
  { key: 'salary', kind: 'income', scope: 'personal', en: 'Salary & allowances', si: 'වැටුප හා දීමනා', emoji: '💼', sheet: 'salary', tax: 'Employment income', wht: 'apit', whtLabel: 'APIT deducted' },
  { key: 'bonus', kind: 'income', scope: 'personal', en: 'Bonus', si: 'බෝනස්', emoji: '🎉', sheet: 'bonus', tax: 'Employment income', wht: 'apit', whtLabel: 'APIT deducted' },
  { key: 'fx_salary', kind: 'income', scope: 'personal', en: 'Salary from a foreign employer', si: 'විදේශ වැටුප', emoji: '✈️', sheet: 'fxEmployment', tax: 'Foreign-currency employment income' },
  { key: 'rent', kind: 'income', scope: 'any', en: 'Rent received', si: 'ලැබුණු කුලිය', emoji: '🏘️', sheet: 'rent', tax: 'Investment income (25% rent relief)', wht: 'whtOther', whtLabel: 'WHT deducted' },
  { key: 'interest', kind: 'income', scope: 'any', en: 'Bank / FD interest', si: 'පොලිය', emoji: '🏦', sheet: 'interest', tax: 'Investment income', wht: 'whtInterest', whtLabel: 'AIT deducted' },
  { key: 'dividend', kind: 'income', scope: 'any', en: 'Dividends', si: 'ලාභාංශ', emoji: '📊', sheet: null, tax: 'Final WHT — not taxed again' },
  { key: 'solar', kind: 'income', scope: 'any', en: 'Solar power sold to CEB / LECO', si: 'සූර්ය විදුලිය විකිණීම', emoji: '☀️', sheet: 'solarIncome', tax: 'Other income' },
  { key: 'fx_other', kind: 'income', scope: 'personal', en: 'Other foreign income (remitted)', si: 'වෙනත් විදේශ ආදායම', emoji: '💱', sheet: 'fxOther', tax: 'Foreign-currency income' },
  { key: 'other_income', kind: 'income', scope: 'any', en: 'Other income', si: 'වෙනත් ආදායම', emoji: '➕', sheet: 'otherIncome', tax: 'Other income', wht: 'whtOther' },
  { key: 'gift_in', kind: 'income', scope: 'personal', en: 'Gift / money from family (not income)', si: 'තෑගි / පවුලෙන් ලැබුණු', emoji: '🎁', sheet: null, tax: 'Not taxable — keep proof for the A&L' },
  { key: 'refund', kind: 'income', scope: 'any', en: 'Refund / reimbursement', si: 'ආපසු ගෙවීම්', emoji: '↩️', sheet: null, tax: 'Not income' },
  // expenses — business
  { key: 'purchases', kind: 'expense', scope: 'business', en: 'Purchases / stock / raw materials', si: 'මිලදී ගැනීම් / තොග', emoji: '📦', sheet: 'bizPurchases' },
  { key: 'staff', kind: 'expense', scope: 'business', en: 'Staff salaries & EPF / ETF', si: 'කාර්ය මණ්ඩල වැටුප්', emoji: '👷', sheet: 'bizSalaries' },
  { key: 'shop_rent', kind: 'expense', scope: 'business', en: 'Shop / office rent', si: 'කඩ / කාර්යාල කුලිය', emoji: '🏬', sheet: 'bizRent' },
  { key: 'electricity', kind: 'expense', scope: 'business', en: 'Electricity', si: 'විදුලි බිල', emoji: '💡', sheet: 'exElectricity', fallback: 'bizUtilities' },
  { key: 'water', kind: 'expense', scope: 'business', en: 'Water', si: 'ජල බිල', emoji: '🚰', sheet: 'exWater', fallback: 'bizUtilities' },
  { key: 'phone', kind: 'expense', scope: 'business', en: 'Mobile / telephone', si: 'දුරකථන බිල', emoji: '📞', sheet: 'exMobile', fallback: 'bizUtilities' },
  { key: 'internet', kind: 'expense', scope: 'business', en: 'Internet', si: 'අන්තර්ජාල', emoji: '🌐', sheet: 'exInternet', fallback: 'bizUtilities' },
  { key: 'fuel', kind: 'expense', scope: 'business', en: 'Fuel, transport & delivery', si: 'ඉන්ධන / ප්‍රවාහන', emoji: '⛽', sheet: 'bizTransport' },
  { key: 'repairs', kind: 'expense', scope: 'business', en: 'Repairs & maintenance', si: 'අලුත්වැඩියා', emoji: '🔧', sheet: 'exRepairs', fallback: 'bizOtherExp' },
  { key: 'advertising', kind: 'expense', scope: 'business', en: 'Advertising & marketing', si: 'දැන්වීම්', emoji: '📣', sheet: 'exAdvert', fallback: 'bizOtherExp' },
  { key: 'bank_charges', kind: 'expense', scope: 'business', en: 'Bank charges', si: 'බැංකු ගාස්තු', emoji: '🏧', sheet: 'exBank', fallback: 'bizOtherExp' },
  { key: 'stationery', kind: 'expense', scope: 'business', en: 'Stationery & printing', si: 'ලිපි ද්‍රව්‍ය', emoji: '🖨️', sheet: 'exStationery', fallback: 'bizOtherExp' },
  { key: 'software', kind: 'expense', scope: 'business', en: 'Software & subscriptions', si: 'Software / subscriptions', emoji: '💻', sheet: 'exSoftware', fallback: 'bizOtherExp' },
  { key: 'professional', kind: 'expense', scope: 'business', en: 'Accountant / legal fees', si: 'වෘත්තීය ගාස්තු', emoji: '⚖️', sheet: 'exProfFees', fallback: 'bizOtherExp' },
  { key: 'training', kind: 'expense', scope: 'business', en: 'Training & books', si: 'පුහුණු', emoji: '🎓', sheet: 'exTraining', fallback: 'bizOtherExp' },
  { key: 'licences', kind: 'expense', scope: 'business', en: 'Licences & trade fees', si: 'බලපත්‍ර ගාස්තු', emoji: '📜', sheet: 'bizOtherExp' },
  { key: 'other_biz_exp', kind: 'expense', scope: 'business', en: 'Other business expenses', si: 'වෙනත් ව්‍යාපාරික වියදම්', emoji: '🧾', sheet: 'bizOtherExp' },
  // expenses — personal (not deductible, except the ones marked tax)
  { key: 'household', kind: 'expense', scope: 'personal', en: 'Household & groceries', si: 'ගෘහ / සිල්ලර', emoji: '🛍️' },
  { key: 'food', kind: 'expense', scope: 'personal', en: 'Food & eating out', si: 'ආහාර', emoji: '🍛' },
  { key: 'utilities_home', kind: 'expense', scope: 'personal', en: 'Home bills (electricity, water, phone)', si: 'නිවසේ බිල්', emoji: '🏠' },
  { key: 'transport_personal', kind: 'expense', scope: 'personal', en: 'Transport & fuel (personal)', si: 'ප්‍රවාහන (පුද්ගලික)', emoji: '🚗' },
  { key: 'education', kind: 'expense', scope: 'personal', en: 'Education & classes', si: 'අධ්‍යාපනය', emoji: '📚' },
  { key: 'medical', kind: 'expense', scope: 'personal', en: 'Medical', si: 'වෛද්‍ය', emoji: '🩺' },
  { key: 'insurance', kind: 'expense', scope: 'personal', en: 'Insurance', si: 'රක්ෂණ', emoji: '🛡️' },
  { key: 'rent_paid', kind: 'expense', scope: 'personal', en: 'House rent paid', si: 'නිවසේ කුලිය', emoji: '🔑' },
  { key: 'loan_interest', kind: 'expense', scope: 'any', en: 'Loan / lease interest', si: 'ණය පොලිය', emoji: '📉', sheet: null, bizSheet: 'bizOtherExp' },
  { key: 'donation_charity', kind: 'expense', scope: 'personal', en: 'Donation to an approved charity', si: 'අනුමත පුණ්‍යායතන පරිත්‍යාග', emoji: '🤲', tax: 'Qualifying payment (receipt needed)', ret: 'donCharity' },
  { key: 'donation_govt', kind: 'expense', scope: 'personal', en: 'Donation to the Government', si: 'රජයට පරිත්‍යාග', emoji: '🏛️', tax: 'Qualifying payment', ret: 'donGovt' },
  { key: 'solar_panel', kind: 'expense', scope: 'personal', en: 'Solar panel installation (relief)', si: 'සූර්ය පැනල සවි කිරීම', emoji: '🔆', tax: 'Solar relief — up to Rs. 600,000', ret: 'solar' },
  { key: 'income_tax', kind: 'expense', scope: 'any', en: 'Income tax paid (instalments)', si: 'ආදායම් බදු ගෙවීම්', emoji: '🧮', tax: 'Tax credit — instalments', ret: 'instalments' },
  { key: 'other_personal', kind: 'expense', scope: 'personal', en: 'Other personal expenses', si: 'වෙනත් පුද්ගලික වියදම්', emoji: '👛' },
  // assets
  { key: 'vehicle', kind: 'asset', scope: 'any', en: 'Vehicle', si: 'වාහන', emoji: '🚙', al: 'vehicles' },
  { key: 'land_building', kind: 'asset', scope: 'any', en: 'Land / house / building', si: 'ඉඩම් / නිවාස', emoji: '🏡', al: 'immovable' },
  { key: 'equipment', kind: 'asset', scope: 'business', en: 'Equipment / machinery / computers', si: 'උපකරණ / යන්ත්‍ර', emoji: '🖥️', al: 'other' },
  { key: 'furniture', kind: 'asset', scope: 'any', en: 'Furniture & fittings', si: 'ගෘහ භාණ්ඩ', emoji: '🪑', al: 'other' },
  { key: 'jewellery', kind: 'asset', scope: 'personal', en: 'Gold & jewellery', si: 'රන් / ආභරණ', emoji: '💍', al: 'jewellery' },
  { key: 'other_asset', kind: 'asset', scope: 'any', en: 'Other asset', si: 'වෙනත් වත්කම්', emoji: '📦', al: 'other' },
  // investments
  { key: 'fixed_deposit', kind: 'investment', scope: 'any', en: 'Fixed deposit', si: 'ස්ථාවර තැන්පතු', emoji: '🏦', al: 'deposits' },
  { key: 'shares', kind: 'investment', scope: 'any', en: 'Shares / unit trusts', si: 'කොටස් / ඒකක භාර', emoji: '📈', al: 'shares' },
  { key: 'treasury', kind: 'investment', scope: 'any', en: 'Treasury bills / bonds', si: 'භාණ්ඩාගාර බිල්පත්', emoji: '🧾', al: 'shares' },
  { key: 'loan_given', kind: 'investment', scope: 'any', en: 'Loan given to someone', si: 'ලබා දුන් ණය', emoji: '🤝', al: 'loans_given' },
  { key: 'other_investment', kind: 'investment', scope: 'any', en: 'Other investment', si: 'වෙනත් ආයෝජන', emoji: '💹', al: 'other' },
  // loans
  { key: 'bank_loan', kind: 'loan', scope: 'any', en: 'Bank loan', si: 'බැංකු ණය', emoji: '🏦', al: 'Bank loan' },
  { key: 'housing_loan', kind: 'loan', scope: 'personal', en: 'Housing loan', si: 'නිවාස ණය', emoji: '🏠', al: 'Housing loan' },
  { key: 'leasing', kind: 'loan', scope: 'any', en: 'Leasing', si: 'ලීසිං', emoji: '🚗', al: 'Lease' },
  { key: 'personal_loan', kind: 'loan', scope: 'any', en: 'Loan from a person', si: 'පුද්ගලික ණය', emoji: '🙋', al: 'Personal loan' },
  { key: 'pawning', kind: 'loan', scope: 'personal', en: 'Pawning', si: 'උකස්', emoji: '💍', al: 'Pawning' },
  { key: 'other_loan', kind: 'loan', scope: 'any', en: 'Other loan', si: 'වෙනත් ණය', emoji: '📄', al: 'Other' },
  // transfers
  { key: 'transfer', kind: 'transfer', scope: 'any', en: 'Between my accounts', si: 'මගේ ගිණුම් අතර', emoji: '🔁' },
  { key: 'drawings', kind: 'transfer', scope: 'any', en: 'Business → personal (drawings)', si: 'ව්‍යාපාරයෙන් පුද්ගලිකව ගත්', emoji: '🏠' },
  { key: 'capital_in', kind: 'transfer', scope: 'any', en: 'Personal → business (capital)', si: 'ව්‍යාපාරයට දැමූ ප්‍රාග්ධනය', emoji: '🏪' },
];
const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));
/** custom = books_settings.data.categories: [{ key: 'c_xxxx', en, kind, scope }] */
export const catOf = (key, custom = []) => CAT[key] || custom.find((c) => c.key === key) || { key, en: key, kind: 'expense', scope: 'any', emoji: '•' };
export const categoriesFor = (kind, scope, custom = []) => [...CATEGORIES, ...custom.map((c) => ({ ...c, emoji: c.emoji || '🏷️', custom: true }))]
  .filter((c) => c.kind === kind && (c.scope === 'any' || !scope || c.scope === scope));
export const newCustomKey = () => `c_${rid()}`;
export const defaultCategory = (kind, scope) => ({ income: scope === 'personal' ? 'salary' : 'sales', expense: scope === 'personal' ? 'household' : 'purchases', transfer: 'transfer', asset: 'equipment', investment: 'fixed_deposit', loan: 'bank_loan' }[kind]);

// ─── Years ───────────────────────────────────────────────
export const yaOf = (iso) => { const [y, m] = String(iso).split('-').map(Number); const s = m >= 4 ? y : y - 1; return `${s}/${String((s + 1) % 100).padStart(2, '0')}`; };
export const yaStart = (ya) => `${parseInt(ya, 10)}-04-01`;
export const yaEnd = (ya) => `${parseInt(ya, 10) + 1}-03-31`;
export const monthIdx = (iso) => { const m = Number(String(iso).slice(5, 7)); return m >= 4 ? m - 4 : m + 8; };
export const todayISO = () => { const d = new Date(Date.now() + 5.5 * 3600000); return d.toISOString().slice(0, 10); };   // Sri Lanka date
export const currentYA = () => yaOf(todayISO());
export function yearList(entries = []) {
  const s = new Set(entries.map((e) => e.ya)); s.add(currentYA());
  return [...s].sort().reverse();
}

// ─── Money movement of an entry for one account ──────────
/** + money in / − money out for this account */
export function effect(e, accountId) {
  const a = num(e.amount);
  if (e.kind === 'transfer') return e.account_id === accountId ? -a : e.to_account_id === accountId ? a : 0;
  if (e.account_id !== accountId) return 0;
  return (e.direction === 'in' || e.kind === 'income') ? a : -a;
}
/** Balance of every account at the end of a date (inclusive). The opening balance is the balance at the start of opening_date. */
export function balances(accounts, entries, upTo) {
  const out = {};
  for (const a of accounts) {
    const opensLater = a.opening_date && upTo && prevDay(a.opening_date) > upTo;
    let b = opensLater ? 0 : num(a.opening_balance);
    for (const e of entries) {
      if (upTo && e.entry_date > upTo) continue;
      if (a.opening_date && e.entry_date < a.opening_date) continue;
      b += effect(e, a.id);
    }
    out[a.id] = r2(b);
  }
  return out;
}

// ─── Year summary (reports, tax preview, year-end share) ─
export function summarize(ya, accounts, entries, custom = []) {
  const yr = entries.filter((e) => e.ya === ya);
  const z = () => Array(12).fill(0);
  const byCat = {};          // `${kind}|${scope}|${category}` → { kind, scope, category, total, months[12], tax }
  const add = (e) => {
    const k = `${e.kind}|${e.scope}|${e.category}|${e.kind === 'income' || e.kind === 'expense' || e.kind === 'transfer' ? '' : e.direction}`;
    const row = (byCat[k] ||= { kind: e.kind, scope: e.scope, category: e.category, direction: e.kind === 'income' || e.kind === 'expense' || e.kind === 'transfer' ? null : e.direction, total: 0, months: z(), tax: 0, count: 0 });
    const a = num(e.amount), i = monthIdx(e.entry_date);
    row.total += a; row.months[i] += a; row.tax += num(e.tax_deducted); row.count += 1;
  };
  yr.forEach(add);
  const rows = Object.values(byCat).map((x) => ({ ...x, total: r2(x.total), months: x.months.map(r2), tax: r2(x.tax), cat: catOf(x.category, custom) }));
  const sum = (f) => r2(rows.filter(f).reduce((s, x) => s + x.total, 0));
  const t = {
    bizIncome: sum((x) => x.kind === 'income' && x.scope === 'business'),
    bizExpense: sum((x) => x.kind === 'expense' && x.scope === 'business'),
    personalIncome: sum((x) => x.kind === 'income' && x.scope === 'personal'),
    personalExpense: sum((x) => x.kind === 'expense' && x.scope === 'personal'),
    assetsBought: sum((x) => x.kind === 'asset' && x.direction === 'out'), assetsSold: sum((x) => x.kind === 'asset' && x.direction === 'in'),
    invested: sum((x) => x.kind === 'investment' && x.direction === 'out'), withdrawn: sum((x) => x.kind === 'investment' && x.direction === 'in'),
    borrowed: sum((x) => x.kind === 'loan' && x.direction === 'in'), repaid: sum((x) => x.kind === 'loan' && x.direction === 'out'),
    drawings: sum((x) => x.kind === 'transfer' && x.category === 'drawings'), capitalIn: sum((x) => x.kind === 'transfer' && x.category === 'capital_in'),
    taxDeducted: r2(rows.reduce((s, x) => s + x.tax, 0)),
  };
  t.bizProfit = r2(t.bizIncome - t.bizExpense);
  const monthly = MONTHS.map((_, i) => {
    const m = (f) => r2(rows.filter(f).reduce((s, x) => s + x.months[i], 0));
    return { income: m((x) => x.kind === 'income'), expense: m((x) => x.kind === 'expense'), bizIncome: m((x) => x.kind === 'income' && x.scope === 'business'), bizExpense: m((x) => x.kind === 'expense' && x.scope === 'business') };
  });
  const open = balances(accounts, entries, prevDay(yaStart(ya)));
  const close = balances(accounts, entries, yaEnd(ya));
  const acc = accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, scope: a.scope, bank: a.bank, acno: a.acno, archived: a.archived, open: open[a.id], close: close[a.id] }));
  // tax preview: what goes to the return
  const taxLines = [];
  for (const x of rows) {
    if (x.kind === 'income' && x.cat.tax) taxLines.push({ label: x.cat.en, tax: x.cat.tax, amount: x.total, deducted: x.tax, scope: x.scope });
    if (x.kind === 'expense' && x.cat.ret) taxLines.push({ label: x.cat.en, tax: x.cat.tax, amount: x.total, scope: x.scope });
  }
  return { ya, rows, t, monthly, accounts: acc, taxLines, count: yr.length, first: yr.reduce((m, e) => (!m || e.entry_date < m ? e.entry_date : m), null), last: yr.reduce((m, e) => (!m || e.entry_date > m ? e.entry_date : m), null) };
}
export const prevDay = (iso) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

/** Small JSON kept with the shared year (TaxMate sees what the client saw) */
export function shareSnapshot(s) {
  return { v: 1, ya: s.ya, t: s.t, count: s.count, accounts: s.accounts.map((a) => ({ name: a.name, kind: a.kind, scope: a.scope, open: a.open, close: a.close })),
    rows: s.rows.map((x) => ({ kind: x.kind, scope: x.scope, category: x.category, label: x.cat.en, direction: x.direction, total: x.total, tax: x.tax })), at: new Date().toISOString() };
}

// ─── Into the Monthly Income & Business sheet ────────────
/**
 * → { rows: { sheetKey: [12 strings] }, keys: [...], notes: [...] } — months Apr..Mar.
 * bizMode false: detailed business expense rows fold into the simple sheet rows (utilities / other).
 */
export function toIncomeSheet(ya, entries, { bizMode = false, custom = [] } = {}) {
  const rows = {}; const notes = [];
  const put = (key, i, a) => { (rows[key] ||= Array(12).fill(0))[i] += a; };
  for (const e of entries) {
    if (e.ya !== ya) continue;
    const c = catOf(e.category, custom), i = monthIdx(e.entry_date), a = num(e.amount);
    if (e.kind === 'income') {
      const key = c.sheet ?? (c.custom ? (e.scope === 'business' ? 'bizOtherIncome' : 'otherIncome') : null);
      if (key) put(key, i, a);
      if (num(e.tax_deducted)) put(c.wht || 'whtOther', i, num(e.tax_deducted));
    } else if (e.kind === 'expense' && e.scope === 'business') {
      let key = c.sheet ?? c.bizSheet ?? (c.custom ? 'bizOtherExp' : null);
      if (!key) key = 'bizOtherExp';
      if (!bizMode && c.fallback) key = c.fallback;
      put(key, i, a);
    }
  }
  const out = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.map((x) => (x ? String(r2(x)) : ''))]));
  if (entries.some((e) => e.ya === ya && e.kind === 'expense' && e.scope === 'personal' && catOf(e.category, custom).ret)) notes.push('Donations, solar panel and tax instalments are not on the Monthly Income sheet — enter them in the IIT Return (see Books → Tax preview).');
  return { rows: out, keys: Object.keys(out), notes };
}

// ─── Into the Statement of Assets & Liabilities ──────────
/** Rows for the A&L sections from balances at 31 March and the year's asset / investment / loan entries. */
export function toAssetStatement(ya, accounts, entries, custom = []) {
  const end = yaEnd(ya);
  const close = balances(accounts, entries, end);
  const row = (o) => ({ _id: rid(), _books: true, ...o });
  const deposits = accounts.filter((a) => (a.kind === 'bank' || a.kind === 'mobile') && !(a.archived && !close[a.id]))
    .map((a) => row({ bank: a.bank || a.name, type: a.kind === 'mobile' ? 'Other' : 'Savings', acno: a.acno || '', invested: '', interest: '', value: String(r2(close[a.id])) }));
  const cashTotal = r2(accounts.filter((a) => a.kind === 'cash').reduce((s, a) => s + close[a.id], 0));
  const cash = cashTotal ? [row({ note: 'Cash in hand (TaxMate Books)', value: String(cashTotal) })] : [];
  const yr = entries.filter((e) => e.ya === ya);
  const desc = (e) => [catOf(e.category, custom).en, e.party, e.description].filter(Boolean).join(' — ').slice(0, 120);
  const acquired = yr.filter((e) => e.kind === 'asset' && e.direction === 'out').map((e) => row({ description: desc(e), date: e.entry_date, mode: 'Purchased', value: String(r2(num(e.amount))), source: accounts.find((a) => a.id === e.account_id)?.name || '' }));
  const disposed = yr.filter((e) => e.kind === 'asset' && e.direction === 'in').map((e) => row({ description: desc(e), date: e.entry_date, mode: 'Sale', value: String(r2(num(e.amount))) }));
  // loans: borrowed − repaid (all years up to 31 March), by category + lender
  const loanMap = {};
  for (const e of entries) {
    if (e.kind !== 'loan' || e.entry_date > end) continue;
    const k = `${e.category}|${(e.party || '').trim().toLowerCase()}`;
    const L = (loanMap[k] ||= { category: e.category, lender: (e.party || '').trim(), bal: 0 });
    L.bal += e.direction === 'in' ? num(e.amount) : -num(e.amount);
  }
  const liabilities = Object.values(loanMap).filter((L) => r2(L.bal) > 0).map((L) => row({ type: catOf(L.category, custom).al || 'Other', lender: L.lender || catOf(L.category, custom).en, purpose: '', value: String(r2(L.bal)) }));
  // investments held: invested − withdrawn, by category + party
  const invMap = {};
  for (const e of entries) {
    if (e.kind !== 'investment' || e.entry_date > end) continue;
    const k = `${e.category}|${(e.party || '').trim().toLowerCase()}`;
    const I = (invMap[k] ||= { category: e.category, party: (e.party || '').trim(), bal: 0 });
    I.bal += e.direction === 'out' ? num(e.amount) : -num(e.amount);
  }
  const inv = Object.values(invMap).filter((I) => r2(I.bal) > 0);
  const fd = inv.filter((I) => catOf(I.category, custom).al === 'deposits').map((I) => row({ bank: I.party || 'Fixed deposit', type: 'Fixed deposit', acno: '', invested: String(r2(I.bal)), interest: '', value: String(r2(I.bal)) }));
  const shares = inv.filter((I) => catOf(I.category, custom).al === 'shares').map((I) => row({ company: I.party || catOf(I.category, custom).en, units: '', value: String(r2(I.bal)) }));
  const loansGiven = inv.filter((I) => catOf(I.category, custom).al === 'loans_given').map((I) => row({ party: I.party || 'Loan given', nature: 'Loan given', value: String(r2(I.bal)) }));
  const otherInv = inv.filter((I) => !['deposits', 'shares', 'loans_given'].includes(catOf(I.category, custom).al)).map((I) => row({ description: [catOf(I.category, custom).en, I.party].filter(Boolean).join(' — '), value: String(r2(I.bal)) }));
  return { deposits: [...deposits, ...fd], cash, shares, loans_given: loansGiven, other: otherInv, liabilities, acquired, disposed };
}
/** Merge into an A&L data object: rows that came from Books before are replaced, the client's own rows stay. */
export function mergeAssetStatement(data = {}, add) {
  const out = { ...data };
  for (const [k, rows] of Object.entries(add)) {
    const keep = (Array.isArray(out[k]) ? out[k] : []).filter((r) => !r._books);
    if (k === 'cash' && rows.length && keep.length) { out[k] = keep; continue; }   // one cash row: keep the client's own
    out[k] = [...keep, ...rows];
  }
  return out;
}

// ─── Storage ─────────────────────────────────────────────
const notSetUp = (e) => /books_|schema cache|does not exist/.test(e?.message || '');
const fail = (e) => { throw new Error(notSetUp(e) ? 'Run the V88 script (TaxMate Books) in Supabase first.' : /row-level/.test(e?.message || '') ? 'TaxMate Books is not switched on (or the year is locked).' : e.message); };
const ACC_COLS = 'id, client_id, name, kind, scope, bank, acno, opening_balance, opening_date, archived, sort, created_at';
const ENT_COLS = 'id, client_id, ya, entry_date, kind, direction, amount, account_id, to_account_id, scope, category, party, description, ref_no, tax_deducted, doc_id, source, created_at, updated_at';

export async function loadBooks(clientId) {
  const [a, y, s] = await Promise.all([
    supabase.from('books_accounts').select(ACC_COLS).eq('client_id', clientId).order('sort').order('created_at'),
    supabase.from('books_years').select('*').eq('client_id', clientId),
    supabase.from('books_settings').select('data').eq('client_id', clientId).maybeSingle(),
  ]);
  if (a.error) { if (notSetUp(a.error)) return { missing: true, accounts: [], entries: [], years: [], settings: {} }; fail(a.error); }
  // entries in pages of 1000 (PostgREST limit)
  const entries = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('books_entries').select(ENT_COLS).eq('client_id', clientId).order('entry_date').order('created_at').range(from, from + 999);
    if (error) fail(error);
    entries.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { accounts: a.data || [], entries, years: y.data || [], settings: s.data?.data || {} };
}
export async function saveBookAccount(clientId, acc) {
  const row = { client_id: clientId, name: String(acc.name || '').trim().slice(0, 60), kind: acc.kind || 'cash', scope: acc.scope || 'business',
    bank: acc.bank || null, acno: acc.acno || null, opening_balance: r2(num(acc.opening_balance)), opening_date: acc.opening_date || null, archived: !!acc.archived, sort: acc.sort ?? 0 };
  if (!row.name) throw new Error('Give the account a name');
  const q = acc.id ? supabase.from('books_accounts').update(row).eq('id', acc.id) : supabase.from('books_accounts').insert(row);
  const { data, error } = await q.select(ACC_COLS).single();
  if (error) fail(error);
  return data;
}
export async function deleteBookAccount(id) {
  const { error } = await supabase.from('books_accounts').delete().eq('id', id);
  if (error) throw new Error(/foreign key|violates/.test(error.message) ? 'This account has entries — archive it instead.' : error.message);
}
export async function saveEntry(clientId, e) {
  const amount = r2(num(e.amount));
  if (!(amount > 0)) throw new Error('Enter the amount');
  if (!e.account_id) throw new Error('Choose the account');
  if (e.kind === 'transfer' && (!e.to_account_id || e.to_account_id === e.account_id)) throw new Error('Choose the account the money went to');
  const row = { client_id: clientId, entry_date: e.entry_date, kind: e.kind, direction: e.direction || (e.kind === 'income' ? 'in' : 'out'), amount, account_id: e.account_id,
    to_account_id: e.kind === 'transfer' ? e.to_account_id : null, scope: e.scope, category: e.category, party: e.party || null, description: e.description || null,
    ref_no: e.ref_no || null, tax_deducted: e.kind === 'income' ? r2(num(e.tax_deducted)) : 0, doc_id: e.doc_id || null, source: e.source || 'manual' };
  const q = e.id ? supabase.from('books_entries').update(row).eq('id', e.id) : supabase.from('books_entries').insert(row);
  const { data, error } = await q.select(ENT_COLS).single();
  if (error) fail(error);
  return data;
}
export async function deleteEntry(id) { const { error } = await supabase.from('books_entries').delete().eq('id', id); if (error) fail(error); }
export async function saveBookSettings(clientId, data) {
  const { error } = await supabase.from('books_settings').upsert({ client_id: clientId, data, updated_at: new Date().toISOString() });
  if (error) fail(error);
}
export async function shareYear(ya, snapshot, note) { const { error } = await supabase.rpc('books_share_year', { p_ya: ya, p_summary: snapshot, p_note: note || null }); if (error) throw new Error(error.message); }
export async function adminYear(clientId, ya, status, note) { const { error } = await supabase.rpc('admin_books_year', { p_client: clientId, p_ya: ya, p_status: status, p_note: note || null }); if (error) throw new Error(error.message); }
export async function markImported(clientId, ya, what, prev = {}) {
  const { error } = await supabase.from('books_years').upsert({ client_id: clientId, ya, imported: { ...prev, [what]: new Date().toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'client_id,ya', ignoreDuplicates: false });
  if (error) throw new Error(error.message);
}
export const YEAR_STATUS = {
  open: { en: 'Open', cls: 'bg-gray-100 text-gray-700' },
  shared: { en: 'Shared with TaxMate', cls: 'bg-blue-100 text-blue-800' },
  reviewed: { en: 'Checked by TaxMate', cls: 'bg-emerald-100 text-emerald-800' },
};
export const fm = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-LK', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const rs = (n) => `Rs. ${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
