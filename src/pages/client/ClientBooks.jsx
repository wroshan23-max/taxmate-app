// V88 — client portal: TaxMate Books (daily bookkeeping add-on)
import { Link, useOutletContext } from 'react-router-dom';
import { BookOpen, Check } from 'lucide-react';
import BooksApp from '../../components/books/BooksApp';
import { useAuth } from '../../contexts/AuthContext';

export default function ClientBooks() {
  const { profile, user } = useAuth();
  const feats = useOutletContext() || {};
  const on = !!feats.books;
  if (!profile?.client_id) return <div className="card p-8 text-center text-sm text-gray-500">Your profile is not linked to a client record yet. Please contact TaxMate.</div>;
  if (!on && !feats.books_data) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <div className="rounded-2xl bg-gradient-to-br from-primary-800 to-indigo-800 p-6 text-white shadow-lg">
          <div className="flex items-center gap-3"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15"><BookOpen size={24} className="text-gold-400" /></div>
            <div><h1 className="text-xl font-bold">TaxMate Books</h1><p className="text-sm text-primary-100">Record every day — file your tax with one click on 31 March</p></div></div>
          <ul className="mt-4 space-y-1.5 text-sm">
            {['Accounts in rupees, won (₩), dollars, dirhams — any currency, with daily exchange rates', 'Money sent home: won sent, rupees received, rate and fee', 'Charts and reports you can customise · budgets and savings goals', 'Repeating entries, a daily reminder and a monthly summary', 'Business and personal kept separate · attach bills from your phone', 'Share the year with TaxMate — your return is prepared from it'].map((x) => <li key={x} className="flex gap-2"><Check size={16} className="mt-0.5 flex-shrink-0 text-gold-400" />{x}</li>)}
          </ul>
          <p className="mt-3 text-xs text-primary-200">දෛනික ආදායම් / වියදම් සටහන් කරන්න — ව්‍යාපාරික හා පුද්ගලික වෙන වෙනම. මාර්තු 31 ට ඔබේ බදු ගොනුව සූදානම්.</p>
        </div>
        <Link to="/client/plan#addons" className="btn-primary w-full justify-center">Start the free trial — My Plan → Add-on services</Link>
      </div>
    );
  }
  return <BooksApp clientId={profile.client_id} client={profile} role="client" on={on} userId={user?.id} />;
}
