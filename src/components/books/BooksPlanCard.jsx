// V94 — Books → Plan: the plan running now, what is used this month, and buying 1 / 3 / 12 months
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Loader2, Crown, X, Clock, Sparkles, Repeat, AlertTriangle } from 'lucide-react';
import { fmtRs, fmtDate } from '../../lib/supabase';
import { myBooksPlan, buyBooksPack, cancelBooksOrder, look, packPrice, yearSaving, daysLeft, switchQuote, switchPlan } from '../../lib/booksPlans';
import PayInvoiceDialog from '../PayInvoiceDialog';

function Meter({ label, used, max }) {
  if (!max) return <div className="text-xs text-gray-600">{label}: <b>{used}</b> · unlimited</div>;
  const pct = Math.min(100, Math.round((used / max) * 100));
  return (
    <div className="text-xs">
      <div className="flex justify-between text-gray-600"><span>{label}</span><b className={pct >= 100 ? 'text-red-600' : pct >= 80 ? 'text-amber-600' : 'text-gray-800'}>{used} / {max}</b></div>
      <div className="mt-1 h-2 rounded-full bg-gray-100"><div className={`h-2 rounded-full ${pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/** compact: a one-line chip for the Books header (opens the Plan tab) */
export function BooksPlanChip({ info, onOpen }) {
  if (!info?.tier || info.tier === 'full') return null;
  const l = look(info.tier);
  const lim = info.plan?.entries_month;
  const trialLeft = info.trial_ends && info.tier === info.trial_plan && !(info.paid_until && info.paid_until >= info.today) ? daysLeft(info.trial_ends, info.today) : null;
  return (
    <button type="button" onClick={onOpen} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${l.chip}`}>
      {l.emoji} {info.plan?.name}{trialLeft ? ` trial · ${trialLeft} day${trialLeft === 1 ? '' : 's'} left` : ''}{lim ? ` · ${info.usage?.entries_month ?? 0}/${lim} this month` : ''}
      {info.tier === 'free' && <span className="ml-1 rounded-full bg-white/70 px-1.5 text-[10px]">Upgrade</span>}
    </button>
  );
}

export function useBooksPlan(enabled) {
  const [info, setInfo] = useState(null);
  const reload = useCallback(() => (enabled ? myBooksPlan().then(setInfo).catch(() => setInfo(null)) : Promise.resolve()), [enabled]);
  useEffect(() => { reload(); }, [reload]);
  return [info, reload];
}

export default function BooksPlanCard({ info, clientId, onChanged }) {
  const [months, setMonths] = useState(12);
  const [busy, setBusy] = useState(null);
  const [paying, setPaying] = useState(null);
  const [sw, setSw] = useState(null);   // V96: { p, q } switch-now confirm
  if (!info) return null;
  const { tier, plan, usage, today } = info;
  if (tier === 'full') {
    return <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><Crown size={16} /> TaxMate Books is included with your TaxMate service — no limits.</div>;
  }
  const l = look(tier);
  const paidOn = info.paid_until && info.paid_until >= today;
  const trialOn = !paidOn && info.trial_ends && info.trial_ends >= today && tier === info.trial_plan;
  const pending = (info.orders || []).filter((o) => o.status === 'pending');
  const plans = info.plans || [];

  const askSwitch = async (p) => {
    setBusy(`sw-${p.key}`);
    try { const q = await switchQuote(p.key); if (q.mode === 'downgrade' || q.mode === 'upgrade') setSw({ p, q }); else toast('Choose months and pay instead', { icon: 'ℹ️' }); }
    catch (e) { toast.error(e.message); }
    setBusy(null);
  };
  const doSwitch = async () => {
    setBusy('switching');
    try {
      const r = await switchPlan(sw.p.key);
      if (r.done) toast.success(`Now on ${sw.p.name} — until ${fmtDate(r.paid_until)}`); else setPaying(r.invoice);
      setSw(null); onChanged?.();
    } catch (e) { toast.error(e.message); }
    setBusy(null);
  };
  const buy = async (p) => {
    setBusy(p.key);
    try { const r = await buyBooksPack(p.key, months); setPaying(r.invoice); onChanged?.(); }
    catch (e) { toast.error(e.message); }
    setBusy(null);
  };
  const cancel = async (o) => {
    if (!window.confirm('Cancel this unpaid plan? Its invoice is removed.')) return;
    setBusy(o.id);
    try { await cancelBooksOrder(o.id); toast.success('Cancelled'); onChanged?.(); } catch (e) { toast.error(e.message); }
    setBusy(null);
  };

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        <div className={`bg-gradient-to-r ${l.grad} px-4 py-3 text-white`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-2xl">{l.emoji}</span>
            <div className="min-w-0 flex-1"><div className="text-xs font-semibold uppercase tracking-wide text-white/80">Your plan · ඔබේ plan එක</div>
              <div className="text-lg font-black">{plan?.name}{trialOn ? ' — free trial' : ''}</div></div>
            <div className="text-right text-xs">
              {paidOn && <>Paid until <b>{fmtDate(info.paid_until)}</b><br />{daysLeft(info.paid_until, today)} days left</>}
              {trialOn && <>Trial ends <b>{fmtDate(info.trial_ends)}</b><br />{daysLeft(info.trial_ends, today)} days left</>}
              {tier === 'free' && <>Free for ever</>}
            </div>
          </div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <Meter label="Money accounts" used={usage?.accounts ?? 0} max={plan?.accounts || 0} />
          <Meter label="Entries this month" used={usage?.entries_month ?? 0} max={plan?.entries_month || 0} />
          <div className="text-xs text-gray-600 sm:col-span-2">{plan?.multi_currency ? '🌏 Many currencies + money sent home' : '💱 One currency (Global plan for more)'}</div>
        </div>
        {trialOn && <div className="flex items-center gap-2 border-t border-gray-50 bg-amber-50 px-4 py-2 text-xs text-amber-900"><Sparkles size={14} /> After the trial you move to the Free plan ({info.free?.entries_month ?? 50} entries a month). Your records are always kept.</div>}
      </div>

      {pending.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <div className="flex items-center gap-1.5 text-sm font-bold text-amber-900"><Clock size={15} /> Waiting for payment</div>
          {pending.map((o) => {
            const p = plans.find((x) => x.key === o.plan_key);
            return (
              <div key={o.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm">
                <span className="flex-1">{look(o.plan_key).emoji} <b>{p?.name || o.plan_key}</b> · {o.months} month{o.months === 1 ? '' : 's'} · {fmtRs(o.price)}{o.invoice?.invoice_no ? <span className="text-xs text-gray-400"> · {o.invoice.invoice_no}</span> : null}</span>
                {o.checking ? <span className="text-xs font-semibold text-amber-700">🔎 Slip being checked</span> : <>
                  <button type="button" onClick={() => setPaying(o.invoice)} disabled={!o.invoice} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white">Pay now</button>
                  <button type="button" onClick={() => cancel(o)} disabled={busy === o.id} className="p-1 text-gray-400 hover:text-red-600" aria-label="Cancel"><X size={15} /></button></>}
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1"><div className="font-bold text-primary-900">{paidOn ? 'Renew or change plan' : 'Choose a plan'}</div>
            <div className="text-xs text-gray-500">{paidOn ? 'Renew adds months. Switch now changes the plan today — a cheaper plan is free (you get more days), a dearer one costs only the difference for the days left.' : 'The plan starts as soon as the payment is received.'}</div></div>
          <div className="inline-flex rounded-full bg-gray-100 p-1 text-xs font-semibold">
            {(info.packs || [1, 3, 12]).map((m) => <button key={m} type="button" onClick={() => setMonths(m)} className={`rounded-full px-3 py-1 ${months === m ? 'bg-primary-800 text-white' : 'text-gray-600'}`}>{m === 12 ? '1 year' : `${m} month${m === 1 ? '' : 's'}`}</button>)}
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {plans.map((p) => {
            const pl = look(p.key), now = tier === p.key;
            return (
              <div key={p.key} className={`flex flex-col rounded-xl border p-3 ${now ? `ring-2 ${pl.ring} border-transparent` : 'border-gray-100'}`}>
                <div className="flex items-center gap-1.5"><span className={`rounded-full bg-gradient-to-r ${pl.grad} px-2 py-0.5 text-xs font-bold text-white`}>{pl.emoji} {p.name}</span>{now && <span className="text-[10px] font-bold text-gray-500">NOW</span>}</div>
                <div className="mt-2 text-xl font-black text-primary-900">{fmtRs(packPrice(p, months))}</div>
                <div className="text-[11px] text-gray-500">{fmtRs(p.price)} a month{months === 12 && yearSaving(p) ? <span className="font-semibold text-emerald-600"> · save {fmtRs(yearSaving(p))}</span> : ''}</div>
                <ul className="mt-2 flex-1 space-y-1 text-xs text-gray-600">{(p.features || []).slice(0, 4).map((x) => <li key={x} className="flex gap-1"><Check size={13} className="mt-0.5 flex-shrink-0 text-emerald-600" />{x}</li>)}</ul>
                <button type="button" disabled={!!busy || pending.length >= 2} onClick={() => buy(p)} className={`mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-bold ${now ? 'bg-primary-800 text-white' : 'bg-gray-100 text-primary-900 hover:bg-gray-200'}`}>
                  {busy === p.key ? <Loader2 size={14} className="animate-spin" /> : null}{now ? `Renew · ${months === 12 ? '1 year' : `${months} mo`}` : paidOn ? `Buy ${months === 12 ? '1 year' : `${months} mo`}` : 'Choose'}</button>
                {paidOn && !now && <button type="button" disabled={!!busy} onClick={() => askSwitch(p)} className="mt-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg border-2 border-primary-200 py-1.5 text-xs font-bold text-primary-800 hover:bg-primary-50">
                  {busy === `sw-${p.key}` ? <Loader2 size={13} className="animate-spin" /> : <Repeat size={13} />} {Number(p.price) > Number(plan?.price || 0) ? 'Upgrade now · pay the difference' : 'Switch now · free'}</button>}
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-gray-400">Card, eZ Cash or bank transfer. You get an invoice and a receipt. Your records are never deleted — on the Free plan you can still see and download everything.</p>
      </div>

      {sw && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={() => setSw(null)}>
          <div className="w-full space-y-3 rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2"><Repeat size={20} className="text-primary-700" /><b className="flex-1 text-primary-900">{sw.q.mode === 'upgrade' ? `Upgrade to ${sw.p.name} now` : `Switch to ${sw.p.name} now`}</b><button type="button" onClick={() => setSw(null)} className="p-1 text-gray-400" aria-label="Close"><X size={18} /></button></div>
            {sw.q.mode === 'downgrade' ? (
              <p className="text-sm text-gray-700">No payment. Your <b>{sw.q.days_left} days</b> of {plan?.name} are moved to {sw.p.name} by price, so your plan now runs until <b>{fmtDate(sw.q.new_until)}</b> (instead of {fmtDate(sw.q.until_now)}). · ගෙවීමක් නැහැ — ඉතිරි දවස් අලුත් plan එකට මාරු වෙනවා.</p>
            ) : (
              <p className="text-sm text-gray-700">Pay <b>{fmtRs(sw.q.price)}</b> — only the difference for your <b>{sw.q.days_left} days</b> left. {sw.p.name} starts as soon as it is paid and runs to <b>{fmtDate(sw.q.until_now)}</b>, the same end date as now. · ඉතිරි දවස් වලට වෙනස විතරයි ගෙවන්නේ.</p>
            )}
            {sw.q.family_members > 0 && Number(sw.q.members_after) < sw.q.family_members && (
              <div className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"><AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /><span><b>{sw.q.family_members} family member{sw.q.family_members === 1 ? '' : 's'}</b> will still see the shared accounts but can no longer add entries on {sw.p.name}. · පවුලේ අයට අලුතින් record කරන්න බැරි වෙනවා.</span></div>
            )}
            <div className="flex justify-end gap-2 pt-1"><button type="button" onClick={() => setSw(null)} className="btn-secondary text-sm">Cancel</button>
              <button type="button" disabled={busy === 'switching'} onClick={doSwitch} className="btn-primary text-sm">{busy === 'switching' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {sw.q.mode === 'upgrade' ? `Pay ${fmtRs(sw.q.price)}` : `Switch to ${sw.p.name}`}</button></div>
          </div>
        </div>
      )}
      {paying && <PayInvoiceDialog invoice={paying} clientId={clientId} onClose={() => setPaying(null)} onSubmitted={onChanged} />}
    </div>
  );
}
