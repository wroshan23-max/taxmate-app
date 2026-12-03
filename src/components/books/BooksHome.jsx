// V89 — TaxMate Books: Home — the page that makes daily use easy
// streak · today · repeating entries waiting · insights · budgets · goals · money sent home · last 6 months · reminders
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Flame, CheckCircle2, Repeat, Lightbulb, Target, PiggyBank, Send, BellRing, Loader2, ChevronRight, CalendarCheck } from 'lucide-react';
import { BarsChart, Legend, Meter, INCOME, SPEND } from './charts';
import { catOf, curOf, remitStats, ACCOUNT_KINDS } from '../../lib/books';
import { money, rateOf, rateText, curInfo } from '../../lib/booksFx';
import { streak, insights, budgetStatus, goalStatus, recurringDue, flows, sumV, monthStart, addMonths, monthEnd, monthLabel, browserTz, EVERY } from '../../lib/booksInsights';
import { enablePush, pushState } from '../../lib/push';

const tone = { good: 'border-emerald-200 bg-emerald-50 text-emerald-900', warn: 'border-amber-200 bg-amber-50 text-amber-900', info: 'border-sky-100 bg-sky-50 text-sky-900' };

export default function BooksHome({ db, fx, cur, today, locked, admin, onAdd, onDue, onSkipDue, onSettings, onTab }) {
  const s = useMemo(() => db.settings || {}, [db.settings]);
  const custom = useMemo(() => s.categories || [], [s]);
  const [busy, setBusy] = useState(false);
  const st = useMemo(() => streak(db.entries, s.checkins || [], today), [db.entries, s.checkins, today]);
  const ins = useMemo(() => insights({ entries: db.entries, accounts: db.accounts, settings: s, fx, cur, today, custom }), [db, s, fx, cur, today, custom]);
  const budgets = useMemo(() => budgetStatus(s.budgets, db.entries, today, fx, custom), [s.budgets, db.entries, today, fx, custom]);
  const goals = useMemo(() => goalStatus(s.goals, db.accounts, db.entries, today, fx), [s.goals, db, today, fx]);
  const due = recurringDue(s.recurring, today);
  const fmt = (v) => money(v, cur, { dp: 0 });
  const fmtS = (v) => money(v, cur, { short: true });

  const todayF = flows(db.entries, today, today, cur, fx);
  const tIn = sumV(todayF.filter((x) => x.kind === 'income')), tOut = sumV(todayF.filter((x) => x.kind === 'expense'));
  const m0 = monthStart(today);
  const monthF = flows(db.entries, m0, today, cur, fx);
  const mIn = sumV(monthF.filter((x) => x.kind === 'income')), mOut = sumV(monthF.filter((x) => x.kind === 'expense'));
  const six = Array.from({ length: 6 }, (_, i) => { const s0 = addMonths(m0, i - 5, 1), e0 = i === 5 ? today : monthEnd(s0); const fl = flows(db.entries, s0, e0, cur, fx); return { key: s0, label: monthLabel(s0), tip: monthLabel(s0, true), income: sumV(fl.filter((x) => x.kind === 'income')), expense: sumV(fl.filter((x) => x.kind === 'expense')) }; });
  const foreign = [...new Set(db.accounts.filter((a) => !a.archived && curOf(a) !== 'LKR').map(curOf))];
  const remitY = remitStats(db.entries, db.accounts, addMonths(m0, -11, 1), today);
  const remitM = remitStats(db.entries, db.accounts, m0, today);
  const rem = s.reminders || {};

  const checkIn = async () => {
    setBusy(true);
    try { await onSettings({ ...s, checkins: [...new Set([...(s.checkins || []), today])].sort().slice(-400) }); toast.success('Ticked — no spending today 👍'); } catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  const turnOnReminder = async () => {
    setBusy(true);
    try {
      const ps = await pushState().catch(() => ({}));
      if (ps.supported && !ps.subscribed) await enablePush();
      await onSettings({ ...s, reminders: { ...rem, daily: true, hour: rem.hour ?? 20, monthly: rem.monthly ?? true, tz: rem.tz || browserTz() } });
      toast.success('Daily reminder on — 8 pm your time. Change it under Plan.');
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      {/* Streak + today */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="card flex items-center gap-3 p-4">
          <div className={`flex h-14 w-14 flex-shrink-0 flex-col items-center justify-center rounded-2xl ${st.days ? 'bg-orange-100 text-orange-600' : 'bg-gray-100 text-gray-400'}`}><Flame size={22} /><span className="text-sm font-black leading-none">{st.days}</span></div>
          <div className="min-w-0 flex-1">
            <div className="font-bold text-gray-900">{st.days ? `${st.days}-day streak` : 'Start your streak today'}</div>
            <div className="text-xs text-gray-500">{st.today ? 'Today is done ✓ — see you tomorrow' : 'Record today\'s money to keep it going'} · දිනපතා සටහන් කරන්න</div>
            <div className="mt-1.5 flex gap-1">{st.last7.map((d) => <span key={d.day} title={d.day} className={`h-2 flex-1 rounded-full ${d.done ? 'bg-orange-400' : 'bg-gray-200'}`} />)}</div>
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center justify-between text-xs text-gray-500"><span>Today</span><span>This month</span></div>
          <div className="mt-1 grid grid-cols-2 gap-3">
            <div><div className="text-[11px] text-gray-500">In <b className="text-gray-900">{fmt(tIn)}</b></div><div className="text-[11px] text-gray-500">Out <b className="text-gray-900">{fmt(tOut)}</b></div></div>
            <div className="text-right"><div className="text-[11px] text-gray-500">In <b className="text-gray-900">{fmt(mIn)}</b></div><div className="text-[11px] text-gray-500">Out <b className="text-gray-900">{fmt(mOut)}</b></div></div>
          </div>
          {!locked && !st.today && (
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => onAdd({ kind: 'expense' })} className="btn-primary flex-1 justify-center py-1.5 text-xs">+ Add today's spending</button>
              {!admin && <button type="button" disabled={busy} onClick={checkIn} className="btn-secondary py-1.5 text-xs" title="Nothing to record today"><CalendarCheck size={13} /> No spending</button>}
            </div>
          )}
        </div>
      </div>

      {/* New to Books → the guide */}
      {db.entries.length < 10 && (
        <button type="button" onClick={() => onTab('help')} className="card flex w-full items-center gap-3 border-cyan-200 bg-cyan-50/60 p-4 text-left hover:bg-cyan-50">
          <span className="text-2xl">📘</span>
          <span className="min-w-0 flex-1 text-sm"><b className="block text-cyan-900">New to TaxMate Books? Read the guide — A to Z</b><span className="text-xs text-cyan-800">Books භාවිත කරන හැටි සිංහලෙන් සහ English වලින්, පියවරෙන් පියවර · get started step by step</span></span>
          <ChevronRight size={18} className="text-cyan-700" />
        </button>
      )}

      {/* Repeating entries waiting */}
      {!!due.length && !locked && (
        <div className="card border-violet-200 p-4">
          <div className="mb-2 flex items-center gap-2 font-bold text-violet-900"><Repeat size={16} /> Waiting for you to confirm <span className="text-xs font-normal text-violet-700">· පුනරාවර්තන ගනුදෙනු</span></div>
          <div className="space-y-2">
            {due.slice(0, 5).map((r) => {
              const c = catOf(r.template?.category, custom), a = db.accounts.find((x) => x.id === r.template?.account_id);
              return (
                <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-violet-50 px-3 py-2">
                  <span className="text-lg">{c.emoji}</span>
                  <span className="min-w-0 flex-1 text-sm"><b>{c.en}</b>{r.template?.party ? ` · ${r.template.party}` : ''}<span className="block text-[11px] text-violet-700">{EVERY[r.every] || 'Repeats'} · due {r.next} · {a?.name || '—'}</span></span>
                  <b className="tabular-nums">{money(r.template?.amount, curOf(a))}</b>
                  <button type="button" onClick={() => onDue(r)} className="btn-primary py-1 text-xs">Add</button>
                  <button type="button" onClick={() => onSkipDue(r)} className="btn-secondary py-1 text-xs">Skip</button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Insights */}
      {!!ins.length && (
        <div className="card p-4">
          <div className="mb-2 flex items-center gap-2 font-bold text-primary-900"><Lightbulb size={16} className="text-amber-500" /> For you <span className="text-xs font-normal text-gray-500">· ඔබට</span></div>
          <div className="space-y-2">
            {ins.map((x, i) => <div key={i} className={`flex gap-2.5 rounded-xl border px-3 py-2 text-sm ${tone[x.tone]}`}><span className="text-lg leading-5">{x.icon}</span><span>{x.en}<span className="mt-0.5 block text-[11px] opacity-75">{x.si}</span></span></div>)}
          </div>
        </div>
      )}

      {/* Last 6 months */}
      <div className="card p-4">
        <div className="mb-1 flex flex-wrap items-center gap-2"><b className="flex-1 text-primary-900">Last 6 months</b><Legend items={[{ label: 'Income', color: INCOME }, { label: 'Spending', color: SPEND }]} /></div>
        <BarsChart data={six} series={[{ key: 'income', label: 'Income', color: INCOME }, { key: 'expense', label: 'Spending', color: SPEND }]} fmt={fmt} fmtShort={fmtS} height={170} empty="Your chart appears after the first entries." />
        <button type="button" onClick={() => onTab('reports')} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:underline">Open reports <ChevronRight size={13} /></button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Budgets */}
        <div className="card p-4">
          <div className="mb-2 flex items-center gap-2 font-bold text-primary-900"><Target size={16} /> Budgets — {monthLabel(today, true)}</div>
          {budgets.length ? (
            <div className="space-y-3">{budgets.slice(0, 5).map((b) => (
              <div key={b.id}>
                <div className="mb-1 flex justify-between gap-2 text-xs"><span>{b.cat.emoji} {b.cat.en}</span><span className="tabular-nums"><b>{money(b.spent, b.cur, { dp: 0 })}</b> / {money(b.amount, b.cur, { dp: 0 })}</span></div>
                <Meter pct={b.pct} pace={b.pace} state={b.state} />
                <div className={`mt-0.5 text-[11px] ${b.state === 'over' ? 'text-red-600' : b.state === 'fast' ? 'text-amber-700' : 'text-gray-500'}`}>{b.state === 'over' ? `Over by ${money(-b.left, b.cur, { dp: 0 })}` : `${money(b.left, b.cur, { dp: 0 })} left`}{b.state === 'fast' ? ' · spending fast' : ''}</div>
              </div>
            ))}</div>
          ) : <p className="text-sm text-gray-500">Set a monthly limit for food, transport or any spending and see how you are doing. <button type="button" onClick={() => onTab('plan')} className="font-semibold text-primary-700 hover:underline">Set budgets →</button></p>}
        </div>
        {/* Goals */}
        <div className="card p-4">
          <div className="mb-2 flex items-center gap-2 font-bold text-primary-900"><PiggyBank size={16} /> Savings goals</div>
          {goals.length ? (
            <div className="space-y-3">{goals.slice(0, 4).map((g) => (
              <div key={g.id}>
                <div className="mb-1 flex justify-between gap-2 text-xs"><span>{g.emoji || '🎯'} {g.name}</span><span className="tabular-nums"><b>{Math.round(g.pct * 100)}%</b> · {money(g.saved, g.cur, { dp: 0 })} / {money(g.target, g.cur, { dp: 0 })}</span></div>
                <Meter pct={g.pct} />
                <div className="mt-0.5 text-[11px] text-gray-500">{g.done ? '🎉 Reached!' : g.perMonth ? `Save ${money(g.perMonth, g.cur, { dp: 0 })} a month to reach it by ${g.by}` : `${money(g.target - g.saved, g.cur, { dp: 0 })} to go`}</div>
              </div>
            ))}</div>
          ) : <p className="text-sm text-gray-500">A house, a vehicle, your children's education — set a goal and watch it fill up. <button type="button" onClick={() => onTab('plan')} className="font-semibold text-primary-700 hover:underline">Add a goal →</button></p>}
        </div>
      </div>

      {/* Money sent home */}
      {(foreign.length > 0 || remitY.count > 0) && (
        <div className="card p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2"><Send size={16} className="text-primary-700" /><b className="flex-1 text-primary-900">Money sent home 🇱🇰 <span className="text-xs font-normal text-gray-500">· ලංකාවට යැවූ මුදල</span></b>
            {!locked && <button type="button" onClick={() => onAdd({ kind: 'transfer', category: 'remittance', remit: true })} className="btn-primary py-1 text-xs">Send money home</button>}</div>
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl bg-gray-50 p-3"><div className="text-[11px] text-gray-500">This month</div><div className="font-black tabular-nums">{money(remitM.lkr, 'LKR', { dp: 0 })}</div><div className="text-[11px] text-gray-500">{Object.entries(remitM.sent).map(([c, v]) => money(v, c)).join(' + ') || '—'}</div></div>
            <div className="rounded-xl bg-gray-50 p-3"><div className="text-[11px] text-gray-500">Last 12 months</div><div className="font-black tabular-nums">{money(remitY.lkr, 'LKR', { dp: 0 })}</div><div className="text-[11px] text-gray-500">{remitY.count} transfer{remitY.count === 1 ? '' : 's'}{remitY.fees ? ` · fees ${money(remitY.fees, 'LKR', { dp: 0 })}` : ''}</div></div>
            <div className="rounded-xl bg-sky-50 p-3"><div className="text-[11px] text-sky-700">Today's rate</div>
              {foreign.map((c) => <div key={c} className="text-sm font-bold tabular-nums text-sky-900">{rateText(c, rateOf(fx, c)) || `${c}: no rate yet`}</div>)}
              {Object.entries(remitY.avg).filter(([, v]) => v).map(([c, v]) => <div key={c} className="text-[11px] text-sky-700">Your average: {rateText(c, v)}</div>)}
            </div>
          </div>
          {fx?.latest_day && <p className="mt-1.5 text-[10px] text-gray-400">Rates of {fx.latest_day} · Rates by Exchange Rate API — your bank's rate may differ; you can change it on each entry.</p>}
        </div>
      )}

      {/* Accounts at a glance (own currency) */}
      {db.accounts.some((a) => !a.archived && curOf(a) !== 'LKR') && (
        <div className="card p-4 text-sm">
          <div className="mb-1 font-bold text-primary-900">Accounts by currency</div>
          {Object.entries(db.accounts.filter((a) => !a.archived).reduce((m, a) => ({ ...m, [curOf(a)]: [...(m[curOf(a)] || []), a] }), {})).map(([c, as]) => (
            <div key={c} className="flex justify-between border-b border-gray-50 py-1"><span>{curInfo(c).flag} {c} <span className="text-[11px] text-gray-500">{as.map((a) => `${ACCOUNT_KINDS[a.kind]?.emoji} ${a.name}`).join(', ')}</span></span></div>
          ))}
        </div>
      )}

      {/* Reminder prompt */}
      {!admin && !locked && !rem.daily && (
        <div className="card flex flex-wrap items-center gap-3 border-primary-100 bg-primary-50/40 p-4">
          <BellRing size={22} className="text-primary-700" />
          <div className="min-w-0 flex-1 text-sm"><b className="block text-primary-900">Get a reminder every evening</b><span className="text-xs text-gray-600">A phone notification at 8 pm (your time) on days you have not recorded anything, and a summary on the 1st of each month. · සෑම සවසකම මතක් කිරීමක්</span></div>
          <button type="button" disabled={busy} onClick={turnOnReminder} className="btn-primary text-xs">{busy ? <Loader2 size={13} className="animate-spin" /> : <BellRing size={13} />} Turn on</button>
        </div>
      )}
      {st.today && !due.length && !!db.entries.length && <p className="flex items-center justify-center gap-1.5 text-xs text-emerald-700"><CheckCircle2 size={14} /> All done for today.</p>}
    </div>
  );
}
