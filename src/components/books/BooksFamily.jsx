// V95 — Books → Family: members (Admin), who spent what, limits, family goals, activity
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Users, UserPlus, Copy, MessageCircle, Trash2, Pencil, Loader2, X, Check, Link2, KeyRound, Bell, Crown, LogOut, RefreshCw } from 'lucide-react';
import { money, valueIn } from '../../lib/booksFx';
import { goalStatus } from '../../lib/booksInsights';
import { catOf, ACCOUNT_KINDS, todayISO } from '../../lib/books';
import { ROLES, RELATIONS, MEMBER_COLORS, inviteMember, updateMember, removeMember, createMemberLogin, inviteLink, whoOf } from '../../lib/booksFamily';

const ago = (iso) => {
  const m = Math.floor((Date.now() - new Date(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
};
const waShare = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
const Avatar = ({ name, color, size = 9 }) => <span className="flex flex-shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: color || '#94a3b8', width: size * 4, height: size * 4 }}>{String(name || '?').slice(0, 1).toUpperCase()}</span>;

export default function BooksFamily({ fam, db, fx, cur, people, settings, onSettings, onReloadFamily, onTab, onLeft }) {
  const isOwner = !!fam?.is_owner;
  const [form, setForm] = useState(null);
  const [shown, setShown] = useState(null);   // { link } or { email, password } after adding
  const [over, setOver] = useState(String(settings?.family_alert_over ?? 25000));
  const mon = todayISO().slice(0, 7);
  const members = fam?.members || [];
  const active = members.filter((m) => m.status === 'active');

  // who spent what this month (in the display currency)
  const spend = useMemo(() => {
    const t = {};
    for (const e of db.entries) {
      if (e.kind !== 'expense' || e.entry_date.slice(0, 7) !== mon) continue;
      const k = e.created_by && people?.[e.created_by] ? e.created_by : 'owner';
      t[k] = (t[k] || 0) + valueIn(e, cur, fx);
    }
    return t;
  }, [db.entries, mon, cur, fx, people]);
  const rows = [{ key: 'owner', name: fam?.owner?.name || 'Admin', color: MEMBER_COLORS[0], admin: true },
    ...active.map((m) => ({ key: m.user_id, name: m.name, color: people?.[m.user_id]?.color, member: m }))];
  const top = Math.max(1, ...rows.map((r) => spend[r.key] || 0));
  const myLimitSpent = (m) => db.entries.filter((e) => e.kind === 'expense' && e.created_by === m.user_id && e.entry_date.slice(0, 7) === mon).reduce((a, e) => a + valueIn(e, 'LKR', fx), 0);

  // family goals: the Admin sees them live and keeps a copy members can read
  const liveGoals = useMemo(() => (isOwner ? goalStatus((settings?.goals || []).filter((g) => g.family), db.accounts, db.entries, todayISO(), fx) : []), [isOwner, settings?.goals, db, fx]);
  const goals = isOwner ? liveGoals : (settings?.family_goals || []);
  useEffect(() => {
    if (!isOwner || !fx) return;
    const snap = liveGoals.map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, cur: g.cur, saved: Math.round(g.saved), target: g.target, by: g.by || '' }));
    if (JSON.stringify(snap) !== JSON.stringify(settings?.family_goals || [])) onSettings({ ...settings, family_goals: snap }).catch(() => {});
  }, [isOwner, liveGoals, fx]); // eslint-disable-line react-hooks/exhaustive-deps

  const feed = useMemo(() => [...db.entries].filter((e) => e.created_at).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 12), [db.entries]);
  const custom = settings?.categories || [];
  const accName = (id) => db.accounts.find((a) => a.id === id)?.name || '—';

  const saveOver = async () => { try { await onSettings({ ...settings, family_alert_over: Math.max(0, Number(String(over).replace(/,/g, '')) || 0) }); toast.success('Alert amount saved'); } catch (e) { toast.error(e.message); } };
  const remove = async (m) => {
    if (!window.confirm(isOwner ? `Remove ${m.name} from the family? Their entries stay in your Books.` : 'Leave this family? Your own Books stays as it is.')) return;
    try { await removeMember(m.id); toast.success(isOwner ? `${m.name} removed` : 'You left the family'); if (isOwner) onReloadFamily(); else onLeft?.(); } catch (e) { toast.error(e.message); }
  };
  const newLink = async (m) => { try { const r = await updateMember(m, true); onReloadFamily(); setShown({ name: m.name, link: inviteLink(r.invite_token) }); } catch (e) { toast.error(e.message); } };
  const copy = (t) => { navigator.clipboard?.writeText(t); toast.success('Copied'); };

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="overflow-hidden rounded-2xl bg-gradient-to-r from-pink-500 via-rose-500 to-orange-400 p-4 text-white shadow">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/20"><Users size={22} /></span>
          <div className="min-w-0 flex-1">
            <div className="text-lg font-black">{isOwner ? 'My family · මගේ පවුල' : `${fam?.owner?.name}'s family`}</div>
            <div className="text-xs text-white/85">{isOwner ? `You are the Admin · ${active.length} of ${fam?.allow || 0} members` : `You are a ${ROLES[fam?.me?.role]?.en || 'member'} · ${ROLES[fam?.me?.role]?.about || ''}`}</div>
          </div>
          {isOwner && fam?.allow > 0 && <button type="button" onClick={() => setForm({ role: 'member', see_all: true, account_ids: db.accounts.filter((a) => !a.archived && a.scope === 'personal').map((a) => a.id), how: 'link' })} className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-bold text-rose-600 shadow-sm"><UserPlus size={16} /> Add family member</button>}
        </div>
      </div>

      {isOwner && !(fam?.allow > 0) && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-pink-200 bg-pink-50 p-4 text-sm text-pink-900">
          <span className="text-2xl">👪</span>
          <span className="min-w-0 flex-1"><b>Add your wife, husband or children</b> — each records their own spending and you see who spent what. Family members are in the <b>Family plan</b>. · පවුලේ අය එකතු කරන්න Family plan එක ගන්න.</span>
          <button type="button" onClick={() => onTab('plan')} className="rounded-xl bg-pink-600 px-3 py-2 text-sm font-bold text-white">See the Family plan</button>
        </div>
      )}

      {shown && (
        <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950">
          <div className="flex items-start gap-2"><Check size={18} className="mt-0.5 text-emerald-600" /><div className="min-w-0 flex-1">
            {shown.link ? <>
              <b>Send this invite link to {shown.name}</b> · මේ link එක {shown.name} ට යවන්න (valid for 14 days)
              <div className="mt-2 break-all rounded-lg bg-white px-3 py-2 font-mono text-xs">{shown.link}</div>
              <div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={() => copy(shown.link)} className="btn-secondary py-1 text-xs"><Copy size={12} /> Copy</button>
                <a href={waShare(`👪 ${fam?.owner?.name} invited you to our family TaxMate Books — record our spending together. Join here: ${shown.link}`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"><MessageCircle size={12} /> Send on WhatsApp</a></div>
            </> : <>
              <b>Login created for {shown.name}</b> — give them these details. They choose their own password when they first sign in.
              <div className="mt-2 grid gap-1 rounded-lg bg-white px-3 py-2 font-mono text-xs"><span>Email: {shown.email}</span><span>Password: {shown.password}</span><span>Sign in at: {window.location.origin}/login</span></div>
              <div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={() => copy(`TaxMate Books\nSign in: ${window.location.origin}/login\nEmail: ${shown.email}\nPassword: ${shown.password}`)} className="btn-secondary py-1 text-xs"><Copy size={12} /> Copy details</button></div>
              <p className="mt-1 text-[11px] text-emerald-800">This password is shown only now. Send it privately.</p>
            </>}
          </div><button type="button" onClick={() => setShown(null)} className="p-1 text-emerald-700" aria-label="Close"><X size={16} /></button></div>
        </div>
      )}

      {/* who spent what */}
      <div className="card p-4">
        <div className="mb-3 flex items-center gap-2"><b className="flex-1 text-primary-900">Who spent what — this month <span className="text-xs font-normal text-gray-500">· මේ මාසේ කවුද කොච්චර වියදම් කළේ</span></b></div>
        <div className="space-y-2.5">
          {rows.map((r) => {
            const v = spend[r.key] || 0, lim = r.member?.monthly_limit, used = lim ? myLimitSpent(r.member) : 0;
            return (
              <div key={r.key} className="flex items-center gap-3">
                <Avatar name={r.name} color={r.color} />
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between text-sm"><span className="truncate font-semibold text-gray-800">{r.name}{r.admin && <Crown size={12} className="ml-1 inline text-amber-500" />}</span><b className="tabular-nums">{money(v, cur, { dp: 0 })}</b></div>
                  <div className="mt-1 h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full" style={{ width: `${Math.round((v / top) * 100)}%`, background: r.color }} /></div>
                  {lim > 0 && <div className={`mt-0.5 text-[11px] ${used > lim ? 'font-bold text-red-600' : 'text-gray-500'}`}>Limit {money(lim, 'LKR', { dp: 0 })} · used {Math.round((used / lim) * 100)}%</div>}
                </div>
              </div>
            );
          })}
        </div>
        {!fam?.is_owner && fam?.me?.see_all === false && <p className="mt-2 text-[11px] text-gray-400">You see your own entries only.</p>}
      </div>

      {/* members (Admin) */}
      {isOwner && members.length > 0 && (
        <div className="card divide-y divide-gray-50">
          {members.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-3 p-3">
              <Avatar name={m.name} color={people?.[m.user_id]?.color || '#94a3b8'} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-gray-900">{m.name}{m.relation ? <span className="font-normal text-gray-500"> · {m.relation}</span> : ''} <span className="ml-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-600">{ROLES[m.role]?.emoji} {ROLES[m.role]?.en}</span>
                  {m.status === 'invited' && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">⏳ Invited</span>}</div>
                <div className="mt-0.5 flex flex-wrap gap-1">{(m.account_ids || []).map((id) => { const a = db.accounts.find((x) => x.id === id); return a ? <span key={id} className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] text-indigo-800">{ACCOUNT_KINDS[a.kind]?.emoji} {a.name}</span> : null; })}
                  <span className="text-[10px] text-gray-500">{m.see_all ? '· sees all entries there' : '· sees only own entries'}</span></div>
              </div>
              {m.status === 'invited' && (m.invite_token
                ? <button type="button" onClick={() => setShown({ name: m.name, link: inviteLink(m.invite_token) })} className="btn-secondary py-1 text-xs"><Link2 size={12} /> Link</button>
                : <button type="button" onClick={() => newLink(m)} className="btn-secondary py-1 text-xs"><RefreshCw size={12} /> New link</button>)}
              <button type="button" onClick={() => setForm({ ...m, monthly_limit: m.monthly_limit ? String(m.monthly_limit) : '' })} className="p-1.5 text-gray-400 hover:text-primary-700" aria-label="Edit"><Pencil size={15} /></button>
              <button type="button" onClick={() => remove(m)} className="p-1.5 text-gray-400 hover:text-red-600" aria-label="Remove"><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
      )}

      {/* family goals */}
      {goals.length > 0 && (
        <div className="card p-4">
          <b className="text-primary-900">👪 Family goals <span className="text-xs font-normal text-gray-500">· පවුලේ ඉලක්ක</span></b>
          <div className="mt-3 space-y-3">{goals.map((g) => { const pct = g.target ? Math.min(100, Math.round((g.saved / g.target) * 100)) : 0; return (
            <div key={g.id}>
              <div className="flex justify-between text-sm"><span className="font-semibold">{g.emoji} {g.name}</span><span className="tabular-nums text-gray-600">{money(g.saved, g.cur, { dp: 0 })} / {money(g.target, g.cur, { dp: 0 })} · <b>{pct}%</b></span></div>
              <div className="mt-1 h-3 rounded-full bg-gray-100"><div className="h-3 rounded-full bg-gradient-to-r from-pink-500 to-orange-400" style={{ width: `${pct}%` }} /></div>
            </div>); })}</div>
          {isOwner && <p className="mt-2 text-[11px] text-gray-400">Tick “Family goal” on a goal in Books → Plan to show it here.</p>}
        </div>
      )}
      {isOwner && !goals.length && <div className="rounded-2xl border border-dashed border-gray-200 p-3 text-xs text-gray-500">💡 Make a savings goal a <b>Family goal</b> (Books → Plan → Savings goals) and everyone sees it fill up — a house, a vehicle, the children’s education.</div>}

      {/* activity */}
      <div className="card p-4">
        <b className="text-primary-900">Latest activity <span className="text-xs font-normal text-gray-500">· අලුත්ම සටහන්</span></b>
        {!feed.length ? <p className="mt-2 text-sm text-gray-500">Nothing recorded yet.</p> : (
          <div className="mt-2 divide-y divide-gray-50">{feed.map((e) => { const w = whoOf(people, e) || { name: '', color: '#94a3b8' }; const c = catOf(e.category, custom); return (
            <div key={e.id} className="flex items-center gap-3 py-2 text-sm">
              <Avatar name={w.name} color={w.color} size={8} />
              <span className="min-w-0 flex-1"><b>{w.name}</b> added <b className={e.kind === 'income' ? 'text-emerald-700' : e.kind === 'expense' ? 'text-rose-700' : 'text-sky-700'}>{money(e.amount, e.currency || 'LKR')}</b> · {c.emoji} {c.en}<span className="block truncate text-[11px] text-gray-400">{accName(e.account_id)}{e.party ? ` · ${e.party}` : ''} · {ago(e.created_at)}</span></span>
            </div>); })}</div>
        )}
      </div>

      {/* alert amount (Admin) / leave (member) */}
      {isOwner ? (
        <div className="card flex flex-wrap items-end gap-2 p-4">
          <label className="min-w-0 flex-1 text-xs font-semibold text-gray-600"><Bell size={13} className="mr-1 inline" />Tell me when a member spends more than (Rs.) <span className="font-normal text-gray-400">· 0 = never</span>
            <input className="input mt-1 text-sm" inputMode="decimal" value={over} onChange={(e) => setOver(e.target.value)} /></label>
          <button type="button" onClick={saveOver} className="btn-secondary text-sm"><Check size={14} /> Save</button>
        </div>
      ) : fam?.me && (
        <button type="button" onClick={() => remove(fam.me)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-red-600"><LogOut size={13} /> Leave this family</button>
      )}

      {form && <MemberForm m={form} db={db} onClose={() => setForm(null)} onDone={(r) => { setForm(null); onReloadFamily(); if (r) setShown(r); }} />}
    </div>
  );
}

function MemberForm({ m, db, onClose, onDone }) {
  const [f, setF] = useState(m);
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const accs = db.accounts.filter((a) => !a.archived);
  const toggle = (id) => set({ account_ids: f.account_ids?.includes(id) ? f.account_ids.filter((x) => x !== id) : [...(f.account_ids || []), id] });
  const save = async () => {
    if (!f.name?.trim()) return toast.error('Enter the name');
    if (!f.account_ids?.length) return toast.error('Choose at least one account they can use');
    if (!f.id && f.how === 'login' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email || '')) return toast.error('Enter their email for the login');
    setBusy(true);
    try {
      if (f.id) { await updateMember(f); toast.success('Saved'); onDone(null); }
      else if (f.how === 'login') { const r = await createMemberLogin({ ...f, full_name: f.name }); onDone({ name: f.name, email: r.email, password: r.password }); }
      else { const r = await inviteMember(f); onDone({ name: f.name, link: inviteLink(r.invite_token) }); }
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full space-y-3 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-lg sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2"><UserPlus size={20} className="text-rose-600" /><b className="flex-1 text-primary-900">{f.id ? `Edit ${m.name}` : 'Add a family member'}</b><button type="button" onClick={onClose} className="p-1 text-gray-400" aria-label="Close"><X size={18} /></button></div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-semibold text-gray-600">Name<input className="input mt-1 text-sm" maxLength={60} value={f.name || ''} onChange={(e) => set({ name: e.target.value })} autoFocus /></label>
          <label className="text-xs font-semibold text-gray-600">Relation<select className="input mt-1 text-sm" value={f.relation || ''} onChange={(e) => set({ relation: e.target.value })}><option value="">—</option>{RELATIONS.map((x) => <option key={x}>{x}</option>)}</select></label>
        </div>
        <div className="grid grid-cols-2 gap-2">{Object.entries(ROLES).map(([k, r]) => (
          <button key={k} type="button" onClick={() => set({ role: k })} className={`rounded-xl border-2 p-2.5 text-left ${f.role === k ? 'border-rose-500 bg-rose-50' : 'border-gray-200'}`}><div className="text-sm font-bold">{r.emoji} {r.en} <span className="text-xs font-normal text-gray-500">· {r.si}</span></div><div className="text-[11px] text-gray-500">{r.about}</div></button>))}</div>
        <div><div className="mb-1 text-xs font-semibold text-gray-600">Accounts they can use · පේන්න ඕන accounts</div>
          <div className="flex flex-wrap gap-1.5">{accs.map((a) => { const on = f.account_ids?.includes(a.id); return <button key={a.id} type="button" onClick={() => toggle(a.id)} className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'border-rose-500 bg-rose-50 font-semibold text-rose-800' : 'border-gray-200 text-gray-600'}`}>{on ? '✓ ' : ''}{ACCOUNT_KINDS[a.kind]?.emoji} {a.name}</button>; })}</div></div>
        <div className="grid grid-cols-2 gap-2 text-xs">{[[true, 'Sees everyone’s entries', 'in those accounts'], [false, 'Sees only own entries', 'තමන්ගේ ඒවා විතරයි']].map(([v, t, s]) => (
          <button key={t} type="button" onClick={() => set({ see_all: v })} className={`rounded-xl border-2 p-2 text-left ${f.see_all === v ? 'border-rose-500 bg-rose-50' : 'border-gray-200'}`}><b>{t}</b><div className="text-gray-500">{s}</div></button>))}</div>
        {f.role === 'member' && <label className="block text-xs font-semibold text-gray-600">Monthly spending limit (Rs.) <span className="font-normal text-gray-400">— optional; you get an alert when it is passed</span><input className="input mt-1 text-sm" inputMode="decimal" value={f.monthly_limit || ''} onChange={(e) => set({ monthly_limit: e.target.value.replace(/[^0-9.]/g, '') })} placeholder="e.g. 25000" /></label>}
        {!f.id && (
          <div className="space-y-2 rounded-xl bg-gray-50 p-3">
            <div className="grid grid-cols-2 gap-2 text-xs">{[['link', Link2, 'Send an invite link', 'They make their own login'], ['login', KeyRound, 'Create a login for them', 'You get a temporary password']].map(([k, I, t, s]) => (
              <button key={k} type="button" onClick={() => set({ how: k })} className={`rounded-xl border-2 bg-white p-2 text-left ${f.how === k ? 'border-rose-500' : 'border-gray-200'}`}><I size={14} className="text-rose-600" /> <b>{t}</b><div className="text-gray-500">{s}</div></button>))}</div>
            {f.how === 'login' && <label className="block text-xs font-semibold text-gray-600">Their email<input type="email" className="input mt-1 text-sm" value={f.email || ''} onChange={(e) => set({ email: e.target.value })} /></label>}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1"><button type="button" onClick={onClose} className="btn-secondary text-sm">Cancel</button>
          <button type="button" disabled={busy} onClick={save} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {f.id ? 'Save' : f.how === 'login' ? 'Create login' : 'Create invite link'}</button></div>
      </div>
    </div>
  );
}
