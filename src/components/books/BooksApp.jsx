// V88 — TaxMate Books: the client's daily bookkeeping (client portal and TaxMate admin)
// V89: Home (streak, insights, budgets, goals, money sent home), reports with charts the client customises,
//      Plan (budgets, goals, repeating entries, reminders), accounts in any currency.
import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  BookOpen, Plus, Minus, ArrowLeftRight, MoreHorizontal, Loader2, Search, Wallet, BarChart3, Landmark, Send, Lock, Unlock, CheckCircle2,
  Paperclip, Pencil, Archive, Download, FileSpreadsheet, Info, AlertTriangle, X, Check, Home, Target, HelpCircle, Users, FileText,
} from 'lucide-react';
import EntryForm, { MoneyBox } from './EntryForm';
import BooksHome from './BooksHome';
import BooksReports from './BooksReports';
import BooksPlan from './BooksPlan';
import BooksGuide from './BooksGuide';
import BooksPlanCard, { BooksPlanChip, useBooksPlan } from './BooksPlanCard';
import InstallAppCard from '../InstallAppCard';
import VerifyEmailBanner from './VerifyEmailBanner';
import BooksFamily from './BooksFamily';
import BooksInvoices from './BooksInvoices';
import { BooksSetupWizard, BooksTour, WelcomeAgain } from './BooksWelcome';
import { loadFamily, peopleOf, whoOf } from '../../lib/booksFamily';
import {
  KINDS, SCOPES, ACCOUNT_KINDS, MONTHS, catOf, balances, summarize, yearList, currentYA, yaStart, yaEnd, todayISO,
  loadBooks, saveBookAccount, deleteBookAccount, saveBookSettings, shareYear, adminYear, toIncomeSheet, toAssetStatement, mergeAssetStatement,
  markImported, YEAR_STATUS, fm, r2, curOf, isRemit, shareYearPack, taxItems, setBooksHelpAccess, loadBooksAccess,
} from '../../lib/books';
import { loadRates, money, curInfo, CURRENCY_CODES, rateOf, lkrOf, valueIn } from '../../lib/booksFx';
import { flows, sumV, nextDate, newId } from '../../lib/booksInsights';
import { supabase } from '../../lib/supabase';
import { emptySheet } from '../../lib/incomeSheet';
import { createStatement } from '../../lib/assets';
import { downloadXlsx } from '../../lib/xlsx';

const kindTxt = { income: 'text-emerald-700', expense: 'text-rose-700', transfer: 'text-sky-700', asset: 'text-violet-700', investment: 'text-amber-700', loan: 'text-slate-700' };
const sign = (e) => (e.kind === 'transfer' ? '' : (e.kind === 'income' || e.direction === 'in') ? '+' : '−');
/** the 3–4 header cards: business view when there is business activity, otherwise income / spending / saved */
function headerCards(H, scope) {
  const biz = [['Business income', H.bizIncome], ['Business expenses', H.bizExpense], [H.bizProfit >= 0 ? 'Business profit' : 'Business loss', H.bizProfit, true]];
  const per = [['Income', H.personalIncome], ['Spending', H.personalExpense], [H.personalIncome >= H.personalExpense ? 'Saved' : 'Overspent', H.personalIncome - H.personalExpense, true]];
  if (scope === 'business') return biz;
  if (scope === 'personal' || !(H.bizIncome || H.bizExpense)) return H.remit > 0 ? [...per, ['Sent home 🇱🇰', H.remit]] : per;
  return [...biz, ['Personal income', H.personalIncome]];
}
const urlParam = (k) => { try { return new URLSearchParams(window.location.search).get(k); } catch { return null; } };

/** role 'client' | 'admin'. on = add-on active (client can write). member = V95 family member mode { owner_name, role } (clientId = the family Admin's). */
export default function BooksApp({ clientId, client = {}, role = 'client', on = true, userId, member = null, onLeftFamily }) {
  const memberMode = !!member;
  const [planInfo, reloadPlan] = useBooksPlan(role === 'client' && !memberMode);   // V94 Free / paid plans
  const admin = role === 'admin';
  // V95 family: who recorded what
  const [fam, setFam] = useState(null);
  const reloadFam = () => loadFamily(memberMode || admin ? clientId : null).then(setFam);
  useEffect(() => { reloadFam(); }, [clientId, memberMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const people = useMemo(() => (fam && (fam.members || []).some((m) => m.status === 'active') ? peopleOf(fam) : null), [fam]);
  const [db, setDb] = useState(null);
  const [ya, setYa] = useState(currentYA());
  const [scope, setScope] = useState('all');
  const [tab, setTab] = useState(() => (['home', 'entries', 'reports', 'invoices', 'plan', 'family', 'accounts', 'year', 'help'].includes(urlParam('tab')) ? urlParam('tab') : 'home'));
  const [fx, setFx] = useState(null);
  const [curPick, setCurPick] = useState(null);
  const [form, setForm] = useState(null);
  const [accForm, setAccForm] = useState(null);
  const [q, setQ] = useState('');
  const [month, setMonth] = useState('all');
  const [kindF, setKindF] = useState('all');
  const [more, setMore] = useState(false);
  // V99: first-time setup wizard + screen tour (both can be skipped)
  const [wizard, setWizard] = useState(false);
  const [tour, setTour] = useState(false);
  const tourKey = `tm_books_tour_${memberMode ? 'm' : 'o'}_${clientId}`;
  // V103: "Let TaxMate see my Books" (help access) — the client's own Books only
  const [access, setAccess] = useState(null);
  useEffect(() => { if (!admin && !memberMode) loadBooksAccess(clientId).then(setAccess); }, [clientId, admin, memberMode]);

  const reload = async () => { try { setDb(await loadBooks(clientId)); } catch (e) { toast.error(e.message); setDb({ accounts: [], entries: [], years: [], settings: {} }); } };
  useEffect(() => { reload(); }, [clientId]); // eslint-disable-line react-hooks/exhaustive-deps
  // V97: payments recorded in Invoices land in Books — refresh when leaving that tab
  const prevTab = useRef(tab);
  useEffect(() => { if (prevTab.current === 'invoices' && tab !== 'invoices') reload(); prevTab.current = tab; }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  // display currency: chosen in Plan (saved) → else a foreign account's currency → LKR
  const cur = curPick || db?.settings?.display_currency || db?.accounts.find((a) => !a.archived && curOf(a) !== 'LKR')?.currency || 'LKR';
  const curKey = db ? [...new Set([...db.accounts.map(curOf), cur])].sort().join(',') : '';
  useEffect(() => {
    if (!db || db.missing) return undefined;
    let stop = false;
    loadRates(curKey.split(','), [yaEnd(ya), todayISO()]).then((r) => { if (!stop) setFx(r); }).catch(() => { if (!stop) setFx({ latest: {}, days: {} }); });
    return () => { stop = true; };
  }, [curKey, ya, db?.missing]); // eslint-disable-line react-hooks/exhaustive-deps
  // V99: a new owner (no accounts, never set up) gets the setup wizard; a new family member gets the tour
  useEffect(() => {
    if (!db || db.missing || admin) return;
    if (memberMode) { let seen = false; try { seen = localStorage.getItem(tourKey) === '1'; } catch { /* ignore */ } if (!seen) setTimeout(() => setTour(true), 600); return; }
    if (on && !db.settings?.onboard && !db.accounts.length && !db.entries.length && urlParam('add') !== '1') setWizard(true);
  }, [!!db, db?.missing, clientId]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeTour = () => { setTour(false); try { localStorage.setItem(tourKey, '1'); } catch { /* ignore */ } };
  // ?add=1 (from the daily reminder) opens a new expense
  useEffect(() => {
    if (db && !db.missing && urlParam('add') === '1' && db.accounts.some((a) => !a.archived)) setForm(withDefaults({ kind: 'expense' }));
  }, [db?.missing]); // eslint-disable-line react-hooks/exhaustive-deps

  const years = useMemo(() => (db ? yearList(db.entries) : [ya]), [db, ya]);
  const yrow = db?.years.find((y) => y.ya === ya);
  const status = yrow?.status || 'open';
  const locked = !admin && (status !== 'open' || !on || member?.role === 'viewer');
  const custom = useMemo(() => db?.settings?.categories || [], [db]);
  const S = useMemo(() => (db ? summarize(ya, db.accounts, db.entries, custom, fx) : null), [db, ya, custom, fx]);
  const today = useMemo(() => (db ? balances(db.accounts, db.entries, todayISO()) : {}), [db]);
  // header cards for the Y/A in the display currency
  const H = useMemo(() => {
    if (!db) return null;
    const fl = flows(db.entries, yaStart(ya), yaEnd(ya), cur, fx);
    const g = (k, sc) => sumV(fl.filter((x) => x.kind === k && x.e.scope === sc));
    const h = { bizIncome: g('income', 'business'), bizExpense: g('expense', 'business'), personalIncome: g('income', 'personal'), personalExpense: g('expense', 'personal') };
    const remit = db.entries.filter((e) => e.ya === ya && isRemit(e, db.accounts));
    return { ...h, bizProfit: h.bizIncome - h.bizExpense, remit: remit.reduce((s0, e) => s0 + valueIn(e, cur, fx), 0) };
  }, [db, ya, cur, fx]);

  if (!db) return <div className="card p-10 text-center text-gray-400"><Loader2 className="mx-auto animate-spin" /></div>;
  if (db.missing) return <div className="card p-6 text-sm text-amber-800">TaxMate Books is not set up yet (run the V88 script in Supabase).</div>;

  const accName = (id) => db.accounts.find((a) => a.id === id)?.name || '—';
  const inScope = (e) => scope === 'all' || e.scope === scope || (e.kind === 'transfer' && (db.accounts.find((a) => a.id === e.account_id)?.scope === scope || db.accounts.find((a) => a.id === e.to_account_id)?.scope === scope));
  const list = db.entries.filter((e) => e.ya === ya && inScope(e) && (kindF === 'all' || e.kind === kindF) && (month === 'all' || Number(e.entry_date.slice(5, 7)) === Number(month))
    && (!q || `${catOf(e.category, custom).en} ${e.party || ''} ${e.description || ''} ${e.ref_no || ''} ${e.amount}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (b.entry_date.localeCompare(a.entry_date) || String(b.created_at).localeCompare(String(a.created_at))));
  const byDate = list.reduce((m, e) => { (m[e.entry_date] ||= []).push(e); return m; }, {});

  const open = (entry) => {
    if (!db.accounts.filter((a) => !a.archived).length) { setTab('accounts'); setAccForm({ kind: 'cash', scope: 'personal', name: 'Cash in hand' }); return toast('Add an account first (cash or bank)', { icon: 'ℹ️' }); }
    if (entry.remit) {
      const live = db.accounts.filter((a) => !a.archived);
      const from = live.find((a) => curOf(a) !== 'LKR'), to = live.find((a) => curOf(a) === 'LKR' && a.kind === 'bank') || live.find((a) => curOf(a) === 'LKR');
      if (!from || !to) { setTab('accounts'); return toast('Add your foreign account (e.g. Woori ₩) and your Sri Lankan bank account first', { icon: 'ℹ️' }); }
      return setForm({ kind: 'transfer', category: 'remittance', scope: 'personal', account_id: from.id, to_account_id: to.id });
    }
    setForm(withDefaults(entry));
  };
  // a new entry starts with the account (and business / personal) last used for that type
  function withDefaults(entry) {
    if (entry.id || entry.account_id) return entry;
    const live = db.accounts.filter((a) => !a.archived);
    const last = [...db.entries].filter((e) => e.kind === entry.kind && live.some((a) => a.id === e.account_id) && (!entry.scope || e.scope === entry.scope))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
    if (last) return { ...entry, account_id: last.account_id, scope: last.scope, ...(entry.kind === 'transfer' ? { to_account_id: last.to_account_id } : {}) };
    const acc = live.find((a) => !entry.scope || a.scope === entry.scope) || live[0];
    return acc ? { ...entry, account_id: acc.id, scope: entry.scope || acc.scope } : entry;
  }
  const saved = async (row, { again, repeat } = {}) => {
    setDb((d) => ({ ...d, entries: [...d.entries.filter((x) => x.id !== row.id), row] }));
    if (row.ya !== ya) setYa(row.ya);
    toast.success(again ? 'Saved — add the next one' : 'Saved');
    if (planInfo?.plan?.entries_month) reloadPlan();
    if (!again) setForm(null);
    try {
      if (row.recurring_id && (st.recurring || []).some((x) => x.id === row.recurring_id)) {
        await onSettings({ ...st, recurring: st.recurring.map((x) => (x.id === row.recurring_id ? { ...x, next: nextDate(x, row.entry_date > x.next ? row.entry_date : x.next) } : x)) });
      } else if (repeat) {
        const rule = { id: newId(), every: repeat.every, day: Number(row.entry_date.slice(8, 10)), active: true, template: { ...repeat.template, entry_date: undefined } };
        rule.next = nextDate(rule, row.entry_date);
        await onSettings({ ...st, recurring: [...(st.recurring || []), rule].slice(-40) });
        toast.success(`Repeats ${repeat.every === 'week' ? 'weekly' : 'monthly'} — next on ${rule.next}`, { icon: '🔁' });
      }
    } catch (e) { toast.error(e.message); }
  };
  const onSettings = async (data) => { if (memberMode) { setDb((d) => ({ ...d, settings: data })); return; } await saveBookSettings(clientId, data); if (data.display_currency !== db.settings?.display_currency) setCurPick(null); setDb((d) => ({ ...d, settings: data })); };
  const st = db.settings || {};
  // repeating entries: add from Home (opens the form on the due date) / skip to the next date
  const openDue = (r) => setForm({ ...r.template, id: undefined, entry_date: r.next, recurring_id: r.id, fx_rate: undefined });
  const skipDue = async (r) => { try { await onSettings({ ...st, recurring: (st.recurring || []).map((x) => (x.id === r.id ? { ...x, next: nextDate(x, x.next) } : x)) }); toast.success(`Skipped — next ${nextDate(r, r.next)}`); } catch (e) { toast.error(e.message); } };

  const exportXlsx = () => {
    const rows = [[{ v: `TaxMate Books — ${client.full_name || ''} — Y/A ${ya}`, s: 't' }], [],
      ['Date', 'Type', 'Business / Personal', 'Category', 'Account', 'To account', 'Customer / supplier', 'Bill No.', 'Note', 'Currency', 'Money in', 'Money out', 'Tax deducted', 'Rate (Rs. per 1)', 'Rupees', 'Received', 'Fee'].map((v) => ({ v, s: 'h' }))];
    for (const e of [...db.entries.filter((x) => x.ya === ya)].sort((a, b) => a.entry_date.localeCompare(b.entry_date))) {
      const inn = e.kind === 'income' || e.direction === 'in';
      rows.push([e.entry_date, KINDS[e.kind].en + (['asset', 'investment', 'loan'].includes(e.kind) ? ` — ${KINDS[e.kind][e.direction]}` : ''), SCOPES[e.scope].en, catOf(e.category, custom).en, accName(e.account_id), e.to_account_id ? accName(e.to_account_id) : '',
        e.party || '', e.ref_no || '', e.description || '', e.currency || 'LKR', e.kind !== 'transfer' && inn ? { v: Number(e.amount), s: 'm' } : '', e.kind === 'transfer' || !inn ? { v: Number(e.amount), s: 'm' } : '', Number(e.tax_deducted) ? { v: Number(e.tax_deducted), s: 'm' } : '',
        { v: Number(e.fx_rate) || 1, s: 'n' }, { v: lkrOf(e), s: 'm' }, e.kind === 'transfer' && e.to_amount ? `${e.to_currency || ''} ${e.to_amount}` : '', Number(e.fee) ? { v: Number(e.fee), s: 'm' } : '']);
    }
    const acc = [[{ v: `Accounts — Y/A ${ya}`, s: 't' }], [], ['Account', 'Type', 'Business / Personal', 'Currency', 'Bank', 'Account No.', `Balance ${yaStart(ya)}`, `Balance ${yaEnd(ya)}`, `Rate ${yaEnd(ya)}`, 'Rupees'].map((v) => ({ v, s: 'h' })),
      ...S.accounts.map((a) => [a.name, ACCOUNT_KINDS[a.kind]?.en, SCOPES[a.scope].en, a.currency, a.bank || '', a.acno || '', { v: a.open, s: 'm' }, { v: a.close, s: 'm' }, a.rate ? { v: a.rate, s: 'n' } : '', a.closeLkr != null ? { v: a.closeLkr, s: 'm' } : ''])];
    const sum = [[{ v: `Summary by category — Y/A ${ya}`, s: 't' }], [], ['Type', 'Business / Personal', 'Category', ...MONTHS, 'Total'].map((v) => ({ v, s: 'h' })),
      ...S.rows.map((x) => [KINDS[x.kind].en + (x.direction ? ` — ${KINDS[x.kind][x.direction]}` : ''), SCOPES[x.scope].en, x.cat.en, ...x.months.map((v) => (v ? { v, s: 'm' } : '')), { v: x.total, s: 'mb' }])];
    downloadXlsx(`TaxMate_Books_${ya.replace('/', '-')}_${(client.full_name || 'client').replace(/\s+/g, '_')}.xlsx`, [{ name: 'Entries', rows, freeze: 3, widths: [11, 18, 12, 28, 18, 18, 22, 12, 28, 8, 13, 13, 12, 12, 13, 14, 10] }, { name: 'Accounts', rows: acc, widths: [24, 14, 14, 8, 18, 16, 16, 16, 12, 14] }, { name: 'Summary', rows: sum, freeze: 3, widths: [20, 12, 30, ...Array(12).fill(11), 13] }]);
  };

  const TABS = memberMode
    ? [['home', 'Home', Home], ['entries', 'Entries', Wallet], ['reports', 'Reports', BarChart3], ['family', 'Family', Users], ['help', 'Help · උදව්', HelpCircle]]
    : [['home', 'Home', Home], ['entries', 'Entries', Wallet], ['reports', 'Reports', BarChart3], ...(admin ? [] : [['invoices', 'Invoices', FileText]]), ['plan', 'Plan', Target], ...(admin ? [] : [['family', 'Family', Users]]), ['accounts', 'Accounts', Landmark], ['year', 'Year end', Send], ['help', 'Help · උදව්', HelpCircle]];
  // V90: the currency picked at the top becomes the client's default (home) currency — Books opens in it next time
  const homeCur = st.display_currency || null;
  const pickCur = async (c) => {
    setCurPick(c);
    if (admin || !on || c === homeCur) return;
    try { await onSettings({ ...st, display_currency: c }); toast.success(`${curInfo(c).flag} ${c} is now your default currency — Books opens in ${c}`, { duration: 3500 }); }
    catch { /* shown for this visit only */ }
  };
  const guideGo = (action, arg) => { if (action === 'add') open(arg); else setTab(arg); try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* ignore */ } };
  const tday = todayISO();
  const fmtC = (v) => money(v, cur, { dp: 0 });

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary-800 via-primary-700 to-indigo-800 p-4 text-white shadow sm:p-5">
        <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-gold-500/20 blur-2xl" />
        <div className="relative flex flex-wrap items-center gap-3">
          <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-white/15"><BookOpen size={22} className="text-gold-400" /></div>
          <div className="min-w-0 flex-1 basis-40"><div className="text-lg font-bold">TaxMate Books</div><div className={`${memberMode ? '' : 'hidden sm:block'} text-xs text-primary-100`}>{memberMode ? `👪 ${member.owner_name}'s family books · ${member.role === 'viewer' ? 'view only' : 'you record your own spending'}` : 'Daily income & expenses — business and personal kept apart · දෛනික ගිණුම්'}</div></div>
          <select value={ya} onChange={(e) => setYa(e.target.value)} className="rounded-lg border-0 bg-white/15 px-2 py-1.5 text-sm font-semibold text-white focus:outline-none [&>option]:text-gray-900">{years.map((y) => <option key={y} value={y}>Y/A {y}</option>)}</select>
          <select data-tour="currency" value={cur} onChange={(e) => pickCur(e.target.value)} title={admin ? 'Show totals in (for this visit)' : 'My currency — becomes the default'} aria-label="Currency" className="rounded-lg border-0 bg-white/15 px-2 py-1.5 text-sm font-semibold text-white focus:outline-none [&>option]:text-gray-900">{[...new Set([...db.accounts.map(curOf), 'LKR', cur, ...CURRENCY_CODES])].map((k) => <option key={k} value={k}>{curInfo(k).flag} {k}{k === homeCur ? ' ★' : ''}</option>)}</select>
          <button data-tour="help" type="button" onClick={() => setTab('help')} title="Help · උදව්" aria-label="Help" className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"><HelpCircle size={16} /></button>
          {!admin && <BooksPlanChip info={planInfo} onOpen={() => setTab('plan')} />}
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${YEAR_STATUS[status].cls}`}>{YEAR_STATUS[status].en}</span>
          <button type="button" onClick={exportXlsx} className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-semibold hover:bg-white/20"><FileSpreadsheet size={13} /> Excel</button>
        </div>
        <div data-tour="scope" className="relative mt-3 flex gap-1 rounded-xl bg-white/10 p-1 text-xs font-semibold">
          {[['all', 'All'], ['business', '🏪 Business'], ['personal', '🏠 Personal']].map(([k, l]) => <button key={k} type="button" onClick={() => setScope(k)} className={`flex-1 rounded-lg py-1.5 ${scope === k ? 'bg-gold-500 text-primary-900' : 'text-primary-100 hover:bg-white/10'}`}>{l}</button>)}
        </div>
        <div className="relative mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {headerCards(H, scope).map(([l, v, strong]) => (
            <div key={l} className={`rounded-xl p-2.5 ${strong ? 'bg-white text-primary-900' : 'bg-white/10'}`}><div className={`text-[11px] ${strong ? 'text-gray-500' : 'text-primary-100'}`}>{l} · Y/A {ya}</div><div className={`truncate text-base font-black tabular-nums sm:text-lg ${strong && v < 0 ? 'text-red-600' : ''}`}>{fmtC(v)}</div></div>
          ))}
        </div>
      </div>

      {!on && !admin && <div className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle size={16} className="mt-0.5 flex-shrink-0" /><span>TaxMate Books is not active. You can see and download your records; to add new ones choose a plan in <button type="button" onClick={() => setTab('plan')} className="font-bold underline">Books → Plan</button> or ask TaxMate.</span></div>}
      {status !== 'open' && !admin && <div className="flex gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900"><Lock size={16} className="mt-0.5 flex-shrink-0" /><span>Y/A {ya} is shared with TaxMate{yrow?.shared_at ? ` on ${new Date(yrow.shared_at).toLocaleDateString('en-GB')}` : ''} and locked. Ask TaxMate if something must change.</span></div>}

      {access && !admin && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><Unlock size={16} className="flex-shrink-0" /><span className="min-w-0 flex-1">TaxMate can see your Books until <b>{new Date(access.help_until).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b>.</span>
        <button type="button" onClick={async () => { try { await setBooksHelpAccess(0); setAccess(null); toast.success('Stopped — your Books are private again'); } catch (e) { toast.error(e.message); } }} className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-emerald-800 ring-1 ring-emerald-300">Stop now</button></div>}
      {!admin && <VerifyEmailBanner />}
      {!admin && <InstallAppCard title="Get TaxMate Books on your phone" subtitle="Record income and spending in seconds from your home screen · phone එකට app එක දාගන්න" storageKey="tm_install_books" />}

      {/* Quick add */}
      {!locked && (
        <div data-tour="quick" className="grid grid-cols-4 gap-2">
          <button type="button" onClick={() => open({ kind: 'income', scope: scope === 'all' ? undefined : scope })} className="flex flex-col items-center gap-0.5 rounded-2xl bg-emerald-600 py-3 text-white shadow-sm hover:bg-emerald-700"><Plus size={20} /><span className="text-xs font-bold">Income</span><span className="text-[10px] opacity-80">ආදායම</span></button>
          <button type="button" onClick={() => open({ kind: 'expense', scope: scope === 'all' ? undefined : scope })} className="flex flex-col items-center gap-0.5 rounded-2xl bg-rose-600 py-3 text-white shadow-sm hover:bg-rose-700"><Minus size={20} /><span className="text-xs font-bold">Expense</span><span className="text-[10px] opacity-80">වියදම</span></button>
          <button type="button" onClick={() => open({ kind: 'transfer' })} className="flex flex-col items-center gap-0.5 rounded-2xl bg-sky-600 py-3 text-white shadow-sm hover:bg-sky-700"><ArrowLeftRight size={20} /><span className="text-xs font-bold">{db.accounts.some((a) => !a.archived && curOf(a) !== 'LKR') ? 'Transfer / home' : 'Transfer'}</span><span className="text-[10px] opacity-80">මාරු</span></button>
          <div className="relative">
            <button type="button" onClick={() => setMore((m) => !m)} className="flex h-full w-full flex-col items-center gap-0.5 rounded-2xl bg-gray-700 py-3 text-white shadow-sm hover:bg-gray-800"><MoreHorizontal size={20} /><span className="text-xs font-bold">More</span><span className="text-[10px] opacity-80">වත්කම් / ණය</span></button>
            {more && (
              <div className="absolute right-0 top-full z-20 mt-1 w-56 overflow-hidden rounded-xl border border-gray-100 bg-white py-1 shadow-xl">
                {['asset', 'investment', 'loan'].map((k) => <button key={k} type="button" onClick={() => { setMore(false); open({ kind: k, scope: scope === 'all' ? undefined : scope }); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50">{KINDS[k].emoji} <span><b className="block text-gray-800">{KINDS[k].en}</b><span className="text-[11px] text-gray-500">{KINDS[k].out} / {KINDS[k].in}</span></span></button>)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Account balances today */}
      {db.accounts.some((a) => !a.archived) && (
        <div data-tour="balances" className="flex gap-2 overflow-x-auto pb-1">
          {db.accounts.filter((a) => !a.archived && (scope === 'all' || a.scope === scope)).map((a) => (
            <button key={a.id} type="button" onClick={() => { setTab('entries'); setQ(a.name); }} className="min-w-[9.5rem] flex-shrink-0 rounded-xl border border-gray-100 bg-white p-2.5 text-left shadow-sm hover:border-primary-200">
              <div className="truncate text-[11px] text-gray-500">{ACCOUNT_KINDS[a.kind]?.emoji} {a.name} · {SCOPES[a.scope].en}</div>
              <div className={`font-black tabular-nums ${today[a.id] < 0 ? 'text-red-600' : 'text-gray-900'}`}>{money(today[a.id], curOf(a))}</div>
              {curOf(a) !== 'LKR' && rateOf(fx, curOf(a)) && <div className="text-[10px] text-gray-400">≈ {money(today[a.id] * rateOf(fx, curOf(a)), 'LKR', { dp: 0 })}</div>}
            </button>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div data-tour="tabs" className="tm-glass-tabs flex gap-1 overflow-x-auto rounded-2xl p-1.5" role="tablist" aria-label="TaxMate Books">
        {TABS.map(([k, l, I]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="tm-glass-tab flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"><I size={14} /> {l}</button>)}
      </div>

      {tab === 'entries' && (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap gap-2 border-b border-gray-100 p-3">
            <div className="relative min-w-[10rem] flex-1"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search category, supplier, note, amount" className="input py-1.5 pl-8 text-sm" />{q && <button type="button" onClick={() => setQ('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400"><X size={14} /></button>}</div>
            <select value={month} onChange={(e) => setMonth(e.target.value)} className="input w-auto py-1.5 text-sm"><option value="all">All months</option>{MONTHS.map((m, i) => <option key={m} value={i < 9 ? i + 4 : i - 8}>{m}</option>)}</select>
            <select value={kindF} onChange={(e) => setKindF(e.target.value)} className="input w-auto py-1.5 text-sm"><option value="all">All types</option>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.en}</option>)}</select>
          </div>
          {!list.length ? (
            <div className="p-8 text-center text-sm text-gray-500">{db.entries.length ? 'No entries match.' : <>No entries yet. Tap <b>Income</b> or <b>Expense</b> above to record the first one.<span className="mt-1 block text-xs">පළමු ගනුදෙනුව ඇතුළත් කිරීමට ඉහත Income හෝ Expense ඔබන්න.</span></>}</div>
          ) : (
            <div className="divide-y divide-gray-50">
              {Object.entries(byDate).map(([d, es]) => (
                <div key={d}>
                  <div className="bg-gray-50 px-3 py-1 text-[11px] font-semibold text-gray-500">{new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</div>
                  {es.map((e) => {
                    const c = catOf(e.category, custom);
                    return (
                      <button key={e.id} type="button" onClick={() => setForm({ ...e })} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-primary-50/40">
                        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gray-100 text-base">{c.emoji}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-gray-800">{c.en}{['asset', 'investment', 'loan'].includes(e.kind) ? <span className="font-normal text-gray-500"> · {KINDS[e.kind][e.direction]}</span> : ''}{e.party ? <span className="font-normal text-gray-500"> · {e.party}</span> : ''}</span>
                          <span className="block truncate text-[11px] text-gray-500">{e.kind === 'transfer' ? `${accName(e.account_id)} → ${accName(e.to_account_id)}` : accName(e.account_id)} · <span className={e.scope === 'business' ? 'text-indigo-600' : 'text-teal-600'}>{SCOPES[e.scope].en}</span>{e.description ? ` · ${e.description}` : ''}{Number(e.tax_deducted) ? ` · tax ${fm(e.tax_deducted)}` : ''}{people && <span className="font-semibold" style={{ color: whoOf(people, e)?.color }}> · by {whoOf(people, e)?.name}</span>}</span>
                        </span>
                        {e.doc_id && <Paperclip size={13} className="flex-shrink-0 text-gray-400" />}
                        <span className={`flex-shrink-0 text-right text-sm font-bold tabular-nums ${kindTxt[e.kind]}`}>{sign(e)}{money(e.amount, e.currency || 'LKR')}
                          {e.kind === 'transfer' && e.to_currency && e.to_currency !== e.currency ? <span className="block text-[10px] font-semibold text-emerald-700">→ {money(e.to_amount, e.to_currency)}</span>
                            : (e.currency || 'LKR') !== 'LKR' ? <span className="block text-[10px] font-normal text-gray-400">≈ {money(lkrOf(e), 'LKR', { dp: 0 })}</span> : null}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          <div className="border-t border-gray-100 px-3 py-2 text-[11px] text-gray-400">{list.length} entr{list.length === 1 ? 'y' : 'ies'} · Y/A {ya} (1 April – 31 March)</div>
        </div>
      )}

      {tab === 'home' && <BooksHome db={db} fx={fx} cur={cur} today={tday} locked={locked} admin={admin} onAdd={open} onDue={openDue} onSkipDue={skipDue} onSettings={onSettings} onTab={setTab} />}
      {tab === 'reports' && <BooksReports db={db} fx={fx} cur={cur} today={tday} locked={!admin && !on} onSettings={onSettings} clientName={client.full_name} taxView={<Reports S={S} scope={scope} />} />}
      {tab === 'help' && !admin && <WelcomeAgain onTour={() => { setTab('home'); setTimeout(() => setTour(true), 300); }} onWizard={!memberMode && on ? () => setWizard(true) : null} />}
      {tab === 'help' && <BooksGuide db={db} go={guideGo} locked={locked} />}
      {tab === 'invoices' && !admin && !memberMode && <BooksInvoices clientId={clientId} db={db} settings={st} onSettings={onSettings} onReload={reload} onTab={setTab} />}
      {tab === 'family' && (fam ? <BooksFamily fam={fam} db={db} fx={fx} cur={cur} people={people} settings={st} onSettings={onSettings} onReloadFamily={reloadFam} onTab={setTab} onLeft={onLeftFamily} />
        : <div className="card p-6 text-sm text-gray-500">Family members open after the V95 update. · පවුලේ සාමාජිකයන් ඉක්මනින්.</div>)}
      {tab === 'plan' && !admin && <BooksPlanCard info={planInfo} clientId={clientId} onChanged={reloadPlan} />}
      {tab === 'plan' && <BooksPlan db={db} fx={fx} cur={cur} today={tday} locked={!admin && !on} admin={admin} onSettings={onSettings} onDue={openDue} client={client} clientId={clientId} onReload={reload} />}
      {tab === 'accounts' && <Accounts db={db} S={S} today={today} fx={fx} locked={!admin && !on} onEdit={setAccForm} />}
      {tab === 'year' && <YearEnd db={db} S={S} fx={fx} ya={ya} yrow={yrow} admin={admin} on={on} clientId={clientId} client={client} userId={userId} reload={reload} access={access} onAccess={setAccess} />}

      {form && <EntryForm entry={form} accounts={db.accounts} settings={db.settings} onSettings={onSettings} clientId={clientId} role={role} userId={userId} v89={db.v89 !== false}
        locked={!admin && (!on || member?.role === 'viewer' || (memberMode && form.id && form.created_by && form.created_by !== userId) || (form.ya ? (db.years.find((y) => y.ya === form.ya)?.status || 'open') !== 'open' : status !== 'open'))}
        onSaved={saved} onDeleted={(id) => { setDb((d) => ({ ...d, entries: d.entries.filter((x) => x.id !== id) })); setForm(null); toast.success('Deleted'); }} onClose={() => setForm(null)} />}
      {wizard && <BooksSetupWizard clientId={clientId} client={client} db={db} planInfo={planInfo} settings={st} onSettings={onSettings}
        onAccounts={(rows) => setDb((d) => ({ ...d, accounts: [...d.accounts.filter((a) => !rows.some((r) => r.id === a.id)), ...rows] }))}
        onEntry={(row) => { setDb((d) => ({ ...d, entries: [...d.entries.filter((x) => x.id !== row.id), row] })); if (row.ya && row.ya !== ya) setYa(row.ya); if (planInfo?.plan?.entries_month) reloadPlan(); }}
        onClose={() => { setWizard(false); setTab('home'); }} onTour={() => setTimeout(() => setTour(true), 400)} />}
      {tour && <BooksTour member={memberMode} onClose={closeTour} />}
      {accForm && <AccountForm acc={accForm} clientId={clientId} hasEntries={!!accForm.id && db.entries.some((e) => e.account_id === accForm.id || e.to_account_id === accForm.id)} v89={db.v89 !== false} onClose={() => setAccForm(null)} onSaved={(row) => { setDb((d) => ({ ...d, accounts: [...d.accounts.filter((a) => a.id !== row.id), row] })); setAccForm(null); toast.success('Account saved'); }}
        onDeleted={(id) => { setDb((d) => ({ ...d, accounts: d.accounts.filter((a) => a.id !== id) })); setAccForm(null); }} />}
    </div>
  );
}

// ─── Reports & tax preview ───────────────────────────────
function Reports({ S, scope }) {
  const rows = S.rows.filter((x) => scope === 'all' || x.scope === scope);
  const groups = [['income', 'business', 'Business income'], ['expense', 'business', 'Business expenses'], ['income', 'personal', 'Personal income'], ['expense', 'personal', 'Personal expenses'],
    ['asset', null, 'Assets'], ['investment', null, 'Investments'], ['loan', null, 'Loans'], ['transfer', null, 'Transfers']];
  const t = S.t;
  return (
    <div className="space-y-4">
      <div className="card overflow-x-auto">
        <div className="card-header"><BarChart3 size={16} /> Tax year by month — Y/A {S.ya} <span className="text-[11px] font-normal text-gray-500">· in rupees</span></div>
        <table className="w-full min-w-[900px] text-xs">
          <thead><tr className="bg-gray-50 text-gray-500"><th className="sticky left-0 bg-gray-50 px-3 py-2 text-left">Category</th>{MONTHS.map((m) => <th key={m} className="px-2 py-2 text-right">{m}</th>)}<th className="bg-primary-50 px-3 py-2 text-right text-primary-800">Total</th></tr></thead>
          <tbody>
            {groups.map(([k, sc, l]) => {
              const g = rows.filter((x) => x.kind === k && (!sc || x.scope === sc));
              if (!g.length) return null;
              const tot = MONTHS.map((_, i) => g.reduce((s, x) => s + x.months[i], 0));
              return [
                <tr key={l} className="bg-gray-50/60"><td colSpan={14} className="px-3 pb-1 pt-2.5 font-bold text-gray-700">{l}</td></tr>,
                ...g.map((x) => <tr key={`${k}${x.scope}${x.category}${x.direction}`} className="border-t border-gray-50"><td className="sticky left-0 bg-white px-3 py-1">{x.cat.emoji} {x.cat.en}{x.direction ? ` — ${KINDS[x.kind][x.direction]}` : ''}{!sc ? <span className="text-gray-400"> · {SCOPES[x.scope].en}</span> : ''}</td>{x.months.map((v, i) => <td key={i} className="px-2 py-1 text-right tabular-nums text-gray-600">{v ? fm(v) : ''}</td>)}<td className="bg-primary-50/50 px-3 py-1 text-right font-semibold tabular-nums">{fm(x.total)}</td></tr>),
                sc ? <tr key={`${l}-t`} className="border-t border-gray-200 font-bold"><td className="sticky left-0 bg-white px-3 py-1">Total</td>{tot.map((v, i) => <td key={i} className="px-2 py-1 text-right tabular-nums">{v ? fm(v) : ''}</td>)}<td className="bg-primary-50 px-3 py-1 text-right tabular-nums">{fm(tot.reduce((a, b) => a + b, 0))}</td></tr> : null,
              ];
            })}
            {scope !== 'personal' && (t.bizIncome || t.bizExpense) ? <tr className="border-t-2 border-primary-200 font-black text-primary-900"><td className="sticky left-0 bg-white px-3 py-1.5">Business profit / (loss)</td>{S.monthly.map((m, i) => { const p = r2(m.bizIncome - m.bizExpense); return <td key={i} className={`px-2 py-1.5 text-right tabular-nums ${p < 0 ? 'text-red-600' : ''}`}>{p ? fm(p) : ''}</td>; })}<td className={`bg-primary-50 px-3 py-1.5 text-right tabular-nums ${t.bizProfit < 0 ? 'text-red-600' : ''}`}>{fm(t.bizProfit)}</td></tr> : null}
          </tbody>
        </table>
        {!rows.length && <div className="p-6 text-center text-sm text-gray-500">Nothing recorded for Y/A {S.ya} yet.</div>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="card-header"><Info size={16} /> Tax preview — what goes to your return</div>
          <div className="space-y-1.5 p-4 text-sm">
            {t.bizIncome || t.bizExpense ? <div className="flex justify-between gap-3 rounded-lg bg-indigo-50 px-3 py-2 font-semibold text-indigo-900"><span>Business profit (before TaxMate's tax adjustments)</span><span className="tabular-nums">{fm(t.bizProfit)}</span></div> : null}
            {S.taxLines.filter((x) => x.tax !== 'Business income').map((x, i) => (
              <div key={i} className="flex justify-between gap-3 border-b border-gray-50 py-1"><span>{x.label}<span className="block text-[11px] text-gray-500">{x.tax}{x.deducted ? ` · tax deducted ${fm(x.deducted)}` : ''}</span></span><span className="tabular-nums">{fm(x.amount)}</span></div>
            ))}
            {t.taxDeducted > 0 && <div className="flex justify-between gap-3 pt-1 font-semibold text-emerald-800"><span>Tax already deducted (APIT / AIT / WHT) — a credit</span><span className="tabular-nums">{fm(t.taxDeducted)}</span></div>}
            {t.remitSent > 0 && <div className="flex justify-between gap-3 border-t border-gray-100 pt-1.5 text-sky-900"><span>Money sent home through banks (remitted){t.remitFees ? <span className="block text-[11px] text-gray-500">fees {fm(t.remitFees)}</span> : ''}</span><span className="tabular-nums">{fm(t.remitSent)}</span></div>}
            {t.foreignIncome > 0 && <p className="rounded-lg bg-amber-50 p-2 text-[11px] text-amber-900">Foreign income: if you lived abroad for 183 days or more in the year you may be non-resident, and foreign income may not be taxed in Sri Lanka. Income remitted through a bank also has special treatment. TaxMate checks this for you.</p>}
            {!S.taxLines.length && !t.bizIncome && <p className="text-gray-500">Nothing yet.</p>}
            <p className="pt-2 text-[11px] text-gray-400">A guide only — TaxMate prepares the actual computation (private use, depreciation → capital allowances, reliefs).</p>
          </div>
        </div>
        <div className="card">
          <div className="card-header"><Landmark size={16} /> Assets & liabilities — 31 March {parseInt(S.ya, 10) + 1}</div>
          <div className="space-y-1 p-4 text-sm">
            {S.accounts.filter((a) => a.close || a.open).map((a) => <div key={a.id} className="flex justify-between gap-3 border-b border-gray-50 py-1"><span>{ACCOUNT_KINDS[a.kind]?.emoji} {a.name} <span className="text-[11px] text-gray-400">{SCOPES[a.scope].en}</span></span><span className={`text-right tabular-nums ${a.close < 0 ? 'text-red-600' : ''}`}>{money(a.close, a.currency)}{a.currency !== 'LKR' && <span className="block text-[10px] text-gray-400">{a.closeLkr != null ? `≈ ${money(a.closeLkr, 'LKR', { dp: 0 })} @ ${a.rate}` : 'rate needed'}</span>}</span></div>)}
            {[['Assets bought', t.assetsBought], ['Assets sold', t.assetsSold], ['Invested', t.invested], ['Withdrawn from investments', t.withdrawn], ['Borrowed', t.borrowed], ['Loans repaid', t.repaid], ['Drawings (business → personal)', t.drawings], ['Capital put into the business', t.capitalIn]].filter(([, v]) => v).map(([l, v]) => <div key={l} className="flex justify-between gap-3 py-0.5 text-gray-600"><span>{l} during the year</span><span className="tabular-nums">{fm(v)}</span></div>)}
            <p className="pt-2 text-[11px] text-gray-400">These go to your Statement of Assets &amp; Liabilities when you share the year with TaxMate.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Accounts ────────────────────────────────────────────
function Accounts({ db, S, today, fx, locked, onEdit }) {
  return (
    <div className="card">
      <div className="card-header"><Landmark size={16} /> Accounts
        {!locked && <button type="button" onClick={() => onEdit({ kind: 'bank', scope: 'business', name: '' })} className="btn-primary ml-auto py-1 text-xs"><Plus size={13} /> Add account</button>}
      </div>
      <div className="divide-y divide-gray-50">
        {!db.accounts.length && <div className="space-y-3 p-6 text-center text-sm text-gray-500"><p>Add the places where your money is: cash, bank accounts, cards, eZ Cash / mCash. Mark each <b>Business</b> or <b>Personal</b>.</p>
          {!locked && <div className="flex flex-wrap justify-center gap-2">{[['Cash in hand — business', 'cash', 'business', 'LKR'], ['Business bank account', 'bank', 'business', 'LKR'], ['Personal savings', 'bank', 'personal', 'LKR'], ['Cash at home', 'cash', 'personal', 'LKR'], ['Korean bank account (₩)', 'bank', 'personal', 'KRW'], ['Cash — won (₩)', 'cash', 'personal', 'KRW']].map(([n, k, s, c]) => <button key={n} type="button" onClick={() => onEdit({ name: n.replace(/ \(₩\)$/, ''), kind: k, scope: s, currency: c })} className="btn-secondary text-xs">{c !== 'LKR' ? '🇰🇷' : ACCOUNT_KINDS[k].emoji} {n}</button>)}</div>}</div>}
        {db.accounts.map((a) => {
          const s = S.accounts.find((x) => x.id === a.id);
          return (
            <div key={a.id} className={`flex items-center gap-3 px-4 py-3 ${a.archived ? 'opacity-50' : ''}`}>
              <span className="text-2xl">{ACCOUNT_KINDS[a.kind]?.emoji}</span>
              <div className="min-w-0 flex-1"><div className="font-semibold text-gray-800">{a.name}{a.archived && <span className="ml-1.5 rounded bg-gray-100 px-1 text-[10px]">archived</span>}</div>
                <div className="text-[11px] text-gray-500">{curInfo(curOf(a)).flag} {curOf(a)} · {ACCOUNT_KINDS[a.kind]?.en} · <span className={a.scope === 'business' ? 'text-indigo-600' : 'text-teal-600'}>{SCOPES[a.scope].en}</span>{a.bank ? ` · ${a.bank}` : ''}{a.acno ? ` · ${a.acno}` : ''} · Y/A {S.ya}: {fm(s?.open)} → {fm(s?.close)}</div></div>
              <div className="text-right"><div className={`font-black tabular-nums ${today[a.id] < 0 ? 'text-red-600' : 'text-gray-900'}`}>{money(today[a.id], curOf(a))}</div><div className="text-[10px] text-gray-400">{curOf(a) !== 'LKR' && rateOf(fx, curOf(a)) ? `≈ ${money(today[a.id] * rateOf(fx, curOf(a)), 'LKR', { dp: 0 })}` : 'today'}</div></div>
              {!locked && <button type="button" onClick={() => onEdit({ ...a, opening_balance: String(a.opening_balance ?? '') })} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-primary-700" aria-label="Edit"><Pencil size={14} /></button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AccountForm({ acc, clientId, onClose, onSaved, onDeleted, hasEntries, v89 }) {
  const [f, setF] = useState({ kind: 'cash', scope: 'business', currency: 'LKR', name: '', bank: '', acno: '', opening_balance: '', opening_date: '', archived: false, ...acc });
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const save = async () => { setBusy(true); try { onSaved(await saveBookAccount(clientId, f)); } catch (e) { toast.error(e.message); } setBusy(false); };
  const del = async () => { if (!window.confirm('Delete this account?')) return; setBusy(true); try { await deleteBookAccount(f.id); onDeleted(f.id); toast.success('Deleted'); } catch (e) { toast.error(e.message); } setBusy(false); };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="w-full space-y-3 rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2"><Landmark size={18} className="text-primary-700" /><div className="flex-1 font-bold text-primary-900">{f.id ? 'Edit account' : 'New account'}</div><button type="button" onClick={onClose} className="p-1 text-gray-400"><X size={18} /></button></div>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">{Object.entries(ACCOUNT_KINDS).map(([k, v]) => <button key={k} type="button" onClick={() => set({ kind: k })} className={`rounded-xl border-2 px-1 py-2 text-[11px] font-semibold ${f.kind === k ? 'border-primary-500 bg-primary-50' : 'border-gray-200 text-gray-600'}`}><span className="block text-lg">{v.emoji}</span>{v.en}</button>)}</div>
        <div className="grid grid-cols-2 gap-2">{Object.entries(SCOPES).map(([k, s]) => <button key={k} type="button" onClick={() => set({ scope: k })} className={`rounded-xl border-2 px-3 py-2 text-sm font-semibold ${f.scope === k ? (k === 'business' ? 'border-indigo-500 bg-indigo-50' : 'border-teal-500 bg-teal-50') : 'border-gray-200 text-gray-500'}`}>{s.emoji} {s.en}</button>)}</div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="block text-xs font-semibold text-gray-600">Name<input className="input mt-1" maxLength={60} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. BOC savings / Woori bank" autoFocus /></label>
          <label className="block text-xs font-semibold text-gray-600">Currency
            <select className="input mt-1 w-auto text-sm" value={f.currency || 'LKR'} disabled={hasEntries || !v89} onChange={(e) => set({ currency: e.target.value })}>{CURRENCY_CODES.map((k) => <option key={k} value={k}>{curInfo(k).flag} {k}</option>)}</select></label>
        </div>
        {hasEntries && <p className="-mt-1 text-[11px] text-gray-400">The currency cannot change once an account has entries.</p>}
        {!v89 && <p className="-mt-1 text-[11px] text-amber-700">Other currencies need the V89 script in Supabase.</p>}
        {(f.kind === 'bank' || f.kind === 'card' || f.kind === 'mobile') && <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold text-gray-600">{f.kind === 'mobile' ? 'Provider' : 'Bank'}<input className="input mt-1 text-sm" maxLength={60} value={f.bank || ''} onChange={(e) => set({ bank: e.target.value })} placeholder={f.kind === 'mobile' ? 'eZ Cash' : 'Bank of Ceylon'} /></label>
          <label className="text-xs font-semibold text-gray-600">Account No.<input className="input mt-1 text-sm" maxLength={40} value={f.acno || ''} onChange={(e) => set({ acno: e.target.value })} /></label></div>}
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold text-gray-600">Opening balance<div className="mt-1"><MoneyBox cur={f.currency || 'LKR'} value={f.opening_balance} onChange={(v) => set({ opening_balance: v })} /></div></label>
          <label className="text-xs font-semibold text-gray-600">On date <span className="font-normal text-gray-400">(optional)</span><input type="date" className="input mt-1 text-sm" value={f.opening_date || ''} onChange={(e) => set({ opening_date: e.target.value })} /></label>
        </div>
        <p className="text-[11px] text-gray-500">The balance when you start using Books — e.g. the bank balance on 1 April. {f.kind === 'card' ? 'For a credit card, enter what you owe as a minus figure.' : ''}</p>
        {f.id && <label className="flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" checked={!!f.archived} onChange={(e) => set({ archived: e.target.checked })} /><Archive size={13} /> Archived (closed account — hidden from new entries)</label>}
        <div className="flex gap-2">{f.id && <button type="button" disabled={busy} onClick={del} className="btn-secondary text-sm text-red-600">Delete</button>}<span className="flex-1" /><button type="button" disabled={busy} onClick={save} className="btn-primary text-sm">{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save</button></div>
      </div>
    </div>
  );
}

// ─── Year end: share with TaxMate / TaxMate imports ──────
function YearEnd({ db, S, fx, ya, yrow, admin, on, clientId, client, userId, reload, access, onAccess }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const status = yrow?.status || 'open';
  const yearOver = todayISO() > yaEnd(ya);
  const run = async (fn, ok) => { setBusy(true); try { await fn(); if (ok) toast.success(ok); await reload(); } catch (e) { toast.error(e.message); } setBusy(false); };
  const share = () => {
    if (!S.count) return toast.error(`Nothing recorded for Y/A ${ya}`);
    const items = taxItems(ya, db.entries, db.settings?.categories || []);
    if (!window.confirm(`Send Y/A ${ya} to TaxMate for your tax return?\n\nTaxMate receives: totals by category, monthly figures, account balances at 31 March and ${items.length} tax item${items.length === 1 ? '' : 's'} (donations, solar, tax paid, tax deducted) with their bill photos.\nYour other entries stay private.\n\nYour ${S.count} entries for this year will be locked.`)) return;
    run(() => shareYear(ya, shareYearPack(S, db, fx), note), 'Sent to TaxMate ✅ — they will prepare your return');
  };
  const importIncome = () => run(async () => {
    let { data: sheet } = await supabase.from('income_sheets').select('*').eq('client_id', clientId).eq('year', ya).maybeSingle();
    const bizMode = !!sheet?.biz_mode;
    const { rows, keys, notes } = toIncomeSheet(ya, db.entries, { bizMode, custom: db.settings?.categories || [] });
    if (!keys.length) throw new Error('No income or business expenses to import for this year');
    if (!window.confirm(`Fill the Y/A ${ya} Monthly Income & Business sheet from Books?\n\n${keys.length} line(s) will be replaced with the Books figures; other lines stay.`)) return;
    if (!sheet) {
      const ins = await supabase.from('income_sheets').insert({ client_id: clientId, year: ya, data: emptySheet(), enabled: false, created_by: userId }).select().single();
      if (ins.error) throw ins.error; sheet = ins.data;
    }
    const data = { ...(sheet.data || emptySheet()), rows: { ...(sheet.data?.rows || {}), ...rows }, note: [sheet.data?.note, `Filled from TaxMate Books on ${todayISO()}.`].filter(Boolean).join('\n').slice(0, 2000) };
    const { error } = await supabase.from('income_sheets').update({ data, updated_at: new Date().toISOString() }).eq('id', sheet.id);
    if (error) throw error;
    await markImported(clientId, ya, 'income', yrow?.imported || {});
    if (notes.length) toast(notes[0], { icon: 'ℹ️', duration: 8000 });
  }, 'Monthly Income & Business sheet filled from Books');
  const importAL = () => run(async () => {
    let { data: st } = await supabase.from('asset_statements').select('*').eq('client_id', clientId).eq('year', ya).maybeSingle();
    const add = toAssetStatement(ya, db.accounts, db.entries, db.settings?.categories || [], fx);
    const noRate = S.accounts.filter((a) => a.currency !== 'LKR' && !a.rate && a.close);
    if (noRate.length) throw new Error(`No exchange rate for ${noRate.map((a) => a.currency).join(', ')} on ${yaEnd(ya)} — rates load from the fx-rates function`);
    const n = Object.values(add).reduce((s, r) => s + r.length, 0);
    if (!n) throw new Error('Nothing to add to the A&L for this year');
    if (!window.confirm(`Add ${n} line(s) from Books to the Y/A ${ya} Statement of Assets & Liabilities?\n\nBank balances, cash, investments, loans and assets bought / sold. Lines added from Books before are replaced; the client's own lines stay.`)) return;
    if (!st) st = await createStatement(supabase, { clientId, year: ya, userId });
    const { error } = await supabase.from('asset_statements').update({ data: mergeAssetStatement(st.data || {}, add), updated_at: new Date().toISOString() }).eq('id', st.id);
    if (error) throw error;
    await markImported(clientId, ya, 'al', yrow?.imported || {});
  }, 'A&L statement updated from Books — check it on the Assets & Liabilities tab');

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex flex-wrap items-center gap-2"><Send size={18} className="text-primary-700" /><h3 className="flex-1 font-bold text-primary-900">Y/A {ya} — year end</h3><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${YEAR_STATUS[status].cls}`}>{YEAR_STATUS[status].en}</span></div>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-xl bg-gray-50 p-3"><div className="text-[11px] text-gray-500">Entries</div><div className="text-lg font-black">{S.count}</div><div className="text-[11px] text-gray-400">{S.first ? `${S.first} → ${S.last}` : '—'}</div></div>
          <div className="rounded-xl bg-indigo-50 p-3"><div className="text-[11px] text-indigo-700">Business profit</div><div className="text-lg font-black tabular-nums text-indigo-900">{fm(S.t.bizProfit)}</div></div>
          <div className="rounded-xl bg-teal-50 p-3"><div className="text-[11px] text-teal-700">Personal income</div><div className="text-lg font-black tabular-nums text-teal-900">{fm(S.t.personalIncome)}</div></div>
        </div>
        {status === 'open' && !admin && (
          <div className="mt-4 space-y-2">
            <p className="text-sm text-gray-600">When the year has ended (31 March) and everything is recorded, send it to TaxMate for your tax return. Your entries for Y/A {ya} lock.</p>
            <div className="rounded-xl bg-primary-50 p-3 text-xs text-primary-900"><b className="mb-1 block"><Lock size={12} className="mr-1 inline" />TaxMate receives only what the return needs:</b>
              totals by category · monthly income figures · account balances at 31 March · the tax items ({taxItems(ya, db.entries, db.settings?.categories || []).length}: donations, solar, tax paid, tax deducted) with their bill photos. <b>Your other entries and bills stay private.</b></div>
            <p className="text-xs text-gray-500">වර්ෂය අවසන් වූ පසු (මාර්තු 31) සියල්ල ඇතුළත් කර TaxMate සමඟ බෙදාගන්න. TaxMate ඔබේ බදු ගණනය කිරීම හා වත්කම් / බැරකම් ප්‍රකාශය සකස් කරයි.</p>
            {!yearOver && <p className="flex items-center gap-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><AlertTriangle size={13} /> Y/A {ya} ends on 31 March {parseInt(ya, 10) + 1}. You can share now, but entries for the rest of the year will need TaxMate to re-open it.</p>}
            <textarea className="input text-sm" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything TaxMate should know? (optional)" />
            <button type="button" disabled={busy || !on || !S.count} onClick={share} className="btn-primary">{busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Send Y/A {ya} to TaxMate</button>
          </div>
        )}
        {status !== 'open' && <p className="mt-3 text-sm text-gray-600">{status === 'shared' ? 'Shared' : 'Checked'}{yrow?.shared_at ? ` on ${new Date(yrow.shared_at).toLocaleDateString('en-GB')}` : ''}.{yrow?.client_note ? <> Client note: <i>“{yrow.client_note}”</i></> : ''}</p>}
        {yrow?.admin_note && <p className="mt-1 text-xs text-gray-500">TaxMate: {yrow.admin_note}</p>}
      </div>

      {!admin && <HelpAccessCard access={access} onAccess={onAccess} />}

      {admin && (
        <div className="card p-5">
          <div className="flex items-center gap-2"><Download size={17} className="text-primary-700" /><h3 className="flex-1 font-bold text-primary-900">TaxMate — use these books</h3></div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <button type="button" disabled={busy} onClick={importIncome} className="rounded-xl border-2 border-primary-100 p-3 text-left hover:border-primary-300">
              <b className="block text-sm text-primary-900">Fill the Monthly Income &amp; Business sheet</b>
              <span className="text-xs text-gray-500">Income by month (salary, rent, interest, sales…), business expenses, APIT / AIT / WHT deducted.{yrow?.imported?.income ? ` Last done ${new Date(yrow.imported.income).toLocaleDateString('en-GB')}.` : ''}</span></button>
            <button type="button" disabled={busy} onClick={importAL} className="rounded-xl border-2 border-primary-100 p-3 text-left hover:border-primary-300">
              <b className="block text-sm text-primary-900">Update the Statement of Assets &amp; Liabilities</b>
              <span className="text-xs text-gray-500">Bank balances and cash on 31 March, investments, loans, assets bought and sold.{yrow?.imported?.al ? ` Last done ${new Date(yrow.imported.al).toLocaleDateString('en-GB')}.` : ''}</span></button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {status !== 'reviewed' && <button type="button" disabled={busy} onClick={() => run(() => adminYear(clientId, ya, 'reviewed'), 'Marked as checked — the client was told')} className="btn-primary text-xs"><CheckCircle2 size={13} /> Mark checked</button>}
            {status !== 'open' && <button type="button" disabled={busy} onClick={() => { const n = window.prompt('Re-open for the client — message to them (optional):', ''); if (n === null) return; run(() => adminYear(clientId, ya, 'open', n), 'Re-opened — the client can change it'); }} className="btn-secondary text-xs"><Unlock size={13} /> Re-open for the client</button>}
          </div>
          <p className="mt-2 text-[11px] text-gray-400">{client.full_name ? `${client.full_name} · ` : ''}Donations, solar panel and tax instalments recorded in Books are shown under Reports &amp; tax → Tax preview — enter them in the IIT Return.</p>
        </div>
      )}
    </div>
  );
}

/** V103: the client lets TaxMate see their whole Books for a few days (help / fixing something) */
function HelpAccessCard({ access, onAccess }) {
  const [days, setDays] = useState(3);
  const [busy, setBusy] = useState(false);
  const go = async (d) => {
    setBusy(true);
    try { const r = await setBooksHelpAccess(d); onAccess(r?.help_until ? r : null); toast.success(d ? `TaxMate can see your Books for ${d} day${d === 1 ? '' : 's'}` : 'Stopped — your Books are private again'); }
    catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2">{access ? <Unlock size={17} className="text-emerald-600" /> : <Lock size={17} className="text-primary-700" />}<h3 className="flex-1 font-bold text-primary-900">Let TaxMate see my Books <span className="text-xs font-normal text-gray-500">· උදව් සඳහා</span></h3></div>
      <p className="mt-1 text-sm text-gray-600">Your Books are <b>private</b> — TaxMate sees only the years you send. Need help or a fix? Open your whole Books to TaxMate for a few days. It switches off by itself, or stop it any time.</p>
      <p className="text-xs text-gray-500">ඔබේ Books රහසිගතයි. උදව් ඕන නම් දින කිහිපයකට TaxMate ට පෙන්නන්න — ඉබේම නවතිනවා.</p>
      {access ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
          <span className="flex-1">Open to TaxMate until <b>{new Date(access.help_until).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b></span>
          <button type="button" disabled={busy} onClick={() => go(0)} className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-300">Stop now</button>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select className="input w-auto py-1.5 text-sm" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="How long">
            {[1, 3, 7].map((d) => <option key={d} value={d}>{d} day{d === 1 ? '' : 's'}</option>)}
          </select>
          <button type="button" disabled={busy} onClick={() => go(days)} className="btn-secondary text-sm">{busy ? <Loader2 size={15} className="animate-spin" /> : <Unlock size={15} />} Let TaxMate see my Books</button>
        </div>
      )}
    </div>
  );
}
