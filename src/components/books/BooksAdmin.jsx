// V103 — TaxMate staff and a client's Books. Books is private: staff see only the years the client sends
// (totals, monthly figures, year-end balances, tax items with their bill photos). The whole Books opens
// only while the client has switched on "Let TaxMate see my Books".
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Lock, Unlock, Loader2, Download, CheckCircle2, FileText, Paperclip, AlertTriangle, ShieldCheck, Clock } from 'lucide-react';
import BooksApp from './BooksApp';
import { adminBooksView, adminYear, markImported, mergeAssetStatement, YEAR_STATUS, fm, MONTHS } from '../../lib/books';
import { supabase } from '../../lib/supabase';
import { emptySheet } from '../../lib/incomeSheet';
import { createStatement } from '../../lib/assets';
import { signedUrl } from '../../lib/documents';

const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function BooksAdmin({ client, userId }) {
  const [view, setView] = useState(undefined);
  const load = () => adminBooksView(client.id).then(setView).catch((e) => { toast.error(e.message); setView(null); });
  useEffect(() => { load(); }, [client.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (view === undefined) return <div className="card p-10 text-center text-gray-400"><Loader2 className="mx-auto animate-spin" /></div>;
  if (view === null) return <BooksApp clientId={client.id} client={client} role="admin" on userId={userId} />;   // before V103
  if (view.help_until) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <Unlock size={17} /> <span className="min-w-0 flex-1"><b>{client.full_name}</b> let TaxMate see their Books until <b>{when(view.help_until)}</b>. Please change only what they asked for.</span>
        </div>
        <BooksApp clientId={client.id} client={client} role="admin" on userId={userId} />
      </div>
    );
  }
  return <SharedYears client={client} userId={userId} view={view} reload={load} />;
}

function SharedYears({ client, userId, view, reload }) {
  const shared = useMemo(() => (view.years || []).filter((y) => y.status !== 'open' && y.summary), [view]);
  const [ya, setYa] = useState(shared[0]?.ya || null);
  const y = shared.find((x) => x.ya === ya) || shared[0];
  const first = (client.full_name || '').split(' ')[0] || 'the client';
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-gradient-to-br from-slate-700 to-primary-900 p-5 text-white shadow">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15"><Lock size={24} /></span>
          <div className="min-w-0 flex-1">
            <div className="text-lg font-black">{client.full_name}’s Books are private</div>
            <div className="text-sm text-slate-200">You see only the years {first} sends for the tax return.{view.uses_books ? '' : ' (No Books records yet.)'}</div>
          </div>
        </div>
        <p className="mt-3 rounded-xl bg-white/10 p-3 text-xs text-slate-100">
          <ShieldCheck size={13} className="mr-1 inline" /> Need to look inside (to help or fix something)? Ask {first} to open <b>Books → Year end → Let TaxMate see my Books</b> (1–7 days). It switches off by itself.
        </p>
      </div>
      {!shared.length ? (
        <div className="card p-8 text-center text-sm text-gray-500">Nothing shared yet. When {first} taps <b>Year end → Send to TaxMate</b>, the year appears here with everything you need for the return.</div>
      ) : (
        <>
          {shared.length > 1 && (
            <div className="flex flex-wrap gap-1.5">{shared.map((x) => <button key={x.ya} type="button" onClick={() => setYa(x.ya)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${x.ya === y.ya ? 'bg-primary-800 text-white' : 'bg-gray-100 text-gray-700'}`}>Y/A {x.ya}</button>)}</div>
          )}
          <YearCard key={y.ya} y={y} client={client} userId={userId} reload={reload} />
        </>
      )}
    </div>
  );
}

function YearCard({ y, client, userId, reload }) {
  const s = y.summary || {};
  const t = s.t || {};
  const [busy, setBusy] = useState(false);
  const v3 = Number(s.v) >= 3;
  const run = async (fn, ok) => { setBusy(true); try { const r = await fn(); if (r !== false && ok) toast.success(ok); await reload(); } catch (e) { toast.error(e.message); } setBusy(false); };

  const importIncome = () => run(async () => {
    let { data: sheet } = await supabase.from('income_sheets').select('*').eq('client_id', client.id).eq('year', y.ya).maybeSingle();
    const rows = (sheet?.biz_mode ? s.sheet?.detail : s.sheet?.simple) || {};
    const keys = Object.keys(rows);
    if (!keys.length) throw new Error('No income or business expenses in what was shared for this year');
    if (!window.confirm(`Fill the Y/A ${y.ya} Monthly Income & Business sheet from the shared Books?\n\n${keys.length} line(s) will be replaced; other lines stay.`)) return false;
    if (!sheet) {
      const ins = await supabase.from('income_sheets').insert({ client_id: client.id, year: y.ya, data: emptySheet(), enabled: false, created_by: userId }).select().single();
      if (ins.error) throw ins.error; sheet = ins.data;
    }
    const data = { ...(sheet.data || emptySheet()), rows: { ...(sheet.data?.rows || {}), ...rows }, note: [sheet.data?.note, `Filled from TaxMate Books (shared ${String(y.shared_at || '').slice(0, 10)}).`].filter(Boolean).join('\n').slice(0, 2000) };
    const { error } = await supabase.from('income_sheets').update({ data, updated_at: new Date().toISOString() }).eq('id', sheet.id);
    if (error) throw error;
    await markImported(client.id, y.ya, 'income', y.imported || {});
    if (s.sheet?.notes?.length) toast(s.sheet.notes[0], { icon: 'ℹ️', duration: 8000 });
    return true;
  }, 'Monthly Income & Business sheet filled');
  const importAL = () => run(async () => {
    const add = s.al || {};
    const n = Object.values(add).reduce((a, r) => a + (Array.isArray(r) ? r.length : 0), 0);
    if (!n) throw new Error('Nothing for the A&L in what was shared');
    const warn = s.no_rate?.length ? `\n\nNo exchange rate was available for ${s.no_rate.join(', ')} — check those lines.` : '';
    if (!window.confirm(`Add ${n} line(s) to the Y/A ${y.ya} Statement of Assets & Liabilities?\n\nLines added from Books before are replaced; the client's own lines stay.${warn}`)) return false;
    let { data: st } = await supabase.from('asset_statements').select('*').eq('client_id', client.id).eq('year', y.ya).maybeSingle();
    if (!st) st = await createStatement(supabase, { clientId: client.id, year: y.ya, userId });
    const { error } = await supabase.from('asset_statements').update({ data: mergeAssetStatement(st.data || {}, add), updated_at: new Date().toISOString() }).eq('id', st.id);
    if (error) throw error;
    await markImported(client.id, y.ya, 'al', y.imported || {});
    return true;
  }, 'A&L statement updated — check it on the Assets & Liabilities tab');
  const openBill = async (docId) => {
    try {
      const { data: row, error } = await supabase.from('client_documents').select('*').eq('id', docId).maybeSingle();
      if (error || !row) throw new Error('This bill is not available (the client may have deleted it).');
      window.open(await signedUrl(row), '_blank', 'noopener');
    } catch (e) { toast.error(e.message); }
  };

  const groups = [['income', 'business', 'Business income'], ['expense', 'business', 'Business expenses'], ['income', 'personal', 'Personal income'], ['expense', 'personal', 'Personal expenses'], ['asset', null, 'Assets'], ['investment', null, 'Investments'], ['loan', null, 'Loans']];
  const rows = s.rows || [];
  const items = s.tax_items || [];
  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex flex-wrap items-center gap-2">
          <FileText size={18} className="text-primary-700" /><h3 className="flex-1 font-bold text-primary-900">Y/A {y.ya} — shared Books</h3>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${YEAR_STATUS[y.status]?.cls || ''}`}>{YEAR_STATUS[y.status]?.en || y.status}</span>
        </div>
        <p className="mt-1 text-xs text-gray-500"><Clock size={12} className="mr-1 inline" />Sent {y.shared_at ? when(y.shared_at) : '—'} · {s.count ?? '—'} entries summarised{y.client_note ? <> · Client note: <i>“{y.client_note}”</i></> : ''}</p>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-4">
          {[['Business income', t.bizIncome], ['Business expenses', t.bizExpense], ['Business profit', t.bizProfit], ['Personal income', t.personalIncome], ['Personal spending', t.personalExpense], ['Tax deducted', t.taxDeducted], ['Sent home', t.remitSent], ['Foreign income', t.foreignIncome]]
            .filter(([, v]) => Number(v)).map(([l, v]) => <div key={l} className="rounded-xl bg-gray-50 p-3"><div className="text-[11px] text-gray-500">{l}</div><div className="text-base font-black tabular-nums text-primary-900">{fm(v)}</div></div>)}
        </div>
        {!v3 && <p className="mt-3 flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900"><AlertTriangle size={15} className="flex-shrink-0" /> Sent before the privacy update — it has the totals only. To fill the income sheet and the A&amp;L automatically, <b>Re-open</b> the year and ask the client to send it again.</p>}
      </div>

      <div className="card p-5">
        <div className="flex items-center gap-2"><Download size={17} className="text-primary-700" /><h3 className="flex-1 font-bold text-primary-900">Use for the return</h3></div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <button type="button" disabled={busy || !v3} onClick={importIncome} className="rounded-xl border-2 border-primary-100 p-3 text-left hover:border-primary-300 disabled:opacity-50">
            <b className="block text-sm text-primary-900">Fill the Monthly Income &amp; Business sheet</b>
            <span className="text-xs text-gray-500">Income by month, business expenses, APIT / AIT / WHT deducted.{y.imported?.income ? ` Last done ${new Date(y.imported.income).toLocaleDateString('en-GB')}.` : ''}</span></button>
          <button type="button" disabled={busy || !v3} onClick={importAL} className="rounded-xl border-2 border-primary-100 p-3 text-left hover:border-primary-300 disabled:opacity-50">
            <b className="block text-sm text-primary-900">Update the Statement of Assets &amp; Liabilities</b>
            <span className="text-xs text-gray-500">Balances on 31 March, investments, loans, assets bought and sold.{y.imported?.al ? ` Last done ${new Date(y.imported.al).toLocaleDateString('en-GB')}.` : ''}</span></button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {y.status !== 'reviewed' && <button type="button" disabled={busy} onClick={() => run(() => adminYear(client.id, y.ya, 'reviewed'), 'Marked as checked — the client was told')} className="btn-primary text-xs"><CheckCircle2 size={13} /> Mark checked</button>}
          <button type="button" disabled={busy} onClick={() => { const n = window.prompt('Re-open for the client — message to them (optional):', ''); if (n === null) return; run(() => adminYear(client.id, y.ya, 'open', n), 'Re-opened — the client can change it and send it again'); }} className="btn-secondary text-xs"><Unlock size={13} /> Re-open for the client</button>
        </div>
      </div>

      {items.length > 0 && (
        <div className="card overflow-hidden">
          <div className="card-header"><Paperclip size={15} /> Tax items ({items.length}) <span className="text-[11px] font-normal text-gray-500">· donations, solar, tax paid, tax deducted — enter in the IIT Return</span></div>
          <div className="divide-y divide-gray-50 text-sm">
            {items.map((x) => (
              <div key={x.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <span className="w-24 text-xs text-gray-500">{x.date}</span>
                <span className="min-w-0 flex-1"><b className="text-gray-800">{x.label}</b>{x.party ? ` · ${x.party}` : ''}{x.note ? <span className="text-gray-500"> · {x.note}</span> : ''}<span className="block text-[11px] text-gray-400">{x.tax || (x.tax_deducted ? `Tax deducted ${fm(x.tax_deducted)}` : '')}{x.ref_no ? ` · Ref ${x.ref_no}` : ''}</span></span>
                <span className="text-right font-bold tabular-nums">{fm(x.lkr)}{x.currency !== 'LKR' && <span className="block text-[10px] font-normal text-gray-400">{x.currency} {x.amount}</span>}</span>
                {x.doc_id ? <button type="button" onClick={() => openBill(x.doc_id)} className="rounded-lg border border-gray-200 px-2 py-1 text-xs font-semibold text-primary-700 hover:bg-gray-50"><Paperclip size={12} className="mr-0.5 inline" />Bill</button> : <span className="w-12 text-center text-[10px] text-gray-300">no bill</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card overflow-x-auto">
        <div className="card-header">Totals by category — Y/A {y.ya} <span className="text-[11px] font-normal text-gray-500">· in rupees</span></div>
        <table className="w-full min-w-[520px] text-sm">
          <tbody>
            {groups.map(([k, sc, l]) => {
              const g = rows.filter((x) => x.kind === k && (!sc || x.scope === sc));
              if (!g.length) return null;
              return [
                <tr key={l} className="bg-gray-50"><td colSpan={3} className="px-4 py-1.5 text-xs font-bold text-gray-600">{l}</td></tr>,
                ...g.map((x, i) => <tr key={`${l}${i}`} className="border-t border-gray-50"><td className="px-4 py-1.5">{x.label}{x.direction ? <span className="text-gray-400"> · {x.direction === 'in' ? 'in' : 'out'}</span> : ''}</td><td className="px-2 text-right text-xs text-gray-500">{Number(x.tax) ? `tax ${fm(x.tax)}` : ''}</td><td className="px-4 text-right font-semibold tabular-nums">{fm(x.total)}</td></tr>),
              ];
            })}
          </tbody>
        </table>
      </div>

      {(s.accounts || []).length > 0 && (
        <div className="card overflow-x-auto">
          <div className="card-header">Accounts at 31 March {parseInt(y.ya, 10) + 1}</div>
          <table className="w-full min-w-[480px] text-sm">
            <thead><tr className="bg-gray-50 text-xs text-gray-500"><th className="px-4 py-1.5 text-left">Account</th><th className="px-2 text-right">Opening</th><th className="px-2 text-right">Closing</th><th className="px-4 text-right">Rupees</th></tr></thead>
            <tbody>{s.accounts.map((a, i) => <tr key={i} className="border-t border-gray-50"><td className="px-4 py-1.5">{a.name} <span className="text-xs text-gray-400">· {a.scope} · {a.currency}</span></td><td className="px-2 text-right tabular-nums">{fm(a.open)}</td><td className="px-2 text-right tabular-nums">{fm(a.close)}</td><td className="px-4 text-right font-semibold tabular-nums">{a.closeLkr != null ? fm(a.closeLkr) : '—'}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      <p className="px-1 text-[11px] text-gray-400">Months: {MONTHS[0]}–{MONTHS[11]}. The client’s other entries are private and not shown.</p>
    </div>
  );
}
