import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import {
  BrowserRouter,
  Link as RouterLink,
  Navigate,
  Route,
  Routes,
} from 'react-router';
import { LinkProvider } from '@astryxdesign/core/Link';
import { AuthProvider, useAuth } from './lib/auth.js';
import { UiLanguageProvider } from './lib/i18n.js';
import { LoadingPanel } from './components/PageHeader.js';
import { WorkshopLayout } from './components/WorkshopLayout.js';
import { AppointmentsPage } from './pages/AppointmentsPage.js';
import { AutomationsPage } from './pages/AutomationsPage.js';
import { CustomersPage } from './pages/CustomersPage.js';
import { HelpPage } from './pages/HelpPage.js';
import { ImportCenterPage } from './pages/ImportCenterPage.js';
import { InventoryPage } from './pages/InventoryPage.js';
import { InvoiceDetailPage } from './pages/InvoiceDetailPage.js';
import { InvoicesPage } from './pages/InvoicesPage.js';
import { JobCardDetailPage } from './pages/JobCardDetailPage.js';
import { JobCardsPage } from './pages/JobCardsPage.js';
import { LoginPage } from './pages/LoginPage.js';
import { OverviewPage } from './pages/OverviewPage.js';
import { PilotMonitorPage } from './pages/PilotMonitorPage.js';
import { PrintInvoicePage } from './pages/PrintInvoicePage.js';
import { PrintJobCardPage } from './pages/PrintJobCardPage.js';
import { PublicBookingPage } from './pages/PublicBookingPage.js';
import { PublicEstimatePage } from './pages/PublicEstimatePage.js';
import { PublicWorkshopPage } from './pages/PublicWorkshopPage.js';
import { ReportsPage } from './pages/ReportsPage.js';
import { ServicesPage } from './pages/ServicesPage.js';
import { SettingsPage } from './pages/SettingsPage.js';
import { SetupWizardPage } from './pages/SetupWizardPage.js';
import { TeamPage } from './pages/TeamPage.js';
import { VehiclesPage } from './pages/VehiclesPage.js';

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
  if (loading) {
    return <LoadingPanel label="Checking workshop session..." />;
  }
  if (needsSetup) {
    return <Navigate to="/setup" replace />;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <BrowserRouter>
      <LinkProvider component={AstryxRouterLink}>
        <AuthProvider>
          <UiLanguageProvider>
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
          </UiLanguageProvider>
        </AuthProvider>
      </LinkProvider>
    </BrowserRouter>
  );
}
export default App;
