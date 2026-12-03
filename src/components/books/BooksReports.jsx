// V89 — TaxMate Books: reports the client builds and saves
// period · business/personal · accounts · currency · which sections and in what order · saved reports · print
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { SlidersHorizontal, Save, Printer, ArrowUp, ArrowDown, Trash2, Lightbulb, X, Check, Info } from 'lucide-react';
import { BarsChart, Donut, LineChart, Legend, Meter, INCOME, SPEND, SERIES } from './charts';
import { buildReport, SECTIONS, TEMPLATES, defaultReport } from '../../lib/booksReport';
import { insights, budgetStatus, PERIODS, newId, monthLabel } from '../../lib/booksInsights';
import { money, curInfo, CURRENCY_CODES } from '../../lib/booksFx';
import { curOf, SCOPES, catOf } from '../../lib/books';

const tone = { good: 'border-emerald-200 bg-emerald-50 text-emerald-900', warn: 'border-amber-200 bg-amber-50 text-amber-900', info: 'border-sky-100 bg-sky-50 text-sky-900' };

/** taxView: the existing Y/A tax preview + A&L (rendered for the 'tax' section) */
export default function BooksReports({ db, fx, cur, today, locked, onSettings, taxView, clientName }) {
  const s = useMemo(() => db.settings || {}, [db.settings]);
  const saved = s.reports || [];
  const [cfg, setCfg] = useState(() => ({ ...defaultReport(cur), ...(saved[0] || {}), cur: saved[0]?.cur || cur }));
  const [edit, setEdit] = useState(false);
  const set = (p) => setCfg((c) => ({ ...c, ...p }));
  const R = useMemo(() => buildReport(cfg, db, fx, today), [cfg, db, fx, today]);
  const custom = useMemo(() => s.categories || [], [s]);
  const c = R.cur;
  const fmt = (v) => money(v, c, { dp: 0 });
  const fmtS = (v) => money(v, c, { short: true });
  const curs = [...new Set(['LKR', ...db.accounts.map(curOf), cur])];
  const ins = useMemo(() => (cfg.sections.includes('insights') ? insights({ entries: db.entries, accounts: db.accounts, settings: s, fx, cur: c, today, custom, max: 6 }) : []), [cfg.sections, db, s, fx, c, today, custom]);

  const saveAs = async () => {
    const name = window.prompt('Name this report', cfg.name || 'My report');
    if (!name || !name.trim()) return;
    const row = { ...cfg, id: cfg.id || newId(), name: name.trim().slice(0, 40) };
    const list = [row, ...saved.filter((x) => x.id !== row.id)].slice(0, 12);
    try { await onSettings({ ...s, reports: list }); setCfg(row); toast.success('Report saved'); } catch (e) { toast.error(e.message); }
  };
  const remove = async (id) => {
    if (!window.confirm('Delete this saved report?')) return;
    try { await onSettings({ ...s, reports: saved.filter((x) => x.id !== id) }); toast.success('Deleted'); } catch (e) { toast.error(e.message); }
  };
  const move = (k, d) => { const a = [...cfg.sections]; const i = a.indexOf(k), j = i + d; if (i < 0 || j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; set({ sections: a }); };
  const toggle = (k) => set({ sections: cfg.sections.includes(k) ? cfg.sections.filter((x) => x !== k) : [...cfg.sections, k] });
  const periodTxt = `${R.from} → ${R.to}`;

  const section = (k) => {
    switch (k) {
      case 'cards': return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[['Income', R.cards.income, 'text-gray-900'], ['Spending', R.cards.expense, 'text-gray-900'], [R.cards.net >= 0 ? 'Saved' : 'Overspent', Math.abs(R.cards.net), R.cards.net >= 0 ? 'text-emerald-700' : 'text-red-600'],
            ['Spending per day', R.cards.perDay, 'text-gray-900']].map(([l, v, cls]) => (
            <div key={l} className="card p-3"><div className="text-[11px] text-gray-500">{l}</div><div className={`text-lg font-black tabular-nums ${cls}`}>{fmt(v)}</div>
              {l.startsWith('Saved') && R.cards.rate != null && <div className="text-[11px] text-gray-500">{Math.round(R.cards.rate * 100)}% of income</div>}</div>
          ))}
          {R.cards.remit > 0 && <div className="card col-span-2 p-3 sm:col-span-4"><div className="text-[11px] text-gray-500">Sent home in this period</div><div className="text-lg font-black tabular-nums">{money(R.cards.remit, 'LKR', { dp: 0 })}</div></div>}
        </div>
      );
      case 'insights': return ins.length ? <Card title="💡 Insights" sub="ඔබට"><div className="space-y-2">{ins.map((x, i) => <div key={i} className={`flex gap-2.5 rounded-xl border px-3 py-2 text-sm ${tone[x.tone]}`}><span className="text-lg leading-5">{x.icon}</span><span>{x.en}<span className="block text-[11px] opacity-75">{x.si}</span></span></div>)}</div></Card> : null;
      case 'trend': return (
        <Card title="📊 Income vs spending" sub={periodTxt} right={<Legend items={[{ label: 'Income', color: INCOME }, { label: 'Spending', color: SPEND }]} />}>
          <BarsChart data={R.trend.map((t) => ({ ...t, tip: t.from === t.to ? t.from : `${t.from} → ${t.to}` }))} series={[{ key: 'income', label: 'Income', color: INCOME }, { key: 'expense', label: 'Spending', color: SPEND }]} fmt={fmt} fmtShort={fmtS} />
        </Card>
      );
      case 'categories': return <Card title="🥧 Where the money went" sub="වියදම් බෙදීම"><Donut items={R.categories} fmt={fmt} center="Spending" /></Card>;
      case 'income_mix': return <Card title="🍩 Where the money came from" sub="ආදායම් මූලාශ්‍ර"><Donut items={R.incomeMix} fmt={fmt} center="Income" /></Card>;
      case 'balance': return (
        <Card title="📈 Total money in your accounts" sub={R.accounts.some((a) => curOf(a) !== c) ? 'other currencies at today\'s rate' : ''}>
          <LineChart data={R.balance.map((b) => ({ ...b, tip: b.label }))} fmt={fmt} fmtShort={fmtS} color={SERIES[6]} />
        </Card>
      );
      case 'remit': return (
        <Card title="🇱🇰 Money sent home" sub="ලංකාවට යැවූ මුදල">
          {R.remitTot.count ? <>
            <div className="mb-2 grid gap-2 sm:grid-cols-3">
              <div className="rounded-xl bg-gray-50 p-3"><div className="text-[11px] text-gray-500">Rupees received</div><div className="font-black tabular-nums">{money(R.remitTot.lkr, 'LKR', { dp: 0 })}</div><div className="text-[11px] text-gray-500">{R.remitTot.count} transfers{R.remitTot.fees ? ` · fees ${money(R.remitTot.fees, 'LKR', { dp: 0 })}` : ''}</div></div>
              {Object.entries(R.remitTot.by).map(([k, o]) => <div key={k} className="rounded-xl bg-sky-50 p-3"><div className="text-[11px] text-sky-700">{curInfo(k).flag} Sent in {k}</div><div className="font-black tabular-nums text-sky-900">{money(o.sent, k)}</div>{o.avg && k !== 'LKR' && <div className="text-[11px] text-sky-700">Average 1 {k} = Rs. {o.avg < 1 ? o.avg.toFixed(4) : o.avg.toFixed(2)}</div>}</div>)}
            </div>
            <BarsChart data={R.remit.map((r) => ({ ...r, v: r.lkr }))} series={[{ key: 'lkr', label: 'Rupees received', color: SERIES[2] }]} fmt={(v) => money(v, 'LKR', { dp: 0 })} fmtShort={(v) => money(v, 'LKR', { short: true })} height={160} />
          </> : <p className="text-sm text-gray-500">No money sent home in these dates. Use <b>Transfer → Send money home</b> from your won / dollar account to your Sri Lankan account.</p>}
        </Card>
      );
      case 'budgets': {
        const bs = budgetStatus(s.budgets, db.entries, today, fx, custom);
        return <Card title={`🎯 Budgets — ${monthLabel(today, true)}`}>{bs.length ? <div className="space-y-3">{bs.map((b) => <div key={b.id}><div className="mb-1 flex justify-between text-xs"><span>{b.cat.emoji} {b.cat.en}</span><span className="tabular-nums"><b>{money(b.spent, b.cur, { dp: 0 })}</b> / {money(b.amount, b.cur, { dp: 0 })}</span></div><Meter pct={b.pct} pace={b.pace} state={b.state} /></div>)}</div> : <p className="text-sm text-gray-500">No budgets yet — add them under Plan.</p>}</Card>;
      }
      case 'top': return (
        <Card title="🧾 Biggest expenses" sub={periodTxt}>
          {R.top.length ? <div className="divide-y divide-gray-50">{R.top.map((x, i) => { const cc = catOf(x.category, custom); return (
            <div key={i} className="flex items-center gap-2 py-1.5 text-sm"><span className="w-5 text-[11px] text-gray-400">{i + 1}</span><span>{cc.emoji}</span><span className="min-w-0 flex-1 truncate">{cc.en}{x.e.party ? <span className="text-gray-500"> · {x.e.party}</span> : ''}<span className="block text-[11px] text-gray-400">{x.date}{x.e.description ? ` · ${x.e.description}` : ''}</span></span><b className="tabular-nums">{fmt(x.v)}</b></div>
          ); })}</div> : <p className="text-sm text-gray-500">No spending in these dates.</p>}
        </Card>
      );
      case 'table': return (
        <Card title="📋 By category" sub={periodTxt}>
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead><tr className="bg-gray-50 text-gray-500"><th className="sticky left-0 bg-gray-50 px-3 py-2 text-left">Category</th>{R.table.cols.map((l, i) => <th key={i} className="px-2 py-2 text-right">{l}</th>)}<th className="bg-primary-50 px-3 py-2 text-right text-primary-800">Total</th></tr></thead>
              <tbody>
                {[['Income', R.table.income], ['Spending', R.table.expense]].map(([l, rows]) => rows.length ? [
                  <tr key={l} className="bg-gray-50/60"><td colSpan={R.table.cols.length + 2} className="px-3 pb-1 pt-2 font-bold text-gray-700">{l}</td></tr>,
                  ...rows.map((r) => <tr key={l + r.key} className="border-t border-gray-50"><td className="sticky left-0 bg-white px-3 py-1">{r.emoji} {r.label}</td>{r.vals.map((v, i) => <td key={i} className="px-2 py-1 text-right tabular-nums text-gray-600">{v ? fmt(v) : ''}</td>)}<td className="bg-primary-50/50 px-3 py-1 text-right font-semibold tabular-nums">{fmt(r.total)}</td></tr>),
                  <tr key={`${l}t`} className="border-t border-gray-200 font-bold"><td className="sticky left-0 bg-white px-3 py-1">Total</td>{R.table.cols.map((_, i) => <td key={i} className="px-2 py-1 text-right tabular-nums">{fmt(rows.reduce((a, r) => a + r.vals[i], 0))}</td>)}<td className="bg-primary-50 px-3 py-1 text-right tabular-nums">{fmt(rows.reduce((a, r) => a + r.total, 0))}</td></tr>,
                ] : null)}
              </tbody>
            </table>
            {!R.table.income.length && !R.table.expense.length && <p className="p-4 text-center text-sm text-gray-500">Nothing in these dates.</p>}
          </div>
        </Card>
      );
      case 'tax': return taxView;
      default: return null;
    }
  };

  return (
    <div className="books-report space-y-4">
      {/* Saved reports + templates */}
      <div className="flex flex-wrap items-center gap-1.5 print:hidden">
        {saved.map((r) => <button key={r.id} type="button" onClick={() => setCfg({ ...defaultReport(cur), ...r })} className={`rounded-full border px-3 py-1 text-xs font-semibold ${cfg.id === r.id ? 'border-primary-500 bg-primary-600 text-white' : 'border-gray-200 bg-white text-gray-700'}`}>⭐ {r.name}</button>)}
        {TEMPLATES.map((t) => <button key={t.name} type="button" onClick={() => setCfg({ ...defaultReport(cur), ...t, id: undefined, cur: cfg.cur })} className={`rounded-full border px-3 py-1 text-xs ${!cfg.id && cfg.name === t.name ? 'border-primary-400 bg-primary-50 text-primary-800' : 'border-dashed border-gray-300 text-gray-600'}`}>{t.name}</button>)}
      </div>

      {/* Controls */}
      <div className="card space-y-2 p-3 print:hidden">
        <div className="flex flex-wrap gap-2">
          <select value={cfg.period} onChange={(e) => set({ period: e.target.value })} className="input w-auto py-1.5 text-sm">{PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {cfg.period === 'custom' && <><input type="date" value={cfg.from || R.from} onChange={(e) => set({ from: e.target.value })} className="input w-auto py-1.5 text-sm" /><input type="date" value={cfg.to || R.to} onChange={(e) => set({ to: e.target.value })} className="input w-auto py-1.5 text-sm" /></>}
          <select value={cfg.scope || 'all'} onChange={(e) => set({ scope: e.target.value })} className="input w-auto py-1.5 text-sm"><option value="all">Business + personal</option>{Object.entries(SCOPES).map(([k, v]) => <option key={k} value={k}>{v.emoji} {v.en} only</option>)}</select>
          <select value={cfg.cur} onChange={(e) => set({ cur: e.target.value })} className="input w-auto py-1.5 text-sm" aria-label="Show in currency">{[...new Set([...curs, ...CURRENCY_CODES])].map((k) => <option key={k} value={k}>{curInfo(k).flag} {k}</option>)}</select>
          <span className="flex-1" />
          <button type="button" onClick={() => setEdit((x) => !x)} className={`btn-secondary py-1.5 text-xs ${edit ? 'ring-2 ring-primary-200' : ''}`}><SlidersHorizontal size={13} /> Customise</button>
          {!locked && <button type="button" onClick={saveAs} className="btn-secondary py-1.5 text-xs"><Save size={13} /> Save</button>}
          <button type="button" onClick={() => window.print()} className="btn-secondary py-1.5 text-xs"><Printer size={13} /> Print / PDF</button>
        </div>
        {db.accounts.length > 1 && (
          <div className="flex flex-wrap gap-1.5 text-xs">
            <span className="py-1 text-gray-500">Accounts:</span>
            <button type="button" onClick={() => set({ accounts: [] })} className={`rounded-full border px-2.5 py-1 ${!cfg.accounts?.length ? 'border-primary-500 bg-primary-50 font-semibold text-primary-800' : 'border-gray-200 text-gray-600'}`}>All</button>
            {db.accounts.filter((a) => !a.archived).map((a) => { const on = cfg.accounts?.includes(a.id); return <button key={a.id} type="button" onClick={() => set({ accounts: on ? cfg.accounts.filter((x) => x !== a.id) : [...(cfg.accounts || []), a.id] })} className={`rounded-full border px-2.5 py-1 ${on ? 'border-primary-500 bg-primary-50 font-semibold text-primary-800' : 'border-gray-200 text-gray-600'}`}>{on && <Check size={11} className="mr-0.5 inline" />}{a.name}{curOf(a) !== 'LKR' ? ` · ${curOf(a)}` : ''}</button>; })}
          </div>
        )}
        {edit && (
          <div className="rounded-xl bg-gray-50 p-3">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-gray-700"><SlidersHorizontal size={13} /> Choose what the report shows, and the order <span className="font-normal text-gray-500">· ඔබට අවශ්‍ය කොටස් තෝරන්න</span><button type="button" onClick={() => setEdit(false)} className="ml-auto text-gray-400"><X size={14} /></button></div>
            <div className="grid gap-1 sm:grid-cols-2">
              {[...cfg.sections.map((k) => SECTIONS.find((x) => x.key === k)).filter(Boolean), ...SECTIONS.filter((x) => !cfg.sections.includes(x.key))].map((x) => {
                const on = cfg.sections.includes(x.key);
                return (
                  <div key={x.key} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-sm ${on ? 'border-primary-200 bg-white' : 'border-transparent text-gray-500'}`}>
                    <input type="checkbox" checked={on} onChange={() => toggle(x.key)} className="h-4 w-4" aria-label={x.en} />
                    <span className="min-w-0 flex-1 truncate">{x.icon} {x.en} <span className="text-[10px] text-gray-400">{x.si}</span></span>
                    {on && <><button type="button" onClick={() => move(x.key, -1)} className="p-0.5 text-gray-400 hover:text-primary-700" aria-label="Up"><ArrowUp size={13} /></button><button type="button" onClick={() => move(x.key, 1)} className="p-0.5 text-gray-400 hover:text-primary-700" aria-label="Down"><ArrowDown size={13} /></button></>}
                  </div>
                );
              })}
            </div>
            {cfg.id && !locked && <button type="button" onClick={() => remove(cfg.id)} className="mt-2 inline-flex items-center gap-1 text-xs text-red-600 hover:underline"><Trash2 size={12} /> Delete “{cfg.name}”</button>}
          </div>
        )}
      </div>

      {/* Print header */}
      <div className="hidden print:block"><h1 className="text-xl font-bold">TaxMate Books — {cfg.name || 'Report'}</h1><p className="text-sm">{clientName ? `${clientName} · ` : ''}{periodTxt} · {c}</p></div>
      {R.mixed && <p className="flex items-center gap-1.5 text-[11px] text-gray-500"><Info size={12} /> Amounts in other currencies are shown in {c} at today's rate{fx?.latest_day ? ` (${fx.latest_day})` : ''}.</p>}

      {cfg.sections.map((k) => { const el = section(k); return el ? <div key={k} className="break-inside-avoid">{el}</div> : null; })}
      {!cfg.sections.length && <div className="card p-8 text-center text-sm text-gray-500"><Lightbulb className="mx-auto mb-2 text-amber-500" />Tap <b>Customise</b> and choose what to show.</div>}
    </div>
  );
}

function Card({ title, sub, right, children }) {
  return (
    <div className="card p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2"><b className="text-primary-900">{title}</b>{sub && <span className="text-[11px] text-gray-500">{sub}</span>}<span className="flex-1" />{right}</div>
      {children}
    </div>
  );
}
