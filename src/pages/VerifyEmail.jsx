// V98 — /verify-email/:token: the "Confirm my email" link from the welcome email
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Loader2, MailCheck, MailWarning, BookOpen } from 'lucide-react';
import { verifyEmail } from '../lib/account';
import { useAuth } from '../contexts/AuthContext';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function VerifyEmail() {
  const { token } = useParams();
  const { user } = useAuth();
  const [res, setRes] = useState(null);
  useEffect(() => {
    if (!UUID_RE.test(token || '')) { setRes({ status: 'missing' }); return; }
    verifyEmail(token).then(setRes).catch((e) => setRes({ status: 'error', message: e.message }));
  }, [token]);

  const ok = res?.status === 'ok';
  const next = user ? '/client/books' : '/login';
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary-600 to-primary-800 p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="text-4xl font-black text-white">Tax<span className="text-gold-500">Mate</span></div>
          <div className="text-sm font-medium text-primary-200">Books</div>
        </div>
        <div className="rounded-2xl bg-white p-8 text-center shadow-2xl" role="status">
          {!res && <div className="flex items-center justify-center py-8 text-gray-400"><Loader2 className="mr-2 animate-spin" size={18} /> Checking link…</div>}
          {ok && (
            <div className="space-y-3">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><MailCheck size={32} /></span>
              <h1 className="text-xl font-black text-primary-800">Email confirmed</h1>
              <p className="text-sm text-gray-600"><b>{res.email}</b> is confirmed. If you ever forget your password, tap <b>Forgot password?</b> on the sign-in page and we will email you a link.</p>
              <p className="text-xs text-gray-500">ඔබේ email එක තහවුරු කළා. ස්තූතියි!</p>
              <Link to={next} className="btn-primary mt-2 inline-flex justify-center"><BookOpen size={16} /> {user ? 'Open TaxMate Books' : 'Sign in'}</Link>
            </div>
          )}
          {res && !ok && (
            <div className="space-y-3">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-amber-100 text-amber-600"><MailWarning size={32} /></span>
              <h1 className="text-xl font-black text-primary-800">{res.status === 'expired' ? 'This link has expired' : 'This link is not valid'}</h1>
              <p className="text-sm text-gray-600">
                {res.status === 'error' ? res.message
                  : <>Sign in and tap <b>Send again</b> on the “Confirm your email” card in Books — we will email you a new link.{res.status === 'missing' && ' Use the newest email we sent.'}</>}
              </p>
              <Link to={next} className="btn-primary mt-2 inline-flex justify-center">{user ? 'Open TaxMate Books' : 'Sign in'}</Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
