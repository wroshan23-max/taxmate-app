// V98 — Security → Delete my account (TaxMate Books users who are not TaxMate tax clients)
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Trash2, Loader2, Download, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { accountStatus, deleteMyAccount } from '../lib/account';
import { supabase } from '../lib/supabase';
import { FIRM, waNumber } from '../lib/firm';

export default function DeleteAccountCard() {
  const [st, setSt] = useState(null);
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { accountStatus().then(setSt); }, []);

  if (!st?.books_only) return null;   // TaxMate tax clients and staff: not shown
  const wa = `https://wa.me/${waNumber(FIRM.whatsapp)}?text=${encodeURIComponent(`Hi ${FIRM.name}, please close my TaxMate Books account (${st.email}).`)}`;

  const go = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      await deleteMyAccount(pw);
      toast.success('Your account was deleted. Thank you for using TaxMate Books.', { duration: 6000 });
      await supabase.auth.signOut().catch(() => {});
      window.location.replace('/books');
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };

  return (
    <div className="card overflow-hidden border border-red-100">
      <div className="flex items-center gap-2 border-b border-red-100 bg-red-50/60 px-4 py-3 font-bold text-red-800"><Trash2 size={17} /> Delete my account <span className="text-xs font-normal text-red-700/80">· ගිණුම මකන්න</span></div>
      <div className="space-y-3 p-4 text-sm text-gray-700">
        {!st.can_delete ? (
          <div className="flex gap-2 rounded-xl bg-amber-50 p-3 text-amber-900">
            <AlertTriangle size={17} className="mt-0.5 flex-shrink-0" />
            <span>{st.why_not === 'invoices'
              ? <>You have issued invoices to customers. They must be kept as tax records, so this account can’t be deleted here. Download them in <Link to="/client/books?tab=invoices" className="font-semibold underline">Books → Invoices</Link>, then <a href={wa} target="_blank" rel="noreferrer" className="font-semibold underline">ask {FIRM.name}</a> to close it.</>
              : <>This login is also your {FIRM.name} client account. To close it, please <a href={wa} target="_blank" rel="noreferrer" className="font-semibold underline">contact {FIRM.name}</a>.</>}</span>
          </div>
        ) : !open ? (
          <>
            <p>Deletes your login and <b>everything in TaxMate Books</b> — accounts, entries, budgets, goals{st.family_members > 0 ? `, and your family book (${st.family_members} member${st.family_members === 1 ? '' : 's'} will lose access)` : ''}. This cannot be undone.</p>
            <p className="text-xs text-gray-500">We keep only the invoices you paid to TaxMate, because the law requires it. · ගිණුම මැකුවොත් ආපසු ගන්න බැහැ.</p>
            <div className="flex flex-wrap gap-2">
              <Link to="/client/books?tab=plan" className="btn-secondary text-xs"><Download size={14} /> First, download a backup (Excel)</Link>
              <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50"><Trash2 size={14} /> Delete my account…</button>
            </div>
          </>
        ) : (
          <form onSubmit={go} className="space-y-3">
            {st.pending_invoices > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">You have {st.pending_invoices} unpaid plan invoice{st.pending_invoices === 1 ? '' : 's'} — {st.pending_invoices === 1 ? 'it' : 'they'} will be cancelled.</p>}
            <label className="block text-xs font-semibold text-gray-600">Type <b className="text-red-700">DELETE</b> to confirm
              <input className="input mt-1 font-mono uppercase" value={word} onChange={(e) => setWord(e.target.value.toUpperCase())} autoComplete="off" aria-label="Type DELETE to confirm" /></label>
            <label className="block text-xs font-semibold text-gray-600">Your password
              <span className="relative mt-1 block">
                <input type={show ? 'text' : 'password'} className="input pr-10" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required aria-label="Your password" />
                <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              </span></label>
            {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">{err}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy || word !== 'DELETE' || !pw} className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">{busy ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />} Delete forever</button>
              <button type="button" onClick={() => { setOpen(false); setWord(''); setPw(''); setErr(''); }} className="btn-secondary text-sm">Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
