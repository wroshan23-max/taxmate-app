// V98 — "Confirm your email" card for people who signed up at /books and have not clicked the link yet
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { MailWarning, Loader2, Send, Pencil, X } from 'lucide-react';
import { accountStatus, resendVerify } from '../../lib/account';

const HIDE_KEY = 'tm_verify_hide';

export default function VerifyEmailBanner() {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fix, setFix] = useState(null);      // new email being typed
  const [sentTo, setSentTo] = useState('');
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } });
  useEffect(() => { accountStatus().then(setSt); }, []);

  if (!st?.need_verify || hidden) return null;
  const hide = () => { setHidden(true); try { sessionStorage.setItem(HIDE_KEY, '1'); } catch { /* private mode */ } };
  const send = async (email) => {
    setBusy(true);
    try {
      const r = await resendVerify(email);
      setSentTo(r.email); setFix(null);
      if (email) setSt({ ...st, email: r.email });
      toast.success(`Link sent to ${r.email}`);
    } catch (e) { toast.error(e.message, { duration: 6000 }); }
    setBusy(false);
  };

  return (
    <div className="relative rounded-2xl border border-amber-300 bg-gradient-to-br from-amber-50 to-yellow-50 p-4 text-sm text-amber-950 shadow-sm" role="region" aria-label="Confirm your email">
      <button type="button" onClick={hide} className="absolute right-2 top-2 rounded-lg p-1 text-amber-700 hover:bg-amber-100" aria-label="Hide for now"><X size={16} /></button>
      <div className="flex gap-3 pr-6">
        <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-amber-400/30 text-amber-700"><MailWarning size={20} /></span>
        <div className="min-w-0 flex-1">
          <div className="font-bold">Please confirm your email · ඔබේ email එක තහවුරු කරන්න</div>
          <p className="mt-0.5 text-xs text-amber-900">
            {sentTo ? <>We sent a new link to <b className="break-all">{sentTo}</b>. Open it on any device (check Spam too).</>
              : <>We emailed a link to <b className="break-all">{st.email}</b>. Confirming lets you reset your password by email if you forget it.</>}
          </p>
          {fix === null ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => send()} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600 disabled:opacity-60">{busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Send again</button>
              <button type="button" onClick={() => setFix(st.email || '')} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50"><Pencil size={13} /> Wrong email? Fix it</button>
            </div>
          ) : (
            <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); send(fix); }}>
              <input type="email" required value={fix} onChange={(e) => setFix(e.target.value)} className="input w-full py-1.5 text-sm" aria-label="Correct email address" autoComplete="email" />
              <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">{busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Save &amp; send link</button>
              <button type="button" onClick={() => setFix(null)} className="text-xs font-semibold text-amber-800 hover:underline">Cancel</button>
              <p className="w-full text-[11px] text-amber-800">This also becomes the email you sign in with.</p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
