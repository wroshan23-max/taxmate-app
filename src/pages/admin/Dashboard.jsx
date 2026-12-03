import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import DueDatesWidget from '../../components/DueDatesWidget';
import StorageMeter from '../../components/StorageMeter';
import { supabase, fmtRs, fmtDate } from '../../lib/supabase';
import { periodLabel } from '../../lib/taxPayments';
import {
  Users, FileText, Receipt, Calculator, Clock, AlertCircle, ArrowRight, MessageSquareWarning,
  CheckCircle2, Wallet, TrendingUp, AlertTriangle, Settings, Globe, PencilLine, Landmark, Sparkles, FolderLock, MessageCircle, Fingerprint, CreditCard, CalendarCheck, FileBadge2, Crown, TrendingDown, PhoneCall, ListChecks, FileSignature, KanbanSquare,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

const todayISO = () => new Date().toISOString().slice(0, 10);
const monthKey = (d) => (d || '').slice(0, 7);
const isSent = (s) => s === 'unpaid' || s === 'overdue';

function Kpi({ icon: Icon, label, value, sub, color, to }) {
  const body = (
    <div className={`card p-4 flex items-center gap-3 h-full ${to ? 'hover:shadow-md transition-shadow' : ''}`}>
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${color}`}><Icon size={20} className="text-white" /></div>
      <div className="min-w-0">
        <div className="text-xl font-black text-gray-900 truncate">{value}</div>
        <div className="text-xs text-gray-500">{label}</div>
        {sub && <div className="text-[11px] text-gray-400 truncate">{sub}</div>}
      </div>
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

export default function Dashboard() {
  const [d, setD] = useState(null);
  const { user, profile } = useAuth();

  useEffect(() => {
    (async () => {
      const [cl, rt, inv, calc, req, invites, al, sh, docs, msgs, ird, pays, srs, lets, subReq, revReq, adReq, calcPaid, taxChk, taxLate, calls, docsDone, letters, work, taxPaid, bk] = await Promise.all([
        supabase.from('clients').select('id, full_name, tin, email, created_at, profile_id, source, reviewed_at, registered_at, contact_name, contact_relation, registration').is('archived_at', null).order('created_at', { ascending: false }),
        supabase.from('tax_returns').select('id, year, status, due_date, client_id, clients(full_name)').order('due_date'),
        supabase.from('invoices').select('id, invoice_no, status, total_amount, issue_date, due_date, paid_date, client_snapshot, clients(full_name)'),
        supabase.from('iit_calculations').select('id, client_id, year, status, client_status, client_note, client_responded_at, created_at, clients(full_name)'),
        supabase.from('update_requests').select('id, created_at, clients(full_name)').eq('status', 'pending'),
        supabase.from('portal_invites').select('id, expires_at').is('accepted_at', null).is('revoked_at', null),
        supabase.from('asset_statements').select('id, client_id, year, status, client_note, submitted_at, clients(full_name)').eq('status', 'submitted').eq('enabled', true),
        supabase.from('income_sheets').select('id, client_id, year, client_note, submitted_at, clients(full_name)').eq('status', 'submitted').eq('enabled', true),
        supabase.from('client_documents').select('id, client_id, year, title, created_at, clients(full_name)').eq('uploaded_role', 'client').is('seen_at', null).order('created_at', { ascending: false }).limit(200),
        supabase.from('messages').select('id, client_id, body, created_at, clients(full_name)').eq('sender_role', 'client').is('read_at', null).order('created_at', { ascending: false }).limit(200),
        supabase.rpc('admin_ird_updates'),
        supabase.from('payments').select('id, amount, created_at, clients(full_name), invoices(invoice_no)').eq('status', 'review').order('created_at', { ascending: false }),
        supabase.from('service_requests').select('id, client_id, service, created_at, preferred_date, clients(full_name)').eq('status', 'new').order('created_at', { ascending: false }),
        supabase.from('summary_letters').select('id, client_id, year, purpose, created_at, clients(full_name)').eq('status', 'requested').order('created_at', { ascending: false }),
        supabase.from('subscriptions').select('id, client_id, plan_name, price, created_at, clients(full_name)').eq('status', 'requested').order('created_at', { ascending: false }),
        supabase.from('tax_reviews').select('id, client_id, year, created_at, clients(full_name)').eq('status', 'requested').order('created_at', { ascending: false }),
        supabase.from('service_addons').select('id, client_id, addon_name, price, created_at, clients(full_name)').eq('status', 'requested').order('created_at', { ascending: false }),
        supabase.from('calc_orders').select('id, client_id, credits, price, paid_at, clients(full_name)').eq('status', 'paid').order('paid_at', { ascending: false }),
        supabase.from('tax_payments').select('id, client_id, year, kind, period, paid_amount, amount, updated_at, clients(full_name)').eq('status', 'paid').eq('paid_by_role', 'client').is('checked_at', null).order('updated_at', { ascending: false }),
        supabase.from('tax_payments').select('id, client_id, amount, due_date, reminded_at, clients(full_name)').eq('status', 'due').gt('amount', 0).lt('due_date', new Date().toISOString().slice(0, 10)).order('due_date').limit(500),
        // V66: Call Log follow-ups due by the end of today (Colombo)
        supabase.from('call_logs').select('id, name, phone, services, notes, follow_up_at').eq('status', 'follow_up')
          .lt('follow_up_at', new Date(`${new Date(Date.now() + 5.5 * 3600e3 + 86400e3).toISOString().slice(0, 10)}T00:00:00+05:30`).toISOString()).order('follow_up_at').limit(100),
        // V68: checklists completed in the last 14 days → start the return
        supabase.from('doc_checklists').select('id, client_id, year, completed_at, clients(full_name)').not('completed_at', 'is', null).gte('completed_at', new Date(Date.now() - 14 * 86400e3).toISOString()).order('completed_at', { ascending: false }).limit(50),
        // V69: engagement letters signed (7 days) / waiting more than 5 days
        supabase.from('engagement_letters').select('id, client_id, letter_no, status, sent_at, signed_at, signer_name, decline_reason, declined_at, clients(full_name)').in('status', ['sent', 'signed', 'declined']).gte('sent_at', new Date(Date.now() - 60 * 86400e3).toISOString()).limit(200),
        // V70: work-board tasks due by today (mine or unassigned are shown)
        supabase.from('work_items').select('id, title, due_date, assignee, priority, clients(full_name)').neq('stage', 'done').lte('due_date', new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)).order('due_date').limit(200),
        // V71: clients who marked their Y/A tax as paid — check the receipt
        supabase.from('tax_balance_payments').select('id, client_id, year, paid_amount, paid_on, receipt_doc_id, updated_at, clients(full_name)').eq('paid_by_role', 'client').is('checked_at', null).order('updated_at', { ascending: false }).limit(200),
        // V91: nightly backup health (full admins can read it)
        Promise.all([supabase.from('backups').select('status, started_at, finished_at, error').order('started_at', { ascending: false }).limit(1), supabase.from('app_settings').select('value').eq('key', 'backup').maybeSingle()]),
      ]);
      const [bkLast, bkCfg] = bk;
      setD({
        backup: { last: bkLast.data?.[0] ?? null, readable: !bkLast.error, enabled: bkCfg.data?.value?.enabled !== false },
        clients: cl.data ?? [], returns: rt.data ?? [], invoices: inv.data ?? [], calcs: calc.data ?? [],
        requests: req.data ?? [], pays: pays.data ?? [], srs: srs.data ?? [], lets: lets.data ?? [], subReq: subReq.data ?? [], revReq: revReq.data ?? [], adReq: adReq.data ?? [], calcPaid: calcPaid.data ?? [], taxChk: taxChk.data ?? [], taxLate: taxLate.data ?? [], calls: calls.data ?? [], docsDone: docsDone.data ?? [], letters: letters.data ?? [], work: work.data ?? [], taxPaid: taxPaid.data ?? [], ird: Array.isArray(ird.data) ? ird.data : [], docs: docs.data ?? [], msgs: msgs.data ?? [], assets: al.data ?? [], sheets: sh.data ?? [], invites: (invites.data ?? []).filter(i => new Date(i.expires_at) > new Date()),
      });
    })();
  }, []);

  const k = useMemo(() => {
    if (!d) return null;
    const today = todayISO(), month = monthKey(today);
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const sum = (a) => a.reduce((s, x) => s + Number(x.total_amount || 0), 0);
    const sent = d.invoices.filter(i => isSent(i.status));
    const overdue = sent.filter(i => i.due_date && i.due_date < today);
    const openReturns = d.returns.filter(r => r.status === 'pending' || r.status === 'in_progress');
    const finalPeriods = new Set(d.calcs.filter(c => c.status === 'final').map(c => `${c.client_id}|${c.year}`));
    const changes = d.calcs.filter(c => c.status !== 'final' && c.client_status === 'changes_requested');
    const confirmed = d.calcs.filter(c => c.status !== 'final' && c.client_status === 'approved' && !finalPeriods.has(`${c.client_id}|${c.year}`));
    const waiting = d.calcs.filter(c => c.status !== 'final' && !c.client_status);
    const dueSoon = openReturns.filter(r => r.due_date && r.due_date <= in30);
    const nameOf = (i) => i.client_snapshot?.name || i.clients?.full_name || '—';

    // new client uploads, one line per client
    const docGroups = Object.values(d.docs.reduce((m, x) => { (m[x.client_id] ??= { client_id: x.client_id, name: x.clients?.full_name ?? 'Client', items: [] }).items.push(x); return m; }, {}));
    const msgGroups = Object.values(d.msgs.reduce((m, x) => { (m[x.client_id] ??= { client_id: x.client_id, name: x.clients?.full_name ?? 'Client', items: [] }).items.push(x); return m; }, {}));
    // overdue APIT / instalments, one line per client (skipped when reminded in the last 7 days)
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const lateGroups = Object.values(d.taxLate.reduce((m, x) => { (m[x.client_id] ??= { client_id: x.client_id, name: x.clients?.full_name ?? 'Client', items: [] }).items.push(x); return m; }, {}))
      .filter(g => !g.items.some(x => x.reminded_at && x.reminded_at > weekAgo));
    const svcName = { iit: 'IIT', tin: 'TIN', company: 'Company tax', vat: 'VAT', apit: 'APIT', ramis: 'RAMIS', bookkeeping: 'Bookkeeping', fs: 'Financial statements', payroll: 'Payroll', consult: 'Consultation', digital: 'Digital bookkeeping', other: 'Other' };
    const colomboToday = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    // V91: no successful automatic backup in the last 30 hours → red alert (only for admins who can read backups)
    const bkAlert = (() => {
      const b = d.backup;
      if (!b?.readable || !b.enabled) return [];
      const okRecent = b.last && ['ok', 'partial'].includes(b.last.status) && Date.now() - Date.parse(b.last.started_at) < 30 * 3600e3;
      if (okRecent || b.last?.status === 'running') return [];
      return [{ key: 'backup', icon: AlertTriangle, tone: 'red', to: '/admin/settings?tab=storage', when: b.last?.started_at,
        text: b.last?.status === 'error' ? `Last automatic backup failed: ${b.last.error || 'unknown error'} — open Settings → File storage` : `No automatic backup since ${b.last ? fmtDate(b.last.started_at) : 'ever'} — check OneDrive in Settings → File storage` }];
    })();
    const attention = [
      ...bkAlert,
      ...d.taxPaid.map(x => ({ key: `tbp${x.id}`, icon: CreditCard, tone: 'green', to: `/admin/clients/${x.client_id}?tab=calculations`, when: x.updated_at,
        text: `${x.clients?.full_name ?? 'Client'} paid the Y/A ${x.year} tax — ${fmtRs(x.paid_amount)}${x.receipt_doc_id ? '' : ' (no receipt yet)'}. Check & confirm` })),
      ...d.work.filter(x => !x.assignee || x.assignee === user?.id).map(x => ({ key: `wk${x.id}`, icon: KanbanSquare, tone: x.due_date < colomboToday ? 'red' : 'amber', to: `/admin/work?task=${x.id}`, when: x.due_date,
        text: `${x.assignee ? 'Your task' : 'Unassigned task'}${x.due_date < colomboToday ? ` overdue since ${fmtDate(x.due_date)}` : ' due today'}: ${x.title}${x.clients?.full_name ? ` — ${x.clients.full_name}` : ''}${x.priority === 'high' ? ' 🔴' : ''}` })),
      ...d.letters.filter(x => (x.status === 'signed' && x.signed_at > new Date(Date.now() - 7 * 86400e3).toISOString()) || (x.status === 'declined' && x.declined_at > new Date(Date.now() - 14 * 86400e3).toISOString()) || (x.status === 'sent' && x.sent_at < new Date(Date.now() - 5 * 86400e3).toISOString()))
        .map(x => ({ key: `el${x.id}`, icon: FileSignature, tone: x.status === 'signed' ? 'green' : x.status === 'declined' ? 'red' : 'amber', to: `/admin/clients/${x.client_id}`, when: x.signed_at || x.declined_at || x.sent_at,
          text: x.status === 'signed' ? `${x.clients?.full_name ?? 'Client'} signed the engagement letter ${x.letter_no}` : x.status === 'declined' ? `${x.clients?.full_name ?? 'Client'} declined engagement letter ${x.letter_no}` : `${x.clients?.full_name ?? 'Client'} hasn't signed engagement letter ${x.letter_no} (sent ${fmtDate(x.sent_at)}) — send a reminder`, note: x.status === 'declined' ? x.decline_reason : undefined })),
      ...d.docsDone.filter(x => !d.returns.some(r => r.client_id === x.client_id && r.year === x.year && ['submitted', 'completed'].includes(r.status))).map(x => ({ key: `dc${x.id}`, icon: ListChecks, tone: 'green', text: `${x.clients?.full_name ?? 'Client'} sent all documents for Y/A ${x.year} — start the return`, to: `/admin/clients/${x.client_id}?tab=documents`, when: x.completed_at })),
      ...d.calls.map(x => ({ key: `call${x.id}`, icon: PhoneCall, tone: x.follow_up_at < new Date().toISOString() ? 'red' : 'amber', text: `Call back ${x.name || 'caller'} — ${x.phone}${x.services?.length ? ` (${x.services.map(k => svcName[k] || k).join(', ')})` : ''}`, note: x.notes, to: '/admin/contacts?view=calls&tab=follow', when: x.follow_up_at })),
      ...d.taxChk.map(x => ({ key: `tc${x.id}`, icon: CreditCard, tone: 'green', text: `${x.clients?.full_name ?? 'Client'} paid ${periodLabel(x)} (Y/A ${x.year}) — ${fmtRs(x.paid_amount ?? x.amount)}. Check the receipt`, to: `/admin/clients/${x.client_id}?tab=returns`, when: x.updated_at })),
      ...lateGroups.map(g => ({ key: `tl${g.client_id}`, icon: AlertTriangle, tone: 'red', text: `${g.name} — ${g.items.length} tax payment${g.items.length > 1 ? 's' : ''} overdue (${fmtRs(g.items.reduce((a, x) => a + Number(x.amount || 0), 0))}). Send a reminder`, to: '/admin/tax-payments', when: g.items[0].due_date })),
      ...msgGroups.map(g => ({ key: `msg${g.client_id}`, icon: MessageCircle, tone: 'blue', text: `${g.name} sent you ${g.items.length} message${g.items.length > 1 ? 's' : ''}`, note: g.items[0].body, to: `/admin/contacts?view=messages&client=${g.client_id}`, when: g.items[0].created_at })),
      ...d.pays.map(x => ({ key: `pay${x.id}`, icon: CreditCard, tone: 'green', text: `${x.clients?.full_name ?? 'Client'} sent a bank slip — ${x.invoices?.invoice_no ?? ''} · ${fmtRs(x.amount)}. Check & confirm`, to: '/admin/payments', when: x.created_at })),
      ...d.srs.map(x => ({ key: `sr${x.id}`, icon: CalendarCheck, tone: 'blue', text: `${x.clients?.full_name ?? 'Client'} requested: ${x.service}${x.preferred_date ? ` (prefers ${fmtDate(x.preferred_date)})` : ''}`, to: '/admin/service-requests', when: x.created_at })),
      ...d.lets.map(x => ({ key: `let${x.id}`, icon: FileBadge2, tone: 'blue', text: `${x.clients?.full_name ?? 'Client'} asked for an Income & Tax summary letter — Y/A ${x.year}`, to: `/admin/clients/${x.client_id}?tab=returns`, when: x.created_at })),
      ...d.subReq.map(x => ({ key: `sub${x.id}`, icon: Crown, tone: 'amber', text: `${x.clients?.full_name ?? 'Client'} wants the ${x.plan_name} plan (Rs. ${Number(x.price || 0).toLocaleString('en-LK')}/month)`, to: `/admin/clients/${x.client_id}`, when: x.created_at })),
      ...d.calcPaid.map(x => ({ key: `cp${x.id}`, icon: Crown, tone: 'amber', text: `${x.clients?.full_name ?? 'Client'} paid for ${x.credits} calculator credits — approve to add them`, to: `/admin/clients/${x.client_id}`, when: x.paid_at })),
      ...d.adReq.map(x => ({ key: `ad${x.id}`, icon: Crown, tone: 'amber', text: `${x.clients?.full_name ?? 'Client'} wants ${x.addon_name} (Rs. ${Number(x.price || 0).toLocaleString('en-LK')}/month)`, to: `/admin/clients/${x.client_id}`, when: x.created_at })),
      ...d.revReq.map(x => ({ key: `rev${x.id}`, icon: TrendingDown, tone: 'blue', text: `${x.clients?.full_name ?? 'Client'} asked for an Annual Tax Review — Y/A ${x.year}`, to: `/admin/clients/${x.client_id}?tab=returns`, when: x.created_at })),
      ...d.ird.map(x => ({ key: `ird${x.client_id}`, icon: Fingerprint, tone: 'green', text: `${x.name} updated IRD filing details (TIN${x.has_pin ? ' · RAMIS PIN' : ''}${x.has_ssid ? ' · SSID' : ''})`, to: `/admin/clients/${x.client_id}`, when: x.at })),
      ...docGroups.map(g => ({ key: `doc${g.client_id}`, icon: FolderLock, tone: 'green', text: `${g.name} uploaded ${g.items.length} new document${g.items.length > 1 ? 's' : ''}`, note: g.items.slice(0, 3).map(x => x.title).join(', '), to: `/admin/clients/${g.client_id}?tab=documents`, when: g.items[0].created_at })),
      ...d.clients.filter(c => c.source === 'self_registration' && !c.reviewed_at).map(c => ({ key: `reg${c.id}`, icon: Sparkles, tone: 'green', text: `New client registered online${c.registration?.via && c.registration.via !== 'personal link' ? ` (${c.registration.via})` : ''} — ${c.full_name}${c.registration?.filled_by === 'contact' && c.contact_name ? ` (by ${c.contact_name}${c.contact_relation ? `, ${c.contact_relation.toLowerCase()}` : ''})` : ''}`, note: c.registration?.services?.join(', '), to: `/admin/clients/${c.id}`, when: c.registered_at })),
      ...d.sheets.map(x => ({ key: `sh${x.id}`, icon: Wallet, tone: 'blue', text: `${x.clients?.full_name ?? 'Client'} submitted monthly income — Y/A ${x.year}`, note: x.client_note, to: `/admin/clients/${x.client_id}?tab=income`, when: x.submitted_at })),
      ...d.assets.map(a => ({ key: `al${a.id}`, icon: Landmark, tone: 'blue', text: `${a.clients?.full_name ?? 'Client'} submitted Assets & Liabilities — Y/A ${a.year}`, note: a.client_note, to: `/admin/clients/${a.client_id}?tab=assets`, when: a.submitted_at })),
      ...changes.map(c => ({ key: `ch${c.id}`, icon: MessageSquareWarning, tone: 'amber', text: `${c.clients?.full_name ?? 'Client'} asked for changes — Y/A ${c.year}`, note: c.client_note, to: `/admin/clients/${c.client_id}`, when: c.client_responded_at })),
      ...confirmed.map(c => ({ key: `ok${c.id}`, icon: CheckCircle2, tone: 'green', text: `${c.clients?.full_name ?? 'Client'} confirmed the draft — mark it Final (Y/A ${c.year})`, to: `/admin/clients/${c.client_id}`, when: c.client_responded_at })),
      ...overdue.map(i => ({ key: `od${i.id}`, icon: AlertTriangle, tone: 'red', text: `${i.invoice_no} overdue — ${nameOf(i)} · ${fmtRs(i.total_amount)}`, to: '/admin/invoices', when: i.due_date })),
      ...dueSoon.map(r => ({ key: `rt${r.id}`, icon: Clock, tone: r.due_date < today ? 'red' : 'blue', text: `${r.clients?.full_name ?? 'Client'} — Y/A ${r.year} return ${r.due_date < today ? 'was due' : 'due'} ${fmtDate(r.due_date)}`, to: '/admin/tax-returns', when: r.due_date })),
      ...d.requests.map(r => ({ key: `rq${r.id}`, icon: PencilLine, tone: 'blue', text: `${r.clients?.full_name ?? 'Client'} sent a profile update request`, to: '/admin/requests', when: r.created_at })),
    ];

    const paidThisMonth = d.invoices.filter(i => i.status === 'paid' && monthKey(i.paid_date || i.issue_date) === month);
    return {
      attention, changes, waiting, openReturns, sent, overdue,
      portal: d.clients.filter(c => c.profile_id).length,
      billedMonth: sum(d.invoices.filter(i => i.status !== 'draft' && monthKey(i.issue_date) === month)),
      paidMonth: sum(paidThisMonth), outstanding: sum(sent), overdueAmt: sum(overdue),
      drafts: d.invoices.filter(i => i.status === 'draft').length,
    };
  }, [d]);

  if (!d || !k) return <div className="flex items-center justify-center h-64 text-gray-400">Loading...</div>;

  const tone = { amber: 'bg-amber-50 border-amber-200 text-amber-800', green: 'bg-green-50 border-green-200 text-green-800', red: 'bg-red-50 border-red-200 text-red-800', blue: 'bg-blue-50 border-blue-200 text-blue-800' };
  const hello = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="space-y-6">
      <div className="flex items-end gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-primary-800">{hello} 👋</h1>
          <p className="text-sm text-gray-500 mt-0.5">TaxMate Solutions — Admin overview · {new Date().toLocaleDateString('en-LK', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="ml-auto flex gap-2 flex-wrap">
          <Link to="/admin/contacts?view=calls&new=1" className="btn-primary text-sm py-1.5"><PhoneCall size={14} /> Log a call</Link>
          <Link to="/admin/clients" className="btn-secondary text-sm py-1.5"><Users size={14} /> Add Client</Link>
          <Link to="/admin/calculator" className="btn-secondary text-sm py-1.5"><Calculator size={14} /> New Calculation</Link>
          <Link to="/admin/invoices" className="btn-secondary text-sm py-1.5"><Receipt size={14} /> New Invoice</Link>
          <Link to="/admin/work" className="btn-secondary text-sm py-1.5"><KanbanSquare size={14} /> Work Board</Link>
          {profile?.staff_level !== 'staff' && <Link to="/admin/settings" className="btn-secondary text-sm py-1.5"><Settings size={14} /> Settings</Link>}
        </div>
      </div>

      {/* Work KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={Users} label="Clients" value={d.clients.length} sub={`${k.portal} on portal · ${d.invites.length} invited`} color="bg-primary-600" to="/admin/clients" />
        <Kpi icon={FileText} label="Returns in progress" value={k.openReturns.length} sub={`${d.returns.length} returns in total`} color="bg-green-600" to="/admin/tax-returns" />
        <Kpi icon={Calculator} label="Drafts awaiting client" value={k.waiting.length} sub={`${k.changes.length} need changes`} color="bg-indigo-500" to="/admin/calculator" />
        <Kpi icon={AlertCircle} label="Pending requests" value={d.requests.length} sub="profile update requests" color="bg-red-500" to="/admin/requests" />
      </div>

      {/* Money KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={TrendingUp} label="Billed this month" value={fmtRs(k.billedMonth)} color="bg-primary-500" to="/admin/invoices" />
        <Kpi icon={Wallet} label="Collected this month" value={fmtRs(k.paidMonth)} color="bg-green-500" to="/admin/invoices" />
        <Kpi icon={Receipt} label="Outstanding" value={fmtRs(k.outstanding)} sub={`${k.sent.length} unpaid · ${k.drafts} draft`} color="bg-gold-500" to="/admin/invoices" />
        <Kpi icon={AlertTriangle} label="Overdue" value={fmtRs(k.overdueAmt)} sub={`${k.overdue.length} invoice${k.overdue.length !== 1 ? 's' : ''}`} color="bg-red-600" to="/admin/invoices" />
      </div>

      <div className="grid lg:grid-cols-[1fr_380px] gap-4 items-start">
        {/* Needs attention */}
        <div className="card overflow-hidden">
          <div className="card-header"><AlertCircle size={16} /> Needs your attention <span className="text-xs text-gray-400 font-normal">{k.attention.length}</span></div>
          {k.attention.length === 0 ? (
            <div className="p-8 text-center text-green-700 text-sm font-semibold">✅ All clear — nothing waiting for you.</div>
          ) : (
            <div className="p-3 space-y-2">
              {k.attention.slice(0, 12).map(a => (
                <Link key={a.key} to={a.to} className={`flex items-start gap-3 border rounded-lg px-3 py-2 text-sm hover:shadow-sm ${tone[a.tone]}`}>
                  <a.icon size={16} className="mt-0.5 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium">{a.text}</div>
                    {a.note && <div className="text-xs opacity-80 truncate">“{a.note}”</div>}
                  </div>
                  <ArrowRight size={14} className="mt-0.5 flex-shrink-0 opacity-60" />
                </Link>
              ))}
              {k.attention.length > 12 && <div className="text-xs text-gray-400 px-2">+ {k.attention.length - 12} more</div>}
            </div>
          )}
        </div>
        <div className="space-y-4">
          <DueDatesWidget role="admin" />
          <StorageMeter />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card">
          <div className="card-header"><Users size={16} /> Recent Clients
            <Link to="/admin/clients" className="ml-auto text-xs text-primary-500 hover:underline flex items-center gap-1">View all <ArrowRight size={12} /></Link>
          </div>
          <div className="divide-y divide-gray-50">
            {d.clients.length === 0 ? <div className="p-8 text-center text-gray-400 text-sm">No clients yet</div> : d.clients.slice(0, 6).map(c => (
              <Link key={c.id} to={`/admin/clients/${c.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-gray-50 transition-colors">
                <div className="w-9 h-9 rounded-full bg-primary-100 flex items-center justify-center text-primary-700 font-bold text-sm flex-shrink-0">{c.full_name?.[0] ?? '?'}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-gray-800 truncate">{c.full_name}</div>
                  <div className="text-xs text-gray-400">{c.tin ?? 'No TIN'} · {c.email ?? '—'}</div>
                </div>
                {c.profile_id && <Globe size={14} className="text-green-600 flex-shrink-0" title="On client portal" />}
                <div className="text-xs text-gray-400 flex-shrink-0">{fmtDate(c.created_at)}</div>
              </Link>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header"><Clock size={16} /> Tax Returns in Progress
            <Link to="/admin/tax-returns" className="ml-auto text-xs text-primary-500 hover:underline flex items-center gap-1">View all <ArrowRight size={12} /></Link>
          </div>
          <div className="divide-y divide-gray-50">
            {k.openReturns.length === 0 ? <div className="p-8 text-center text-gray-400 text-sm">No pending returns</div> : k.openReturns.slice(0, 6).map(r => (
              <Link key={r.id} to={`/admin/clients/${r.client_id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-gray-50">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-gray-800 truncate">{r.clients?.full_name ?? '—'}</div>
                  <div className={`text-xs ${r.due_date && r.due_date < todayISO() ? 'text-red-600 font-semibold' : 'text-gray-400'}`}>Y/A {r.year} · Due {fmtDate(r.due_date)}</div>
                </div>
                <span className={r.status === 'in_progress' ? 'badge-blue' : 'badge-yellow'}>{r.status.replace('_', ' ')}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
