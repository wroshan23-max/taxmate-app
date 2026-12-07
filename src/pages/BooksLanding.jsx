// V94 — public page: TaxMate Books for everyone (/books). Plans + sign-up (free trial, then Free or a paid plan).
// V102: three versions on one page — 🇱🇰 in Sri Lanka / ✈️ working abroad / 🏪 business (tabs, or ?for=local|abroad|business)
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, Check, Loader2, Eye, EyeOff, Globe2, ShieldCheck, Smartphone, PieChart, Send, Target, Download, MessageCircle, ArrowRight,
  BellRing, Landmark, Users, FileText, Receipt, Store, Languages, FileCheck2, ChevronDown, Lock } from 'lucide-react';
import { supabase, fmtRs } from '../lib/supabase';
import { FIRM, waNumber } from '../lib/firm';
import { useAuth } from '../contexts/AuthContext';
import InstallAppCard from '../components/InstallAppCard';
import { isMobile, isStandalone } from '../lib/pwa';
import { publicBooksPlans, booksSignup, look, packPrice, yearSaving, FREE_FEATURES, COUNTRIES, DEFAULT_BOOKS_PLANS } from '../lib/booksPlans';

const AUDIENCES = {
  local: {
    tab: ['🇱🇰', 'In Sri Lanka', 'ලංකාවේ'],
    h1: 'Know where every rupee goes.',
    si: 'ඔබේ හැම රුපියලක්ම කොහෙද යන්නේ කියලා දැනගන්න.',
    lead: 'A simple money book for your phone. Salary, home spending, bills, loans and savings — recorded in seconds, with clear charts, in Sinhala and English.',
    popular: 'personal', badge: 'Most popular',
    why: [
      [Smartphone, 'Record in 10 seconds', 'තත්පර 10කින් සටහන් කරන්න', 'Salary, groceries, bus fare, bills — with the bill photo if you want.'],
      [PieChart, 'See where it goes', 'මුදල් යන තැන', 'Food, transport, school, medical — a clear chart every month.'],
      [Target, 'Budgets & goals', 'අයවැය සහ ඉලක්ක', 'A limit for each month, and goals: a house, a vehicle, the children’s education.'],
      [BellRing, 'Bill & payment reminders', 'බිල් මතක් කිරීම්', 'Electricity, phone, leasing, insurance — repeating entries and a daily reminder.'],
      [Landmark, 'Loans, leasing & savings', 'ණය, leasing සහ ඉතුරුම්', 'What you owe, what you saved, and your fixed deposits — all in one place.'],
      [Users, 'The whole family', 'මුළු පවුලම', 'Husband, wife and children record their own spending; you see who spent what.'],
    ],
    note: ['🏠', 'For every home in Sri Lanka.', 'Families, employees, pensioners, students — anyone who wants to stop wondering where the salary went. At the end of the year TaxMate can prepare your income tax return from it. · ගෙදර වියදම් පාලනය කරගන්න — අවුරුද්ද අගට tax return එකත් ලේසියි.', 'border-sky-200 bg-sky-50 text-sky-900'],
  },
  abroad: {
    tab: ['✈️', 'Working abroad', 'විදේශ රැකියා'],
    h1: 'Know where every dollar — and every rupee — goes.',
    si: 'ඔබේ හැම ඩොලරයක්ම, හැම රුපියලක්ම කොහෙද යන්නේ කියලා දැනගන්න.',
    lead: 'Keep your salary in its own currency, record what you send home with the real rate and fee, and see your savings in rupees — in Sinhala and English.',
    popular: 'global', badge: 'Best for abroad',
    why: [
      [Smartphone, 'Record in 10 seconds', 'තත්පර 10කින් සටහන් කරන්න', 'Income, spending, transfers, loans — with the bill photo.'],
      [Globe2, 'Any currency', 'ඕනෑම මුදල් වර්ගයක්', 'Dollars, dirhams, riyals, euros, won, yen and rupees — with daily exchange rates.'],
      [Send, 'Money sent home', 'ගෙදරට යවන මුදල්', 'How much you sent, the rate you got and the fee — every time.'],
      [PieChart, 'Clear charts', 'පැහැදිලි charts', 'Where your money goes each month, in simple words.'],
      [Target, 'Savings for your return', 'ආපසු එන්න ඉතුරුම්', 'Save for a house, a vehicle or your return home — and see it grow in rupees.'],
      [Users, 'Family at home too', 'ගෙදර අයත්', 'Your family in Sri Lanka records what they spend from the money you send.'],
    ],
    note: ['🌍', 'Working abroad — the Middle East, Europe, Korea, Japan or anywhere?', 'Keep every currency apart, see what you sent home and what you saved. When you come back, TaxMate can prepare your tax return from it. · විදේශයේ ඉඳන්ම ඔබේ මුදල් පාලනය කරගන්න.', 'border-violet-200 bg-violet-50 text-violet-900'],
  },
  business: {
    tab: ['🏪', 'My business', 'මගේ ව්‍යාපාරය'],
    h1: 'Your shop’s sales, costs and profit — in your pocket.',
    si: 'ව්‍යාපාරයේ විකුණුම්, වියදම් සහ ලාභය එක තැනක.',
    lead: 'For shops, small businesses and freelancers. Record sales and expenses, send invoices from your phone, and keep business and personal money apart.',
    popular: 'business', badge: 'Best for business',
    why: [
      [Store, 'Sales & expenses', 'විකුණුම් සහ වියදම්', 'Cash and bank, stock, rent, staff, electricity — sorted the way your tax return needs it.'],
      [FileText, 'Invoices & receipts', 'Invoices සහ receipts', 'Professional invoices with your logo, sent on WhatsApp. Payments go into Books by themselves.'],
      [Receipt, 'Customers who owe you', 'ණය ගෙවිය යුතු customers', 'See who has not paid yet, and remind them.'],
      [PieChart, 'Profit every month', 'මාසික ලාභය', 'Income, costs and profit — business and personal kept apart.'],
      [FileCheck2, 'Ready for tax time', 'Tax එකට සූදානම්', 'At year end, send your figures to TaxMate for the income tax return.'],
      [Download, 'Your data is yours', 'ඔබේ data ඔබටමයි', 'Download everything to Excel any time.'],
    ],
    note: ['🏪', 'Run a shop, a small business or work for yourself?', 'Stop keeping it in a book or your head. Books shows your real profit, and TaxMate can turn it into your tax return — with VAT Invoices and RAMIS when you need them. · ව්‍යාපාරයේ ගණන් හිලව් ලේසියෙන්.', 'border-amber-200 bg-amber-50 text-amber-900'],
  },
};
const TRUST = [
  [Languages, 'Sinhala & English', 'සිංහලෙන්', 'The whole app and help guide in both languages.'],
  [FileCheck2, 'Made by a tax firm', 'බදු උපදේශන ආයතනයක්', 'Categories that match the Sri Lankan income tax return — reliefs, APIT, business costs.'],
  [Lock, 'Private — even from us', 'අපටත් පේන්නේ නැහැ', 'Only you see your records. TaxMate sees only what you send for your tax return. We never sell or share data.'],
  [Download, 'Your data is yours', 'ඔබේ data ඔබටමයි', 'Download a full backup to Excel any time. Delete your account any time.'],
];
const FAQ = [
  ['Is the Free plan really free?', 'Free plan එක ඇත්තටම නොමිලේද?', 'Yes — 1 money account and 50 entries a month, for ever, no card needed. Every new account also gets a free trial of all features first.', 'ඔව් — ගිණුම් 1ක්, මාසයකට සටහන් 50ක්, සදහටම නොමිලේ. Card එකක් අවශ්‍ය නැහැ.'],
  ['How do I pay for a plan?', 'Plan එකට ගෙවන්නේ කොහොමද?', 'In rupees, by card (PayHere), eZ Cash or bank transfer. Pay for 1, 3 or 12 months — nothing renews by itself.', 'Card, eZ Cash හෝ bank transfer වලින් රුපියල් වලින්. ඉබේම renew වෙන්නේ නැහැ.'],
  ['Is my data safe? Can TaxMate see it?', 'මගේ data ආරක්ෂිතද? TaxMate ට පේනවද?', 'Your Books are private — even TaxMate staff cannot open them. When you want your tax return done, Year end → Send to TaxMate sends only what the return needs: totals, monthly figures, year-end balances and the tax items (donations, tax paid…). Need help? You can let TaxMate see your Books for 1–7 days, and stop any time. We never sell or share data.', 'ඔබට පමණයි පේන්නේ. Tax return එකට ඔබ යවන දේ විතරයි TaxMate ට පේන්නේ — ඒකත් return එකට ඕන ටික විතරයි. කිසිවෙකුට විකුණන්නේ හෝ දෙන්නේ නැහැ.'],
  ['Do I need to install anything?', 'මොනවා හරි install කරන්න ඕනද?', 'No. It opens in your browser. On a phone you can add it to your home screen in one tap, like an app.', 'නැහැ. Browser එකේ වැඩ කරනවා. Phone එකේ home screen එකට එක tap එකකින් දාගන්න පුළුවන්.'],
  ['What happens when my plan ends?', 'Plan එක ඉවර වුණාම මොකද වෙන්නේ?', 'You move to the Free plan. Nothing is deleted — renew any time and carry on.', 'Free plan එකට මාරු වෙනවා. කිසිවක් මැකෙන්නේ නැහැ.'],
];

function Mock({ aud }) {
  const bars = (rows) => (
    <div className="mt-3 space-y-1.5">{rows.map(([l, w, c]) => (
      <div key={l} className="text-[11px]"><div className="flex justify-between"><span>{l}</span><span className="text-gray-400">{w}%</span></div><div className="h-1.5 rounded-full bg-gray-100"><div className={`h-1.5 rounded-full ${c}`} style={{ width: `${w}%` }} /></div></div>))}</div>
  );
  const two = (a, b) => (
    <div className="mt-2 grid grid-cols-2 gap-2 text-center">
      <div className="rounded-xl bg-emerald-50 p-2"><div className="text-[10px] text-emerald-700">{a[0]}</div><div className="font-black text-emerald-700">{a[1]}</div></div>
      <div className="rounded-xl bg-rose-50 p-2"><div className="text-[10px] text-rose-700">{b[0]}</div><div className="font-black text-rose-700">{b[1]}</div></div>
    </div>
  );
  return (
    <div className="w-72 rounded-[2rem] border-4 border-white/20 bg-white p-4 text-gray-800 shadow-2xl">
      <div className="text-xs font-semibold text-gray-500">This month · මේ මාසය <span className="float-right text-[10px] text-gray-400">example</span></div>
      {aud === 'local' && <>
        {two(['Income', 'Rs. 185,000'], ['Spent', 'Rs. 142,300'])}
        <div className="mt-3 rounded-xl bg-sky-50 p-3"><div className="text-[10px] font-semibold text-sky-700">Saved this month · ඉතුරුව</div><div className="font-black text-sky-800">Rs. 42,700</div><div className="text-[10px] text-gray-500">🎯 House goal — 38% there</div></div>
        {bars([['Groceries & food', 64, 'bg-orange-400'], ['Bills & phone', 22, 'bg-sky-500'], ['Leasing', 35, 'bg-violet-500']])}
        <div className="mt-3 rounded-xl bg-amber-50 p-2 text-center text-[11px] font-semibold text-amber-800">⏰ Electricity bill due tomorrow</div>
      </>}
      {aud === 'abroad' && <>
        {two(['Income', '$2,450'], ['Spent', '$1,120'])}
        <div className="mt-3 rounded-xl bg-violet-50 p-3"><div className="text-[10px] font-semibold text-violet-700">Sent home · ගෙදරට</div><div className="font-black text-violet-800">Rs. 300,000</div><div className="text-[10px] text-gray-500">$1,000 at Rs. 300 · fee $5</div></div>
        {bars([['Food', 62, 'bg-orange-400'], ['Rent', 48, 'bg-sky-500'], ['Transport', 25, 'bg-emerald-500']])}
        <div className="mt-3 rounded-xl bg-amber-50 p-2 text-center text-[11px] font-semibold text-amber-800">🔥 12-day streak — keep going!</div>
      </>}
      {aud === 'business' && <>
        {two(['Sales', 'Rs. 640,000'], ['Costs', 'Rs. 455,500'])}
        <div className="mt-3 rounded-xl bg-amber-50 p-3"><div className="text-[10px] font-semibold text-amber-700">Profit · ලාභය</div><div className="font-black text-amber-800">Rs. 184,500</div><div className="text-[10px] text-gray-500">Business only — personal kept apart</div></div>
        <div className="mt-3 rounded-xl border border-gray-100 p-2 text-[11px]"><div className="flex justify-between font-semibold"><span>🧾 INV-0042 · Perera Traders</span><span className="text-emerald-700">Paid</span></div><div className="text-gray-500">Rs. 38,500 → added to Books by itself</div></div>
        {bars([['Stock & purchases', 70, 'bg-orange-400'], ['Staff', 18, 'bg-sky-500'], ['Rent & bills', 12, 'bg-emerald-500']])}
      </>}
    </div>
  );
}

export default function BooksLanding() {
  const { user, isClient } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [aud, setAud] = useState(() => (AUDIENCES[sp.get('for')] ? sp.get('for') : 'local'));
  const A = AUDIENCES[aud];
  const [faq, setFaq] = useState(null);
  const pickAud = (k) => {
    setAud(k);
    try { const u = new URL(window.location.href); u.searchParams.set('for', k); window.history.replaceState(null, '', u); } catch { /* ignore */ }
  };
  const [cfg, setCfg] = useState(DEFAULT_BOOKS_PLANS);
  const [yearly, setYearly] = useState(false);
  const [f, setF] = useState({ full_name: '', email: '', mobile: '', country: 'Sri Lanka', password: '', heard: '', consent: false, website: '' });
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);
  const formRef = useRef();

  useEffect(() => { publicBooksPlans().then(setCfg); document.title = 'TaxMate Books — record your money every day'; }, []);
  const currency = useMemo(() => COUNTRIES.find((c) => c[0] === f.country)?.[1] || 'LKR', [f.country]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const trialPlan = (cfg.plans || []).find((p) => p.key === cfg.trial_plan);
  const toForm = () => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (f.full_name.trim().length < 2) return setErr('Please enter your name · ඔබේ නම ඇතුළත් කරන්න');
    if (f.password.length < 8) return setErr('Password must be at least 8 characters · මුරපදය අකුරු 8කට වැඩි විය යුතුයි');
    if (!f.consent) return setErr('Please tick the box to agree · එකඟතාව සලකුණු කරන්න');
    setBusy(true);
    try {
      const r = await booksSignup({ ...f, currency, ref: sp.get('ref') || (sp.get('for') ? `for-${aud}` : '') });
      const { error } = await supabase.auth.signInWithPassword({ email: f.email.trim().toLowerCase(), password: f.password });
      setDone(r);
      // on a phone: stay on the welcome screen so they can install the app first; on a computer: straight into Books
      if (!error && !(isMobile() && !isStandalone())) setTimeout(() => nav('/client/books?tab=help', { replace: true }), 1200);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };

  const plans = cfg.plans || [];
  return (
    <div className="min-h-screen bg-slate-50">
      {/* top bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-primary-900/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <div className="text-xl font-black text-white">Tax<span className="text-gold-500">Mate</span> <span className="font-semibold text-primary-200">Books</span></div>
          <span className="flex-1" />
          {user && isClient
            ? <Link to="/client/books" className="rounded-lg bg-gold-500 px-3 py-1.5 text-sm font-bold text-primary-900">Open my Books</Link>
            : <><Link to="/login" className="text-sm font-semibold text-primary-100 hover:text-white">Sign in</Link>
              <button type="button" onClick={toForm} className="rounded-lg bg-gold-500 px-3 py-1.5 text-sm font-bold text-primary-900">Start free</button></>}
        </div>
      </header>

      {/* hero */}
      <section className="bg-gradient-to-br from-primary-800 via-indigo-800 to-violet-800 text-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-2 md:py-16">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-gold-400"><BookOpen size={14} /> By TaxMate Solutions, Sri Lanka</div>
            <div className="mt-4 inline-flex w-full max-w-md rounded-2xl bg-white/10 p-1" role="tablist" aria-label="Who is it for">
              {Object.entries(AUDIENCES).map(([k, x]) => (
                <button key={k} type="button" role="tab" aria-selected={aud === k} onClick={() => pickAud(k)}
                  className={`flex-1 rounded-xl px-2 py-2 text-center text-xs font-bold leading-tight transition sm:text-sm ${aud === k ? 'bg-white text-primary-900 shadow' : 'text-primary-100 hover:bg-white/10'}`}>
                  <span className="block text-base">{x.tab[0]}</span>{x.tab[1]}<span className={`block text-[10px] font-semibold ${aud === k ? 'text-gray-500' : 'text-primary-300'}`}>{x.tab[2]}</span>
                </button>
              ))}
            </div>
            <h1 className="mt-5 text-3xl font-black leading-tight sm:text-4xl">{A.h1}</h1>
            <p className="mt-2 text-lg font-semibold text-primary-100">{A.si}</p>
            <p className="mt-4 text-primary-100">{A.lead}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={toForm} className="inline-flex items-center gap-2 rounded-xl bg-gold-500 px-5 py-3 font-bold text-primary-900 shadow-lg">
                Start free{cfg.trial_days ? ` — ${cfg.trial_days} days of ${trialPlan?.name || 'everything'}` : ''} <ArrowRight size={18} /></button>
              <a href="#plans" className="rounded-xl border border-white/30 px-5 py-3 font-semibold text-white hover:bg-white/10">See plans</a>
            </div>
            <p className="mt-3 text-xs text-primary-200">No card needed to start · Card එකක් අවශ්‍ය නැහැ · Free plan for ever</p>
          </div>
          <div className="hidden items-center justify-center md:flex">
            <Mock aud={aud} />
          </div>
        </div>
      </section>

      {/* why */}
      <section className="mx-auto max-w-6xl px-4 py-10">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {A.why.map(([Icon, t, si, d]) => (
            <div key={t} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
              <Icon size={22} className="text-indigo-600" />
              <div className="mt-2 font-bold text-primary-900">{t}</div>
              <div className="text-xs font-semibold text-gray-500">{si}</div>
              <p className="mt-1 text-sm text-gray-600">{d}</p>
            </div>
          ))}
        </div>
        <div className={`mt-4 flex items-start gap-3 rounded-2xl border p-4 text-sm ${A.note[3]}`}>
          <span className="text-2xl">{A.note[0]}</span>
          <p><b>{A.note[1]}</b> {A.note[2]}</p>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-500">Also for:
          {Object.entries(AUDIENCES).filter(([k]) => k !== aud).map(([k, x]) => <button key={k} type="button" onClick={() => { pickAud(k); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="rounded-full border border-gray-200 bg-white px-3 py-1 font-semibold text-primary-700 hover:bg-gray-50">{x.tab[0]} {x.tab[1]}</button>)}
        </div>
      </section>

      {/* why TaxMate */}
      <section className="bg-white py-10">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-2xl font-black text-primary-900">Why TaxMate Books? <span className="text-base font-semibold text-gray-500">· ඇයි TaxMate Books?</span></h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {TRUST.map(([Icon, t, si, d]) => (
              <div key={t} className="rounded-2xl bg-slate-50 p-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-100 text-primary-700"><Icon size={20} /></span>
                <div className="mt-2 font-bold text-primary-900">{t}</div>
                <div className="text-xs font-semibold text-gray-500">{si}</div>
                <p className="mt-1 text-sm text-gray-600">{d}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-gradient-to-r from-primary-800 to-indigo-800 p-4 text-white">
            <FileCheck2 size={28} className="text-gold-400" />
            <p className="min-w-0 flex-1 text-sm"><b>Tax time made easy.</b> At the end of the year, tap <b>Year end → Send to TaxMate</b>. Only the figures your income tax return needs go to our tax team — the rest stays private. · අවුරුද්ද අගට එක tap එකකින් TaxMate එකට යවන්න.</p>
          </div>
        </div>
      </section>

      {/* plans */}
      <section id="plans" className="scroll-mt-16 py-10">
        <div className="mx-auto max-w-6xl px-4">
          <div className="flex flex-wrap items-end gap-3">
            <div><h2 className="text-2xl font-black text-primary-900">Plans · මිල ගණන්</h2><p className="text-sm text-gray-500">Start free. Upgrade only when you need more. Cancel any time — your records stay.</p></div>
            <div className="ml-auto inline-flex rounded-full bg-gray-100 p-1 text-sm font-semibold">
              {[[false, 'Monthly'], [true, 'Yearly · 2 months free']].map(([v, l]) => <button key={l} type="button" onClick={() => setYearly(v)} className={`rounded-full px-3 py-1.5 ${yearly === v ? 'bg-primary-800 text-white' : 'text-gray-600'}`}>{l}</button>)}
            </div>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <PlanBox k="free" name={cfg.free?.name || 'Free'} si={cfg.free?.si || 'නොමිලේ'} price={0} per="for ever" tagline="Try the habit — no card needed"
              features={[`${cfg.free?.accounts ?? 1} money account${(cfg.free?.accounts ?? 1) === 1 ? '' : 's'}`, `${cfg.free?.entries_month ?? 50} entries a month`, ...FREE_FEATURES.slice(2)]} onPick={toForm} />
            {plans.map((p) => (
              <PlanBox key={p.key} k={p.key} name={p.name} si={p.si} price={yearly ? packPrice(p, 12) : Number(p.price)} per={yearly ? 'a year' : 'a month'}
                save={yearly && yearSaving(p) ? `Save ${fmtRs(yearSaving(p))}` : ''} tagline={p.tagline} features={p.features || []} popular={p.key === A.popular ? A.badge : ''} onPick={toForm} />
            ))}
          </div>
          <p className="mt-3 text-xs text-gray-500">Pay by card, eZ Cash or bank transfer in rupees. Prices include everything — no hidden fees.</p>
        </div>
      </section>

      {/* FAQ */}
      <section className="bg-white py-10">
        <div className="mx-auto max-w-3xl px-4">
          <h2 className="text-2xl font-black text-primary-900">Questions · ප්‍රශ්න</h2>
          <div className="mt-4 divide-y divide-gray-100 rounded-2xl border border-gray-100">
            {FAQ.map(([q, qs, aEn, aSi], i) => (
              <div key={q}>
                <button type="button" onClick={() => setFaq(faq === i ? null : i)} aria-expanded={faq === i} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                  <span className="min-w-0 flex-1"><b className="block text-sm text-primary-900">{q}</b><span className="text-xs text-gray-500">{qs}</span></span>
                  <ChevronDown size={18} className={`flex-shrink-0 text-gray-400 transition-transform ${faq === i ? 'rotate-180' : ''}`} />
                </button>
                {faq === i && <div className="px-4 pb-3 text-sm text-gray-700">{aEn}<p className="mt-1 text-xs text-gray-500">{aSi}</p></div>}
              </div>
            ))}
          </div>
          <p className="mt-3 text-center text-sm text-gray-500">More questions? <a href={`https://wa.me/${waNumber(FIRM.whatsapp)}`} target="_blank" rel="noreferrer" className="font-semibold text-primary-700">WhatsApp us</a></p>
        </div>
      </section>

      {/* sign-up */}
      <section ref={formRef} id="start" className="scroll-mt-16 bg-gradient-to-br from-primary-700 to-indigo-900 py-12">
        <div className="mx-auto max-w-lg px-4">
          <div className="rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            {done ? (
              <div className="space-y-3 py-6 text-center">
                <div className="text-5xl">🎉</div>
                <h2 className="text-xl font-black text-primary-900">Welcome to TaxMate Books!</h2>
                <p className="text-sm text-gray-600">Your account is ready{done.trial_ends ? <> — <b>{trialPlan?.name || 'all features'}</b> free until <b>{done.trial_ends}</b></> : ''}.</p>
                <p className="text-sm text-gray-500">ඔබේ ගිණුම සූදානම්.</p>
                {done.mailed && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">📧 We emailed <b>{done.email}</b> — tap <b>Confirm my email</b> in it (check Spam too). · Email එකේ link එක ඔබන්න.</p>}
                <div className="text-left"><InstallAppCard always light title="Put TaxMate Books on your phone" subtitle="One tap from your home screen — record money in seconds · phone එකට app එක දාගන්න" /></div>
                <Link to="/client/books?tab=help" className="btn-primary inline-flex">Open my Books <ArrowRight size={16} /></Link>
              </div>
            ) : cfg.signup_open === false ? (
              <div className="space-y-3 py-6 text-center text-sm text-gray-600">Sign-up is closed right now. Please WhatsApp TaxMate and we will set you up.
                <a href={`https://wa.me/${waNumber(FIRM.whatsapp)}`} target="_blank" rel="noreferrer" className="btn-primary mx-auto mt-2 inline-flex"><MessageCircle size={16} /> WhatsApp</a></div>
            ) : (
              <form onSubmit={submit} className="space-y-3">
                <div><h2 className="text-xl font-black text-primary-900">Create your free account</h2>
                  <p className="text-sm text-gray-500">Takes 1 minute · මිනිත්තුවක් ඇති{cfg.trial_days ? ` · ${cfg.trial_days} days of ${trialPlan?.name || 'everything'} free` : ''}</p></div>
                <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
                  <label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label>
                </div>
                <Field label="Your name · නම"><input className="input" autoComplete="name" value={f.full_name} onChange={set('full_name')} required maxLength={120} /></Field>
                <Field label="Email · ඊමේල්"><input className="input" type="email" autoComplete="email" value={f.email} onChange={set('email')} required maxLength={200} /></Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Where do you live now? · දැන් ජීවත් වන රට">
                    <select className="input" value={f.country} onChange={set('country')}>{COUNTRIES.map(([n, , fl]) => <option key={n} value={n}>{fl} {n}</option>)}</select></Field>
                  <Field label="Mobile / WhatsApp"><input className="input" type="tel" autoComplete="tel" value={f.mobile} onChange={set('mobile')} maxLength={30} placeholder="077… / +971…" /></Field>
                </div>
                <Field label="Password · මුරපදය (8+)">
                  <div className="relative"><input className="input pr-10" type={showPw ? 'text' : 'password'} autoComplete="new-password" value={f.password} onChange={set('password')} required minLength={8} maxLength={72} />
                    <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" aria-label="Show password">{showPw ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></Field>
                <Field label="How did you hear about us? (optional)">
                  <select className="input" value={f.heard} onChange={set('heard')}><option value="">—</option>{['Facebook', 'WhatsApp', 'TikTok', 'YouTube', 'A friend', 'Google', 'TaxMate client', 'Other'].map((x) => <option key={x}>{x}</option>)}</select></Field>
                <div className="rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-900">Your currency: <b>{currency}</b> — Books opens in it. You can change it any time.</div>
                <label className="flex items-start gap-2 text-xs text-gray-600"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={f.consent} onChange={set('consent')} />
                  <span>I agree to the TaxMate Books {cfg.terms_url ? <a href={cfg.terms_url} target="_blank" rel="noreferrer" className="font-semibold text-primary-700 underline">terms and privacy policy</a> : 'terms and privacy policy'}. TaxMate keeps my records private and never sells them. · මගේ තොරතුරු රහසිගතව තබා ගැනීමට එකඟයි.</span></label>
                {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
                <button type="submit" disabled={busy} className="btn-primary w-full justify-center py-3 text-base">{busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Create my account</button>
                <p className="flex items-center justify-center gap-1 text-[11px] text-gray-400"><ShieldCheck size={12} /> Secure · Already have an account? <Link to="/login" className="font-semibold text-primary-700">Sign in</Link></p>
              </form>
            )}
          </div>
        </div>
      </section>

      <footer className="py-6 text-center text-xs text-gray-500">
        {FIRM.name} · <a href={`https://wa.me/${waNumber(FIRM.whatsapp)}`} target="_blank" rel="noreferrer" className="font-semibold text-primary-700">WhatsApp {FIRM.whatsapp}</a> · {FIRM.web}
        {cfg.preview && <div className="mt-1 text-amber-600">Plans shown are the defaults.</div>}
      </footer>
    </div>
  );
}

function Field({ label, children }) {
  return <label className="block text-xs font-semibold text-gray-600">{label}<div className="mt-1">{children}</div></label>;
}

function PlanBox({ k, name, si, price, per, save, tagline, features, popular, onPick }) {
  const l = look(k);
  return (
    <div className={`relative flex flex-col rounded-2xl border bg-white p-4 shadow-sm ${popular ? `ring-2 ${l.ring}` : 'border-gray-100'}`}>
      {popular && <span className="absolute -top-2.5 right-3 rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white">{popular}</span>}
      <div className={`inline-flex w-fit items-center gap-1 rounded-full bg-gradient-to-r ${l.grad} px-2.5 py-0.5 text-xs font-bold text-white`}>{l.emoji} {name}</div>
      <div className="mt-1 text-xs text-gray-400">{si}</div>
      <div className="mt-2 text-2xl font-black text-primary-900">{price ? fmtRs(price) : 'Rs. 0'}<span className="text-xs font-semibold text-gray-500"> / {per}</span></div>
      {save ? <div className="text-xs font-semibold text-emerald-600">{save}</div> : <div className="h-4" />}
      <p className="mt-1 text-xs text-gray-500">{tagline}</p>
      <ul className="mt-3 flex-1 space-y-1.5 text-sm text-gray-700">{features.map((x) => <li key={x} className="flex gap-1.5"><Check size={15} className="mt-0.5 flex-shrink-0 text-emerald-600" />{x}</li>)}</ul>
      <button type="button" onClick={onPick} className={`mt-4 rounded-xl py-2 text-sm font-bold ${popular ? 'bg-violet-600 text-white' : 'bg-gray-100 text-primary-900 hover:bg-gray-200'}`}>{price ? 'Start free trial' : 'Start free'}</button>
    </div>
  );
}
