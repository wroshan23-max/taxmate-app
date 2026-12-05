// V95 — /books/join/:token — join a family's TaxMate Books (new account, or sign in and accept)
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loader2, Check, Eye, EyeOff, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { inviteInfo, acceptInvite, joinAsNew, ROLES } from '../lib/booksFamily';
import InstallAppCard from '../components/InstallAppCard';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MSG = { missing: 'This invite link is not valid. Ask for a new one.', expired: 'This invite link has expired. Ask for a new one.', active: 'This invite was already used. Please sign in.', removed: 'This invite was cancelled.' };

export default function BooksJoin() {
  const { token } = useParams();
  const { user, isClient, profile } = useAuth();
  const nav = useNavigate();
  const [info, setInfo] = useState(null);
  const [f, setF] = useState({ full_name: '', email: '', mobile: '', password: '', consent: false, website: '' });
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!UUID_RE.test(token || '')) { setInfo({ status: 'missing' }); return; }
    inviteInfo(token).then((i) => { setInfo(i); setF((x) => ({ ...x, full_name: i?.name || '' })); }).catch(() => setInfo({ status: 'missing' }));
  }, [token]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const open = (owner) => { try { if (owner) localStorage.setItem('tm_books_book', owner); } catch { /* ignore */ } nav('/client/books', { replace: true }); };

  const accept = async () => {
    setBusy(true); setErr('');
    try { const r = await acceptInvite(token); open(r?.owner_client); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    if (f.full_name.trim().length < 2) return setErr('Please enter your name · ඔබේ නම');
    if (f.password.length < 8) return setErr('Password must be at least 8 characters · මුරපදය අකුරු 8+');
    if (!f.consent) return setErr('Please tick the box to agree');
    setBusy(true);
    try {
      await joinAsNew({ ...f, token });
      await supabase.auth.signInWithPassword({ email: f.email.trim().toLowerCase(), password: f.password });
      setDone(true);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };

  const role = ROLES[info?.role] || ROLES.member;
  return (
    <div className="min-h-screen bg-gradient-to-br from-pink-500 via-rose-500 to-orange-400 px-4 py-8">
      <div className="mx-auto max-w-md">
        <div className="mb-5 text-center text-white"><div className="text-3xl font-black">Tax<span className="text-primary-900">Mate</span> Books</div><div className="text-sm font-medium text-white/85">Family · පවුල</div></div>
        <div className="rounded-3xl bg-white p-6 shadow-2xl">
          {!info ? <div className="flex justify-center py-10 text-gray-400"><Loader2 className="animate-spin" /></div>
            : info.status !== 'invited' ? (
              <div className="space-y-3 py-6 text-center"><div className="text-4xl">🔒</div><p className="text-sm text-gray-600">{MSG[info.status] || MSG.missing}</p><Link to="/login" className="btn-primary inline-flex">Sign in</Link></div>
            ) : done ? (
              <div className="space-y-3 py-4 text-center">
                <div className="text-5xl">🎉</div><h2 className="text-xl font-black text-primary-900">You joined {info.owner_name}&apos;s family!</h2>
                <p className="text-sm text-gray-600">ඔබ පවුලේ TaxMate Books එකට එකතු වුණා.</p>
                <div className="text-left"><InstallAppCard always light title="Put TaxMate Books on your phone" subtitle="Record spending in seconds · phone එකට app එක දාගන්න" /></div>
                <button type="button" onClick={() => open(null)} className="btn-primary inline-flex">Open Books</button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-2xl bg-rose-50 p-3">
                  <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-rose-500 text-white"><Users size={22} /></span>
                  <div className="text-sm text-rose-950"><b>{info.owner_name}</b> invited you{info.relation ? ` (${info.relation})` : ''} to the family TaxMate Books.
                    <div className="mt-0.5 text-xs text-rose-800">{role.emoji} {role.en}: {role.about}</div>
                    <div className="text-xs text-rose-800">{info.owner_name} ඔබට පවුලේ TaxMate Books එකට ආරාධනා කළා.</div></div>
                </div>
                {user && isClient ? (
                  <div className="space-y-3 text-center">
                    <p className="text-sm text-gray-600">You are signed in as <b>{profile?.full_name || user.email}</b>.</p>
                    {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
                    <button type="button" disabled={busy} onClick={accept} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 py-3 font-bold text-white">{busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Join {info.owner_name}&apos;s family</button>
                  </div>
                ) : (
                  <form onSubmit={submit} className="space-y-3">
                    <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label></div>
                    <label className="block text-xs font-semibold text-gray-600">Your name · නම<input className="input mt-1" autoComplete="name" value={f.full_name} onChange={set('full_name')} maxLength={120} required /></label>
                    <label className="block text-xs font-semibold text-gray-600">Email · ඊමේල්<input className="input mt-1" type="email" autoComplete="email" value={f.email} onChange={set('email')} maxLength={200} required /></label>
                    <label className="block text-xs font-semibold text-gray-600">Mobile / WhatsApp <span className="font-normal text-gray-400">(optional)</span><input className="input mt-1" type="tel" value={f.mobile} onChange={set('mobile')} maxLength={30} /></label>
                    <label className="block text-xs font-semibold text-gray-600">Password · මුරපදය (8+)
                      <div className="relative mt-1"><input className="input pr-10" type={showPw ? 'text' : 'password'} autoComplete="new-password" value={f.password} onChange={set('password')} minLength={8} maxLength={72} required />
                        <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" aria-label="Show password">{showPw ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>
                    <label className="flex items-start gap-2 text-xs text-gray-600"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={f.consent} onChange={set('consent')} /><span>I agree to the TaxMate Books terms and privacy policy. {info.owner_name} will see what I record in the family accounts.</span></label>
                    {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
                    <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 py-3 font-bold text-white">{busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Create my account & join</button>
                    <p className="text-center text-xs text-gray-500">Already have a TaxMate account? <Link to="/login" state={{ from: `/books/join/${token}` }} className="font-semibold text-rose-700">Sign in</Link> and open this link again.</p>
                  </form>
                )}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
