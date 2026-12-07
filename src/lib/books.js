// ═══════════════════════════════════════════════════════════════════════════
//  V88 — TaxMate Books (Phase 1): daily bookkeeping for clients
//  Money accounts (cash / bank / card / mobile wallet), each Business or Personal; entries of six kinds:
//    income (money in) · expense (money out) · transfer (account → account) ·
//    asset (out = bought, in = sold) · investment (out = invested, in = withdrawn) · loan (in = borrowed, out = repaid)
//  Year of assessment: 1 April – 31 March. At year end the client shares the Y/A (locks it) and TaxMate
//  imports it into the Monthly Income & Business sheet and the Statement of Assets & Liabilities.
//  V89: every account has a currency (KRW, USD, AED …). An entry keeps its own amount, the rate (Rs. per 1 unit)
//  and the rupee amount (amount_lkr) — every total for tax is in rupees; balances are in the account's currency.
//  A transfer can cross currencies (amount sent, to_amount received, fee charged to the sending account).
// ═══════════════════════════════════════════════════════════════════════════
import { supabase } from './supabase';
import { amountNum } from './numParse';
import { lkrOf, feeLkr, rateOf } from './booksFx';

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
  { key: 'transfer_fee', kind: 'expense', scope: 'any', en: 'Transfer / remittance fees', si: 'මුදල් යැවීමේ ගාස්තු', emoji: '💸', bizSheet: 'exBank', fallback: 'bizOtherExp', auto: true },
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
  { key: 'vat_payable', kind: 'loan', scope: 'business', en: 'VAT — collected / paid to the IRD', si: 'VAT — එකතු කළ / IRD ට ගෙවූ', emoji: '🧾', al: 'Other' },   // V97: from Invoices
  // transfers
  { key: 'transfer', kind: 'transfer', scope: 'any', en: 'Between my accounts', si: 'මගේ ගිණුම් අතර', emoji: '🔁' },
  { key: 'remittance', kind: 'transfer', scope: 'any', en: 'Send money home (to Sri Lanka)', si: 'ලංකාවට මුදල් යැවීම', emoji: '🇱🇰', remit: true },
  { key: 'currency_exchange', kind: 'transfer', scope: 'any', en: 'Currency exchange', si: 'මුදල් හුවමාරුව', emoji: '💱' },
  { key: 'drawings', kind: 'transfer', scope: 'any', en: 'Business → personal (drawings)', si: 'ව්‍යාපාරයෙන් පුද්ගලිකව ගත්', emoji: '🏠' },
  { key: 'capital_in', kind: 'transfer', scope: 'any', en: 'Personal → business (capital)', si: 'ව්‍යාපාරයට දැමූ ප්‍රාග්ධනය', emoji: '🏪' },
];
const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));
/** custom = books_settings.data.categories: [{ key: 'c_xxxx', en, kind, scope }] */
export const catOf = (key, custom = []) => CAT[key] || custom.find((c) => c.key === key) || { key, en: key, kind: 'expense', scope: 'any', emoji: '•' };
export const categoriesFor = (kind, scope, custom = []) => [...CATEGORIES, ...custom.map((c) => ({ ...c, emoji: c.emoji || '🏷️', custom: true }))]
  .filter((c) => c.kind === kind && !c.auto && (c.scope === 'any' || !scope || c.scope === scope));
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
/** + money in / − money out for this account, in the account's own currency */
export function effect(e, accountId) {
  const a = num(e.amount);
  if (e.kind === 'transfer') {
    if (e.account_id === accountId) return -(a + num(e.fee));
    if (e.to_account_id === accountId) return e.to_amount != null && e.to_amount !== '' ? num(e.to_amount) : a;
    return 0;
  }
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
export function summarize(ya, accounts, entries, custom = [], fx = null) {
  const yr = entries.filter((e) => e.ya === ya);
  const z = () => Array(12).fill(0);
  const byCat = {};          // `${kind}|${scope}|${category}` → { kind, scope, category, total, months[12], tax }
  const add = (e) => {
    const k = `${e.kind}|${e.scope}|${e.category}|${e.kind === 'income' || e.kind === 'expense' || e.kind === 'transfer' ? '' : e.direction}`;
    const row = (byCat[k] ||= { kind: e.kind, scope: e.scope, category: e.category, direction: e.kind === 'income' || e.kind === 'expense' || e.kind === 'transfer' ? null : e.direction, total: 0, months: z(), tax: 0, count: 0 });
    const a = lkrOf(e), i = monthIdx(e.entry_date);
    row.total += a; row.months[i] += a; row.tax += r2(num(e.tax_deducted) * (Number(e.fx_rate) || 1)); row.count += 1;
  };
  yr.forEach(add);
  // transfer fees are spending (in rupees)
  yr.filter((e) => e.kind === 'transfer' && num(e.fee) > 0).forEach((e) => add({ ...e, kind: 'expense', direction: 'out', category: 'transfer_fee', amount_lkr: feeLkr(e), tax_deducted: 0 }));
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
  const endRate = (a) => (curOf(a) === 'LKR' ? 1 : rateOf(fx, curOf(a), yaEnd(ya)));
  const acc = accounts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, scope: a.scope, bank: a.bank, acno: a.acno, archived: a.archived, currency: curOf(a),
    open: open[a.id], close: close[a.id], rate: endRate(a), closeLkr: endRate(a) ? r2(close[a.id] * endRate(a)) : null }));
  // money sent home (transfers marked remittance, or any foreign → LKR transfer)
  const remit = yr.filter((e) => isRemit(e, accounts));
  t.remitSent = r2(remit.reduce((s, e) => s + lkrOf(e), 0));
  t.remitFees = r2(remit.reduce((s, e) => s + feeLkr(e), 0));
  t.foreignIncome = r2(yr.filter((e) => e.kind === 'income' && e.currency && e.currency !== 'LKR').reduce((s, e) => s + lkrOf(e), 0));
  // tax preview: what goes to the return
  const taxLines = [];
  for (const x of rows) {
    if (x.kind === 'income' && x.cat.tax) taxLines.push({ label: x.cat.en, tax: x.cat.tax, amount: x.total, deducted: x.tax, scope: x.scope });
    if (x.kind === 'expense' && x.cat.ret) taxLines.push({ label: x.cat.en, tax: x.cat.tax, amount: x.total, scope: x.scope });
  }
  return { ya, rows, t, monthly, accounts: acc, taxLines, remitCount: remit.length, count: yr.length, first: yr.reduce((m, e) => (!m || e.entry_date < m ? e.entry_date : m), null), last: yr.reduce((m, e) => (!m || e.entry_date > m ? e.entry_date : m), null) };
}
export const curOf = (a) => a?.currency || 'LKR';
/** Money sent home: the remittance category, or a transfer from a foreign-currency account into a rupee account */
export function isRemit(e, accounts) {
  if (e.kind !== 'transfer') return false;
  if (e.category === 'remittance') return true;
  const from = accounts.find((a) => a.id === e.account_id), to = accounts.find((a) => a.id === e.to_account_id);
  return curOf(from) !== 'LKR' && curOf(to) === 'LKR';
}
export const prevDay = (iso) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

/** Small JSON kept with the shared year (TaxMate sees what the client saw) */
export function shareSnapshot(s) {
  return { v: 2, ya: s.ya, t: s.t, count: s.count, accounts: s.accounts.map((a) => ({ name: a.name, kind: a.kind, scope: a.scope, currency: a.currency, open: a.open, close: a.close, rate: a.rate, closeLkr: a.closeLkr })),
    rows: s.rows.map((x) => ({ kind: x.kind, scope: x.scope, category: x.category, label: x.cat.en, direction: x.direction, total: x.total, tax: x.tax })), at: new Date().toISOString() };
}

/** V103: entries the tax return needs one by one — donations, solar, tax paid, income with tax deducted (with the bill photo) */
export const isTaxItem = (e, custom = []) => !!catOf(e.category, custom).ret || (e.kind === 'income' && num(e.tax_deducted) > 0);
export function taxItems(ya, entries, custom = []) {
  return entries.filter((e) => e.ya === ya && isTaxItem(e, custom)).sort((a, b) => a.entry_date.localeCompare(b.entry_date)).slice(0, 400).map((e) => ({
    id: e.id, date: e.entry_date, kind: e.kind, category: e.category, label: catOf(e.category, custom).en, tax: catOf(e.category, custom).tax || null,
    amount: Number(e.amount), currency: e.currency || 'LKR', lkr: r2(lkrOf(e)), tax_deducted: num(e.tax_deducted) || 0,
    party: e.party || null, note: e.description || null, ref_no: e.ref_no || null, doc_id: e.doc_id || null,
  }));
}
/** V103 (Books is private): what TaxMate receives with a shared year — totals, the monthly figures for the
 *  Monthly Income sheet (simple and detailed business), the A&L lines at 31 March, and the tax items. No other entries. */
export function shareYearPack(S, db, fx) {
  const custom = db.settings?.categories || [];
  const simple = toIncomeSheet(S.ya, db.entries, { bizMode: false, custom });
  const detail = toIncomeSheet(S.ya, db.entries, { bizMode: true, custom });
  return { ...shareSnapshot(S), v: 3, sheet: { simple: simple.rows, detail: detail.rows, notes: simple.notes },
    al: toAssetStatement(S.ya, db.accounts, db.entries, custom, fx), tax_items: taxItems(S.ya, db.entries, custom),
    no_rate: S.accounts.filter((a) => a.currency !== 'LKR' && !a.rate && a.close).map((a) => a.currency) };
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
    const c = catOf(e.category, custom), i = monthIdx(e.entry_date), a = lkrOf(e);
    if (e.kind === 'transfer' && e.scope === 'business' && num(e.fee) > 0) put(bizMode ? 'exBank' : 'bizOtherExp', i, feeLkr(e));
    if (e.kind === 'income') {
      const key = c.sheet ?? (c.custom ? (e.scope === 'business' ? 'bizOtherIncome' : 'otherIncome') : null);
      if (key) put(key, i, a);
      if (num(e.tax_deducted)) put(c.wht || 'whtOther', i, r2(num(e.tax_deducted) * (Number(e.fx_rate) || 1)));
    } else if (e.kind === 'expense' && e.scope === 'business') {
      let key = c.sheet ?? c.bizSheet ?? (c.custom ? 'bizOtherExp' : null);
      if (!key) key = 'bizOtherExp';
      if (!bizMode && c.fallback) key = c.fallback;
      put(key, i, a);
    }
  }
  const out = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.map((x) => (x ? String(r2(x)) : ''))]));
  if (entries.some((e) => e.ya === ya && e.kind === 'expense' && e.scope === 'personal' && catOf(e.category, custom).ret)) notes.push('Donations, solar panel and tax instalments are not on the Monthly Income sheet — enter them in the IIT Return (see Books → Tax preview).');
  if (entries.some((e) => e.ya === ya && e.currency && e.currency !== 'LKR')) notes.push('Foreign-currency entries were converted to rupees at the rate on each entry.');
  return { rows: out, keys: Object.keys(out), notes };
}

// ─── Into the Statement of Assets & Liabilities ──────────
/** Rows for the A&L sections from balances at 31 March and the year's asset / investment / loan entries. */
export function toAssetStatement(ya, accounts, entries, custom = [], fx = null) {
  const end = yaEnd(ya);
  const close = balances(accounts, entries, end);
  const row = (o) => ({ _id: rid(), _books: true, ...o });
  // a foreign-currency balance → the A&L's own currency fields (V79): cur, rate, fx_value; value in rupees
  const fxRow = (cur, native, base) => {
    if (cur === 'LKR') return { ...base, value: String(r2(native)) };
    const rate = rateOf(fx, cur, end);
    return { ...base, cur, rate: rate ? String(rate) : '', fx_value: String(r2(native)), value: rate ? String(r2(native * rate)) : '' };
  };
  const deposits = accounts.filter((a) => (a.kind === 'bank' || a.kind === 'mobile') && !(a.archived && !close[a.id]))
    .map((a) => row(fxRow(curOf(a), close[a.id], { bank: a.bank || a.name, type: a.kind === 'mobile' ? 'Other' : 'Savings', acno: a.acno || '', invested: '', interest: '' })));
  const cashBy = {};
  for (const a of accounts.filter((x) => x.kind === 'cash')) cashBy[curOf(a)] = r2((cashBy[curOf(a)] || 0) + close[a.id]);
  const cash = Object.entries(cashBy).filter(([, v]) => v).map(([cur, v]) => row(fxRow(cur, v, { note: `Cash in hand${cur === 'LKR' ? '' : ` (${cur})`} (TaxMate Books)` })));
  const yr = entries.filter((e) => e.ya === ya);
  const desc = (e) => [catOf(e.category, custom).en, e.party, e.description].filter(Boolean).join(' — ').slice(0, 120);
  const acquired = yr.filter((e) => e.kind === 'asset' && e.direction === 'out').map((e) => row({ description: desc(e), date: e.entry_date, mode: 'Purchased', value: String(r2(lkrOf(e))), source: accounts.find((a) => a.id === e.account_id)?.name || '' }));
  const disposed = yr.filter((e) => e.kind === 'asset' && e.direction === 'in').map((e) => row({ description: desc(e), date: e.entry_date, mode: 'Sale', value: String(r2(lkrOf(e))) }));
  // loans: borrowed − repaid (all years up to 31 March), by category + lender
  const loanMap = {};
  for (const e of entries) {
    if (e.kind !== 'loan' || e.entry_date > end) continue;
    const k = `${e.category}|${(e.party || '').trim().toLowerCase()}`;
    const L = (loanMap[k] ||= { category: e.category, lender: (e.party || '').trim(), bal: 0 });
    L.bal += e.direction === 'in' ? lkrOf(e) : -lkrOf(e);
  }
  const liabilities = Object.values(loanMap).filter((L) => r2(L.bal) > 0).map((L) => row({ type: catOf(L.category, custom).al || 'Other', lender: L.lender || catOf(L.category, custom).en, purpose: '', value: String(r2(L.bal)) }));
  // investments held: invested − withdrawn, by category + party
  const invMap = {};
  for (const e of entries) {
    if (e.kind !== 'investment' || e.entry_date > end) continue;
    const k = `${e.category}|${(e.party || '').trim().toLowerCase()}`;
    const I = (invMap[k] ||= { category: e.category, party: (e.party || '').trim(), bal: 0 });
    I.bal += e.direction === 'out' ? lkrOf(e) : -lkrOf(e);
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
const ACC_COLS = 'id, client_id, name, kind, scope, currency, bank, acno, opening_balance, opening_date, archived, sort, created_at';
const ENT_COLS = 'id, client_id, ya, entry_date, kind, direction, amount, currency, fx_rate, amount_lkr, to_amount, to_currency, fee, recurring_id, account_id, to_account_id, scope, category, party, description, ref_no, tax_deducted, doc_id, source, created_at, updated_at';
const ACC_COLS_V88 = ACC_COLS.replace(' currency,', '');
const ENT_COLS_V88 = ENT_COLS.replace(' currency, fx_rate, amount_lkr, to_amount, to_currency, fee, recurring_id,', '');
let v89 = true;   // false until the V89 script has run (the columns are missing) — Books still works in rupees
let v95 = true;   // V95: entries keep who recorded them (created_by) — false until the V95 script has run
const noV89 = (e) => /column .*(currency|fx_rate|amount_lkr|to_amount|fee|recurring_id)/.test(e?.message || '');

export async function loadBooks(clientId) {
  let [a, y, s] = await Promise.all([
    supabase.from('books_accounts').select(v89 ? ACC_COLS : ACC_COLS_V88).eq('client_id', clientId).order('sort').order('created_at'),
    supabase.from('books_years').select('*').eq('client_id', clientId),
    supabase.from('books_settings').select('data').eq('client_id', clientId).maybeSingle(),
  ]);
  if (a.error && noV89(a.error)) { v89 = false; a = await supabase.from('books_accounts').select(ACC_COLS_V88).eq('client_id', clientId).order('sort').order('created_at'); }
  if (a.error) { if (notSetUp(a.error)) return { missing: true, accounts: [], entries: [], years: [], settings: {} }; fail(a.error); }
  // entries in pages of 1000 (PostgREST limit)
  const entries = [];
  for (let from = 0; ; from += 1000) {
    const cols = (v89 ? ENT_COLS : ENT_COLS_V88) + (v95 ? ', created_by' : '');
    const { data, error } = await supabase.from('books_entries').select(cols).eq('client_id', clientId).order('entry_date').order('created_at').range(from, from + 999);
    if (error && v95 && /created_by/.test(error.message || '')) { v95 = false; from -= 1000; continue; }
    if (error) fail(error);
    entries.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { accounts: a.data || [], entries, years: y.data || [], settings: s.data?.data || {}, v89 };
}
export async function saveBookAccount(clientId, acc) {
  const row = { client_id: clientId, name: String(acc.name || '').trim().slice(0, 60), kind: acc.kind || 'cash', scope: acc.scope || 'business',
    bank: acc.bank || null, acno: acc.acno || null, opening_balance: r2(num(acc.opening_balance)), opening_date: acc.opening_date || null, archived: !!acc.archived, sort: acc.sort ?? 0 };
  if (!row.name) throw new Error('Give the account a name');
  if (v89) row.currency = acc.currency || 'LKR';
  else if (acc.currency && acc.currency !== 'LKR') throw new Error('Run the V89 script (multi-currency) in Supabase first.');
  const q = acc.id ? supabase.from('books_accounts').update(row).eq('id', acc.id) : supabase.from('books_accounts').insert(row);
  const { data, error } = await q.select(v89 ? ACC_COLS : ACC_COLS_V88).single();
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
  if (v89) {
    // the database takes the currency from the account; rate = Rs. per 1 unit (blank → the day's rate)
    row.fx_rate = num(e.fx_rate) > 0 ? Number(num(e.fx_rate).toFixed(8)) : null;
    row.to_amount = e.kind === 'transfer' && num(e.to_amount) > 0 ? r2(num(e.to_amount)) : null;
    row.fee = e.kind === 'transfer' ? r2(num(e.fee)) : 0;
    row.recurring_id = e.recurring_id || null;
  }
  const q = e.id ? supabase.from('books_entries').update(row).eq('id', e.id) : supabase.from('books_entries').insert(row);
  const { data, error } = await q.select((v89 ? ENT_COLS : ENT_COLS_V88) + (v95 ? ', created_by' : '')).single();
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
/** Money sent home + rates, for the remittance tracker */
export function remitStats(entries, accounts, from, to) {
  const list = entries.filter((e) => e.entry_date >= from && e.entry_date <= to && isRemit(e, accounts));
  const sent = {}; let lkr = 0, fees = 0;
  for (const e of list) { sent[e.currency || 'LKR'] = r2((sent[e.currency || 'LKR'] || 0) + num(e.amount)); lkr += lkrOf(e); fees += feeLkr(e); }
  // average rate per currency, weighted by amount sent
  const avg = {};
  for (const c of Object.keys(sent)) { const ls = list.filter((e) => (e.currency || 'LKR') === c); const amt = ls.reduce((s, e) => s + num(e.amount), 0); avg[c] = amt ? ls.reduce((s, e) => s + lkrOf(e), 0) / amt : null; }
  return { list, count: list.length, sent, lkr: r2(lkr), fees: r2(fees), avg };
}
export const rs = (n) => `Rs. ${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ─── V103: Books is private ──────────────────────────────
const V103 = 'Run the V103 script (Books privacy) in Supabase first.';
/** the client: let TaxMate see my Books for 1–7 days (0 = stop now) */
export async function setBooksHelpAccess(days) {
  const { data, error } = await supabase.rpc('books_help_access', { p_days: days });
  if (error) throw new Error(/function .* does not exist|schema cache|PGRST202/i.test(`${error.code} ${error.message}`) ? V103 : error.message.replace(/^.*?ERROR:\s*/, ''));
  return data;
}
/** { help_until } or null (before V103 / never switched on) */
export async function loadBooksAccess(clientId) {
  const { data, error } = await supabase.from('books_access').select('help_until').eq('client_id', clientId).maybeSingle();
  if (error) return null;
  return data && data.help_until && new Date(data.help_until) > new Date() ? data : null;
}
/** staff: { help_until, uses_books, years: [books_years rows] } — null before V103 (then Books opens as before) */
export async function adminBooksView(clientId) {
  const { data, error } = await supabase.rpc('admin_books_view', { p_client: clientId });
  if (error) { if (/function .* does not exist|schema cache|PGRST202/i.test(`${error.code} ${error.message}`)) return null; throw new Error(error.message); }
  return data;
}
