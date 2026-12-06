// V94 — Admin: TaxMate Books users (signed up at /books + clients using Books), plans & prices, gifts
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { BookOpen, Search, Loader2, Copy, Gift, Users, TrendingUp, Sparkles, Settings as SettingsIcon, Save, ExternalLink, X, MessageCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase, fmtRs, fmtDate } from '../../lib/supabase';
import { adminBooksSubs, adminBooksGrant, adminBooksConvert, loadBooksPlansCfg, saveBooksPlansCfg, look, planName, daysLeft, DEFAULT_BOOKS_PLANS } from '../../lib/booksPlans';

const todaySL = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const ago = (iso) => {
  if (!iso) return '—';
  const d = Math.floor((Date.now() - new Date(iso)) / 864e5);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : fmtDate(iso);
};

export default function BooksUsers() {
  const [rows, setRows] = useState(null);
  const [cfg, setCfg] = useState(DEFAULT_BOOKS_PLANS);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [gift, setGift] = useState(null);
  const [showPlans, setShowPlans] = useState(false);
  const [unverified, setUnverified] = useState(() => new Set());   // V98: signed up, email not confirmed yet
  const today = todaySL();

  const load = () => {
    adminBooksSubs().then((r) => { setRows(r || []); setErr(''); }).catch((e) => { setErr(e.message); setRows([]); });
    loadBooksPlansCfg().then(setCfg).catch(() => {});
    supabase.rpc('admin_books_unverified').then(({ data }) => setUnverified(new Set(data || [])));
  };
  useEffect(() => { load(); }, []);

  const kind = (r) => (r.tier === 'full' ? 'full' : r.paid_until && r.paid_until >= today && r.tier === r.plan_key ? 'paying' : r.trial_ends && r.trial_ends >= today && r.tier === r.trial_plan ? 'trial' : 'free');
  const all = rows || [];
  const count = (k) => all.filter((r) => (k === 'all' ? true : k === 'books_only' ? r.books_only : k === 'clients' ? !r.books_only : kind(r) === k)).length;
  const list = useMemo(() => all.filter((r) => (filter === 'all' ? true : filter === 'books_only' ? r.books_only : filter === 'clients' ? !r.books_only : kind(r) === filter)
    && (!q || `${r.full_name} ${r.email} ${r.mobile} ${r.country} ${r.client_no}`.toLowerCase().includes(q.toLowerCase()))), [rows, filter, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const paying = all.filter((r) => kind(r) === 'paying');
  const monthly = paying.reduce((a, r) => a + Number((cfg.plans || []).find((p) => p.key === r.plan_key)?.price || 0), 0);
  const received = all.reduce((a, r) => a + Number(r.paid_total || 0), 0);
  const new30 = all.filter((r) => r.books_only && Date.now() - new Date(r.created_at) < 30 * 864e5).length;
  const active7 = all.filter((r) => r.last_entry && Date.now() - new Date(r.last_entry) < 7 * 864e5).length;

  const link = `${window.location.origin}/books`;
  const waText = `📒 TaxMate Books — ඔබේ ආදායම් / වියදම් phone එකෙන් සටහන් කරන්න. ඩොලර්, දිර්හම්, රුපියල් — ඕනෑම මුදල් වර්ගයක්. ගෙදරට යවන සල්ලි, charts, budgets. නොමිලේ පටන් ගන්න 👉 ${link}`;
  const copy = (t) => { navigator.clipboard?.writeText(t); toast.success('Copied'); };
  const convert = async (r) => {
    try { await adminBooksConvert(r.client_id, !r.books_only); toast.success(r.books_only ? `${r.full_name} is now a TaxMate client (full portal)` : 'Back to Books only'); load(); } catch (e) { toast.error(e.message); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-primary-800"><BookOpen size={24} /> TaxMate Books users</h1>
          <p className="text-sm text-gray-500">People who signed up at /books, and clients using Books · Free and paid plans</p>
        </div>
        <button type="button" onClick={() => setShowPlans((v) => !v)} className="btn-secondary ml-auto text-sm"><SettingsIcon size={14} /> Plans & prices {showPlans ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>
      </div>

      {err && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{err}</div>}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-violet-200 bg-gradient-to-r from-violet-50 to-indigo-50 p-3">
        <span className="text-sm font-semibold text-violet-900">Sign-up link:</span>
        <a href={link} target="_blank" rel="noreferrer" className="font-mono text-sm text-primary-700 underline">{link}</a>
        <button type="button" onClick={() => copy(link)} className="btn-secondary py-1 text-xs"><Copy size={12} /> Copy</button>
        <a href={`https://wa.me/?text=${encodeURIComponent(waText)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"><MessageCircle size={12} /> Share on WhatsApp</a>
        <span className="text-xs text-gray-500">Put it on the website, Facebook and WhatsApp channel. Add <code>?ref=fb</code> to see where people came from.</span>
      </div>

      {showPlans && <PlansEditor cfg={cfg} onSaved={(c) => { setCfg(c); setShowPlans(false); }} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi icon={Users} label="Books users" value={all.length} sub={`${count('books_only')} signed up · ${count('clients')} clients`} />
        <Kpi icon={TrendingUp} label="Paying now" value={paying.length} sub={`≈ ${fmtRs(monthly)} a month`} strong />
        <Kpi icon={Sparkles} label="On free trial" value={count('trial')} sub="convert these!" />
        <Kpi icon={Gift} label="Received so far" value={fmtRs(received)} sub={`${new30} new sign-ups in 30 days`} />
        <Kpi icon={BookOpen} label="Active this week" value={active7} sub="recorded in the last 7 days" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[['all', 'All'], ['paying', '💳 Paying'], ['trial', '✨ Trial'], ['free', '🌱 Free'], ['books_only', '📒 Signed up'], ['clients', '🧾 Tax clients']].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${filter === k ? 'bg-primary-700 text-white' : 'border border-gray-200 bg-white text-gray-600 hover:border-primary-300'}`}>{l} <span className="opacity-60">{count(k)}</span></button>
        ))}
        <div className="relative ml-auto"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className="input w-56 py-1.5 pl-8 text-sm" placeholder="Search name, email, country" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>

      {rows === null ? <div className="card p-10 text-center"><Loader2 className="mx-auto animate-spin text-gray-400" /></div>
        : list.length === 0 ? <div className="card p-10 text-center text-sm text-gray-400">No one here yet. Share the sign-up link above.</div> : (
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-gray-100 text-left text-xs text-gray-500"><th className="px-4 py-2">Name</th><th className="px-2">Plan</th><th className="px-2">Until</th><th className="px-2 text-right">Accounts</th><th className="px-2 text-right">Entries (30 d)</th><th className="px-2">Last entry</th><th className="px-2 text-right">Paid</th><th className="px-2" /></tr></thead>
              <tbody className="divide-y divide-gray-50">
                {list.map((r) => {
                  const k = kind(r), l = look(r.tier);
                  const until = k === 'paying' ? r.paid_until : k === 'trial' ? r.trial_ends : null;
                  const left = until ? daysLeft(until, today) : null;
                  return (
                    <tr key={r.client_id} className="hover:bg-gray-50/60">
                      <td className="px-4 py-2">
                        <Link to={`/admin/clients/${r.client_id}?tab=books`} className="inline-flex items-center gap-1 font-semibold text-primary-700 hover:underline">{r.full_name} <ExternalLink size={11} /></Link>
                        <div className="text-[11px] text-gray-500">{[r.email, r.mobile, r.country].filter(Boolean).join(' · ')}</div>
                        <div className="text-[10px] text-gray-400">{unverified.has(r.client_id) && <span className="mr-1 rounded bg-amber-100 px-1 font-semibold text-amber-800" title="Has not clicked the confirm-email link yet">✉ not confirmed</span>}{r.books_only ? '📒 Signed up' : '🧾 Tax client'} {ago(r.created_at)}{r.heard ? ` · via ${r.heard}` : ''}{r.ref_code ? ` · ref ${r.ref_code}` : ''}</div>
                      </td>
                      <td className="px-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${l.chip}`}>{l.emoji} {planName(cfg, r.tier)}{k === 'trial' ? ' trial' : ''}</span>{r.pending > 0 && <div className="mt-0.5 text-[10px] font-semibold text-amber-700">⏳ {r.pending} unpaid</div>}</td>
                      <td className="px-2 text-xs">{until ? <>{fmtDate(until)}<div className={`text-[10px] ${left <= 3 ? 'font-bold text-red-600' : 'text-gray-400'}`}>{left} day{left === 1 ? '' : 's'} left</div></> : '—'}</td>
                      <td className="px-2 text-right">{r.accounts}</td>
                      <td className="px-2 text-right">{r.entries} <span className="text-gray-400">({r.entries_30d})</span></td>
                      <td className="px-2 text-xs">{ago(r.last_entry)}</td>
                      <td className="px-2 text-right font-semibold">{Number(r.paid_total) ? fmtRs(r.paid_total) : '—'}</td>
                      <td className="whitespace-nowrap px-2">
                        <button type="button" onClick={() => setGift(r)} className="btn-secondary py-1 text-xs"><Gift size={12} /> Give</button>
                        {(r.books_only || r.source === 'signup') && <button type="button" onClick={() => convert(r)} title={r.books_only ? 'Became a tax client — show the full portal' : 'Back to the Books-only menu'} className="ml-1 rounded-lg border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50">{r.books_only ? '→ Tax client' : '→ Books only'}</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

      {gift && <GiftDialog r={gift} cfg={cfg} onClose={() => setGift(null)} onDone={() => { setGift(null); load(); }} />}
    </div>
  );
}

function Kpi({ icon: Icon, label, value, sub, strong }) {
  return (
    <div className={`card p-4 ${strong ? 'ring-2 ring-emerald-400/40' : ''}`}>
      <div className="flex items-center gap-1 text-xs text-gray-500"><Icon size={13} /> {label}</div>
      <div className="mt-1 text-2xl font-black text-primary-800">{value}</div>
      <div className="text-[11px] text-gray-400">{sub}</div>
    </div>
  );
}

function GiftDialog({ r, cfg, onClose, onDone }) {
  const [plan, setPlan] = useState(r.plan_key || 'global');
  const [months, setMonths] = useState(1);
  const [note, setNote] = useState(r.admin_note || '');
  const [busy, setBusy] = useState(false);
  const run = async (m, trial) => {
    setBusy(true);
    try { await adminBooksGrant(r.client_id, plan, m, note || null, trial); toast.success(trial != null ? `Trial set — ${trial} days` : `${m} month${m === 1 ? '' : 's'} of ${planName(cfg, plan)} given`); onDone(); }
    catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="w-full space-y-3 rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-2"><Gift size={20} className="mt-0.5 text-violet-600" />
          <div className="flex-1"><div className="font-bold text-primary-900">Give Books time — {r.full_name}</div><div className="text-xs text-gray-500">Free months (a gift, a promotion, or paid outside the app). Added to the days they have.</div></div>
          <button type="button" onClick={onClose} className="p-1 text-gray-400" aria-label="Close"><X size={18} /></button></div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold text-gray-600">Plan<select className="input mt-1 text-sm" value={plan} onChange={(e) => setPlan(e.target.value)}>{(cfg.plans || []).map((p) => <option key={p.key} value={p.key}>{look(p.key).emoji} {p.name}</option>)}</select></label>
          <label className="text-xs font-semibold text-gray-600">Months<input type="number" min={1} max={36} className="input mt-1 text-sm" value={months} onChange={(e) => setMonths(Math.max(1, Math.min(36, Number(e.target.value) || 1)))} /></label>
        </div>
        <label className="block text-xs font-semibold text-gray-600">Note (only TaxMate sees it)<input className="input mt-1 text-sm" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Facebook promotion, paid cash" /></label>
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" disabled={busy} onClick={() => run(0, 7)} className="btn-secondary text-sm">✨ Trial +7 days</button>
          <span className="flex-1" />
          <button type="button" disabled={busy} onClick={onClose} className="btn-secondary text-sm">Cancel</button>
          <button type="button" disabled={busy} onClick={() => run(months, null)} className="btn-primary text-sm">{busy ? <Loader2 size={14} className="animate-spin" /> : <Gift size={14} />} Give {months} month{months === 1 ? '' : 's'}</button>
        </div>
      </div>
    </div>
  );
}

function PlansEditor({ cfg, onSaved }) {
  const [c, setC] = useState(() => JSON.parse(JSON.stringify(cfg)));
  const [busy, setBusy] = useState(false);
  const set = (p) => setC((x) => ({ ...x, ...p }));
  const setFree = (p) => setC((x) => ({ ...x, free: { ...x.free, ...p } }));
  const setPlan = (i, p) => setC((x) => ({ ...x, plans: x.plans.map((y, j) => (j === i ? { ...y, ...p } : y)) }));
  const num = (v) => Math.max(0, Number(v) || 0);
  const save = async () => {
    setBusy(true);
    const clean = { ...c, plans: c.plans.map((p) => ({ ...p, features: (p.features || []).map((x) => x.trim()).filter(Boolean) })) };
    try { await saveBooksPlansCfg(clean); toast.success('Books plans saved'); onSaved(clean); } catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  return (
    <div className="card space-y-4 p-5">
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-4 w-4" checked={c.signup_open !== false} onChange={(e) => set({ signup_open: e.target.checked })} /> Sign-up open</label>
        <label className="text-xs font-semibold text-gray-600">Free trial (days)<input type="number" min={0} max={60} className="input mt-1 text-sm" value={c.trial_days} onChange={(e) => set({ trial_days: Math.min(60, num(e.target.value)) })} /></label>
        <label className="text-xs font-semibold text-gray-600">Trial gives<select className="input mt-1 text-sm" value={c.trial_plan} onChange={(e) => set({ trial_plan: e.target.value })}>{c.plans.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={c.free_for_clients !== false} onChange={(e) => set({ free_for_clients: e.target.checked })} /> Free plan for all tax clients</label>
      </div>
      <div className="grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-4">
        <div className="text-sm font-bold text-slate-700">🌱 Free plan</div>
        <label className="text-xs font-semibold text-gray-600">Money accounts<input type="number" min={1} className="input mt-1 text-sm" value={c.free.accounts} onChange={(e) => setFree({ accounts: Math.max(1, num(e.target.value)) })} /></label>
        <label className="text-xs font-semibold text-gray-600">Entries a month<input type="number" min={1} className="input mt-1 text-sm" value={c.free.entries_month} onChange={(e) => setFree({ entries_month: Math.max(1, num(e.target.value)) })} /></label>
        <label className="text-xs font-semibold text-gray-600">Terms & privacy link<input className="input mt-1 text-sm" value={c.terms_url || ''} onChange={(e) => set({ terms_url: e.target.value.trim() })} placeholder="https://www.taxmatesolutions.com/terms" /></label>
      </div>
      {c.plans.map((p, i) => (
        <div key={p.key} className="grid gap-2 rounded-xl border border-gray-100 p-3 sm:grid-cols-6">
          <div className="flex items-center gap-2 sm:col-span-6"><span className={`rounded-full bg-gradient-to-r ${look(p.key).grad} px-2 py-0.5 text-xs font-bold text-white`}>{look(p.key).emoji} {p.key}</span>
            <label className="ml-auto flex items-center gap-1 text-xs font-semibold"><input type="checkbox" checked={p.active !== false} onChange={(e) => setPlan(i, { active: e.target.checked })} /> On sale</label></div>
          <label className="text-xs font-semibold text-gray-600">Name<input className="input mt-1 text-sm" value={p.name} onChange={(e) => setPlan(i, { name: e.target.value })} /></label>
          <label className="text-xs font-semibold text-gray-600">Rs. / month<input type="number" min={0} className="input mt-1 text-sm" value={p.price} onChange={(e) => setPlan(i, { price: num(e.target.value) })} /></label>
          <label className="text-xs font-semibold text-gray-600">Rs. / year<input type="number" min={0} className="input mt-1 text-sm" value={p.annual} onChange={(e) => setPlan(i, { annual: num(e.target.value) })} /></label>
          <label className="text-xs font-semibold text-gray-600">Accounts<input type="number" min={1} className="input mt-1 text-sm" value={p.accounts} onChange={(e) => setPlan(i, { accounts: Math.max(1, num(e.target.value)) })} /></label>
          <label className="flex items-center gap-1 pt-5 text-xs font-semibold"><input type="checkbox" checked={!!p.multi_currency} onChange={(e) => setPlan(i, { multi_currency: e.target.checked })} /> Many currencies</label>
          <label className="text-xs font-semibold text-gray-600">Family members<input type="number" min={0} max={10} className="input mt-1 text-sm" value={p.members || 0} onChange={(e) => setPlan(i, { members: Math.min(10, num(e.target.value)) })} /></label>
          <label className="text-xs font-semibold text-gray-600 sm:col-span-6">Tagline<input className="input mt-1 text-sm" value={p.tagline || ''} onChange={(e) => setPlan(i, { tagline: e.target.value })} /></label>
          <label className="text-xs font-semibold text-gray-600 sm:col-span-6">Features (one per line)<textarea rows={3} className="input mt-1 text-sm" value={(p.features || []).join('\n')} onChange={(e) => setPlan(i, { features: e.target.value.split('\n').slice(0, 8) })} /></label>
        </div>
      ))}
      <div className="flex items-center gap-2"><button type="button" disabled={busy} onClick={save} className="btn-primary">{busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save plans</button>
        <span className="text-xs text-gray-500">New prices apply to new purchases. Paid plans keep their days.</span></div>
    </div>
  );
}
