// V88 — client portal: TaxMate Books (daily bookkeeping add-on)
// V95 — family members: switch between "My books" and a family's books they were added to
import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { BookOpen, Check } from 'lucide-react';
import BooksApp from '../../components/books/BooksApp';
import { useAuth } from '../../contexts/AuthContext';
import { myFamilies } from '../../lib/booksFamily';

const PICK = 'tm_books_book';
const getPick = () => { try { return localStorage.getItem(PICK) || ''; } catch { return ''; } };

export default function ClientBooks() {
  const { profile, user, viewAs } = useAuth();
  const feats = useOutletContext() || {};
  const on = !!feats.books;
  const [fams, setFams] = useState(null);
  const [pick, setPick] = useState(getPick);
  const loadFams = () => (viewAs ? Promise.resolve(setFams([])) : myFamilies().then(setFams));
  useEffect(() => { loadFams(); }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (v) => { setPick(v); try { localStorage.setItem(PICK, v); } catch { /* private mode */ } };

  if (!profile?.client_id) return <div className="card p-8 text-center text-sm text-gray-500">Your profile is not linked to a client record yet. Please contact TaxMate.</div>;
  const fam = (fams || []).find((f) => f.owner_client === pick) || (pick === '' && fams?.length && !feats.books_data ? fams[0] : null);
  const switcher = fams?.length > 0 && (
    <div className="mb-3 flex gap-1 overflow-x-auto rounded-2xl bg-white p-1 shadow-sm ring-1 ring-gray-100" role="tablist" aria-label="Which books">
      <button type="button" role="tab" aria-selected={!fam} onClick={() => choose('me')} className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold ${!fam ? 'bg-primary-800 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>📒 My books</button>
      {fams.map((f) => <button key={f.id} type="button" role="tab" aria-selected={fam?.id === f.id} onClick={() => choose(f.owner_client)} className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold ${fam?.id === f.id ? 'bg-gradient-to-r from-pink-500 to-rose-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>👪 {f.owner_name}&apos;s family</button>)}
    </div>
  );
  if (fam) {
    return <>{switcher}<BooksApp key={fam.owner_client} clientId={fam.owner_client} client={{ full_name: fam.owner_name }} role="client" on={fam.role === 'member'} userId={user?.id}
      member={{ owner_name: fam.owner_name, role: fam.role }} onLeftFamily={() => { choose('me'); loadFams(); }} /></>;
  }
  if (!on && !feats.books_data) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        {switcher}
        <div className="rounded-2xl bg-gradient-to-br from-primary-800 to-indigo-800 p-6 text-white shadow-lg">
          <div className="flex items-center gap-3"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15"><BookOpen size={24} className="text-gold-400" /></div>
            <div><h1 className="text-xl font-bold">TaxMate Books</h1><p className="text-sm text-primary-100">Record every day — file your tax with one click on 31 March</p></div></div>
          <ul className="mt-4 space-y-1.5 text-sm">
            {['Accounts in rupees, dollars, dirhams, won — any currency, with daily exchange rates', 'Money sent home: amount sent, rupees received, rate and fee', 'Charts and reports you can customise · budgets and savings goals', 'Repeating entries, a daily reminder and a monthly summary', 'Family members record too — you see who spent what', 'Share the year with TaxMate — your return is prepared from it'].map((x) => <li key={x} className="flex gap-2"><Check size={16} className="mt-0.5 flex-shrink-0 text-gold-400" />{x}</li>)}
          </ul>
          <p className="mt-3 text-xs text-primary-200">දෛනික ආදායම් / වියදම් සටහන් කරන්න — ව්‍යාපාරික හා පුද්ගලික වෙන වෙනම. මාර්තු 31 ට ඔබේ බදු ගොනුව සූදානම්.</p>
        </div>
        <Link to="/client/plan#addons" className="btn-primary w-full justify-center">Start the free trial — My Plan → Add-on services</Link>
      </div>
    );
  }
  return <>{switcher}<BooksApp key="me" clientId={profile.client_id} client={profile} role="client" on={on} userId={user?.id} /></>;
}
