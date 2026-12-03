// V93 — Invoices: "Payment received" with the date, how it was paid and a reference; change the date later; undo.
// Used on Invoices (admin) and on the client page → Invoices tab.
import { useState } from 'react';
import toast from 'react-hot-toast';
import { X, Check, Loader2, CalendarCheck, Pencil, Undo2 } from 'lucide-react';
import { supabase, fmtRs, fmtDate } from '../lib/supabase';

const todaySL = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
export const PAY_METHODS = [
  ['bank', '🏦 Bank transfer', 'Bank reference'], ['cash', '💵 Cash', 'Receipt No.'], ['cheque', '🧾 Cheque', 'Cheque No. / bank'],
  ['card', '💳 Card', 'Card / terminal ref'], ['online', '📱 Online / eZ Cash', 'Transaction ID'], ['other', '• Other', 'Reference'],
];
const missingFn = (e) => /function|schema cache|PGRST202/i.test(`${e?.code || ''} ${e?.message || ''}`);

/** → the patch for the invoice row */
export async function recordInvoicePayment(inv, { date, method, reference, note, notify }) {
  const { error } = await supabase.rpc('admin_record_invoice_payment', { p_invoice: inv.id, p_paid_on: date, p_method: method, p_reference: reference || null, p_note: note || null, p_notify: !!notify });
  if (error && !missingFn(error)) throw new Error(error.message);
  if (error) {   // before the V93 script: mark paid with the date only
    const { error: e2 } = await supabase.from('invoices').update({ status: 'paid', paid_date: date }).eq('id', inv.id);
    if (e2) throw new Error(e2.message);
  }
  return { status: 'paid', paid_date: date };
}
export async function setInvoicePaidDate(inv, date) {
  const { error } = await supabase.rpc('admin_set_invoice_paid_date', { p_invoice: inv.id, p_paid_on: date });
  if (error && !missingFn(error)) throw new Error(error.message);
  if (error) { const { error: e2 } = await supabase.from('invoices').update({ paid_date: date }).eq('id', inv.id); if (e2) throw new Error(e2.message); }
  return { paid_date: date };
}
export async function undoInvoicePayment(inv) {
  const { error } = await supabase.rpc('admin_undo_invoice_payment', { p_invoice: inv.id });
  if (error && !missingFn(error)) throw new Error(error.message);
  if (error) { const { error: e2 } = await supabase.from('invoices').update({ status: 'unpaid', paid_date: null }).eq('id', inv.id); if (e2) throw new Error(e2.message); }
  return { status: 'unpaid', paid_date: null };
}

/** inv: the invoice; mode 'record' (not paid yet) or 'edit' (paid → change date / undo). onDone(patch). */
export function PaymentReceivedModal({ inv, mode = 'record', onDone, onClose }) {
  const [date, setDate] = useState(inv.paid_date || todaySL());
  const [method, setMethod] = useState('bank');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [notify, setNotify] = useState(!!inv.client_id);
  const [busy, setBusy] = useState(false);
  const run = async (fn, ok) => { setBusy(true); try { const patch = await fn(); toast.success(ok); onDone(patch); } catch (e) { toast.error(e.message); } setBusy(false); };
  const save = () => {
    if (!date) return toast.error('Choose the date the payment was received');
    if (date > todaySL()) return toast.error('The date cannot be in the future');
    if (mode === 'edit') return run(() => setInvoicePaidDate(inv, date), `Received date changed to ${fmtDate(date)}`);
    return run(() => recordInvoicePayment(inv, { date, method, reference, note, notify }), `${inv.invoice_no} marked as paid — received ${fmtDate(date)}`);
  };
  const undo = () => {
    if (!window.confirm(`Undo the payment of ${inv.invoice_no}? It goes back to "Sent" (unpaid).`)) return;
    run(() => undoInvoicePayment(inv), `${inv.invoice_no} is unpaid again`);
  };
  const refLabel = PAY_METHODS.find((m) => m[0] === method)?.[2] || 'Reference';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="w-full space-y-3 rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-2">
          <CalendarCheck size={20} className="mt-0.5 text-emerald-600" />
          <div className="flex-1"><div className="font-bold text-primary-900">{mode === 'edit' ? 'Payment received — change date' : 'Payment received'}</div>
            <div className="text-xs text-gray-500">{inv.invoice_no} · <b className="text-gray-800">{fmtRs(inv.total_amount)}</b>{inv.client_snapshot?.name || inv.clients?.full_name ? ` · ${inv.client_snapshot?.name || inv.clients?.full_name}` : ''}</div></div>
          <button type="button" onClick={onClose} className="p-1 text-gray-400" aria-label="Close"><X size={18} /></button>
        </div>
        <label className="block text-xs font-semibold text-gray-600">Date received · මුදල් ලැබුණු දිනය
          <input type="date" className="input mt-1" value={date} max={todaySL()} onChange={(e) => setDate(e.target.value)} autoFocus /></label>
        {mode === 'record' && <>
          <div>
            <div className="mb-1 text-xs font-semibold text-gray-600">How was it paid?</div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {PAY_METHODS.map(([k, l]) => <button key={k} type="button" onClick={() => setMethod(k)} className={`rounded-lg border-2 px-2 py-1.5 text-xs font-semibold ${method === k ? 'border-emerald-500 bg-emerald-50 text-emerald-900' : 'border-gray-200 text-gray-600'}`}>{l}</button>)}
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-gray-600">{refLabel} <span className="font-normal text-gray-400">(optional)</span><input className="input mt-1 text-sm" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} /></label>
            <label className="text-xs font-semibold text-gray-600">Note <span className="font-normal text-gray-400">(optional)</span><input className="input mt-1 text-sm" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </div>
          {inv.client_id && <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" className="h-4 w-4" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Tell the client — “Payment received, thank you” (portal + phone)</label>}
        </>}
        <div className="flex flex-wrap gap-2 pt-1">
          {mode === 'edit' && <button type="button" disabled={busy} onClick={undo} className="btn-secondary text-sm text-red-600"><Undo2 size={14} /> Undo payment</button>}
          <span className="flex-1" />
          <button type="button" disabled={busy} onClick={onClose} className="btn-secondary text-sm">Cancel</button>
          <button type="button" disabled={busy} onClick={save} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {mode === 'edit' ? 'Save date' : 'Mark as paid'}</button>
        </div>
      </div>
    </div>
  );
}

/** Small button / badge for a list row: "💰 Payment received" or "✅ Paid · 2 Dec 2026 ✏️" */
export function PaymentCell({ inv, onOpen }) {
  if (inv.status === 'paid') {
    return (
      <button type="button" onClick={() => onOpen(inv, 'edit')} title="Change the received date or undo" className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100">
        ✅ Paid{inv.paid_date ? ` · ${fmtDate(inv.paid_date)}` : ''} <Pencil size={11} />
      </button>
    );
  }
  return <button type="button" onClick={() => onOpen(inv, 'record')} className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700">💰 Payment received</button>;
}
