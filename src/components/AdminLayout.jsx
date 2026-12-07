import { Suspense, useEffect, useState } from 'react';
import PageLoader from './PageLoader';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { logActivity } from '../lib/activity';
import { useUnreadMessages } from '../lib/messages';
import MobileDrawer from './MobileDrawer';
import QuickClientSearch from './QuickClientSearch';
import { supabase } from '../lib/supabase';
import { loadPayFlag } from '../lib/share';
import {
  LayoutDashboard, Users, Calculator, FileText, Receipt,
  Bell, Settings, LogOut, Menu, X, ChevronRight,
  MessageSquarePlus, Megaphone, Landmark, CalendarDays, MessageCircle, Activity, CreditCard, CalendarCheck, Crown, Hash, ListTree, Wallet, ListChecks, KanbanSquare, BookUser, BookOpen,
  ChevronDown, ClipboardList, Coins, Wrench, Cog,
} from 'lucide-react';

const nav = [
  { to: '/admin', icon: LayoutDashboard, label: 'Dashboard', end: true },
  { to: '/admin/clients', icon: Users, label: 'Clients' },
  { to: '/admin/work', icon: KanbanSquare, label: 'Work Board' },
  { to: '/admin/contacts', icon: BookUser, label: 'Contacts', badge: true },
  { to: '/admin/calculator', icon: Calculator, label: 'IIT Calculator' },
  { to: '/admin/tax-returns', icon: FileText, label: 'Tax Returns' },
  { to: '/admin/doc-checklist', icon: ListChecks, label: 'Docs Checklist' },
  { to: '/admin/tax-payments', icon: Wallet, label: 'Tax Payments Due' },
  { to: '/admin/vat', icon: FileText, label: 'VAT Invoicing', owner: true },
  { to: '/admin/assets', icon: Landmark, label: 'Assets & Liabilities' },
  { to: '/admin/calendar', icon: CalendarDays, label: 'Tax Calendar' },
  { to: '/admin/ird-codes', icon: Hash, label: 'IRD Payment Codes' },
  { to: '/admin/activity-codes', icon: ListTree, label: 'RAMIS Activity Codes' },
  { to: '/admin/invoices', icon: Receipt, label: 'Invoices' },
  { to: '/admin/payments', icon: CreditCard, label: 'Payments' },
  { to: '/admin/subscriptions', icon: Crown, label: 'Subscriptions', owner: true },
  { to: '/admin/books', icon: BookOpen, label: 'Books Users', owner: true },   // V94
  { to: '/admin/service-requests', icon: CalendarCheck, label: 'Service Requests' },
  { to: '/admin/requests', icon: MessageSquarePlus, label: 'Update Requests' },
  { to: '/admin/updates', icon: Megaphone, label: 'Tax Updates' },
  { to: '/admin/activity', icon: Activity, label: 'Activity & Users', owner: true },
  { to: '/admin/settings', icon: Settings, label: 'Settings', owner: true },
];

// V101: the menu in groups — a group opens to show its pages (Dashboard and Work Board stay on their own)
const GROUPS = [
  { key: 'clients', icon: Users, label: 'Clients & Requests', si: 'ගනුදෙනුකරුවන්', items: ['/admin/clients', '/admin/contacts', '/admin/service-requests', '/admin/requests'] },
  { key: 'tax', icon: ClipboardList, label: 'Tax Work', si: 'බදු වැඩ', items: ['/admin/tax-returns', '/admin/calculator', '/admin/doc-checklist', '/admin/tax-payments', '/admin/assets'] },
  { key: 'billing', icon: Coins, label: 'Billing & Sales', si: 'බිල්පත් / ආදායම', items: ['/admin/invoices', '/admin/payments', '/admin/subscriptions', '/admin/books', '/admin/vat'] },
  { key: 'info', icon: Wrench, label: 'Tax Info & Tools', si: 'බදු තොරතුරු', items: ['/admin/calendar', '/admin/ird-codes', '/admin/activity-codes', '/admin/updates'] },
  { key: 'admin', icon: Cog, label: 'Admin', si: 'පාලනය', items: ['/admin/activity', '/admin/settings'] },
];
const GROUP_KEY = 'tm_admin_menu_open';
const isOn = (to, path) => path === to || path.startsWith(`${to}/`);

export default function AdminLayout() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const unread = useUnreadMessages('admin');
  // "online now" for staff too (no page-view logging for admins)
  useEffect(() => { loadPayFlag(supabase); }, []);   // V67: invoice messages mention online payment when PayHere is on
  useEffect(() => {
    logActivity('ping', '/admin');
    const t = setInterval(() => { if (document.visibilityState === 'visible') logActivity('ping', '/admin'); }, 60000);
    return () => clearInterval(t);
  }, []);

  // V101: which menu groups are open (remembered on this device); the group of the page you are on is always open
  const loc = useLocation();
  const [openGroups, setOpenGroups] = useState(() => { try { return JSON.parse(localStorage.getItem(GROUP_KEY) || '[]'); } catch { return []; } });
  const toggleGroup = (k) => setOpenGroups((g) => {
    const next = g.includes(k) ? g.filter((x) => x !== k) : [...g, k];
    try { localStorage.setItem(GROUP_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  const [closedHere, setClosedHere] = useState(null);   // the current page's group, closed by hand
  useEffect(() => { setClosedHere(null); }, [loc.pathname]);
  const visible = nav.filter((n) => !n.owner || profile?.staff_level !== 'staff');

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const Sidebar = ({ mobile = false }) => (
    <div className={`flex flex-col h-full min-h-0 ${mobile ? '' : 'w-56 lg:w-64'}`}>
      {/* Logo */}
      <div className="px-5 py-5 border-b border-primary-700">
        <div className="text-2xl font-black text-white">
          Tax<span className="text-gold-500">Mate</span>
        </div>
        <div className="text-primary-300 text-xs mt-0.5">Admin Portal</div>
      </div>

      {/* Nav */}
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
                <button type="button" onClick={() => (here ? setClosedHere(isOpen ? g.key : null) : toggleGroup(g.key))} aria-expanded={isOpen} aria-controls={`amenu-${g.key}`}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-all ${here && !isOpen ? 'bg-primary-700 text-white' : here ? 'text-white' : 'text-primary-200 hover:bg-primary-700 hover:text-white'}`}>
                  <G size={17} />
                  <span className="min-w-0 flex-1 leading-tight">{g.label}<span className="block text-[10px] font-normal text-primary-400">{g.si}</span></span>
                  {dot && !isOpen && <span className="text-[10px] font-black bg-red-500 text-white rounded-full px-1.5 min-w-[18px] text-center">{unread}</span>}
                  <ChevronDown size={15} className={`flex-shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen && <div id={`amenu-${g.key}`} className="mt-0.5 ml-5 space-y-0.5 border-l border-primary-600/60">{items.map((n) => link(n, true))}</div>}
              </div>
            );
          }
          return out;
        })()}
      </nav>

      {/* User */}
      <div className="p-3 border-t border-primary-700">
        <div className="flex items-center gap-3 px-3 py-2 mb-1">
          <div className="w-8 h-8 rounded-full bg-gold-500 flex items-center justify-center text-primary-900 font-bold text-sm flex-shrink-0">
            {profile?.full_name?.[0] ?? 'A'}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-white text-xs font-semibold truncate">{profile?.full_name ?? 'Admin'}</div>
            <div className="text-primary-400 text-xs">{profile?.staff_level === 'staff' ? 'Staff' : 'Administrator'}</div>
          </div>
        </div>
        <button
          onClick={handleSignOut}
          className="flex items-center gap-2 text-primary-300 hover:text-white text-xs px-3 py-1.5 rounded-lg hover:bg-primary-700 w-full transition-colors"
        >
          <LogOut size={14} />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex flex-col bg-primary-800 flex-shrink-0">
        <Sidebar />
      </aside>

      {/* Mobile menu — slides in (swipe from the left edge or tap ☰) */}
      <MobileDrawer open={open} setOpen={setOpen}>
        <div className="absolute top-4 right-4 z-10" style={{ marginTop: 'env(safe-area-inset-top)' }}>
          <button onClick={() => setOpen(false)} className="text-primary-300 hover:text-white p-1" aria-label="Close menu">
            <X size={20} />
          </button>
        </div>
        <Sidebar mobile />
      </MobileDrawer>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="bg-white border-b border-gray-100 px-4 py-3 flex items-center gap-3 flex-shrink-0">
          <button
            onClick={() => setOpen(true)}
            className="md:hidden text-gray-500 hover:text-gray-700"
          >
            <Menu size={20} />
          </button>
          {/* V83: quick client search, on the same line as the date */}
          <div className="flex min-w-0 flex-1"><QuickClientSearch /></div>
          <div className="text-xs text-gray-500 hidden md:block whitespace-nowrap">
            {new Date().toLocaleDateString('en-LK', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <Suspense fallback={<PageLoader />}><Outlet /></Suspense>
        </main>
      </div>
    </div>
  );
}
