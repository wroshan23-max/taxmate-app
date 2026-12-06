// V64 — VAT Invoice & RAMIS add-on: the whole module for one business (client portal, team members and TaxMate admin)
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LayoutDashboard, FileText, Users, Package, Wallet, Landmark, Inbox, BarChart3, Settings as Cog, Crown, ShieldCheck, AlertTriangle, Plus, History, BookOpen } from 'lucide-react';
import { vatContext, loadSettings, loadRates, loadCustomers, loadItems, loadBranches, loadDocs } from '../../lib/vat/api';
import { setLocale, t } from '../../lib/vat/i18n';
import { SUBSCRIPTION, ROLES, dmy } from '../../lib/vat/format';
import { Badge, Spinner } from './ui';
import Dashboard from './Dashboard';
import DocList from './DocList';
import DocEditor from './DocEditor';
import DocView from './DocView';
import Customers from './Customers';
import Items from './Items';
import Payments from './Payments';
import Ramis from './Ramis';
import Purchases from './Purchases';
import Reports from './Reports';
import Settings from './Settings';
import Subscription from './Subscription';
import Audit from './Audit';
import Guide from './Guide';

const NAV = [
  { v: 'dashboard', icon: LayoutDashboard, k: 'nav.dashboard' },
  { v: 'docs', icon: FileText, k: 'nav.invoices', sub: [['all', 'nav.all'], ['tax', 'nav.tax'], ['nontax', 'nav.nontax'], ['credit', 'nav.credit'], ['debit', 'nav.debit']] },
  { v: 'customers', icon: Users, k: 'nav.customers' },
  { v: 'items', icon: Package, k: 'nav.items' },
  { v: 'payments', icon: Wallet, k: 'nav.payments' },
  { v: 'ramis', icon: Landmark, k: 'nav.vat', sub: [['dashboard', 'nav.ramis'], ['schedules', 'nav.schedules'], ['history', 'nav.history'], ['failed', 'nav.failed']] },
  { v: 'purchases', icon: Inbox, k: 'nav.purchases' },
  { v: 'reports', icon: BarChart3, k: 'nav.reports' },
  { v: 'audit', icon: History, k: 'nav.audit', perm: 'reports' },
  { v: 'settings', icon: Cog, k: 'nav.settings' },
  { v: 'subscription', icon: Crown, k: 'nav.subscription' },
  { v: 'guide', icon: BookOpen, k: 'nav.guide', live: true },   // V64.2 — only while the add-on is switched on
];
const LIVE = ['trial', 'active', 'past_due', 'paused', 'suspended', 'books'];

/**
 * clientId  the business (tenant)
 * syncUrl   keep the open screen in the address bar (?v=…&doc=…) — client portal / workspace
 * embedded  V97: inside TaxMate Books → Invoices (no page title; Books has its own header)
 */
export default function VatApp({ clientId, syncUrl = false, embedded = false }) {
  const [sp, setSp] = useSearchParams();
  const [local, setLocal] = useState({ v: 'dashboard' });
  const nav = syncUrl ? Object.fromEntries(sp.entries()) : local;
  const view = nav.doc ? 'doc' : (nav.v || 'dashboard');

  const go = useCallback((v, params = {}) => {
    const next = { v, ...Object.fromEntries(Object.entries(params).filter(([, x]) => x != null && x !== '')) };
    if (syncUrl) {
      const keep = {};
      for (const k of ['member']) if (sp.get(k)) keep[k] = sp.get(k);
      setSp({ ...keep, ...next });
    } else setLocal(next);
    window.scrollTo?.({ top: 0 });
  }, [syncUrl, sp, setSp]);
  const openDoc = useCallback((id) => go('doc', { doc: id }), [go]);

  const [ctx, setCtx] = useState(null);
  const [err, setErr] = useState(null);
  const [data, setData] = useState({ settings: null, rates: [], customers: [], items: [], branches: [], docs: [] });
  const [tick, setTick] = useState(0);

  const reloadCtx = useCallback(() => vatContext(clientId).then(setCtx).catch((e) => setErr(e.message)), [clientId]);
  const reload = useCallback(async (what = ['settings', 'customers', 'items', 'branches', 'docs']) => {
    const w = new Set(what);
    const [settings, customers, items, branches, docs] = await Promise.all([
      w.has('settings') ? loadSettings(clientId) : undefined,
      w.has('customers') ? loadCustomers(clientId) : undefined,
      w.has('items') ? loadItems(clientId) : undefined,
      w.has('branches') ? loadBranches(clientId) : undefined,
      w.has('docs') ? loadDocs(clientId) : undefined,
    ].map((p) => Promise.resolve(p).catch(() => undefined)));
    setData((d) => ({
      ...d, ...(settings !== undefined && { settings }), ...(customers && { customers }), ...(items && { items }), ...(branches && { branches }), ...(docs && { docs }),
    }));
    setTick((x) => x + 1);
  }, [clientId]);

  useEffect(() => {
    setCtx(null); setErr(null);
    reloadCtx();
    reload();
    loadRates().then((rates) => setData((d) => ({ ...d, rates }))).catch(() => {});
  }, [clientId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setLocale(data.settings?.locale || 'en'); }, [data.settings?.locale]);

  const can = useCallback((p) => !!ctx?.perms?.[p], [ctx]);
  const app = useMemo(() => ({ clientId, ctx, can, data, reload, reloadCtx, go, openDoc, nav, tick }), [clientId, ctx, can, data, reload, reloadCtx, go, openDoc, nav, tick]);

  if (err) return <div className="card p-6 text-sm text-red-700"><AlertTriangle className="inline -mt-0.5" size={16} /> {err}</div>;
  if (!ctx) return <Spinner />;

  const st = ctx.status;
  const writable = ['trial', 'active', 'past_due', 'books'].includes(st) || ctx.role === 'taxmate';
  const viaBooks = st === 'books';   // V97: invoicing through the Books Business plan — non-tax invoices; Tax Invoice + RAMIS need the VAT add-on
  const noAddon = st === 'none' && ctx.role !== 'taxmate' && !data.docs.length;

  const guideOn = LIVE.includes(st) || ctx.role === 'taxmate';
  const navItems = NAV.filter((n) => (!n.perm || can(n.perm)) && (!n.live || guideOn));
  let body;
  if (noAddon && view !== 'subscription') body = <Subscription app={app} intro />;
  else if (view === 'dashboard') body = <Dashboard app={app} />;
  else if (view === 'docs') body = <DocList app={app} />;
  else if (view === 'new') body = <DocEditor key={`new-${nav.type}-${nav.original || ''}`} app={app} type={nav.type || 'tax'} originalId={nav.original} />;
  else if (view === 'edit') body = <DocEditor key={`edit-${nav.id}`} app={app} draftId={nav.id} />;
  else if (view === 'doc') body = <DocView key={nav.doc} app={app} docId={nav.doc} />;
  else if (view === 'customers') body = <Customers app={app} />;
  else if (view === 'items') body = <Items app={app} />;
  else if (view === 'payments') body = <Payments app={app} />;
  else if (view === 'ramis') body = <Ramis app={app} />;
  else if (view === 'purchases') body = <Purchases app={app} />;
  else if (view === 'reports') body = <Reports app={app} />;
  else if (view === 'audit') body = <Audit app={app} />;
  else if (view === 'settings') body = <Settings app={app} />;
  else if (view === 'subscription') body = <Subscription app={app} />;
  else if (view === 'guide' && guideOn) body = <Guide app={app} />;
  else body = <Dashboard app={app} />;

  const isActive = (item) => view === item.v || (['doc', 'new', 'edit'].includes(view) && item.v === 'docs');
  const current = navItems.find(isActive);
  const vatReg = !!data.settings?.vat_registered && !viaBooks;
  const firstType = vatReg ? 'tax' : 'nontax';
  const name = data.settings?.trading_name || data.settings?.legal_name || ctx.client_name;
  const actions = writable && !noAddon && can('create') && (
    <div className="flex flex-wrap gap-1.5">
      <button type="button" onClick={() => go('new', { type: firstType })} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold shadow-sm ${embedded ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-white text-emerald-800 hover:bg-emerald-50'}`}><Plus size={15} /> {vatReg ? t('act.new_tax') : t('act.new_nontax')}</button>
      {vatReg && <button type="button" onClick={() => go('new', { type: 'nontax' })} className={`rounded-xl px-3 py-2 text-sm font-semibold ${embedded ? 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50' : 'bg-white/15 text-white hover:bg-white/25'}`}>{t('act.new_nontax')}</button>}
    </div>
  );
  const badges = (
    <>
      <Badge meta={SUBSCRIPTION[st]}>{SUBSCRIPTION[st]?.label}{ctx.addon?.cycle && !['none', 'books'].includes(st) ? ` · ${ctx.addon.cycle}` : ''}{st === 'trial' && ctx.addon?.trial_ends ? ` · until ${dmy(ctx.addon.trial_ends)}` : ''}</Badge>
      <Badge><ShieldCheck size={11} /> {ROLES[ctx.role] || ctx.role}</Badge>
    </>
  );

  return (
    <div className="space-y-3">
      {/* header — V97: the same modern look as TaxMate Books */}
      {embedded ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-100 bg-gradient-to-r from-emerald-50 via-teal-50 to-cyan-50 p-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white"><FileText size={20} /></span>
          <div className="min-w-0 flex-1"><div className="font-bold text-emerald-950">Invoices &amp; customers <span className="text-xs font-normal text-emerald-800">· ඉන්වොයිස් සහ පාරිභෝගිකයන්</span></div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-600"><span className="truncate font-medium">{name}</span>{badges}</div></div>
          {actions}
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-700 via-teal-700 to-cyan-800 p-4 text-white shadow sm:p-5">
          <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
          <div className="relative flex flex-wrap items-center gap-3">
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-white/15"><FileText size={22} /></div>
            <div className="min-w-0 flex-1 basis-48"><h1 className="text-lg font-bold sm:text-xl">{t('app.title')}</h1>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-emerald-50"><span className="truncate font-medium">{name}</span>{badges}</div></div>
            {actions}
          </div>
        </div>
      )}

      {viaBooks && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <Crown size={15} /> <span className="min-w-0 flex-1">Invoices, receipts and customers come with your <b>TaxMate Books Business plan</b>. <b>Tax Invoices (VAT)</b> and <b>RAMIS</b> need the VAT Invoice add-on.</span>
          {can('subscription') && <button type="button" onClick={() => go('subscription')} className="font-semibold underline">VAT add-on</button>}
        </div>
      )}
      {!writable && !noAddon && (
        <div className="card border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle size={15} className="-mt-0.5 inline" /> Invoicing is <b>{SUBSCRIPTION[st]?.label?.toLowerCase()}</b>. Your invoices, notes and reports stay available to view and download; creating or changing documents needs the Books Business plan or the VAT Invoice add-on.
          <button type="button" onClick={() => go('subscription')} className="ml-2 font-semibold underline">Subscription</button>
        </div>
      )}
      {st === 'past_due' && <div className="card border-orange-200 bg-orange-50 p-3 text-sm text-orange-900"><AlertTriangle size={15} className="-mt-0.5 inline" /> Your VAT Invoice subscription payment is overdue. Please pay the TaxMate invoice to avoid suspension.</div>}
      {writable && !noAddon && !ctx.setup_done && view !== 'settings' && can('settings') && (
        <div className="card border-primary-200 bg-primary-50 p-3 text-sm text-primary-900">
          Start with <b>Settings → Company &amp; VAT</b>: your business name, address{viaBooks ? '' : ', TIN and VAT registration'} appear on every invoice.
          <button type="button" onClick={() => go('settings')} className="ml-2 font-semibold underline">Open setup</button>
          {guideOn && <button type="button" onClick={() => go('guide')} className="ml-3 inline-flex items-center gap-1 font-semibold underline"><BookOpen size={13} /> {t('nav.guide')}</button>}
        </div>
      )}

      {!noAddon && (
        <div className="space-y-1.5">
          <div className="tm-glass-tabs flex gap-1 overflow-x-auto rounded-2xl p-1.5" role="tablist" aria-label="Invoices">
            {navItems.map((n) => (
              <button key={n.v} type="button" role="tab" aria-selected={isActive(n)} onClick={() => go(n.v)} className="tm-glass-tab flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold">
                <n.icon size={14} /> {t(n.k)}
              </button>
            ))}
          </div>
          {current?.sub && (
            <div className="flex flex-wrap gap-1 px-1">
              {current.sub.map(([k, lk]) => {
                const on = current.v === 'docs' ? (nav.type || 'all') === k : (nav.tab || 'dashboard') === k;
                return <button key={k} type="button" onClick={() => go(current.v, current.v === 'docs' ? { type: k === 'all' ? null : k } : { tab: k })}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${on ? 'bg-emerald-600 text-white' : 'border border-gray-200 bg-white text-gray-600 hover:border-emerald-300'}`}>{t(lk)}</button>;
              })}
            </div>
          )}
        </div>
      )}
      <div className="min-w-0 space-y-3">
        {body}
        <p className="px-1 text-[11px] leading-snug text-gray-400">{t('disclaimer')} TaxMate is not the IRD; an approval in TaxMate is not an IRD approval.</p>
      </div>
    </div>
  );
}
