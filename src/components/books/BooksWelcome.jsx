// V99 — first-time help for TaxMate Books: a setup wizard (accounts → first expense → done) and a short tour of the screen.
// Both can be skipped. The wizard shows once for a new Books owner (no accounts yet); the tour is offered after it,
// and family members get the tour on their first visit. Help tab → "Quick tour" / "Setup wizard" opens them again.
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { X, ArrowRight, ArrowLeft, Check, Loader2, Sparkles, PlayCircle, Plus } from 'lucide-react';
import { ACCOUNT_KINDS, SCOPES, saveBookAccount, saveEntry, todayISO, catOf } from '../../lib/books';
import { curInfo, CURRENCY_CODES } from '../../lib/booksFx';
import InstallAppCard from '../InstallAppCard';

const USES = [
  ['personal', '🏠', 'My own money', 'මගේ වියදම්'],
  ['abroad', '✈️', 'I work abroad', 'විදේශ රැකියාව'],
  ['business', '🏪', 'My business / shop', 'මගේ ව්‍යාපාරය'],
];
const PERSONAL_CATS = ['food', 'household', 'transport_personal', 'utilities_home', 'medical', 'education', 'other_personal'];
const BUSINESS_CATS = ['purchases', 'fuel', 'shop_rent', 'electricity', 'staff', 'repairs'];
const uid = () => Math.random().toString(36).slice(2, 9);

/** suggested accounts from what the person uses Books for */
function suggest(uses, homeCur, abroadCur) {
  const L = [];
  const live = homeCur || 'LKR';
  if (uses.includes('personal') || !uses.length) {
    L.push({ key: uid(), on: true, name: 'Cash in hand', kind: 'cash', scope: 'personal', currency: uses.includes('abroad') ? abroadCur : live, opening_balance: '' });
    L.push({ key: uid(), on: true, name: 'Bank account', kind: 'bank', scope: 'personal', currency: 'LKR', opening_balance: '', bank: '' });
  }
  if (uses.includes('abroad')) {
    if (!uses.includes('personal')) L.push({ key: uid(), on: true, name: 'Cash in hand', kind: 'cash', scope: 'personal', currency: abroadCur, opening_balance: '' });
    L.push({ key: uid(), on: true, name: `Salary bank (${abroadCur})`, kind: 'bank', scope: 'personal', currency: abroadCur, opening_balance: '', bank: '' });
    if (!uses.includes('personal')) L.push({ key: uid(), on: true, name: 'Bank in Sri Lanka', kind: 'bank', scope: 'personal', currency: 'LKR', opening_balance: '', bank: '' });
  }
  if (uses.includes('business')) {
    L.push({ key: uid(), on: true, name: 'Shop cash', kind: 'cash', scope: 'business', currency: 'LKR', opening_balance: '' });
    L.push({ key: uid(), on: true, name: 'Business bank', kind: 'bank', scope: 'business', currency: 'LKR', opening_balance: '', bank: '' });
  }
  L.push({ key: uid(), on: false, name: 'Credit card', kind: 'card', scope: uses.includes('business') && !uses.includes('personal') ? 'business' : 'personal', currency: 'LKR', opening_balance: '' });
  return L;
}

function Dots({ n, at }) {
  return <div className="flex justify-center gap-1.5" aria-hidden="true">{Array.from({ length: n }, (_, i) => <span key={i} className={`h-1.5 rounded-full transition-all ${i === at ? 'w-6 bg-gold-500' : i < at ? 'w-1.5 bg-primary-400' : 'w-1.5 bg-gray-200'}`} />)}</div>;
}

// ─── Setup wizard ─────────────────────────────────────────
export function BooksSetupWizard({ clientId, client, db, planInfo, settings, onSettings, onAccounts, onEntry, onClose, onTour }) {
  const first = String(client?.full_name || '').trim().split(/\s+/)[0] || '';
  const limit = Number(planInfo?.plan?.accounts || 0);               // 0 / none = no limit
  const multi = planInfo ? planInfo.tier === 'full' || !!planInfo.plan?.multi_currency : true;
  const startUses = planInfo?.tier === 'business' ? ['business'] : ['personal'];
  const [step, setStep] = useState(0);
  const [uses, setUses] = useState(startUses);
  const [abroadCur, setAbroadCur] = useState(() => (settings?.display_currency && settings.display_currency !== 'LKR' ? settings.display_currency : 'KRW'));
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState([]);           // accounts created here
  const [exp, setExp] = useState({ amount: '', category: '', account_id: '', description: '' });
  const [firstSaved, setFirstSaved] = useState(null);

  const existing = db.accounts.filter((a) => !a.archived);
  const accounts = [...existing, ...made.filter((m) => !existing.some((a) => a.id === m.id))];
  const finish = useCallback(async (skipped) => {
    try { await onSettings({ ...settings, onboard: { done_at: new Date().toISOString(), skipped: !!skipped, uses } }); } catch { /* shows again next time */ }
    onClose(skipped);
  }, [settings, uses, onSettings, onClose]);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') finish(true); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [finish]);

  const room = limit > 0 ? Math.max(0, limit - existing.length) : Infinity;
  const toggleUse = (k) => setUses((u) => (u.includes(k) ? u.filter((x) => x !== k) : [...u, k]));
  const goAccounts = () => { const key = `${[...uses].sort().join()}|${abroadCur}`; if (rows?.for !== key) setRows(Object.assign(suggest(uses, settings?.display_currency, abroadCur).map((r) => (existing.length || (!multi && r.currency !== 'LKR') ? { ...r, on: false } : r)).map((r, n, all) => (r.on && all.slice(0, n).filter((x) => x.on).length >= room ? { ...r, on: false } : r)), { for: key })); setStep(1); };
  const chosen = (rows || []).filter((r) => r.on);
  const tooMany = chosen.length > room;
  const setRow = (key, p) => setRows((rs) => Object.assign(rs.map((r) => (r.key === key ? { ...r, ...p } : r)), { for: rs.for }));

  const createAccounts = async () => {
    if (!chosen.length) return setStep(2);
    if (tooMany) return toast.error(room ? `Your plan has ${limit} account${limit === 1 ? '' : 's'} — untick some, or choose a plan later for more.` : 'Your plan has no room for more accounts.');
    setBusy(true);
    const out = [];
    try {
      for (const r of chosen) {
        const row = await saveBookAccount(clientId, { name: r.name, kind: r.kind, scope: r.scope, currency: r.currency, bank: r.bank || null,
          opening_balance: r.opening_balance || 0, opening_date: todayISO(), sort: out.length });
        out.push(row);
      }
      toast.success(`${out.length} account${out.length === 1 ? '' : 's'} ready`);
    } catch (e) { toast.error(e.message, { duration: 6000 }); }
    setBusy(false);
    if (out.length) {
      setMade(out); onAccounts(out);
      const pick = out.find((a) => a.kind === 'cash') || out[0];
      setExp((x) => ({ ...x, account_id: pick.id }));
      setStep(2);
    }
  };

  const expAcc = accounts.find((a) => a.id === exp.account_id) || accounts[0];
  const cats = (expAcc?.scope === 'business' ? BUSINESS_CATS : PERSONAL_CATS).map((k) => catOf(k));
  const saveFirst = async () => {
    if (!(Number(exp.amount) > 0)) return toast.error('Enter the amount');
    if (!expAcc) return setStep(3);
    setBusy(true);
    try {
      const cat = exp.category || cats[0].key;
      const row = await saveEntry(clientId, { kind: 'expense', entry_date: todayISO(), amount: exp.amount, account_id: expAcc.id, scope: expAcc.scope, category: cat, description: exp.description || null });
      onEntry(row); setFirstSaved(row); setStep(3);
    } catch (e) { toast.error(e.message, { duration: 6000 }); }
    setBusy(false);
  };

  const STEPS = 4;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-primary-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Set up TaxMate Books">
      <div className="flex max-h-[100dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl">
        {/* top */}
        <div className="relative bg-gradient-to-br from-primary-800 via-primary-700 to-indigo-800 px-5 pb-4 pt-5 text-white">
          <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-gold-500/25 blur-2xl" />
          {step < 3 && <button type="button" onClick={() => finish(true)} className="absolute right-3 top-3 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold hover:bg-white/20">Skip · මඟ හරින්න</button>}
          <div className="text-xs font-semibold uppercase tracking-wider text-gold-400">Quick setup · {Math.min(step + 1, STEPS)} / {STEPS}</div>
          <div className="mt-1 text-xl font-black">
            {step === 0 && <>Welcome{first ? `, ${first}` : ''}! 👋</>}
            {step === 1 && 'Your money accounts'}
            {step === 2 && 'Record your first expense'}
            {step === 3 && 'You are ready! 🎉'}
          </div>
          <div className="text-sm text-primary-100">
            {step === 0 && 'Two minutes and your Books are ready. · විනාඩි 2කින් සූදානම්.'}
            {step === 1 && 'Where is your money kept? Tick them and type how much is in each today.'}
            {step === 2 && 'Something you spent today — try it once. · අද වියදමක් දාලා බලන්න.'}
            {step === 3 && 'Record every income and expense the same way — it takes seconds.'}
          </div>
          <div className="mt-3"><Dots n={STEPS} at={step} /></div>
        </div>

        {/* body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {step === 0 && (
            <>
              <div className="text-sm font-bold text-gray-800">What will you use Books for? <span className="font-normal text-gray-500">(choose any)</span></div>
              <div className="grid gap-2">
                {USES.map(([k, e, en, si]) => (
                  <button key={k} type="button" onClick={() => toggleUse(k)} aria-pressed={uses.includes(k)}
                    className={`flex items-center gap-3 rounded-2xl border-2 p-3 text-left transition ${uses.includes(k) ? 'border-primary-600 bg-primary-50' : 'border-gray-100 hover:border-gray-200'}`}>
                    <span className="text-2xl">{e}</span>
                    <span className="flex-1"><b className="block text-gray-900">{en}</b><span className="text-xs text-gray-500">{si}</span></span>
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full ${uses.includes(k) ? 'bg-primary-600 text-white' : 'border-2 border-gray-200'}`}>{uses.includes(k) && <Check size={14} />}</span>
                  </button>
                ))}
              </div>
              {uses.includes('abroad') && (
                <label className="block text-sm font-semibold text-gray-700">The money you are paid in
                  <select className="input mt-1" value={abroadCur} onChange={(e) => setAbroadCur(e.target.value)} disabled={!multi}>
                    {CURRENCY_CODES.filter((c) => c !== 'LKR').map((c) => <option key={c} value={c}>{curInfo(c).flag} {c}</option>)}
                  </select>
                  {!multi && <span className="mt-1 block text-xs font-normal text-amber-700">Foreign currency accounts are in the Global plan — you can add them later.</span>}
                </label>
              )}
            </>
          )}

          {step === 1 && rows && (
            <>
              {existing.length > 0 && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">You already have {existing.length} account{existing.length === 1 ? '' : 's'}: {existing.map((a) => a.name).join(', ')}.</p>}
              <div className="space-y-2">
                {rows.map((r) => {
                  const blocked = !multi && r.currency !== 'LKR';
                  return (
                    <div key={r.key} className={`rounded-2xl border p-3 ${r.on ? 'border-primary-200 bg-primary-50/40' : 'border-gray-100'}`}>
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="h-5 w-5" checked={r.on} disabled={blocked} onChange={(e) => setRow(r.key, { on: e.target.checked })} aria-label={`Use ${r.name}`} />
                        <span className="text-xl">{ACCOUNT_KINDS[r.kind]?.emoji}</span>
                        <input className="input flex-1 py-1.5 text-sm font-semibold" value={r.name} onChange={(e) => setRow(r.key, { name: e.target.value })} aria-label="Account name" />
                        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-gray-600 ring-1 ring-gray-200">{curInfo(r.currency).flag} {r.currency}</span>
                      </label>
                      {r.on && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
                          <label className="flex w-full items-center gap-2 text-xs text-gray-600"><span className="w-20 flex-shrink-0">In it today</span>
                            <input type="number" inputMode="decimal" min="0" step="any" className="input flex-1 py-1.5 text-right text-sm tabular-nums" placeholder="0" value={r.opening_balance} onChange={(e) => setRow(r.key, { opening_balance: e.target.value })} aria-label={`${r.name} balance today`} /></label>
                          {r.kind === 'bank' && <input className="input min-w-0 flex-1 py-1.5 text-sm" placeholder="Bank name (optional)" value={r.bank || ''} onChange={(e) => setRow(r.key, { bank: e.target.value })} aria-label="Bank name" />}
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.scope === 'business' ? 'bg-indigo-50 text-indigo-700' : 'bg-teal-50 text-teal-700'}`}>{SCOPES[r.scope].emoji} {SCOPES[r.scope].en}</span>
                        </div>
                      )}
                      {blocked && <p className="mt-1 pl-7 text-[11px] text-amber-700">Other currencies need the Global plan.</p>}
                    </div>
                  );
                })}
              </div>
              <button type="button" onClick={() => setRows((rs) => Object.assign([...rs, { key: uid(), on: true, name: 'Mobile wallet', kind: 'mobile', scope: 'personal', currency: 'LKR', opening_balance: '' }], { for: rs.for }))} className="inline-flex items-center gap-1 text-xs font-semibold text-primary-600 hover:underline"><Plus size={14} /> Add another (e.g. eZ Cash / mobile wallet)</button>
              {limit > 0 && <p className={`rounded-xl px-3 py-2 text-xs ${tooMany ? 'bg-amber-50 text-amber-900' : 'bg-gray-50 text-gray-600'}`}>{planInfo?.plan?.name || 'Your'} plan: up to <b>{limit}</b> account{limit === 1 ? '' : 's'}{tooMany ? ` — untick ${chosen.length - room}, or choose a plan for more in Books → Plan.` : '.'}</p>}
              <p className="text-[11px] text-gray-400">Not sure of the exact amount? Leave 0 — you can change it any time in Books → Accounts.</p>
            </>
          )}

          {step === 2 && (
            accounts.length ? (
              <>
                <label className="block text-sm font-semibold text-gray-700">How much?
                  <div className="mt-1 flex items-center gap-2 rounded-2xl border-2 border-rose-200 bg-rose-50/50 px-3 focus-within:border-rose-400">
                    <span className="text-sm font-bold text-rose-700">{curInfo(expAcc?.currency || 'LKR').flag} {expAcc?.currency || 'LKR'}</span>
                    <input type="number" inputMode="decimal" min="0" step="any" autoFocus className="w-full bg-transparent py-3 text-2xl font-black tabular-nums text-rose-700 outline-none" placeholder="0" value={exp.amount} onChange={(e) => setExp({ ...exp, amount: e.target.value })} aria-label="Amount" />
                  </div></label>
                <div>
                  <div className="mb-1 text-sm font-semibold text-gray-700">For what?</div>
                  <div className="flex flex-wrap gap-1.5">
                    {cats.map((c) => <button key={c.key} type="button" onClick={() => setExp({ ...exp, category: c.key })} aria-pressed={(exp.category || cats[0].key) === c.key}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold ${(exp.category || cats[0].key) === c.key ? 'bg-rose-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>{c.emoji} {c.en}</button>)}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-gray-600">Paid from
                    <select className="input mt-1 text-sm" value={expAcc?.id || ''} onChange={(e) => setExp({ ...exp, account_id: e.target.value, category: '' })}>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{ACCOUNT_KINDS[a.kind]?.emoji} {a.name}</option>)}
                    </select></label>
                  <label className="text-xs font-semibold text-gray-600">Note <span className="font-normal text-gray-400">(optional)</span>
                    <input className="input mt-1 text-sm" placeholder="e.g. Lunch" value={exp.description} onChange={(e) => setExp({ ...exp, description: e.target.value })} /></label>
                </div>
                <p className="text-[11px] text-gray-400">Later, the big red <b>Expense</b> button does this — with more categories, bill photos and repeats.</p>
              </>
            ) : <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-600">Add an account first — go back one step, or skip and add it later in Books → Accounts.</p>
          )}

          {step === 3 && (
            <>
              <ul className="space-y-2 text-sm">
                <li className="flex items-center gap-2"><Check size={18} className="text-emerald-600" /> {accounts.length ? <>{accounts.length} money account{accounts.length === 1 ? '' : 's'} ready</> : 'Add accounts any time in Books → Accounts'}</li>
                <li className="flex items-center gap-2"><Check size={18} className={firstSaved ? 'text-emerald-600' : 'text-gray-300'} /> {firstSaved ? 'Your first expense is saved' : 'Record your first expense with the red Expense button'}</li>
              </ul>
              <div className="rounded-2xl bg-gray-50 p-3 text-sm text-gray-700">
                <div className="mb-1 font-bold text-gray-800">Every day, 3 taps · දිනපතා</div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <span className="rounded-xl bg-emerald-600 py-2 font-bold text-white">+ Income</span>
                  <span className="rounded-xl bg-rose-600 py-2 font-bold text-white">− Expense</span>
                  <span className="rounded-xl bg-sky-600 py-2 font-bold text-white">⇄ Transfer</span>
                </div>
                <p className="mt-2 text-xs text-gray-500">Amount → what for → Save. Money moved between your own accounts (or sent home) is a <b>Transfer</b>, not an expense.</p>
              </div>
              <InstallAppCard always light title="Put Books on your phone" subtitle="One tap from your home screen · phone එකට දාගන්න" />
            </>
          )}
        </div>

        {/* bottom */}
        <div className="flex items-center gap-2 border-t border-gray-100 bg-white p-4">
          {step > 0 && step < 3 && !(step === 2 && made.length) && <button type="button" onClick={() => setStep(step - 1)} className="btn-secondary px-3" aria-label="Back"><ArrowLeft size={16} /></button>}
          {step === 0 && <button type="button" onClick={goAccounts} className="btn-primary flex-1 justify-center py-3">Next <ArrowRight size={16} /></button>}
          {step === 1 && <button type="button" disabled={busy} onClick={createAccounts} className="btn-primary flex-1 justify-center py-3">{busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} {chosen.length ? `Create ${chosen.length} account${chosen.length === 1 ? '' : 's'}` : 'Next'}</button>}
          {step === 2 && <>
            <button type="button" onClick={() => setStep(3)} className="btn-secondary">Later</button>
            <button type="button" disabled={busy || !accounts.length} onClick={saveFirst} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-3 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50">{busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Save expense</button>
          </>}
          {step === 3 && <>
            <button type="button" onClick={() => { finish(false); onTour(); }} className="btn-secondary flex-1 justify-center py-3"><PlayCircle size={16} /> Show me around</button>
            <button type="button" onClick={() => finish(false)} className="btn-primary flex-1 justify-center py-3"><Sparkles size={16} /> Start</button>
          </>}
        </div>
      </div>
    </div>
  );
}

// ─── Tour of the screen ───────────────────────────────────
const TOUR_OWNER = [
  ['quick', 'Record money here', 'Income, Expense, Transfer (also money sent home) and More (things you own, loans). Tap one, type the amount, Save.', 'මෙතනින් ආදායම / වියදම් දාන්න.'],
  ['balances', 'Your accounts', 'Each account and what is in it today. Tap one to see its entries.', 'ඔබේ ගිණුම් සහ අද ශේෂය.'],
  ['tabs', 'Everything else', 'Home (this month) · Entries (search, edit) · Reports (charts) · Plan (budgets, goals, reminders, your plan) · Accounts · Year end (send to TaxMate).', 'Tabs වලින් අනිත් දේවල්.'],
  ['scope', 'Business and personal apart', 'See only your business, only personal, or both.', 'ව්‍යාපාරික / පුද්ගලික වෙන වෙනම.'],
  ['currency', 'Your currency', 'Show all totals in rupees, dollars, won… The one you pick becomes your default.', 'ඕනෑම මුදල් වර්ගයකින් බලන්න.'],
  ['help', 'Help any time', 'The full guide in Sinhala and English — with buttons that take you to the right place.', 'සම්පූර්ණ උදව් — සිංහලෙන් සහ English.'],
];
const TOUR_MEMBER = [
  ['quick', 'Record your spending', 'Tap Expense, type the amount and Save. The family Admin sees it as recorded by you.', 'ඔබේ වියදම් මෙතනින් දාන්න.'],
  ['tabs', 'Your family books', 'Home · Entries (yours can be edited) · Reports · Family (who spent what, goals).', 'පවුලේ ගිණුම්.'],
  ['help', 'Help any time', 'The full guide in Sinhala and English.', 'උදව් — සිංහලෙන්.'],
];

export function BooksTour({ member = false, onClose }) {
  const steps = useMemo(() => (member ? TOUR_MEMBER : TOUR_OWNER).filter(([k]) => document.querySelector(`[data-tour="${k}"]`)), [member]);
  const [i, setI] = useState(0);
  const [box, setBox] = useState(null);
  const step = steps[i];

  const measure = useCallback(() => {
    if (!step) return;
    const el = document.querySelector(`[data-tour="${step[0]}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [step]);
  useLayoutEffect(() => {
    if (!step) return undefined;
    const el = document.querySelector(`[data-tour="${step[0]}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'auto' });
    const t = setTimeout(measure, 60);
    window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true);
    return () => { clearTimeout(t); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [step, measure]);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') setI((x) => Math.min(x + 1, steps.length - 1)); if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1)); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, steps.length]);
  useEffect(() => { if (!steps.length) onClose(); }, [steps.length, onClose]);
  if (!step || !box) return null;

  const pad = 6;
  const vh = window.innerHeight, vw = window.innerWidth;
  const below = box.top + box.height + 190 < vh || box.top < 200;
  const cardW = Math.min(340, vw - 24);
  const left = Math.max(12, Math.min(box.left + box.width / 2 - cardW / 2, vw - cardW - 12));
  const last = i === steps.length - 1;
  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Quick tour">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="pointer-events-none absolute rounded-2xl ring-4 ring-gold-400 transition-all duration-200"
        style={{ top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2, boxShadow: '0 0 0 9999px rgba(15,23,42,0.62)' }} />
      <div className="absolute rounded-2xl bg-white p-4 shadow-2xl" style={{ width: cardW, left, ...(below ? { top: Math.min(box.top + box.height + 14, vh - 200) } : { bottom: Math.max(12, vh - box.top + 14) }) }}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-primary-500">Tour · {i + 1} / {steps.length}</div>
            <div className="text-base font-black text-primary-900">{step[1]}</div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100" aria-label="Close tour"><X size={16} /></button>
        </div>
        <p className="mt-1 text-sm text-gray-700">{step[2]}</p>
        <p className="mt-1 text-xs text-gray-500">{step[3]}</p>
        <div className="mt-3 flex items-center gap-2">
          <button type="button" onClick={onClose} className="text-xs font-semibold text-gray-500 hover:underline">Skip tour</button>
          <div className="flex-1" />
          {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="btn-secondary px-2.5 py-1.5" aria-label="Back"><ArrowLeft size={15} /></button>}
          <button type="button" onClick={() => (last ? onClose() : setI(i + 1))} className="btn-primary px-3 py-1.5 text-sm">{last ? <>Done <Check size={15} /></> : <>Next <ArrowRight size={15} /></>}</button>
        </div>
      </div>
    </div>
  );
}

/** Help tab: open the tour / the setup wizard again */
export function WelcomeAgain({ onTour, onWizard }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-primary-100 bg-gradient-to-r from-primary-50 to-indigo-50 p-3 text-sm">
      <Sparkles size={18} className="text-primary-600" />
      <span className="min-w-0 flex-1 font-semibold text-primary-900">New here? <span className="font-normal text-gray-600">· අලුත්ද?</span></span>
      <button type="button" onClick={onTour} className="btn-secondary py-1.5 text-xs"><PlayCircle size={14} /> 1-minute tour</button>
      {onWizard && <button type="button" onClick={onWizard} className="btn-primary py-1.5 text-xs"><Sparkles size={14} /> Quick setup</button>}
    </div>
  );
}
