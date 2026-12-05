// V89 — TaxMate Books: Plan — budgets, savings goals, repeating entries, reminders, display currency
import { useState } from 'react';
import toast from 'react-hot-toast';
import { Target, PiggyBank, Repeat, BellRing, Plus, Trash2, Pause, Play, Loader2, Check, Globe2, Star } from 'lucide-react';
import { MoneyBox } from './EntryForm';
import { Meter } from './charts';
import { CATEGORIES, catOf, curOf, ACCOUNT_KINDS } from '../../lib/books';
import { money, curInfo, CURRENCY_CODES } from '../../lib/booksFx';
import { budgetStatus, goalStatus, newId, EVERY, browserTz, nextDate } from '../../lib/booksInsights';
import { enablePush, pushState } from '../../lib/push';
import BooksBackupCard from './BooksBackupCard';

const TZS = ['Asia/Colombo', 'Asia/Seoul', 'Asia/Tokyo', 'Asia/Dubai', 'Asia/Qatar', 'Asia/Riyadh', 'Asia/Kuwait', 'Asia/Muscat', 'Asia/Bahrain', 'Asia/Jerusalem',
  'Asia/Singapore', 'Asia/Kuala_Lumpur', 'Asia/Kolkata', 'Asia/Male', 'Europe/London', 'Europe/Rome', 'Europe/Paris', 'Europe/Berlin', 'Australia/Sydney', 'Australia/Melbourne',
  'Pacific/Auckland', 'America/Toronto', 'America/New_York'];
const GOAL_EMOJI = ['🏠', '🚗', '🎓', '💍', '✈️', '🏥', '🛟', '🎯'];

export default function BooksPlan({ db, fx, cur, today, locked, admin, onSettings, onDue, client, clientId, onReload }) {
  const s = db.settings || {};
  const custom = s.categories || [];
  const [busy, setBusy] = useState(false);
  const [bForm, setBForm] = useState(null);
  const [gForm, setGForm] = useState(null);
  const save = async (patch, ok) => { setBusy(true); try { await onSettings({ ...s, ...patch }); if (ok) toast.success(ok); return true; } catch (e) { toast.error(e.message); return false; } finally { setBusy(false); } };
  const budgets = budgetStatus(s.budgets, db.entries, today, fx, custom);
  const goals = goalStatus(s.goals, db.accounts, db.entries, today, fx);
  const rec = s.recurring || [];
  const rem = s.reminders || {};
  const spendCats = [...CATEGORIES.filter((c) => c.kind === 'expense'), ...custom.filter((c) => c.kind === 'expense').map((c) => ({ ...c, emoji: c.emoji || '🏷️' }))];
  const curs = [...new Set(['LKR', ...db.accounts.map(curOf), cur])];

  const saveBudget = async () => {
    if (!bForm.category || !(Number(bForm.amount) > 0)) return toast.error('Choose a category and enter the monthly amount');
    const list = [...(s.budgets || []).filter((b) => b.id !== bForm.id && b.category !== bForm.category), { id: bForm.id || newId(), category: bForm.category, amount: Number(bForm.amount), currency: bForm.currency || cur }];
    if (await save({ budgets: list }, 'Budget saved')) setBForm(null);
    return null;
  };
  const saveGoal = async () => {
    if (!gForm.name?.trim() || !(Number(gForm.target) > 0)) return toast.error('Give the goal a name and a target amount');
    const g = { id: gForm.id || newId(), name: gForm.name.trim().slice(0, 40), emoji: gForm.emoji || '🎯', target: Number(gForm.target), currency: gForm.currency || cur, account_ids: gForm.account_ids || [], saved: gForm.saved || '', by: gForm.by || '', family: !!gForm.family };
    if (await save({ goals: [...(s.goals || []).filter((x) => x.id !== g.id), g] }, 'Goal saved')) setGForm(null);
    return null;
  };
  const setReminder = async (patch) => {
    const next = { daily: false, hour: 20, monthly: true, tz: browserTz(), ...rem, ...patch };
    if (patch.daily) { try { const ps = await pushState(); if (ps.supported && !ps.subscribed) await enablePush(); else if (ps.iosInstall) toast('On iPhone: add TaxMate to the Home Screen first to get notifications.', { icon: 'ℹ️' }); } catch (e) { toast.error(e.message); } }
    await save({ reminders: next }, 'Saved');
  };

  return (
    <div className="space-y-4">
      {/* Budgets */}
      <div className="card p-4">
        <div className="mb-2 flex items-center gap-2"><Target size={16} className="text-primary-700" /><b className="flex-1 text-primary-900">Monthly budgets <span className="text-xs font-normal text-gray-500">· මාසික අයවැය</span></b>
          {!locked && <button type="button" onClick={() => setBForm({ category: 'food', amount: '', currency: cur })} className="btn-primary py-1 text-xs"><Plus size={13} /> Add</button>}</div>
        {budgets.length ? <div className="space-y-3">{budgets.map((b) => (
          <div key={b.id} className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex justify-between gap-2 text-xs"><span>{b.cat.emoji} {b.cat.en}</span><span className="tabular-nums"><b>{money(b.spent, b.cur, { dp: 0 })}</b> / {money(b.amount, b.cur, { dp: 0 })}</span></div>
              <Meter pct={b.pct} pace={b.pace} state={b.state} />
            </div>
            {!locked && <button type="button" onClick={() => setBForm({ ...b, amount: String(b.amount) })} className="text-xs text-primary-700 hover:underline">Edit</button>}
          </div>
        ))}</div> : <p className="text-sm text-gray-500">e.g. Food ₩400,000 a month, transport Rs. 15,000. The bar turns amber when you spend faster than the month goes, red when you go over.</p>}
        {bForm && (
          <div className="mt-3 grid gap-2 rounded-xl bg-gray-50 p-3 sm:grid-cols-[1fr_auto_10rem_auto]">
            <select className="input text-sm" value={bForm.category} onChange={(e) => setBForm({ ...bForm, category: e.target.value })}>{spendCats.map((c) => <option key={c.key} value={c.key}>{c.emoji} {c.en}</option>)}</select>
            <select className="input w-auto text-sm" value={bForm.currency} onChange={(e) => setBForm({ ...bForm, currency: e.target.value })}>{curs.map((k) => <option key={k} value={k}>{k}</option>)}</select>
            <MoneyBox cur={bForm.currency} value={bForm.amount} onChange={(v) => setBForm({ ...bForm, amount: v.replace(/,/g, '') })} />
            <div className="flex gap-1">
              <button type="button" disabled={busy} onClick={saveBudget} className="btn-primary text-xs">{busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save</button>
              {bForm.id && <button type="button" disabled={busy} onClick={async () => { if (await save({ budgets: (s.budgets || []).filter((x) => x.id !== bForm.id) }, 'Removed')) setBForm(null); }} className="btn-secondary text-xs text-red-600" aria-label="Remove"><Trash2 size={13} /></button>}
              <button type="button" onClick={() => setBForm(null)} className="btn-secondary text-xs">Cancel</button>
            </div>
          </div>
        )}
      </div>

      {/* Goals */}
      <div className="card p-4">
        <div className="mb-2 flex items-center gap-2"><PiggyBank size={16} className="text-primary-700" /><b className="flex-1 text-primary-900">Savings goals <span className="text-xs font-normal text-gray-500">· ඉතිරිකිරීමේ ඉලක්ක</span></b>
          {!locked && <button type="button" onClick={() => setGForm({ name: '', emoji: '🏠', target: '', currency: 'LKR', account_ids: [], saved: '', by: '' })} className="btn-primary py-1 text-xs"><Plus size={13} /> Add</button>}</div>
        {goals.length ? <div className="space-y-3">{goals.map((g) => (
          <div key={g.id} className="flex items-center gap-3">
            <span className="text-2xl">{g.emoji || '🎯'}</span>
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex justify-between gap-2 text-xs"><b>{g.name}</b><span className="tabular-nums">{money(g.saved, g.cur, { dp: 0 })} / {money(g.target, g.cur, { dp: 0 })} · <b>{Math.round(g.pct * 100)}%</b></span></div>
              <Meter pct={g.pct} />
              <div className="mt-0.5 text-[11px] text-gray-500">{g.done ? '🎉 Reached!' : g.perMonth ? `${money(g.perMonth, g.cur, { dp: 0 })} a month to reach it by ${g.by}` : g.account_ids?.length ? `Counts: ${g.account_ids.map((id) => db.accounts.find((a) => a.id === id)?.name).filter(Boolean).join(', ')}` : ''}</div>
            </div>
            {!locked && <button type="button" onClick={() => setGForm({ ...g, target: String(g.target), saved: String(s.goals.find((x) => x.id === g.id)?.saved ?? '') })} className="text-xs text-primary-700 hover:underline">Edit</button>}
          </div>
        ))}</div> : <p className="text-sm text-gray-500">A house, a vehicle, a wedding, your children's education, an emergency fund. Link a savings account and the goal fills up by itself.</p>}
        {gForm && (
          <div className="mt-3 space-y-2 rounded-xl bg-gray-50 p-3">
            <div className="flex flex-wrap gap-1">{GOAL_EMOJI.map((e) => <button key={e} type="button" onClick={() => setGForm({ ...gForm, emoji: e })} className={`rounded-lg px-2 py-1 text-lg ${gForm.emoji === e ? 'bg-white ring-2 ring-primary-300' : ''}`}>{e}</button>)}</div>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_10rem]">
              <input className="input text-sm" maxLength={40} placeholder="Goal name — e.g. New house" value={gForm.name} onChange={(e) => setGForm({ ...gForm, name: e.target.value })} />
              <select className="input w-auto text-sm" value={gForm.currency} onChange={(e) => setGForm({ ...gForm, currency: e.target.value })}>{curs.map((k) => <option key={k} value={k}>{k}</option>)}</select>
              <MoneyBox cur={gForm.currency} value={gForm.target} onChange={(v) => setGForm({ ...gForm, target: v.replace(/,/g, '') })} />
            </div>
            <div className="text-xs font-semibold text-gray-600">Savings that count towards it</div>
            <div className="flex flex-wrap gap-1.5">{db.accounts.filter((a) => !a.archived).map((a) => { const on = gForm.account_ids?.includes(a.id); return <button key={a.id} type="button" onClick={() => setGForm({ ...gForm, account_ids: on ? gForm.account_ids.filter((x) => x !== a.id) : [...(gForm.account_ids || []), a.id] })} className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'border-primary-500 bg-primary-50 font-semibold text-primary-800' : 'border-gray-200 bg-white text-gray-600'}`}>{ACCOUNT_KINDS[a.kind]?.emoji} {a.name}{curOf(a) !== 'LKR' ? ` · ${curOf(a)}` : ''}</button>; })}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs font-semibold text-gray-600">Saved elsewhere <span className="font-normal text-gray-400">(optional, {gForm.currency})</span><div className="mt-1"><MoneyBox cur={gForm.currency} value={gForm.saved} onChange={(v) => setGForm({ ...gForm, saved: v })} /></div></label>
              <label className="text-xs font-semibold text-gray-600">Reach it by <span className="font-normal text-gray-400">(optional)</span><input type="date" className="input mt-1 text-sm" min={today} value={gForm.by || ''} onChange={(e) => setGForm({ ...gForm, by: e.target.value })} /></label>
            </div>
            <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" className="h-4 w-4" checked={!!gForm.family} onChange={(e) => setGForm({ ...gForm, family: e.target.checked })} /> 👪 Family goal — family members can see it and help reach it · පවුලේ අයටත් පේනවා</label>
            <div className="flex gap-1">
              <button type="button" disabled={busy} onClick={saveGoal} className="btn-primary text-xs">{busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save</button>
              {gForm.id && <button type="button" disabled={busy} onClick={async () => { if (!window.confirm('Remove this goal?')) return; if (await save({ goals: (s.goals || []).filter((x) => x.id !== gForm.id) }, 'Removed')) setGForm(null); }} className="btn-secondary text-xs text-red-600"><Trash2 size={13} /> Remove</button>}
              <button type="button" onClick={() => setGForm(null)} className="btn-secondary text-xs">Cancel</button>
            </div>
          </div>
        )}
      </div>

      {/* Repeating entries */}
      <div className="card p-4">
        <div className="mb-2 flex items-center gap-2"><Repeat size={16} className="text-primary-700" /><b className="flex-1 text-primary-900">Repeating entries <span className="text-xs font-normal text-gray-500">· පුනරාවර්තන</span></b></div>
        {rec.length ? <div className="divide-y divide-gray-50">{rec.map((r) => {
          const c = catOf(r.template?.category, custom), a = db.accounts.find((x) => x.id === r.template?.account_id);
          return (
            <div key={r.id} className={`flex flex-wrap items-center gap-2 py-2 text-sm ${r.active === false ? 'opacity-50' : ''}`}>
              <span className="text-lg">{c.emoji}</span>
              <span className="min-w-0 flex-1"><b>{c.en}</b>{r.template?.party ? ` · ${r.template.party}` : ''}<span className="block text-[11px] text-gray-500">{EVERY[r.every]} · next {r.next} · {a?.name || '—'}</span></span>
              <b className="tabular-nums">{money(r.template?.amount, curOf(a))}</b>
              {!locked && <>
                {r.active !== false && r.next <= today && <button type="button" onClick={() => onDue(r)} className="btn-primary py-1 text-xs">Add now</button>}
                <button type="button" disabled={busy} title={r.active === false ? 'Resume' : 'Pause'} onClick={() => save({ recurring: rec.map((x) => (x.id === r.id ? { ...x, active: x.active === false, next: x.active === false && x.next < today ? (() => { let n = x.next; while (n < today) n = nextDate(x, n); return n; })() : x.next } : x)) })} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100">{r.active === false ? <Play size={14} /> : <Pause size={14} />}</button>
                <button type="button" disabled={busy} title="Delete" onClick={() => { if (window.confirm('Stop repeating this entry? (entries already added stay)')) save({ recurring: rec.filter((x) => x.id !== r.id) }, 'Removed'); }} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600"><Trash2 size={14} /></button>
              </>}
            </div>
          );
        })}</div> : <p className="text-sm text-gray-500">When you add an entry, choose <b>Repeat → Monthly</b> (salary, rent, loan instalment, money sent home). It then waits on your Home page each month — one tap to add.</p>}
      </div>

      {/* Reminders + currency */}
      <div className="card p-4">
        <div className="mb-2 flex items-center gap-2"><BellRing size={16} className="text-primary-700" /><b className="flex-1 text-primary-900">Reminders & display <span className="text-xs font-normal text-gray-500">· මතක් කිරීම්</span></b></div>
        <div className="space-y-3 text-sm">
          <label className="flex flex-wrap items-center gap-2">
            <input type="checkbox" className="h-4 w-4" disabled={locked || busy || admin} checked={!!rem.daily} onChange={(e) => setReminder({ daily: e.target.checked })} />
            <span className="flex-1">Daily reminder — only on days I have not recorded anything</span>
            <select disabled={locked || busy || admin || !rem.daily} className="input w-auto py-1 text-sm" value={rem.hour ?? 20} onChange={(e) => setReminder({ hour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${((h + 11) % 12) + 1}:00 ${h < 12 ? 'am' : 'pm'}`}</option>)}</select>
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4" disabled={locked || busy || admin} checked={rem.monthly !== false} onChange={(e) => setReminder({ monthly: e.target.checked })} /><span>Monthly summary on the 1st (income, spending, saved)</span></label>
          <label className="flex flex-wrap items-center gap-2"><Globe2 size={15} className="text-gray-500" /><span className="flex-1">My time zone</span>
            <select disabled={locked || busy || admin} className="input w-auto py-1 text-sm" value={rem.tz || browserTz()} onChange={(e) => setReminder({ tz: e.target.value })}>{[...new Set([rem.tz || browserTz(), ...TZS])].map((z) => <option key={z} value={z}>{z.replace('_', ' ')}</option>)}</select></label>
          <label className="flex flex-wrap items-center gap-2"><Star size={15} className="text-amber-500" /><span className="flex-1">My home currency (default) <span className="block text-[11px] text-gray-500">Totals, charts and Home open in this currency · ප්‍රධාන මුදල් වර්ගය</span></span>
            <select disabled={locked || busy} className="input w-auto py-1 text-sm" value={s.display_currency || cur} onChange={(e) => save({ display_currency: e.target.value }, 'Saved')}>{[...new Set([...curs, ...CURRENCY_CODES])].map((k) => <option key={k} value={k}>{curInfo(k).flag} {k} — {curInfo(k).en}</option>)}</select></label>
          <p className="text-[11px] text-gray-500">Tax figures for TaxMate are always kept in rupees. {admin ? 'Reminders are set by the client.' : 'Notifications need this phone to allow TaxMate notifications.'}</p>
        </div>
      </div>
      <BooksBackupCard db={db} client={client} clientId={clientId} admin={admin} locked={locked} onReload={onReload} />
    </div>
  );
}
