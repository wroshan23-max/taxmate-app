import { Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { lazyPage, whenIdle } from './lib/lazyPage';
import { trackVisit } from './lib/visits';
import { isStandalone, logAppOpen } from './lib/pwa';
import { syncPush } from './lib/push';
import { VIEW_AS, exitViewAs } from './lib/supabase';
import { useAuth } from './contexts/AuthContext';
import Login from './pages/Login';
import { MfaChallengeScreen, MfaSetupScreen } from './components/TwoFactor';
import { useSettings } from './contexts/SettingsContext';
import AdminLayout from './components/AdminLayout';
import ClientLayout from './components/ClientLayout';

// Pages load on demand (smaller first download on phones). lazyPage() also lets us preload.
const SharedDocument = lazyPage(() => import('./pages/SharedDocument'));
const SharedFiles = lazyPage(() => import('./pages/SharedFiles'));
const SharedTaxNotice = lazyPage(() => import('./pages/SharedTaxNotice'));
const SharedInvoice = lazyPage(() => import('./pages/SharedInvoice'));
const SignEngagement = lazyPage(() => import('./pages/SignEngagement'));
const ClientEngagement = lazyPage(() => import('./pages/client/ClientEngagement'));
const ClientPackages = lazyPage(() => import('./pages/client/ClientPackages'));
const ClientBusiness = lazyPage(() => import('./pages/client/ClientBusiness'));   // V76
const ClientBooks = lazyPage(() => import('./pages/client/ClientBooks'));   // V88
const VatWorkspace = lazyPage(() => import('./pages/VatWorkspace'));
const ClientVat = lazyPage(() => import('./pages/client/ClientVat'));
const VatInvoicing = lazyPage(() => import('./pages/admin/VatInvoicing'));
const Register = lazyPage(() => import('./pages/Register'));
const Activity = lazyPage(() => import('./pages/admin/Activity'));
const ClientMessages = lazyPage(() => import('./pages/client/ClientMessages'));
const ClientSecurity = lazyPage(() => import('./pages/client/ClientSecurity'));
const Settings = lazyPage(() => import('./pages/admin/Settings'));
const Dashboard = lazyPage(() => import('./pages/admin/Dashboard'));
const Clients = lazyPage(() => import('./pages/admin/Clients'));
const ClientDetail = lazyPage(() => import('./pages/admin/ClientDetail'));
const Calculator = lazyPage(() => import('./pages/admin/Calculator'));
const TaxReturns = lazyPage(() => import('./pages/admin/TaxReturns'));
const TaxPaymentsDuePage = lazyPage(() => import('./pages/admin/TaxPaymentsDuePage'));
const Invoices = lazyPage(() => import('./pages/admin/Invoices'));
const UpdateRequests = lazyPage(() => import('./pages/admin/UpdateRequests'));
const TaxUpdates = lazyPage(() => import('./pages/admin/TaxUpdates'));
const AssetStatements = lazyPage(() => import('./pages/admin/AssetStatements'));
const ClientAssets = lazyPage(() => import('./pages/client/ClientAssets'));
const ClientTaxCalculator = lazyPage(() => import('./pages/client/ClientTaxCalculator'));
const ClientIncome = lazyPage(() => import('./pages/client/ClientIncome'));
const ClientInvite = lazyPage(() => import('./pages/client/ClientInvite'));
const ClientDocuments = lazyPage(() => import('./pages/client/ClientDocuments'));
const ClientQuickTax = lazyPage(() => import('./pages/client/ClientQuickTax'));
const PublicCalculator = lazyPage(() => import('./pages/PublicCalculator'));
const PublicIrdCodes = lazyPage(() => import('./pages/PublicIrdCodes'));
const PublicActivityCodes = lazyPage(() => import('./pages/PublicActivityCodes'));
const IrdCodes = lazyPage(() => import('./pages/admin/IrdCodes'));
const ActivityCodes = lazyPage(() => import('./pages/admin/ActivityCodes'));
const ClientIrdCodes = lazyPage(() => import('./pages/client/ClientIrdCodes'));
const ClientFamily = lazyPage(() => import('./pages/client/ClientFamily'));
const ClientActivityCodes = lazyPage(() => import('./pages/client/ClientActivityCodes'));
const VerifyLetter = lazyPage(() => import('./pages/VerifyLetter'));
const AdminPayments = lazyPage(() => import('./pages/admin/Payments'));
const AdminSubscriptions = lazyPage(() => import('./pages/admin/Subscriptions'));
const AdminBooksUsers = lazyPage(() => import('./pages/admin/BooksUsers'));   // V94
const BooksLanding = lazyPage(() => import('./pages/BooksLanding'));   // V94 public sign-up
const BooksJoin = lazyPage(() => import('./pages/BooksJoin'));   // V95 family invite
const VerifyEmail = lazyPage(() => import('./pages/VerifyEmail'));   // V98 confirm email
const ClientPlan = lazyPage(() => import('./pages/client/ClientPlan'));
const ClientPayroll = lazyPage(() => import('./pages/client/ClientPayroll'));
const ServiceRequests = lazyPage(() => import('./pages/admin/ServiceRequests'));
const ContactsHub = lazyPage(() => import('./pages/admin/ContactsHub'));   // V75: phone book + groups + broadcast + Call Log + Messages
const DocChecklistBoard = lazyPage(() => import('./pages/admin/DocChecklistBoard'));
const WorkBoard = lazyPage(() => import('./pages/admin/WorkBoard'));
const ClientServices = lazyPage(() => import('./pages/client/ClientServices'));
const TaxCalendar = lazyPage(() => import('./pages/TaxCalendar'));
const ClientDashboard = lazyPage(() => import('./pages/client/ClientDashboard'));
const ClientCalculations = lazyPage(() => import('./pages/client/ClientCalculations'));
const ClientTaxReturns = lazyPage(() => import('./pages/client/ClientTaxReturns'));
const ClientInvoices = lazyPage(() => import('./pages/client/ClientInvoices'));
const ClientProfile = lazyPage(() => import('./pages/client/ClientProfile'));
const ClientTaxUpdates = lazyPage(() => import('./pages/client/ClientTaxUpdates'));
const InvitePage = lazyPage(() => import('./pages/AccountLinks').then(m => ({ default: m.InvitePage })));
const ResetPasswordPage = lazyPage(() => import('./pages/AccountLinks').then(m => ({ default: m.ResetPasswordPage })));

// V75 — old addresses (/admin/calls, /admin/messages, push links) → the Contacts hub, keeping ?client= / ?tab= / ?new=
function HubRedirect({ view }) {
  const loc = useLocation();
  const p = new URLSearchParams(loc.search); p.set('view', view);
  return <Navigate replace to={`/admin/contacts?${p.toString()}`} />;
}

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-primary-600">
      <div className="text-center text-white">
        <div className="text-2xl font-black mb-2">
          Tax<span className="text-gold-500">Mate</span>
        </div>
        <div className="text-sm opacity-70">Loading...</div>
      </div>
    </div>
  );
}

// V53: a preview tab that cannot show the client (no portal login / not found)
function ViewAsProblem({ msg }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
      <div className="card p-6 max-w-sm text-center space-y-3">
        <div className="text-3xl">👁</div>
        <div className="font-bold text-primary-800">Can't open the preview</div>
        <p className="text-sm text-gray-500">{msg}</p>
        <button onClick={exitViewAs} className="btn-primary w-full">Back to admin</button>
      </div>
    </div>
  );
}

function ProtectedAdmin({ children }) {
  const { user, isAdmin, loading, needsCode, has2fa, mfa, profile } = useAuth();
  const loc = useLocation();
  if (loading || (user && !mfa.loaded)) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (needsCode) return <MfaChallengeScreen />;
  if (VIEW_AS && profile?.viewAsError) return <ViewAsProblem msg={profile.viewAsError} />;
  if (!isAdmin) return <Navigate to="/client" replace />;
  if (!has2fa) return <MfaSetupScreen />;          // admins must use two-step login
  return children;
}

// V70: pages only a full admin (owner) can open — staff are sent to the dashboard
function OwnerOnly({ children }) {
  const { profile } = useAuth();
  if (profile?.staff_level === 'staff') return <Navigate to="/admin" replace />;
  return children;
}

function ProtectedClient({ children }) {
  const { user, isClient, loading, needsCode, mfa, profile } = useAuth();
  const loc = useLocation();
  if (loading || (user && !mfa.loaded)) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (needsCode) return <MfaChallengeScreen />;
  if (VIEW_AS && profile?.viewAsError) return <ViewAsProblem msg={profile.viewAsError} />;
  if (!isClient) return <Navigate to="/admin" replace />;
  return children;
}

// V64: any signed-in user (team members of a business use only the VAT module)
function ProtectedUser({ children }) {
  const { user, loading, needsCode, mfa } = useAuth();
  const loc = useLocation();
  if (loading || (user && !mfa.loaded)) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (needsCode) return <MfaChallengeScreen />;
  return children;
}

function RootRedirect() {
  const { user, isAdmin, isClient, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (isAdmin) return <Navigate to="/admin" replace />;
  if (isClient) return <Navigate to="/client" replace />;
  return <Navigate to="/login" replace />;
}

// Fetch the pages people open first in the background, so they appear instantly
function Preload() {
  const { user, isAdmin, isClient } = useAuth();
  const { pathname } = useLocation();
  useEffect(() => {
    if (!user) {
      if (pathname === '/login') whenIdle(() => { ClientDashboard.preload(); Dashboard.preload(); });
      return;
    }
    if (isClient) {
      ClientDashboard.preload();
      whenIdle(() => [ClientDocuments, ClientTaxReturns, ClientInvoices, ClientCalculations, ClientMessages].forEach(c => c.preload()));
    }
    if (isAdmin) {
      Dashboard.preload();
      whenIdle(() => [Clients, ClientDetail, TaxReturns, Invoices, Calculator].forEach(c => c.preload()));
    }
  }, [user, isAdmin, isClient, pathname]);
  return null;
}

// Count page views for Activity & Users → Visitors (anonymous; admins are not counted)
function VisitTracker() {
  const { pathname } = useLocation();
  useEffect(() => { trackVisit(pathname); }, [pathname]);
  return null;
}

// V59: count phones that use the installed app; keep this device's notifications linked to whoever is signed in
function AppOpenTracker() {
  const { user, needsCode } = useAuth();
  const uid = needsCode ? null : user?.id ?? null;
  useEffect(() => {
    if (VIEW_AS) return;
    if (isStandalone()) logAppOpen('open');
    if (uid) syncPush();
  }, [uid]);
  return null;
}

export default function App() {
  useSettings();   // re-render pages when firm / invoice settings load or change
  return (
    <Suspense fallback={<LoadingScreen />}>
    <Preload />
    <VisitTracker />
    <AppOpenTracker />
    <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/login" element={<Login />} />
      {/* Public: one document shared by secure link (WhatsApp / email) */}
      <Route path="/share/:token" element={<SharedDocument />} />
      {/* Public (V61): client documents behind a link + password */}
      <Route path="/d/:token" element={<SharedFiles />} />
      {/* Public (V63): APIT / instalment payment notice */}
      <Route path="/notice/:token" element={<SharedTaxNotice />} />
      {/* V64: customer page of a VAT invoice / note (secure, expiring link) */}
      <Route path="/i/:token" element={<SharedInvoice />} />
      <Route path="/e/:token" element={<SignEngagement />} />
      {/* V64: VAT Invoice for team members of a business */}
      <Route path="/vat" element={<ProtectedUser><VatWorkspace /></ProtectedUser>} />
      {/* Public: create password from an invite / reset link */}
      <Route path="/invite/:token" element={<InvitePage />} />
      <Route path="/reset/:token" element={<ResetPasswordPage />} />
      {/* Public: new client fills in their own details from a one-time link */}
      <Route path="/register/:token" element={<Register />} />
      {/* Public: reusable link for Facebook / flyers (e.g. /join/fb) */}
      <Route path="/join/:code" element={<Register />} />
      <Route path="/calculator" element={<PublicCalculator />} />
      <Route path="/books" element={<BooksLanding />} />
      <Route path="/books/join/:token" element={<BooksJoin />} />
      <Route path="/verify-email/:token" element={<VerifyEmail />} />
      <Route path="/ird-codes" element={<PublicIrdCodes />} />
      <Route path="/activity-codes" element={<PublicActivityCodes />} />
      <Route path="/verify/:ref" element={<VerifyLetter />} />
      <Route path="/tax-calculator" element={<PublicCalculator />} />
      <Route path="/advanced-tax-calculator" element={<PublicCalculator />} />

      {/* Admin routes */}
      <Route path="/admin" element={
        <ProtectedAdmin><AdminLayout /></ProtectedAdmin>
      }>
        <Route index element={<Dashboard />} />
        <Route path="clients" element={<Clients />} />
        <Route path="clients/:id" element={<ClientDetail />} />
        <Route path="calculator" element={<Calculator />} />
        <Route path="tax-returns" element={<TaxReturns />} />
        <Route path="tax-payments" element={<TaxPaymentsDuePage />} />
        <Route path="vat" element={<OwnerOnly><VatInvoicing /></OwnerOnly>} />
        <Route path="assets" element={<AssetStatements />} />
        <Route path="calendar" element={<TaxCalendar role="admin" />} />
        <Route path="ird-codes" element={<IrdCodes />} />
        <Route path="activity-codes" element={<ActivityCodes />} />
        <Route path="invoices" element={<Invoices />} />
        <Route path="requests" element={<UpdateRequests />} />
        <Route path="updates" element={<TaxUpdates />} />
        <Route path="messages" element={<HubRedirect view="messages" />} />
        <Route path="activity" element={<OwnerOnly><Activity /></OwnerOnly>} />
        <Route path="payments" element={<AdminPayments />} />
        <Route path="subscriptions" element={<OwnerOnly><AdminSubscriptions /></OwnerOnly>} />
        <Route path="books" element={<OwnerOnly><AdminBooksUsers /></OwnerOnly>} />
        <Route path="service-requests" element={<ServiceRequests />} />
        <Route path="calls" element={<HubRedirect view="calls" />} />
        <Route path="contacts" element={<ContactsHub />} />
        <Route path="doc-checklist" element={<DocChecklistBoard />} />
        <Route path="settings" element={<OwnerOnly><Settings /></OwnerOnly>} />
        <Route path="work" element={<WorkBoard />} />
      </Route>

      {/* Client routes */}
      <Route path="/client" element={
        <ProtectedClient><ClientLayout /></ProtectedClient>
      }>
        <Route index element={<ClientDashboard />} />
        <Route path="family" element={<ClientFamily />} />
        <Route path="calculations" element={<ClientCalculations />} />
        <Route path="tax-returns" element={<ClientTaxReturns />} />
        <Route path="assets" element={<ClientAssets />} />
        <Route path="tax-calculator" element={<ClientTaxCalculator />} />
        <Route path="quick-tax" element={<ClientQuickTax />} />
        <Route path="ird-codes" element={<ClientIrdCodes />} />
        <Route path="activity-codes" element={<ClientActivityCodes />} />
        <Route path="services" element={<ClientServices />} />
        <Route path="plan" element={<ClientPlan />} />
        <Route path="payroll" element={<ClientPayroll />} />
        <Route path="vat" element={<ClientVat />} />
        <Route path="income" element={<ClientIncome />} />
        <Route path="calendar" element={<TaxCalendar role="client" />} />
        <Route path="invite" element={<ClientInvite />} />
        <Route path="documents" element={<ClientDocuments />} />
        <Route path="engagement" element={<ClientEngagement />} />
        <Route path="packages" element={<ClientPackages />} />
        <Route path="business" element={<ClientBusiness />} />
        <Route path="books" element={<ClientBooks />} />
        <Route path="invoices" element={<ClientInvoices />} />
        <Route path="profile" element={<ClientProfile />} />
        <Route path="updates" element={<ClientTaxUpdates />} />
        <Route path="messages" element={<ClientMessages />} />
        <Route path="security" element={<ClientSecurity />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
}
