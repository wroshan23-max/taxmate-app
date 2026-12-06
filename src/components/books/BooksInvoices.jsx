// V97 — Books → Invoices: the invoicing module inside TaxMate Books, and the link that puts payments and bills into Books
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { FileText, RefreshCw, Loader2, Check, Link2, Receipt, Crown, ArrowRight } from 'lucide-react';
import { supabase, fmtRs, fmtDate } from '../../lib/supabase';
import { ACCOUNT_KINDS, todayISO, curOf } from '../../lib/books';
import VatApp from '../vat/VatApp';

const errMsg = (e) => (e?.message || String(e)).replace(/^.*?ERROR:\s*/, '');
const rpc = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(/function .* does not exist|schema cache|PGRST202/i.test(`${error.code} ${error.message}`) ? 'Run the V97 script (Books + Invoices) in Supabase first.' : errMsg(error));
  return data;
};
const LIVE = ['trial', 'active', 'past_due', 'books'];

export default function BooksInvoices({ clientId, db, settings, onSettings, onReload, onTab }) {
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null);
  const [bill, setBill] = useState(null);   // { id, account, date }
  const load = () => rpc('books_invoicing').then((d) => { setInfo(d); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [clientId]); // eslint-disable-line react-hooks/exhaustive-deps

  const lkr = db.accounts.filter((a) => !a.archived && curOf(a) === 'LKR');
  const sync = { on: true, ...(settings?.vat_sync || {}) };
  const setSync = async (p) => { try { await onSettings({ ...settings, vat_sync: { ...sync, ...p } }); toast.success('Saved'); load(); } catch (e) { toast.error(e.message); } };
  const runSync = async () => {
    setBusy('sync');
    try { const r = await rpc('books_invoicing_sync'); toast.success(r.added ? `${r.added} entr${r.added === 1 ? 'y' : 'ies'} added to Books` : 'Books is up to date');
      if (r.failed?.length) toast.error(`${r.failed.length} not added: ${r.failed[0].error}`, { duration: 6000 }); onReload(); load(); }
    catch (e) { toast.error(e.message); }
    setBusy(null);
  };
  const billPaid = async () => {
    if (!bill.account) return toast.error('Choose the account it was paid from');
    setBusy(bill.id);
    try { await rpc('books_invoicing_bill_paid', { p_purchase: bill.id, p_account: bill.account, p_paid_on: bill.date }); toast.success('Bill added to Books'); setBill(null); onReload(); load(); }
    catch (e) { toast.error(e.message); }
    setBusy(null);
  };

  if (err) return <div className="card p-5 text-sm text-amber-800">{err}</div>;
  if (!info) return <div className="card p-10 text-center text-gray-400"><Loader2 className="mx-auto animate-spin" /></div>;
  const live = LIVE.includes(info.status);

  return (
    <div className="space-y-3">
      {!live && info.status === 'none' && (
        <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-700 to-cyan-800 p-5 text-white shadow">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15"><FileText size={24} /></span>
            <div className="min-w-0 flex-1"><div className="text-lg font-black">Invoices, receipts and customers — inside Books</div>
              <div className="text-sm text-emerald-50">Send professional invoices from your phone. When a customer pays, Books records the sale (and the VAT) by itself. · ඉන්වොයිස් යවන්න, ගෙවීම් Books එකට auto.</div></div>
          </div>
          <ul className="mt-3 grid gap-1.5 text-sm sm:grid-cols-2">
            {['Invoices and receipts with your name and logo', 'Customer list and what each one owes', 'Payments go into Books as sales by themselves', 'Supplier bills into Books with one tap'].map((x) => <li key={x} className="flex gap-2"><Check size={16} className="mt-0.5 flex-shrink-0 text-emerald-200" />{x}</li>)}
          </ul>
          <button type="button" onClick={() => onTab('plan')} className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-bold text-emerald-800">In the Business plan <ArrowRight size={15} /></button>
          <p className="mt-2 text-xs text-emerald-100">VAT-registered? Tax Invoices and RAMIS come with the VAT Invoice add-on — ask TaxMate.</p>
        </div>
      )}

      {(live || info.status !== 'none') && <VatApp clientId={clientId} embedded />}

      {/* the link to Books */}
      {(live || info.synced > 0) && (
        <div className="card space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Link2 size={17} className="text-emerald-700" />
            <b className="flex-1 text-primary-900">Payments → Books <span className="text-xs font-normal text-gray-500">· ගෙවීම් Books එකට</span></b>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={sync.on !== false} onChange={(e) => setSync({ on: e.target.checked })} /> Add by themselves</label>
          </div>
          <p className="text-xs text-gray-500">A customer payment becomes <b>Sales</b> (without VAT) and <b>VAT payable</b> (money held for the IRD) in the account below. A voided payment is taken out again.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {[['cash_account', 'Cash payments go to'], ['bank_account', 'Bank, card and online payments go to']].map(([k, l]) => (
              <label key={k} className="text-xs font-semibold text-gray-600">{l}
                <select className="input mt-1 text-sm" value={sync[k] || ''} onChange={(e) => setSync({ [k]: e.target.value || null })}>
                  <option value="">Automatic — first {k === 'cash_account' ? 'cash' : 'bank'} account</option>
                  {lkr.map((a) => <option key={a.id} value={a.id}>{ACCOUNT_KINDS[a.kind]?.emoji} {a.name}</option>)}
                </select></label>
            ))}
          </div>
          {!lkr.length && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Add a rupee money account (cash or bank) in Books → Accounts first.</p>}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">✓ {info.synced} payment{info.synced === 1 ? '' : 's'} in Books</span>
            {info.missing > 0 && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">{info.missing} not in Books yet</span>}
            <button type="button" disabled={busy === 'sync'} onClick={runSync} className="btn-secondary ml-auto py-1 text-xs">{busy === 'sync' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Sync to Books</button>
          </div>
        </div>
      )}

      {/* supplier bills */}
      {info.bills?.length > 0 && (
        <div className="card p-4">
          <div className="mb-2 flex items-center gap-2"><Receipt size={16} className="text-rose-600" /><b className="flex-1 text-primary-900">Supplier bills to put in Books <span className="text-xs font-normal text-gray-500">· ගෙවූ bills</span></b></div>
          <div className="divide-y divide-gray-50">
            {info.bills.map((b) => (
              <div key={b.id} className="py-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1"><b>{b.supplier}</b> · {b.invoice_no} · {fmtDate(b.date)}<span className="block text-[11px] text-gray-500">{fmtRs(b.total)}{Number(b.vat) ? ` · VAT ${fmtRs(b.vat)}` : ''}</span></span>
                  {bill?.id !== b.id && <button type="button" onClick={() => setBill({ id: b.id, account: sync.bank_account || lkr.find((a) => a.kind === 'bank')?.id || lkr[0]?.id || '', date: todayISO() })} className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-bold text-white">Paid → Books</button>}
                </div>
                {bill?.id === b.id && (
                  <div className="mt-2 flex flex-wrap items-end gap-2 rounded-xl bg-gray-50 p-2">
                    <label className="text-[11px] font-semibold text-gray-600">Paid from<select className="input mt-0.5 py-1 text-sm" value={bill.account} onChange={(e) => setBill({ ...bill, account: e.target.value })}>{lkr.map((a) => <option key={a.id} value={a.id}>{ACCOUNT_KINDS[a.kind]?.emoji} {a.name}</option>)}</select></label>
                    <label className="text-[11px] font-semibold text-gray-600">Date paid<input type="date" className="input mt-0.5 py-1 text-sm" max={todayISO()} value={bill.date} onChange={(e) => setBill({ ...bill, date: e.target.value })} /></label>
                    <button type="button" disabled={busy === b.id} onClick={billPaid} className="btn-primary py-1.5 text-xs">{busy === b.id ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Add to Books</button>
                    <button type="button" onClick={() => setBill(null)} className="btn-secondary py-1.5 text-xs">Cancel</button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-gray-400">{info.vat_registered ? 'The bill goes in as Purchases; the claimable input VAT reduces the VAT you owe.' : 'The whole bill goes in as Purchases.'}</p>
        </div>
      )}

      {info.status === 'books' && <p className="flex items-center gap-1 px-1 text-[11px] text-gray-400"><Crown size={11} /> Included in your Business plan.</p>}
    </div>
  );
}
