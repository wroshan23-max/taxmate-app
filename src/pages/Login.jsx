import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import toast from 'react-hot-toast';
import { LogIn, Eye, EyeOff, Globe, KeyRound, Loader2, MailCheck, ArrowLeft } from 'lucide-react';
import { FIRM, websiteUrl, websiteLabel, waNumber } from '../lib/firm';
import { supabase } from '../lib/supabase';
import { logActivity } from '../lib/activity';
import { forgotPassword } from '../lib/account';

export default function Login() {
  const { signIn, user, profile, loading: authLoading, isAdmin, isClient } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // The page that sent the user here (e.g. a WhatsApp link to /client/assets).
  // Admins go straight back to it; clients always start on the Dashboard, which offers a "Continue" link.
  const from = location.state?.from;
  const [email, setEmail] = useState(() => new URLSearchParams(location.search).get('email') || '');   // V86: from the one-time password message
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  // V98: Forgot password? — a reset link by email
  const [forgot, setForgot] = useState(false);
  const [fBusy, setFBusy] = useState(false);
  const [fSent, setFSent] = useState('');
  const [fErr, setFErr] = useState(null);
  const sendReset = async (e) => {
    e.preventDefault();
    setFErr(null); setFBusy(true);
    try { await forgotPassword(email); setFSent(email.trim()); }
    catch (e2) { setFErr({ msg: e2.message, wa: e2.whatsapp || /update|reachable/i.test(e2.message) }); }
    setFBusy(false);
  };
  const waReset = `https://wa.me/${waNumber(FIRM.whatsapp)}?text=${encodeURIComponent(`Hi ${FIRM.name}, I forgot my portal password. My email is: ${email || ''}`)}`;

  // Redirect when auth state is ready
  useEffect(() => {
    if (!authLoading && user && profile) {
      if (isAdmin) navigate(from?.startsWith('/admin') ? from : '/admin', { replace: true });
      else if (isClient && from?.startsWith('/vat')) navigate(from, { replace: true });   // V64: VAT team members
      else if (isClient && from?.startsWith('/books/join/')) navigate(from, { replace: true });   // V95: family invite
      else if (isClient) navigate('/client', { replace: true, state: from?.startsWith('/client/') ? { next: from } : null });
    }
  }, [authLoading, user, profile, isAdmin, isClient, navigate, from]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await signIn(email, password);
    setLoading(false);
    if (error) {
      toast.error('Email හෝ Password වැරදියි — Email or password is incorrect');
    } else {
      // with two-step login the "login" is recorded after the code is entered
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.nextLevel !== 'aal2') logActivity('login');
    }
    // Navigation handled by useEffect above when auth state updates
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-primary-600 to-primary-800 p-4">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="text-4xl font-black text-white mb-1">
            Tax<span className="text-gold-500">Mate</span>
          </div>
          <div className="text-primary-200 text-sm font-medium">Solutions</div>
          <div className="text-primary-300 text-xs mt-2">Accounting & Tax Advisory</div>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-2xl p-8">
          {forgot ? (
            <div>
              <button type="button" onClick={() => { setForgot(false); setFSent(''); setFErr(null); }} className="mb-4 inline-flex items-center gap-1 text-xs font-semibold text-primary-600 hover:underline"><ArrowLeft size={14} /> Back to sign in</button>
              <h2 className="text-xl font-bold text-primary-700 mb-1 flex items-center gap-2"><KeyRound size={20} /> Forgot password?</h2>
              {fSent ? (
                <div className="mt-4 space-y-3 text-sm" role="status">
                  <div className="flex gap-3 rounded-xl bg-emerald-50 p-4 text-emerald-900"><MailCheck size={22} className="flex-shrink-0" />
                    <div>If <b>{fSent}</b> has a TaxMate login, we have emailed a link to choose a new password. It works for <b>1 hour</b>.
                      <div className="mt-1 text-xs text-emerald-800">Email එකට link එකක් යැව්වා — පැය 1ක් ඇතුළත open කරන්න.</div></div></div>
                  <p className="text-xs text-gray-500">No email after 5 minutes? Check the <b>Spam / Promotions</b> folder, or <button type="button" className="font-semibold text-primary-600 hover:underline" onClick={() => setFSent('')}>try again</button>.</p>
                  <a href={waReset} target="_blank" rel="noreferrer" className="block text-xs text-gray-500 hover:underline">Still stuck? Ask {FIRM.name} on WhatsApp</a>
                </div>
              ) : (
                <form onSubmit={sendReset} className="mt-4 space-y-4">
                  <p className="text-sm text-gray-500">Enter the email you sign in with. We will email you a link to choose a new password. · ඔබේ email එක දාන්න.</p>
                  <input type="email" className="input" placeholder="your@email.com" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" aria-label="Email address" />
                  {fErr && <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{fErr.msg}{fErr.wa && <> <a href={waReset} target="_blank" rel="noreferrer" className="font-semibold underline">WhatsApp {FIRM.name}</a></>}</div>}
                  <button type="submit" disabled={fBusy} className="btn-primary w-full justify-center">{fBusy ? <Loader2 size={16} className="animate-spin" /> : <MailCheck size={16} />} Email me a reset link</button>
                </form>
              )}
            </div>
          ) : (<>
          <h2 className="text-xl font-bold text-primary-700 mb-6">Sign In</h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
                Email Address
              </label>
              <input
                type="email"
                className="input"
                placeholder="your@email.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  className="input pr-10"
                  placeholder="••••••••"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full justify-center mt-2"
            >
              <LogIn size={16} />
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
          <div className="mt-3 text-center">
            <button type="button" onClick={() => setForgot(true)} className="text-xs font-semibold text-primary-600 hover:underline">
              Forgot password? · Password අමතකද?
            </button>
          </div>
          </>)}

          <div className="mt-6 pt-5 border-t border-gray-100 text-center">
            <p className="text-xs text-gray-400">
              {FIRM.name} · Accounting &amp; Tax Advisory
            </p>
            <p className="text-xs text-gray-400 mt-1">
              📞 {FIRM.phone} · {FIRM.email}
            </p>
            <a href={websiteUrl()} className="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline mt-2">
              <Globe size={12} /> {websiteLabel()}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
