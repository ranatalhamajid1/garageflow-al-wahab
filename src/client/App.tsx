import { lazy, Suspense, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import {
  BrowserRouter,
  Link as RouterLink,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router';
import { LinkProvider } from '@astryxdesign/core/Link';
import { AuthProvider, useAuth } from './lib/auth.js';
import { UiLanguageProvider } from './lib/i18n.js';
import { LoadingPanel } from './components/PageHeader.js';
import { PublicWorkshopPage } from './pages/PublicWorkshopPage.js';

// Customers never download the staff pages.
const WorkshopLayout = lazy(() => import('./components/WorkshopLayout.js').then((m) => ({ default: m.WorkshopLayout })));
const AppointmentsPage = lazy(() => import('./pages/AppointmentsPage.js').then((m) => ({ default: m.AppointmentsPage })));
const AutomationsPage = lazy(() => import('./pages/AutomationsPage.js').then((m) => ({ default: m.AutomationsPage })));
const CustomersPage = lazy(() => import('./pages/CustomersPage.js').then((m) => ({ default: m.CustomersPage })));
const HelpPage = lazy(() => import('./pages/HelpPage.js').then((m) => ({ default: m.HelpPage })));
const ImportCenterPage = lazy(() => import('./pages/ImportCenterPage.js').then((m) => ({ default: m.ImportCenterPage })));
const InventoryPage = lazy(() => import('./pages/InventoryPage.js').then((m) => ({ default: m.InventoryPage })));
const InvoiceDetailPage = lazy(() => import('./pages/InvoiceDetailPage.js').then((m) => ({ default: m.InvoiceDetailPage })));
const InvoicesPage = lazy(() => import('./pages/InvoicesPage.js').then((m) => ({ default: m.InvoicesPage })));
const JobCardDetailPage = lazy(() => import('./pages/JobCardDetailPage.js').then((m) => ({ default: m.JobCardDetailPage })));
const JobCardsPage = lazy(() => import('./pages/JobCardsPage.js').then((m) => ({ default: m.JobCardsPage })));
const OverviewPage = lazy(() => import('./pages/OverviewPage.js').then((m) => ({ default: m.OverviewPage })));
const PilotMonitorPage = lazy(() => import('./pages/PilotMonitorPage.js').then((m) => ({ default: m.PilotMonitorPage })));
const PrintInvoicePage = lazy(() => import('./pages/PrintInvoicePage.js').then((m) => ({ default: m.PrintInvoicePage })));
const PrintJobCardPage = lazy(() => import('./pages/PrintJobCardPage.js').then((m) => ({ default: m.PrintJobCardPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage.js').then((m) => ({ default: m.ReportsPage })));
const ServicesPage = lazy(() => import('./pages/ServicesPage.js').then((m) => ({ default: m.ServicesPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage.js').then((m) => ({ default: m.SettingsPage })));
const SetupWizardPage = lazy(() => import('./pages/SetupWizardPage.js').then((m) => ({ default: m.SetupWizardPage })));
const TeamPage = lazy(() => import('./pages/TeamPage.js').then((m) => ({ default: m.TeamPage })));
const VehiclesPage = lazy(() => import('./pages/VehiclesPage.js').then((m) => ({ default: m.VehiclesPage })));
const LoginPage = lazy(() => import('./pages/LoginPage.js').then((m) => ({ default: m.LoginPage })));
const PublicBookingPage = lazy(() => import('./pages/PublicBookingPage.js').then((m) => ({ default: m.PublicBookingPage })));
const PublicEstimatePage = lazy(() => import('./pages/PublicEstimatePage.js').then((m) => ({ default: m.PublicEstimatePage })));

function AstryxRouterLink({
  href,
  target,
  ...rest
}: ComponentPropsWithoutRef<'a'> & { href?: string }) {
  const url = href ?? '#';
  const isExternal =
    target === '_blank' ||
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('mailto:') ||
    url.startsWith('tel:') ||
    url.startsWith('/api/');

  if (isExternal) {
    return <a href={url} target={target} {...rest} />;
  }
  return <RouterLink to={url} {...rest} />;
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, needsSetup, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) {
    return <LoadingPanel label="Checking workshop session..." />;
  }
  if (needsSetup) {
    return <Navigate to="/setup" replace />;
  }
  if (!user) {
    // Visitors who open the plain address see the workshop, not the staff door.
    return <Navigate to={pathname === '/' ? '/workshop' : '/login'} replace />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <BrowserRouter>
      <LinkProvider component={AstryxRouterLink}>
        <AuthProvider>
          <UiLanguageProvider>
            <Suspense fallback={<LoadingPanel label="Opening" />}>
            <Routes>
            <Route path="/setup" element={<SetupWizardPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/workshop" element={<PublicWorkshopPage />} />
            <Route path="/site" element={<PublicWorkshopPage />} />
            <Route path="/book" element={<PublicBookingPage />} />
            <Route path="/estimate/:token" element={<PublicEstimatePage />} />

            <Route
              path="/print/job-card/:id"
              element={
                <ProtectedRoute>
                  <PrintJobCardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/print/invoice/:id"
              element={
                <ProtectedRoute>
                  <PrintInvoicePage />
                </ProtectedRoute>
              }
            />

            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <WorkshopLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<OverviewPage />} />
              <Route path="appointments" element={<AppointmentsPage />} />
              <Route path="job-cards" element={<JobCardsPage />} />
              <Route path="job-cards/:id" element={<JobCardDetailPage />} />
              <Route path="customers" element={<CustomersPage />} />
              <Route path="vehicles" element={<VehiclesPage />} />
              <Route path="inventory" element={<InventoryPage />} />
              <Route path="services" element={<ServicesPage />} />
              <Route path="imports" element={<ImportCenterPage />} />
              <Route path="invoices" element={<InvoicesPage />} />
              <Route path="invoices/:id" element={<InvoiceDetailPage />} />
              <Route path="automations" element={<AutomationsPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="pilot" element={<PilotMonitorPage />} />
              <Route path="team" element={<TeamPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="help" element={<HelpPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
          </UiLanguageProvider>
        </AuthProvider>
      </LinkProvider>
    </BrowserRouter>
  );
}
export default App;
