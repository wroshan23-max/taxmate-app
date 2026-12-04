import { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { supabase, fmtDate } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';
import { Plus, Search, X, User, Mail, Phone, CreditCard, Link2, UserRound, Trash2, Archive, RotateCcw, Gift } from 'lucide-react';
import DeleteClientDialog from '../../components/DeleteClientDialog';
import ContactPersonFields, { contactPatch } from '../../components/ContactPersonFields';
import RegistrationLinks from '../../components/RegistrationLinks';
import { hasContact, contactLabel } from '../../lib/contacts';
import { activePlansByClient, planStyle } from '../../lib/plans';
import { PlanAvatar, PlanBadge } from '../../components/PlanBadge';
import { FlagButtons, LabelChips, ManageLabels } from '../../components/ClientFlags';
import { loadLabels, loadFlags, colorOf } from '../../lib/clientFlags';

const PLATFORM = { android: 'Android', ios: 'iPhone / iPad', windows: 'Windows', mac: 'Mac', linux: 'Linux', other: 'other device' };
const EMPTY = { full_name: '', tin: '', nic: '', email: '', mobile: '', address: '', employer: '', resident_status: 'resident', contact_name: '', contact_relation: '', contact_mobile: '', contact_email: '', contact_preferred: false };

export default function Clients() {
  const { user } = useAuth();
  const navigate = useNavigate();
  // Click anywhere on a row to open the client (buttons/links keep their own action; Ctrl/⌘ or middle-click = new tab)
  const openRow = (e, id) => {
    if (e.target.closest('a,button,input,select,textarea,label')) return;
    if (window.getSelection()?.toString()) return;   // user is selecting text
    if (e.ctrlKey || e.metaKey || e.button === 1) window.open(`/admin/clients/${id}`, '_blank', 'noopener');
    else navigate(`/admin/clients/${id}`);
  };
  const [clients, setClients] = useState([]);
  const [ird, setIrd] = useState({});   // { client_id: { pin, ssid } } — flags only, no secrets
  useEffect(() => { supabase.rpc('admin_ird_flags').then(({ data }) => data && setIrd(data)); }, []);
  const [plans, setPlans] = useState({});   // { client_id: active subscription }
  const [onlySubs, setOnlySubs] = useState(false);
  useEffect(() => { activePlansByClient().then(setPlans).catch(() => {}); }, []);
  // V60: 📌 pinned clients on top + coloured labels
  const [labels, setLabelsList] = useState([]);
  const [flags, setFlags] = useState({});   // { client_id: { pinned_at, pin_note, label_ids } }
  const [flagFilter, setFlagFilter] = useState('');   // '' | 'pinned' | label id
  const [manage, setManage] = useState(false);
  const reloadLabels = () => loadLabels().then(setLabelsList).catch(() => {});
  useEffect(() => { reloadLabels(); loadFlags().then(setFlags).catch(() => {}); }, []);
  const putFlag = (f) => f && setFlags(m => ({ ...m, [f.client_id]: f }));
  // V59: who installed the app (📱) and who gets phone notifications (🔔)
  const [apps, setApps] = useState({});   // { client_id: { platforms: [], last, push } }
  const [appFilter, setAppFilter] = useState('');   // '' | 'yes' | 'no'
  const [portalFilter, setPortalFilter] = useState('');   // V70.2: '' | 'active' | 'none' (client portal login)
  useEffect(() => {
    Promise.all([
      supabase.from('app_installs').select('client_id, platform, last_open, installed_at, created_at').not('client_id', 'is', null).eq('is_admin', false),
      supabase.from('push_subscriptions').select('client_id').eq('is_admin', false),
    ]).then(([{ data: ins }, { data: subs }]) => {
      const m = {};
      for (const r of ins ?? []) {
        const a = (m[r.client_id] ??= { platforms: [], last: null, push: false });
        if (!a.platforms.includes(r.platform)) a.platforms.push(r.platform);
        const t = r.last_open || r.installed_at || r.created_at;
        if (t && (!a.last || t > a.last)) a.last = t;
      }
      for (const r of subs ?? []) if (r.client_id) (m[r.client_id] ??= { platforms: [], last: null, push: false }).push = true;
      setApps(m);
    }).catch(() => {});
  }, []);
  const location = useLocation();
  const [search, setSearch] = useState(() => new URLSearchParams(location.search).get('q') || '');   // V83: ?q= from the top-bar search
  useEffect(() => { const v = new URLSearchParams(location.search).get('q'); if (v != null) setSearch(v); }, [location.search]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [regOpen, setRegOpen] = useState(false);
  const [onlyNew, setOnlyNew] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showBooks, setShowBooks] = useState(false);   // V94: people who signed up for TaxMate Books only
  const [removing, setRemoving] = useState(null);

  useEffect(() => { loadClients(); }, []);

  const loadClients = async () => {
    const { data } = await supabase.from('clients').select('*').order('full_name');
    setClients(data ?? []);
    setLoading(false);
  };

  const isNew = (c) => c.source === 'self_registration' && !c.reviewed_at && !c.archived_at;
  const newCount = clients.filter(isNew).length;
  const archivedCount = clients.filter(c => c.archived_at).length;
  const isBooksApp = (c) => c.source === 'books_app';
  const booksCount = clients.filter(c => isBooksApp(c) && !c.archived_at).length;
  const active = clients.filter(c => !c.archived_at && showBooks === isBooksApp(c));
  const subCount = active.filter(c => plans[c.id]).length;
  const appCount = active.filter(c => apps[c.id]?.platforms.length).length;
  const portalCount = active.filter(c => c.profile_id).length;
  const nameOf = Object.fromEntries(clients.map(c => [c.id, c.full_name]));
  const restore = async (c) => {
    const { error } = await supabase.from('clients').update({ archived_at: null }).eq('id', c.id);
    if (error) return toast.error(error.message);
    toast.success(`${c.full_name} restored`);
    loadClients();
  };
  const pinnedCount = active.filter(c => flags[c.id]?.pinned_at).length;
  const labelCounts = {};
  for (const c of active) for (const id of flags[c.id]?.label_ids ?? []) labelCounts[id] = (labelCounts[id] ?? 0) + 1;
  const filtered = clients.filter(c =>
    (!flagFilter || (flagFilter === 'pinned' ? !!flags[c.id]?.pinned_at : (flags[c.id]?.label_ids ?? []).includes(flagFilter))) &&
    (showArchived ? !!c.archived_at : !c.archived_at) &&
    (showArchived || showBooks === isBooksApp(c)) &&
    (!onlyNew || isNew(c)) &&
    (!onlySubs || !!plans[c.id]) &&
    (!appFilter || (appFilter === 'yes') === !!apps[c.id]?.platforms.length) &&
    (!portalFilter || (portalFilter === 'active') === !!c.profile_id) &&
    [c.client_no, c.full_name, c.tin, c.email, c.mobile, c.nic, c.contact_name, c.contact_mobile].some(f => f?.toLowerCase().includes(search.toLowerCase()))
  ).sort((a, b) => {   // 📌 pinned first (latest pin on top), then A–Z as loaded
    const pa = flags[a.id]?.pinned_at ?? '', pb = flags[b.id]?.pinned_at ?? '';
    return pa === pb ? 0 : !pa ? 1 : !pb ? -1 : pb.localeCompare(pa);
  });

  const openAdd = () => { setForm(EMPTY); setModal(true); };
  const closeModal = () => { setModal(false); setForm(EMPTY); };

  const save = async (e) => {
    e.preventDefault();
    if (!form.full_name.trim()) return toast.error('Name required');
    setSaving(true);
    const { error } = await supabase.from('clients').insert({ ...form, ...contactPatch(form), created_by: user.id });
    setSaving(false);
    if (error) { toast.error('Error: ' + error.message); return; }
    toast.success('Client added!');
    closeModal();
    loadClients();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-primary-800">Clients</h1>
          <p className="text-sm text-gray-500">{active.length} clients
            {archivedCount > 0 && <button onClick={() => setShowArchived(v => !v)} className={`ml-2 text-xs font-semibold px-2 py-0.5 rounded-full ${showArchived ? 'bg-gray-700 text-white' : 'bg-gray-100 text-gray-600'}`}><Archive size={11} className="inline -mt-0.5" /> {archivedCount} archived{showArchived ? ' ✕' : ''}</button>}
            {booksCount > 0 && <button onClick={() => setShowBooks(v => !v)} title="People who signed up for TaxMate Books only (not tax clients)" className={`ml-2 text-xs font-semibold px-2 py-0.5 rounded-full ${showBooks ? 'bg-violet-600 text-white' : 'bg-violet-50 text-violet-800 border border-violet-200'}`}>📒 {booksCount} Books app user{booksCount > 1 ? 's' : ''}{showBooks ? ' ✕' : ''}</button>}
            {subCount > 0 && <button onClick={() => setOnlySubs(v => !v)} className={`ml-2 text-xs font-semibold px-2 py-0.5 rounded-full ${onlySubs ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>👑 {subCount} subscriber{subCount > 1 ? 's' : ''}{onlySubs ? ' ✕' : ''}</button>}
            <button onClick={() => setAppFilter(f => (f === '' ? 'yes' : f === 'yes' ? 'no' : ''))} title="Click: with the app → without the app → all"
              className={`ml-2 text-xs font-semibold px-2 py-0.5 rounded-full ${appFilter === 'yes' ? 'bg-emerald-600 text-white' : appFilter === 'no' ? 'bg-gray-700 text-white' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}>
              {appFilter === 'no' ? `📵 ${active.length - appCount} without the app ✕` : `📱 ${appCount} with the app${appFilter === 'yes' ? ' ✕' : ''}`}</button>
            <button onClick={() => setPortalFilter(f => (f === '' ? 'active' : f === 'active' ? 'none' : ''))} title="Click: portal active → no portal login → all"
              className={`ml-2 text-xs font-semibold px-2 py-0.5 rounded-full ${portalFilter === 'active' ? 'bg-green-600 text-white' : portalFilter === 'none' ? 'bg-gray-700 text-white' : 'bg-green-50 text-green-800 border border-green-200'}`}>
              {portalFilter === 'none' ? `🔒 ${active.length - portalCount} no portal login ✕` : `🔑 ${portalCount} portal active${portalFilter === 'active' ? ' ✕' : ''}`}</button>
            {newCount > 0 && <button onClick={() => setOnlyNew(v => !v)} className={`ml-2 text-xs font-semibold px-2 py-0.5 rounded-full ${onlyNew ? 'bg-amber-500 text-white' : 'bg-amber-100 text-amber-800'}`}>{newCount} new registration{newCount > 1 ? 's' : ''}{onlyNew ? ' ✕' : ''}</button>}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3 flex-wrap">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              className="input pl-9 w-56"
              placeholder="Search name, TIN, mobile..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <button onClick={() => setRegOpen(true)} className="btn-secondary" title="Send a link so the client fills in their own details">
            <Link2 size={16} /> Registration link
          </button>
          <button onClick={openAdd} className="btn-primary">
            <Plus size={16} /> Add Client
          </button>
        </div>
      </div>

      {/* V60: pinned + label filters */}
      <div className="flex items-center gap-1.5 flex-wrap -mt-2">
        <button onClick={() => setFlagFilter(f => (f === 'pinned' ? '' : 'pinned'))}
          className={`text-xs font-semibold px-2.5 py-1 rounded-full border inline-flex items-center gap-1 ${flagFilter === 'pinned' ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50'}`}>📌 Pinned {pinnedCount}{flagFilter === 'pinned' ? ' ✕' : ''}</button>
        {labels.map(l => (
          <button key={l.id} onClick={() => setFlagFilter(f => (f === l.id ? '' : l.id))}
            className={`text-xs font-semibold px-2.5 py-1 rounded-full border inline-flex items-center gap-1.5 ${flagFilter === l.id ? `${colorOf(l.color).chip} ring-2 ring-offset-1 ring-gray-400` : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}>
            <span className={`w-2.5 h-2.5 rounded-full ${colorOf(l.color).dot}`} />{l.name} <span className="text-gray-400">{labelCounts[l.id] ?? 0}</span>{flagFilter === l.id ? ' ✕' : ''}</button>
        ))}
        <button onClick={() => setManage(true)} className="text-xs font-semibold px-2.5 py-1 rounded-full text-primary-700 hover:bg-primary-50">🏷️ {labels.length ? 'Edit labels' : 'Create labels'}</button>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-gray-400">Loading...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <User size={40} className="mx-auto text-gray-200 mb-3" />
            <div className="text-gray-400">{search ? 'No clients match your search' : 'No clients yet — add your first one!'}</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <th className="table-th">Client</th>
                  <th className="table-th">TIN</th>
                  <th className="table-th hidden sm:table-cell">NIC</th>
                  <th className="table-th hidden md:table-cell">Mobile</th>
                  <th className="table-th hidden lg:table-cell">Added</th>
                  <th className="table-th">Portal</th>
                  <th className="table-th">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {filtered.map(c => (
                  <tr key={c.id} className={`group cursor-pointer hover:bg-primary-50/50 transition-colors ${flags[c.id]?.pinned_at ? 'bg-amber-50/60 border-l-4 border-l-amber-400' : plans[c.id] ? planStyle(plans[c.id].plan_key).row : ''}`}
                    onClick={(e) => openRow(e, c.id)} onAuxClick={(e) => e.button === 1 && openRow(e, c.id)}>
                    <td className="table-td">
                      <div className="flex items-center gap-3">
                        <PlanAvatar name={c.full_name} plan={plans[c.id]} />
                        <div>
                          <div className="font-semibold text-gray-800 flex items-center gap-1.5 flex-wrap">{c.full_name}
                            {c.client_no && <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary-50 text-primary-700 border border-primary-100">{c.client_no}</span>}
                            <PlanBadge plan={plans[c.id]} compact />
                            {apps[c.id]?.platforms.length > 0 && <span title={`Installed the TaxMate app on ${apps[c.id].platforms.map(p => PLATFORM[p] ?? p).join(', ')}${apps[c.id].last ? ` · last used ${fmtDate(apps[c.id].last)}` : ''}${apps[c.id].push ? ' · notifications on' : ''}`}
                              className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">📱 App{apps[c.id].push ? ' · 🔔' : ''}</span>}
                            {!apps[c.id]?.platforms.length && apps[c.id]?.push && <span title="Phone notifications on (in the browser, app not installed)" className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">🔔</span>}
                            {isNew(c) && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">NEW · {c.registration?.via && c.registration.via !== 'personal link' ? `via ${c.registration.via}` : 'self-registered'}</span>}</div>
                          {flags[c.id]?.pinned_at && flags[c.id]?.pin_note && <div className="text-xs font-medium text-amber-800 flex items-center gap-1">📌 {flags[c.id].pin_note}</div>}
                          <LabelChips ids={flags[c.id]?.label_ids} labels={labels} className="my-0.5" />
                          <div className="text-xs text-gray-400">{c.email ?? '—'}</div>
                          {c.referred_by && <div className="text-[11px] text-purple-700 flex items-center gap-1 mt-0.5"><Gift size={11} /> Referred by {nameOf[c.referred_by] ?? 'a client'}</div>}
                          {hasContact(c) && (
                            <div className={`text-xs mt-0.5 flex items-center gap-1 ${c.contact_preferred ? 'text-primary-700 font-medium' : 'text-gray-500'}`}>
                              <UserRound size={11} /> {contactLabel(c) || 'Contact'}{c.contact_mobile && <> · {c.contact_mobile}</>}{c.contact_preferred && <span title="Coordinate with this person"> ★</span>}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="table-td">
                      <span className="font-mono text-xs bg-gray-100 px-2 py-0.5 rounded">
                        {c.tin ?? '—'}
                      </span>
                      {(ird[c.id]?.pin || ird[c.id]?.ssid) && (
                        <div className="mt-1 text-[10px] font-semibold text-emerald-700 flex items-center gap-0.5" title="RAMIS login details saved (encrypted)">🔑 {ird[c.id]?.pin ? 'PIN' : ''}{ird[c.id]?.pin && ird[c.id]?.ssid ? ' + ' : ''}{ird[c.id]?.ssid ? 'SSID' : ''}</div>
                      )}
                    </td>
                    <td className="table-td hidden sm:table-cell text-gray-600">{c.nic ?? '—'}</td>
                    <td className="table-td hidden md:table-cell text-gray-600">{c.mobile ?? '—'}</td>
                    <td className="table-td hidden lg:table-cell text-gray-400 text-xs">{fmtDate(c.created_at)}</td>
                    <td className="table-td">
                      {c.profile_id
                        ? <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700">Active</span>
                        : <Link to={`/admin/clients/${c.id}`} className="text-xs text-primary-600 hover:underline">Invite</Link>}
                    </td>
                    <td className="table-td">
                      <FlagButtons clientId={c.id} name={c.full_name} flag={flags[c.id]} labels={labels} onChange={putFlag} onManage={() => setManage(true)} />
                      <Link
                        to={`/admin/clients/${c.id}`}
                        className="ml-1 text-primary-600 hover:text-primary-800 text-xs font-semibold hover:underline"
                      >
                        View <span className="inline-block transition-transform group-hover:translate-x-0.5">→</span>
                      </Link>
                      {c.archived_at
                        ? <button onClick={() => restore(c)} title="Restore" className="ml-3 text-xs text-green-700 hover:underline inline-flex items-center gap-1"><RotateCcw size={12} /> Restore</button>
                        : null}
                      <button onClick={() => setRemoving(c)} title="Archive or delete" className="ml-2 p-1 rounded-md text-gray-300 hover:text-red-600 hover:bg-red-50 align-middle"><Trash2 size={14} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {manage && <ManageLabels labels={labels} counts={labelCounts} onClose={() => setManage(false)} onChange={async () => { await reloadLabels(); setFlags(await loadFlags().catch(() => flags)); }} />}
      {removing && <DeleteClientDialog client={removing} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); loadClients(); }} />}
      {regOpen && <RegistrationLinks onClose={() => { setRegOpen(false); loadClients(); }} />}

      {/* Add Client Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b">
              <h3 className="font-bold text-primary-800">Add New Client</h3>
              <button onClick={closeModal} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
            </div>
            <form onSubmit={save} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Full Name *</label>
                  <input className="input" placeholder="Nimal Perera" value={form.full_name}
                    onChange={e => setForm({...form, full_name: e.target.value})} required />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">TIN</label>
                  <input className="input" placeholder="123456789-0000" value={form.tin}
                    onChange={e => setForm({...form, tin: e.target.value})} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">NIC</label>
                  <input className="input" placeholder="123456789V" value={form.nic}
                    onChange={e => setForm({...form, nic: e.target.value})} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Email</label>
                  <input className="input" type="email" placeholder="email@example.com" value={form.email}
                    onChange={e => setForm({...form, email: e.target.value})} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Mobile</label>
                  <input className="input" placeholder="07X XXXXXXX" value={form.mobile}
                    onChange={e => setForm({...form, mobile: e.target.value})} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Employer</label>
                  <input className="input" placeholder="Company / Organization" value={form.employer}
                    onChange={e => setForm({...form, employer: e.target.value})} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Address</label>
                  <textarea className="input resize-none" rows={2} placeholder="Full address..." value={form.address}
                    onChange={e => setForm({...form, address: e.target.value})} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Resident Status</label>
                  <select className="input" value={form.resident_status}
                    onChange={e => setForm({...form, resident_status: e.target.value})}>
                    <option value="resident">Resident Individual</option>
                    <option value="nrcitizen">Non-Resident Citizen</option>
                    <option value="nonresident">Non-Resident</option>
                  </select>
                </div>
              </div>
              <ContactPersonFields form={form} setForm={setForm} />
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={closeModal} className="btn-secondary flex-1 justify-center">Cancel</button>
                <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                  {saving ? 'Saving...' : 'Add Client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
