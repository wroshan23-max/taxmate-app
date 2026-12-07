// V88 — TaxMate Books: add / edit one entry (income, expense, transfer, asset, investment, loan)
// V89: amounts in the account's currency with the day's rate (editable) and the rupee value;
//      transfers across currencies (amount received + fee) — "send money home"; repeat every month / week.
import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { X, Loader2, Paperclip, Trash2, Check, Plus, FileText, Repeat, RefreshCw } from 'lucide-react';
import TopUpCalc from '../TopUpCalc';
import { parseAmount, typingAmount, amountNum } from '../../lib/numParse';
import { KINDS, SCOPES, ACCOUNT_KINDS, categoriesFor, defaultCategory, catOf, todayISO, saveEntry, deleteEntry, newCustomKey, fm, curOf } from '../../lib/books';
import { curInfo, money, rateFor, rateText, rateHint } from '../../lib/booksFx';
import { EVERY } from '../../lib/booksInsights';
import { uploadDocument, ACCEPT } from '../../lib/documents';

const KIND_TABS = ['income', 'expense', 'transfer', 'asset', 'investment', 'loan'];
const kindCls = { income: 'bg-emerald-600', expense: 'bg-rose-600', transfer: 'bg-sky-600', asset: 'bg-violet-600', investment: 'bg-amber-500', loan: 'bg-slate-600' };

export function MoneyBox({ value, onChange, big, autoFocus, disabled, cur = 'LKR' }) {
  const [focus, setFocus] = useState(false);
  const n = amountNum(value);
  const shown = focus || value === '' || value == null ? (value ?? '') : (n ? fm(n) : value);
  const sym = curInfo(cur).sym;
  return (
    <div className="relative">
      <span className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-semibold text-gray-400 ${big ? 'text-lg' : 'text-xs'}`}>{sym}</span>
      <input inputMode="decimal" autoFocus={autoFocus} disabled={disabled} value={shown} placeholder="0"
        onFocus={(e) => { setFocus(true); requestAnimationFrame(() => e.target.select()); }}
        onBlur={() => { setFocus(false); const p = parseAmount(value, false); if (p !== String(value ?? '')) onChange(p); }}
        onChange={(e) => onChange(typingAmount(e.target.value, false))}
        className={`w-full rounded-xl border border-gray-200 bg-white pr-9 text-right font-bold tabular-nums focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-100 disabled:bg-gray-50 ${big ? `py-3 text-2xl ${sym.length > 2 ? 'pl-16' : 'pl-12'}` : `py-2 text-sm ${sym.length > 2 ? 'pl-12' : 'pl-10'}`}`} />
      {!disabled && <TopUpCalc value={value} onUse={onChange} />}
    </div>
  );
}

/**
 * entry: existing row (edit) or { kind } (new). accounts: books_accounts. settings: { categories: [...] }.
 * onSaved(row, { again }) / onDeleted(id). locked: read only. client: { id }. role: 'client' | 'admin'.
 */
export default function EntryForm({ entry, accounts, settings, onSettings, clientId, role, userId, locked, onSaved, onDeleted, onClose, v89 = true }) {
  const live = accounts.filter((a) => !a.archived || a.id === entry.account_id || a.id === entry.to_account_id);
  const firstFor = (scope) => live.find((a) => a.scope === scope) || live[0];
  const init = () => {
    const kind = entry.kind || 'expense';
    const scope = entry.scope || accounts.find((x) => x.id === entry.account_id)?.scope || firstFor('personal')?.scope || 'business';
    return {
      id: entry.id, kind, direction: entry.direction || (kind === 'income' || kind === 'loan' ? 'in' : 'out'),
      amount: entry.amount != null ? String(entry.amount) : '', entry_date: entry.entry_date || todayISO(), scope,
      account_id: entry.account_id || firstFor(scope)?.id || '', to_account_id: entry.to_account_id || '',
      category: entry.category || defaultCategory(kind, scope), party: entry.party || '', description: entry.description || '', ref_no: entry.ref_no || '',
      tax_deducted: entry.tax_deducted ? String(entry.tax_deducted) : '', doc_id: entry.doc_id || null, doc_title: entry.doc_title || '',
      fx_rate: entry.fx_rate && Number(entry.fx_rate) !== 1 ? String(Number(entry.fx_rate)) : '', to_amount: entry.to_amount != null && entry.to_currency !== entry.currency ? String(entry.to_amount) : '',
      fee: entry.fee ? String(entry.fee) : '', recurring_id: entry.recurring_id || null,
    };
  };
  const [f, setF] = useState(init);
  const [repeat, setRepeat] = useState(null);           // null | 'month' | 'week' (new entries only)
  const [rateBusy, setRateBusy] = useState(false);
  const [rateManual, setRateManual] = useState(!!entry.id);   // an edited entry keeps its own rate
  const [busy, setBusy] = useState(false);
  const [up, setUp] = useState(false);
  const fileRef = useRef(null);
  const custom = useMemo(() => settings?.categories || [], [settings]);
  const cats = useMemo(() => categoriesFor(f.kind, f.kind === 'transfer' ? null : f.scope, custom), [f.kind, f.scope, custom]);
  const cat = catOf(f.category, custom);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const setKind = (kind) => setF((x) => ({ ...x, kind, direction: kind === 'income' || kind === 'loan' ? 'in' : 'out', category: defaultCategory(kind, x.scope), to_account_id: kind === 'transfer' ? (live.find((a) => a.id !== x.account_id)?.id || '') : '' }));
  const setScope = (scope) => setF((x) => {
    const acc = accounts.find((a) => a.id === x.account_id);
    const keepCat = categoriesFor(x.kind, scope, custom).some((c) => c.key === x.category);
    return { ...x, scope, account_id: acc && acc.scope === scope ? acc.id : (firstFor(scope)?.id || x.account_id), category: keepCat ? x.category : defaultCategory(x.kind, scope) };
  });
  const acc = accounts.find((a) => a.id === f.account_id), toAcc = accounts.find((a) => a.id === f.to_account_id);
  const cur = curOf(acc), toCur = curOf(toAcc);
  const cross = f.kind === 'transfer' && toAcc && toCur !== cur;
  // the day's rate for a foreign-currency account (the client can change it)
  useEffect(() => {
    if (!v89 || cur === 'LKR' || rateManual) return undefined;
    let stop = false;
    setRateBusy(true);
    rateFor(cur, f.entry_date).then((r) => { if (!stop && r) setF((x) => ({ ...x, fx_rate: String(r) })); }).finally(() => { if (!stop) setRateBusy(false); });
    return () => { stop = true; };
  }, [cur, f.entry_date, rateManual, v89]);
  // foreign → rupee transfer: it is money sent home
  useEffect(() => {
    if (f.kind === 'transfer' && cur !== 'LKR' && toCur === 'LKR' && f.category === 'transfer' && !f.id) setF((x) => ({ ...x, category: 'remittance' }));
  }, [f.kind, cur, toCur, f.category, f.id]);
  const rate = cur === 'LKR' ? 1 : amountNum(f.fx_rate);
  const lkr = amountNum(f.amount) * (rate || 0);
  const setAccount = (id) => { const a = accounts.find((x) => x.id === id); setF((x) => ({ ...x, account_id: id, ...(a && x.kind !== 'transfer' && a.scope !== x.scope ? { scope: a.scope, category: categoriesFor(x.kind, a.scope, custom).some((c) => c.key === x.category) ? x.category : defaultCategory(x.kind, a.scope) } : {}) })); };

  const addCategory = async () => {
    const name = window.prompt(`New ${KINDS[f.kind].en.toLowerCase()} category name (${SCOPES[f.scope].en.toLowerCase()})`);
    if (!name || !name.trim()) return;
    const c = { key: newCustomKey(), en: name.trim().slice(0, 40), kind: f.kind, scope: f.kind === 'transfer' ? 'any' : f.scope };
    try { await onSettings({ ...settings, categories: [...custom, c] }); set({ category: c.key }); } catch (e) { toast.error(e.message); }
  };
  const attach = async (file) => {
    if (!file) return;
    setUp(true);
    try {
      const doc = await uploadDocument({ clientId, file, year: null, category: f.scope === 'business' ? 'business' : 'other', title: `${cat.en}${f.party ? ` — ${f.party}` : ''} ${f.entry_date}`.slice(0, 150), note: 'TaxMate Books', role, userId, books: true });
      set({ doc_id: doc.id, doc_title: doc.title });
      toast.success('Bill attached');
    } catch (e) { toast.error(e.message); }
    setUp(false);
  };
  const save = async (again) => {
    if (cur !== 'LKR' && !(rate > 0) && !cross) { toast.error(`Enter the rate — Rs. for 1 ${cur}`); return; }
    if (cross && !(amountNum(f.to_amount) > 0)) { toast.error(`Enter the amount received in ${toCur}`); return; }
    setBusy(true);
    try {
      const row = await saveEntry(clientId, { ...f, fx_rate: cur === 'LKR' ? 1 : f.fx_rate });
      onSaved(row, { again, repeat: !f.id && repeat ? { every: repeat, template: { ...f, id: undefined, doc_id: null, doc_title: '', fx_rate: '', to_amount: f.to_amount } } : null });
      if (again) setF((x) => ({ ...init(), kind: x.kind, scope: x.scope, account_id: x.account_id, category: x.category, entry_date: x.entry_date, id: undefined, amount: '', party: '', description: '', ref_no: '', tax_deducted: '', doc_id: null, doc_title: '' }));
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  const del = async () => {
    if (!window.confirm('Delete this entry?')) return;
    setBusy(true);
    try { await deleteEntry(f.id); onDeleted(f.id); } catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  const K = KINDS[f.kind];
  const dirChoice = ['asset', 'investment', 'loan'].includes(f.kind);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className={`flex items-center gap-2 px-4 py-3 text-white ${kindCls[f.kind]}`}>
          <span className="text-xl">{K.emoji}</span>
          <div className="flex-1"><div className="font-bold">{f.id ? 'Edit' : 'New'} {K.en.toLowerCase()}</div><div className="text-[11px] opacity-90">{K.si}</div></div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-white/15" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="space-y-3 overflow-y-auto p-4">
          {!f.id && (
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1 sm:grid-cols-6">
              {KIND_TABS.map((k) => <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-lg px-1 py-1.5 text-[11px] font-semibold ${f.kind === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>{KINDS[k].emoji} {KINDS[k].en}</button>)}
            </div>
          )}
          {dirChoice && (
            <div className="grid grid-cols-2 gap-2">
              {['out', 'in'].map((d) => <button key={d} type="button" disabled={locked} onClick={() => set({ direction: d })} className={`rounded-xl border-2 px-3 py-2 text-left text-sm ${f.direction === d ? 'border-primary-500 bg-primary-50 font-bold text-primary-900' : 'border-gray-200 text-gray-600'}`}>{d === 'in' ? '⬇️' : '⬆️'} {K[d]}<span className="block text-[10px] font-normal text-gray-500">{K[`${d}Si`]} · money {d === 'in' ? 'comes in' : 'goes out'}</span></button>)}
            </div>
          )}
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <MoneyBox big cur={cur} value={f.amount} onChange={(v) => set({ amount: v })} autoFocus={!f.id} disabled={locked} />
            <input type="date" value={f.entry_date} max={todayISO()} disabled={locked} onChange={(e) => set({ entry_date: e.target.value })} className="input w-[9.5rem] text-sm" aria-label="Date" />
          </div>
          {cur !== 'LKR' && !cross && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900">
              <span className="font-semibold">{curInfo(cur).flag} Rate: 1 {cur} = Rs.</span>
              <input inputMode="decimal" disabled={locked} value={f.fx_rate} onChange={(e) => { setRateManual(true); set({ fx_rate: e.target.value.replace(/[^0-9.]/g, '') }); }} className="w-24 rounded-lg border border-sky-200 bg-white px-2 py-1 text-right font-bold tabular-nums" aria-label={`Rupees for 1 ${cur}`} />
              {rateBusy ? <Loader2 size={13} className="animate-spin" /> : !locked && <button type="button" onClick={() => setRateManual(false)} className="inline-flex items-center gap-1 text-sky-700 hover:underline" title="Use the day's rate"><RefreshCw size={12} /> day's rate</button>}
              <span className="ml-auto font-semibold tabular-nums">{lkr ? `≈ ${money(lkr, 'LKR', { dp: 0 })}` : ''}</span>
              {rate > 0 && <span className="w-full text-[10px] text-sky-700">{rateHint(cur, rate)}</span>}
            </div>
          )}
          {f.kind !== 'transfer' && (
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(SCOPES).map(([k, s]) => <button key={k} type="button" disabled={locked} onClick={() => setScope(k)} className={`rounded-xl border-2 px-3 py-2 text-sm font-semibold ${f.scope === k ? (k === 'business' ? 'border-indigo-500 bg-indigo-50 text-indigo-900' : 'border-teal-500 bg-teal-50 text-teal-900') : 'border-gray-200 text-gray-500'}`}>{s.emoji} {s.en} <span className="text-[10px] font-normal">· {s.si}</span></button>)}
            </div>
          )}
          <div className={`grid gap-2 ${f.kind === 'transfer' ? 'grid-cols-2' : ''}`}>
            <label className="text-xs font-semibold text-gray-600">{f.kind === 'transfer' ? 'From account' : f.kind === 'income' || f.direction === 'in' ? 'Money came into' : 'Paid from'}
              <select className="input mt-1 text-sm" value={f.account_id} disabled={locked} onChange={(e) => setAccount(e.target.value)}>
                {live.map((a) => <option key={a.id} value={a.id}>{ACCOUNT_KINDS[a.kind]?.emoji} {a.name}{curOf(a) !== 'LKR' ? ` · ${curOf(a)}` : ''} · {SCOPES[a.scope].en}</option>)}
              </select>
            </label>
            {f.kind === 'transfer' && (
              <label className="text-xs font-semibold text-gray-600">To account
                <select className="input mt-1 text-sm" value={f.to_account_id} disabled={locked} onChange={(e) => set({ to_account_id: e.target.value })}>
                  <option value="">Choose…</option>
                  {live.filter((a) => a.id !== f.account_id).map((a) => <option key={a.id} value={a.id}>{ACCOUNT_KINDS[a.kind]?.emoji} {a.name}{curOf(a) !== 'LKR' ? ` · ${curOf(a)}` : ''} · {SCOPES[a.scope].en}</option>)}
                </select>
              </label>
            )}
          </div>
          {f.kind === 'transfer' && (
            <div className={`grid gap-2 ${cross ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
              {cross && <label className="text-xs font-semibold text-gray-600">Amount received ({toCur}) <span className="font-normal text-gray-400">· ලැබුණු මුදල</span>
                <div className="mt-1"><MoneyBox cur={toCur} value={f.to_amount} onChange={(v) => set({ to_amount: v })} disabled={locked} /></div></label>}
              <label className="text-xs font-semibold text-gray-600">Fee charged ({cur}) <span className="font-normal text-gray-400">(optional)</span>
                <div className="mt-1"><MoneyBox cur={cur} value={f.fee} onChange={(v) => set({ fee: v })} disabled={locked} /></div></label>
              {cross && amountNum(f.amount) > 0 && amountNum(f.to_amount) > 0 && (
                <p className="col-span-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
                  You got <b>{rateText(cur, toCur === 'LKR' ? amountNum(f.to_amount) / amountNum(f.amount) : null) || `1 ${cur} = ${(amountNum(f.to_amount) / amountNum(f.amount)).toFixed(4)} ${toCur}`}</b>
                  {amountNum(f.fee) > 0 ? <> · total out of {acc?.name}: <b>{money(amountNum(f.amount) + amountNum(f.fee), cur)}</b></> : ''}
                </p>
              )}
            </div>
          )}
          <div>
            <div className="mb-1 text-xs font-semibold text-gray-600">Category · වර්ගය</div>
            <div className="flex flex-wrap gap-1.5">
              {cats.map((c) => (
                <button key={c.key} type="button" disabled={locked} onClick={() => set({ category: c.key })} title={c.tax || c.si}
                  className={`rounded-full border px-2.5 py-1 text-xs ${f.category === c.key ? 'border-primary-500 bg-primary-600 text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-primary-300'}`}>{c.emoji} {c.en}</button>
              ))}
              {!locked && f.kind !== 'transfer' && <button type="button" onClick={addCategory} className="rounded-full border border-dashed border-primary-300 px-2.5 py-1 text-xs font-semibold text-primary-700"><Plus size={11} className="inline" /> New</button>}
            </div>
            {cat.tax && <p className="mt-1 text-[11px] text-primary-700">Tax: {cat.tax}</p>}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-gray-600">{f.kind === 'income' ? 'Customer / payer' : f.kind === 'loan' ? 'Lender / bank' : f.kind === 'investment' ? 'Bank / company' : 'Supplier / paid to'} <span className="font-normal text-gray-400">(optional)</span>
              <input className="input mt-1 text-sm" maxLength={120} value={f.party} disabled={locked} onChange={(e) => set({ party: e.target.value })} /></label>
            <label className="text-xs font-semibold text-gray-600">Bill / invoice No. <span className="font-normal text-gray-400">(optional)</span>
              <input className="input mt-1 text-sm" maxLength={60} value={f.ref_no} disabled={locked} onChange={(e) => set({ ref_no: e.target.value })} /></label>
          </div>
          <label className="block text-xs font-semibold text-gray-600">Note <span className="font-normal text-gray-400">(optional)</span>
            <input className="input mt-1 text-sm" maxLength={500} value={f.description} disabled={locked} onChange={(e) => set({ description: e.target.value })} placeholder={f.kind === 'expense' ? 'e.g. Diesel for delivery van' : ''} /></label>
          {f.kind === 'income' && cat.wht && (
            <label className="block text-xs font-semibold text-gray-600">{cat.whtLabel || 'Tax deducted (WHT / AIT)'} <span className="font-normal text-gray-400">— if the payer deducted tax</span>
              <div className="mt-1"><MoneyBox cur={cur} value={f.tax_deducted} onChange={(v) => set({ tax_deducted: v })} disabled={locked} /></div></label>
          )}
          {!f.id && !locked && !f.recurring_id && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-violet-50 px-3 py-2 text-xs text-violet-900">
              <Repeat size={14} /><span className="font-semibold">Repeat</span><span className="text-violet-700">· salary, rent, loan, money home</span>
              <span className="ml-auto flex gap-1">{[[null, 'No'], ['month', 'Monthly'], ['week', 'Weekly']].map(([k, l]) => <button key={l} type="button" onClick={() => setRepeat(k)} className={`rounded-lg px-2 py-1 font-semibold ${repeat === k ? 'bg-violet-600 text-white' : 'bg-white text-violet-800'}`}>{l}</button>)}</span>
              {repeat && <span className="w-full text-[11px] text-violet-700">{EVERY[repeat]} from {f.entry_date} — it will wait on your Home page for you to confirm the amount.</span>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-gray-50 p-2.5">
            {f.doc_id ? <span className="flex flex-1 items-center gap-1.5 text-xs text-emerald-800"><FileText size={14} /> {f.doc_title || 'Bill attached'} <span className="text-gray-400">(private · in My Documents)</span></span>
              : <span className="flex-1 text-xs text-gray-500">Attach the bill / receipt (photo or PDF) — it is saved in Documents.</span>}
            {!locked && (f.doc_id
              ? <button type="button" onClick={() => set({ doc_id: null, doc_title: '' })} className="text-xs text-gray-500 hover:text-red-600">Remove</button>
              : <button type="button" disabled={up} onClick={() => fileRef.current?.click()} className="btn-secondary py-1 text-xs">{up ? <Loader2 size={13} className="animate-spin" /> : <Paperclip size={13} />} Attach</button>)}
            <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          {locked && <p className="rounded-lg bg-blue-50 p-2 text-xs text-blue-900">This year is shared with TaxMate and locked. Ask TaxMate to re-open it to make changes.</p>}
        </div>
        {!locked && (
          <div className="flex flex-wrap gap-2 border-t border-gray-100 p-3">
            {f.id && <button type="button" disabled={busy} onClick={del} className="btn-secondary text-sm text-red-600"><Trash2 size={14} /> Delete</button>}
            <span className="flex-1" />
            {!f.id && <button type="button" disabled={busy} onClick={() => save(true)} className="btn-secondary text-sm"><Plus size={14} /> Save &amp; add another</button>}
            <button type="button" disabled={busy} onClick={() => save(false)} className="btn-primary text-sm">{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save</button>
          </div>
        )}
      </div>
    </div>
  );
}
