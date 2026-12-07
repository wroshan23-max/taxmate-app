import { Suspense, useEffect, useState } from 'react';
import PageLoader from './PageLoader';
import { supabase, FAMILY_AS, switchFamily } from '../lib/supabase';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { logActivity } from '../lib/activity';
import { useUnreadMessages } from '../lib/messages';
import { useAuth } from '../contexts/AuthContext';
import {
  LayoutDashboard, Calculator, FileText, Receipt,
  LogOut, Menu, X, User, Bell, Megaphone, Landmark, Percent, Wallet, CalendarDays, Gift, FolderLock, MessageCircle, ShieldCheck,
  Zap, CalendarCheck, Globe, Crown, Hash, Users, Eye, ListTree, UsersRound, Package, Store, BookOpen,
  ChevronDown, ClipboardList, Coins, Wrench, ShoppingBag, CircleUser,
} from 'lucide-react';
import { websiteUrl } from '../lib/firm';
import NotificationBell from './NotificationBell';
import MobileDrawer from './MobileDrawer';
import { PlanAvatar, PlanBadge } from './PlanBadge';
import { myActivePlan, myPayrollAccess, planStyle } from '../lib/plans';
import TempPasswordPrompt from './TempPasswordPrompt';   // V86

// V94: what a Books-only user (signed up at /books) sees
const BOOKS_ONLY_NAV = ['/client/books', '/client/invoices', '/client/profile', '/client/security'];

const nav = [
  { to: '/client', icon: LayoutDashboard, label: 'Dashboard', end: true },
  { to: '/client/family', icon: UsersRound, label: 'My Family', feature: 'family' },
  { to: '/client/calculations', icon: Calculator, label: 'My Calculations' },
  { to: '/client/quick-tax', icon: Zap, label: 'Quick Tax Check', feature: 'quick_tax' },
  { to: '/client/tax-calculator', icon: Percent, label: 'Tax Calculator', feature: 'tax_calculator' },
  { to: '/client/books', icon: BookOpen, label: 'TaxMate Books', feature: 'books_menu' },   // V88
  { to: '/client/income', icon: Wallet, label: 'Monthly Income', feature: 'income_sheets' },
  { to: '/client/business', icon: Store, label: 'Business Accounts', feature: 'business_accounts' },
  { to: '/client/calendar', icon: CalendarDays, label: 'Tax Calendar', feature: 'tax_calendar' },
  { to: '/client/ird-codes', icon: Hash, label: 'IRD Payment Codes', feature: 'ird_codes' },
  { to: '/client/activity-codes', icon: ListTree, label: 'Activity Codes', feature: 'activity_codes' },
  { to: '/client/invite', icon: Gift, label: 'Invite Friends', feature: 'referrals', own: true },
  { to: '/client/packages', icon: Package, label: 'Tax Packages', feature: 'packages' },
  { to: '/client/services', icon: CalendarCheck, label: 'Book a Service', feature: 'services' },
  { to: '/client/plan', icon: Crown, label: 'My Plan', feature: 'plans' },
  { to: '/client/payroll', icon: Users, label: 'Payroll', feature: 'payroll' },
  { to: '/client/vat', icon: Receipt, label: 'VAT Invoices', feature: 'vat' },
  { to: '/client/documents', icon: FolderLock, label: 'My Documents', feature: 'documents' },
  { to: '/client/tax-returns', icon: FileText, label: 'Tax Returns' },
  { to: '/client/assets', icon: Landmark, label: 'Assets & Liabilities' },
  { to: '/client/invoices', icon: Receipt, label: 'My Bills' },   // V100: was "Invoices" (TaxMate's bills to the client)
  { to: '/client/updates', icon: Megaphone, label: 'Tax Updates' },
  { to: '/client/profile', icon: User, label: 'My Profile' },
  { to: '/client/security', icon: ShieldCheck, label: 'Security', own: true },
];

// V100: the menu in groups — a group opens to show its pages (Dashboard stays on its own)
const GROUPS = [
  { key: 'tax', icon: ClipboardList, label: 'My Tax', si: 'මගේ බදු', items: ['/client/tax-returns', '/client/calculations', '/client/assets', '/client/documents', '/client/calendar'] },
  { key: 'money', icon: Coins, label: 'Money & Records', si: 'මුදල් / ගිණුම්', items: ['/client/books', '/client/income', '/client/business', '/client/vat', '/client/payroll'] },
  { key: 'tools', icon: Wrench, label: 'Tax Tools', si: 'මෙවලම්', items: ['/client/quick-tax', '/client/tax-calculator', '/client/ird-codes', '/client/activity-codes', '/client/updates'] },
  { key: 'services', icon: ShoppingBag, label: 'Services & Payments', si: 'සේවා / ගෙවීම්', items: ['/client/invoices', '/client/plan', '/client/packages', '/client/services', '/client/invite'] },
  { key: 'account', icon: CircleUser, label: 'My Account', si: 'මගේ ගිණුම', items: ['/client/profile', '/client/family', '/client/security'] },
];
const GROUP_KEY = 'tm_client_menu_open';
const isOn = (to, path) => path === to || path.startsWith(`${to}/`);

export default function ClientLayout() {
  const { profile, signOut, viewAs } = useAuth();
  const navigate = useNavigate();
  // Features switched on by TaxMate (Tax Calculator on/off, Monthly Income sheet enabled)
  const [features, setFeatures] = useState({ quick_tax: true, tax_calculator: true, tax_calendar: true, ird_codes: true, activity_codes: true, reminders: true, referrals: true, documents: true, return_tracker: true, messages: true, services: true, summary_letters: true, plans: true, tax_reviews: true, income_sheets: 0, loaded: false });
  useEffect(() => {
    supabase.rpc('my_portal_features').then(({ data }) => { if (data) setFeatures({ ...data, loaded: true }); else setFeatures(f => ({ ...f, loaded: true })); });
  }, [profile?.id]);
  // Active monthly plan → member look (sidebar avatar, header badge, dashboard)
  const [plan, setPlan] = useState(null);
  useEffect(() => { if (profile?.id) myActivePlan().then(setPlan).catch(() => {}); }, [profile?.id]);
  // Payroll menu: plan includes it or the add-on is active
  const [payrollOn, setPayrollOn] = useState(false);
  useEffect(() => { if (profile?.id) myPayrollAccess().then(a => setPayrollOn(!!a?.on)).catch(() => {}); }, [profile?.id]);
  // V55: family — main applicant can switch to a member (this tab only)
  const [fam, setFam] = useState(null);
  useEffect(() => { if (profile?.id && !viewAs) supabase.rpc('my_family').then(({ data }) => setFam(data ?? null)); }, [profile?.id, viewAs]);
  const members = fam?.members ?? [];
  // V64: VAT Invoice menu — when the business has (or had) the add-on
  const [vatOn, setVatOn] = useState(false);
  useEffect(() => { if (profile?.id) supabase.rpc('vi_my_workspaces').then(({ data }) => setVatOn((data || []).some(w => w.role === 'owner' && w.status !== 'none'))); }, [profile?.id]);
  const feats = { ...features, activity_codes: features.activity_codes ?? features.ird_codes, payroll: payrollOn, family: members.length > 0, vat: vatOn, books_menu: !!(features.books || features.books_data) };
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  // V94: signed up at /books (not a tax client) → a short menu that opens on Books
  const booksOnly = !!features.books_only && !FAMILY_AS;
  useEffect(() => { if (booksOnly && loc.pathname.replace(/\/$/, '') === '/client') navigate('/client/books', { replace: true }); }, [booksOnly, loc.pathname, navigate]);
  const unread = useUnreadMessages('client', features.messages !== false);
  // V55: links like /client/invoices?member=<id> (main applicant's notifications) open that member
  useEffect(() => {
    const m = new URLSearchParams(loc.search).get('member');
    if (m && !viewAs) switchFamily(m === 'self' ? null : m, loc.pathname);
  }, [loc.search, loc.pathname, viewAs]);
  // usage stats for TaxMate (page opened + "online now" heartbeat)
  useEffect(() => { logActivity('view', loc.pathname); }, [loc.pathname]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') logActivity('ping'); }, 60000);
    return () => clearInterval(t);
  }, []);

  // V100: which menu groups are open (remembered on this device); the group of the page you are on is always open
  const [openGroups, setOpenGroups] = useState(() => { try { return JSON.parse(localStorage.getItem(GROUP_KEY) || '[]'); } catch { return []; } });
  const toggleGroup = (k) => setOpenGroups((g) => {
    const next = g.includes(k) ? g.filter((x) => x !== k) : [...g, k];
    try { localStorage.setItem(GROUP_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  const [closedHere, setClosedHere] = useState(null);   // the current page's group, closed by hand
  useEffect(() => { setClosedHere(null); }, [loc.pathname]);
  const visible = nav.filter(n => (!n.feature || feats[n.feature]) && !(n.own && FAMILY_AS) && (!booksOnly || BOOKS_ONLY_NAV.includes(n.to)));

  const handleSignOut = async () => {
    await signOut();
    if (!viewAs) navigate('/login');
  };

  const Sidebar = () => (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 py-5 border-b border-primary-700">
        <div className="text-2xl font-black text-white">
          Tax<span className="text-gold-500">Mate</span>
        </div>
        <div className="text-primary-300 text-xs mt-0.5">{booksOnly ? 'TaxMate Books' : 'Client Portal'}</div>
      </div>

      <nav className="flex-1 min-h-0 py-3 space-y-0.5 overflow-y-auto overscroll-contain px-2">
        {(() => {
          const link = ({ to, icon: Icon, label, end, badge }, sub) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg text-sm font-medium transition-all ${sub ? 'pl-9 pr-3 py-2' : 'px-3 py-2.5'} ${
                  isActive
                    ? 'bg-gold-500 text-primary-900 font-semibold'
                    : 'text-primary-200 hover:bg-primary-700 hover:text-white'
                }`
              }
            >
              <Icon size={sub ? 15 : 17} />
              <span className="flex-1">{label}</span>
              {badge && unread > 0 && <span className="text-[10px] font-black bg-red-500 text-white rounded-full px-1.5 min-w-[18px] text-center">{unread}</span>}
            </NavLink>
          );
          // Books-only users: their short menu stays flat
          if (booksOnly) return visible.map((n) => link(n, false));
          const inGroup = new Set(GROUPS.flatMap((g) => g.items));
          const out = visible.filter((n) => !inGroup.has(n.to)).map((n) => link(n, false));
          for (const g of GROUPS) {
            const items = g.items.map((to) => visible.find((n) => n.to === to)).filter(Boolean);
            if (!items.length) continue;
            if (items.length === 1) { out.push(link(items[0], false)); continue; }
            const here = items.some((n) => isOn(n.to, loc.pathname));
            const isOpen = here ? closedHere !== g.key : openGroups.includes(g.key);
            const G = g.icon;
            const dot = items.some((n) => n.badge) && unread > 0;
            out.push(
              <div key={g.key}>
                <button type="button" onClick={() => (here ? setClosedHere(isOpen ? g.key : null) : toggleGroup(g.key))} aria-expanded={isOpen} aria-controls={`menu-${g.key}`}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-all ${here && !isOpen ? 'bg-primary-700 text-white' : here ? 'text-white' : 'text-primary-200 hover:bg-primary-700 hover:text-white'}`}>
                  <G size={17} />
                  <span className="min-w-0 flex-1 leading-tight">{g.label}<span className="block text-[10px] font-normal text-primary-400">{g.si}</span></span>
                  {dot && !isOpen && <span className="h-2 w-2 rounded-full bg-red-500" />}
                  <ChevronDown size={15} className={`flex-shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen && <div id={`menu-${g.key}`} className="mt-0.5 space-y-0.5 border-l border-primary-600/60 ml-5">{items.map((n) => link(n, true))}</div>}
              </div>
            );
          }
          return out;
        })()}
      </nav>

      <div className="p-3 border-t border-primary-700">
        <NavLink to={booksOnly ? '/client/books?tab=plan' : '/client/plan'} onClick={() => setOpen(false)} title={plan ? `${plan.plan_name} plan` : undefined}
          className={`flex items-center gap-3 px-3 py-2 mb-1 rounded-xl ${plan && planStyle(plan.plan_key).tier >= 3 ? 'bg-gradient-to-r from-white/10 to-transparent ring-1 ring-white/10' : ''}`}>
          <PlanAvatar name={profile?.full_name || 'C'} plan={plan} plain="bg-gold-500 text-primary-900" />
          <div className="flex-1 min-w-0">
            <div className="text-white text-xs font-semibold truncate">{profile?.full_name ?? 'Client'}</div>
            {plan
              ? <div className={`text-xs font-semibold truncate ${plan.plan_key === 'premium' ? 'text-gold-400' : 'text-primary-200'}`}>{planStyle(plan.plan_key).emoji} {plan.plan_name} member</div>
              : <div className="text-primary-400 text-xs">{booksOnly ? 'Books account' : 'Client Account'}</div>}
          </div>
        </NavLink>
        <button
          onClick={handleSignOut}
          className="flex items-center gap-2 text-primary-300 hover:text-white text-xs px-3 py-1.5 rounded-lg hover:bg-primary-700 w-full transition-colors"
        >
          {viewAs ? <><Eye size={14} /> Exit preview</> : <><LogOut size={14} /> Sign Out</>}
        </button>
        <a href={websiteUrl()} target="_blank" rel="noreferrer"
          className="flex items-center gap-2 text-primary-300 hover:text-white text-xs px-3 py-1.5 rounded-lg hover:bg-primary-700 w-full transition-colors">
          <Globe size={14} />
          TaxMate website
        </a>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      <TempPasswordPrompt profile={profile} />
      <aside className="hidden md:flex flex-col w-56 lg:w-64 bg-primary-800 flex-shrink-0">
        <Sidebar />
      </aside>

      {/* Mobile menu — slides in (swipe from the left edge or tap ☰) */}
      <MobileDrawer open={open} setOpen={setOpen}>
        <div className="absolute top-4 right-4 z-10" style={{ marginTop: 'env(safe-area-inset-top)' }}>
          <button onClick={() => setOpen(false)} className="text-primary-300 hover:text-white p-1" aria-label="Close menu">
            <X size={20} />
          </button>
        </div>
        <Sidebar />
      </MobileDrawer>

      <div className="flex-1 flex flex-col overflow-hidden">
        {viewAs && (
          <div className="bg-amber-400 text-amber-950 px-4 py-2 text-xs sm:text-sm flex items-center gap-2 flex-shrink-0 shadow-sm" role="status">
            <Eye size={16} className="flex-shrink-0" />
            <span className="flex-1 min-w-0">
              <b>Preview</b> — you are seeing the portal as <b>{profile?.full_name}</b>{profile?.client_no ? ` (${profile.client_no})` : ''}.
              <span className="hidden sm:inline"> Read only: nothing can be changed or sent here.</span>
            </span>
            <button onClick={handleSignOut} className="flex-shrink-0 font-semibold bg-amber-950 text-amber-50 hover:bg-amber-900 rounded-lg px-3 py-1">Exit preview</button>
          </div>
        )}
        {FAMILY_AS && profile?.family && (
          <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-4 py-2 text-xs sm:text-sm flex items-center gap-2 flex-shrink-0 shadow-sm" role="status">
            <UsersRound size={16} className="flex-shrink-0" />
            <span className="flex-1 min-w-0">
              You are managing <b>{profile.full_name}</b>{profile.family.relation ? ` (${profile.family.relation})` : ''}{profile.client_no ? ` · ${profile.client_no}` : ''}.
              <span className="hidden sm:inline"> Everything here is for {profile.full_name.split(' ')[0]}.</span>
            </span>
            <button onClick={() => switchFamily(null, '/client/family')} className="flex-shrink-0 font-semibold bg-white text-emerald-800 hover:bg-emerald-50 rounded-lg px-3 py-1">Back to my account</button>
          </div>
        )}
        <header className="bg-white border-b border-gray-100 px-4 py-3 flex items-center gap-3 flex-shrink-0">
          <button onClick={() => setOpen(true)} className="md:hidden text-gray-500 hover:text-gray-700 relative">
            <Menu size={20} />
          </button>
          <div className="md:hidden text-lg font-black text-primary-700">
            Tax<span className="text-gold-500">Mate</span>
          </div>
          <div className="flex-1" />
          {members.length > 0 && (
            <select value={FAMILY_AS ?? ''} onChange={e => switchFamily(e.target.value || null, '/client')} title="Switch family member"
              className="text-xs sm:text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700 max-w-[11rem] sm:max-w-[14rem]" aria-label="Family member">
              <option value="">👤 {fam?.me?.full_name?.split(' ')[0] ?? 'Me'} (me)</option>
              {members.map(m => <option key={m.id} value={m.id}>👪 {m.full_name}{m.relation ? ` · ${m.relation}` : ''}</option>)}
            </select>
          )}
          <NotificationBell />
          {features.messages !== false && (
            <NavLink to="/client/messages" title="Messages" className="relative p-2 rounded-lg text-gray-500 hover:bg-gray-100">
              <MessageCircle size={19} />
              {unread > 0 && <span className="absolute top-0.5 right-0.5 text-[9px] font-black bg-red-500 text-white rounded-full px-1 min-w-[15px] text-center">{unread}</span>}
            </NavLink>
          )}
          <div className="text-xs text-gray-500 hidden sm:block">
            Welcome, {profile?.full_name?.split(' ')[0] ?? 'Client'}
          </div>
          {plan && <NavLink to="/client/plan" title="My Plan"><PlanBadge plan={plan} compact /></NavLink>}
        </header>

        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <Suspense fallback={<PageLoader />}><Outlet context={{ ...feats, myPlan: plan }} /></Suspense>
        </main>
      </div>
    </div>
  );
}
