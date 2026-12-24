import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { AppShell } from '@astryxdesign/core/AppShell';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TopNav } from '@astryxdesign/core/TopNav';
import { VStack } from '@astryxdesign/core/VStack';
import {
  BarChart3,
  BellRing,
  CalendarClock,
  Car,
  ClipboardList,
  ExternalLink,
  FileSpreadsheet,
  HelpCircle,
  Languages,
  LayoutDashboard,
  LogOut,
  MessageSquarePlus,
  Package,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
  UserCog,
  Wrench,
} from 'lucide-react';
import type { UserRole } from '../../shared/types.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatKarachiDateTime, formatRoleLabel } from '../lib/format.js';
import { useUiLanguage } from '../lib/i18n.js';

function NavSections({
  unreadCount,
  pathname,
  role,
  onNavigate,
}: {
  unreadCount: number;
  pathname: string;
  role?: UserRole;
  onNavigate?: () => void;
}) {
  const { t } = useUiLanguage();
  const isOwner = role === 'owner';
  const isMechanic = role === 'mechanic';

  const isSelected = (path: string) =>
    path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`);

  const itemProps = (path: string) => ({
    href: path,
    isSelected: isSelected(path),
    onClick: () => onNavigate?.(),
  });

  return (
    <>
      <SideNavSection title={t('nav_operations')}>
        <SideNavItem label={t('nav_overview')} icon={<LayoutDashboard size={16} />} {...itemProps('/')} />
        <SideNavItem
          label={t('nav_appointments')}
          icon={<CalendarClock size={16} />}
          {...itemProps('/appointments')}
        />
        <SideNavItem label={t('nav_job_cards')} icon={<ClipboardList size={16} />} {...itemProps('/job-cards')} />
      </SideNavSection>

      <SideNavSection title={t('nav_records')}>
        <SideNavItem label={t('nav_customers')} icon={<Users size={16} />} {...itemProps('/customers')} />
        <SideNavItem label={t('nav_vehicles')} icon={<Car size={16} />} {...itemProps('/vehicles')} />
        <SideNavItem label={t('nav_inventory')} icon={<Package size={16} />} {...itemProps('/inventory')} />
        <SideNavItem label={t('nav_services')} icon={<Wrench size={16} />} {...itemProps('/services')} />
        {isOwner ? (
          <SideNavItem label={t('nav_imports')} icon={<FileSpreadsheet size={16} />} {...itemProps('/imports')} />
        ) : null}
      </SideNavSection>

      <SideNavSection title={t('nav_billing')}>
        {!isMechanic ? (
          <SideNavItem label={t('nav_invoices')} icon={<Receipt size={16} />} {...itemProps('/invoices')} />
        ) : null}
        <SideNavItem
          label={t('nav_automations')}
          icon={<BellRing size={16} />}
          endContent={
            unreadCount > 0 ? (
              <Badge variant="warning" label={String(unreadCount)} />
            ) : undefined
          }
          {...itemProps('/automations')}
        />
        {!isMechanic ? (
          <SideNavItem label={t('nav_reports')} icon={<BarChart3 size={16} />} {...itemProps('/reports')} />
        ) : null}
      </SideNavSection>

      <SideNavSection title={t('nav_admin')}>
        {isOwner ? (
          <SideNavItem label={t('nav_pilot')} icon={<ShieldCheck size={16} />} {...itemProps('/pilot')} />
        ) : null}
        {isOwner || role === 'service_advisor' ? (
          <SideNavItem label={t('nav_team')} icon={<UserCog size={16} />} {...itemProps('/team')} />
        ) : null}
        <SideNavItem label={t('nav_settings')} icon={<Settings size={16} />} {...itemProps('/settings')} />
        <SideNavItem label={t('nav_help')} icon={<HelpCircle size={16} />} {...itemProps('/help')} />
      </SideNavSection>
    </>
  );
}

type MyFeedbackItem = {
  id: number;
  category: string;
  module_area: string;
  severity: string;
  message: string;
  status: string;
  owner_notes: string | null;
  created_at: string;
};

export function WorkshopLayout() {
  const { user, workshop, logout } = useAuth();
  const { lang, setLang, t } = useUiLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [unreadCount, setUnreadCount] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // In-app staff pilot feedback modal
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [fbCategory, setFbCategory] = useState('workflow');
  const [fbModule, setFbModule] = useState('Job Cards');
  const [fbSeverity, setFbSeverity] = useState('medium');
  const [fbMessage, setFbMessage] = useState('');
  const [fbBusy, setFbBusy] = useState(false);
  const [fbNotice, setFbNotice] = useState<string | null>(null);
  const [fbError, setFbError] = useState<string | null>(null);
  const [myFeedback, setMyFeedback] = useState<MyFeedbackItem[]>([]);

  const loadMyFeedback = useCallback(async () => {
    try {
      const res = await api.get<{ items: MyFeedbackItem[] }>('/api/pilot/feedback/mine');
      setMyFeedback(res.items);
    } catch {
      // Ignore transient errors
    }
  }, []);

  const handleOpenFeedback = () => {
    setFeedbackOpen(true);
    setFbError(null);
    setFbNotice(null);
    void loadMyFeedback();
  };

  const handleSubmitFeedback = async (e: FormEvent) => {
    e.preventDefault();
    setFbBusy(true);
    setFbError(null);
    setFbNotice(null);
    try {
      await api.post('/api/pilot/feedback', {
        category: fbCategory,
        module_area: fbModule,
        severity: fbSeverity,
        message: fbMessage,
      });
      setFbMessage('');
      setFbNotice('Feedback recorded for the Workshop Owner.');
      await loadMyFeedback();
    } catch (err) {
      setFbError(err instanceof ApiClientError ? err.message : 'Unable to submit feedback.');
    } finally {
      setFbBusy(false);
    }
  };

  const loadUnread = useCallback(async () => {
    try {
      const res = await api.get<{ unreadCount: number }>(
        '/api/automations/notifications?unreadOnly=true&limit=1'
      );
      setUnreadCount(res.unreadCount);
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    void loadUnread();
  }, [loadUnread, location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const brandIcon = workshop?.logo_data_url ? (
    <img
      src={workshop.logo_data_url}
      alt={workshop.name}
      style={{ width: 20, height: 20, objectFit: 'contain', borderRadius: 3 }}
    />
  ) : (
    <Wrench size={18} />
  );

  const displayName = workshop?.name ? workshop.name.split('—')[0].replace(/\s*\(demo\)/i, '').trim() : 'Al Wahab Workshop';
  const tagline = workshop?.brand_tagline || 'Powered by GarageFlow';

  const sideNavNode = (
    <SideNav
      collapsible
      header={
        <SideNavHeading
          heading={displayName}
          subheading={workshop?.city ?? tagline}
          headingHref="/"
          icon={brandIcon}
        />
      }
      footer={
        <VStack gap={2}>
          <Divider />
          <VStack gap={0.5}>
            <Text type="label" size="sm" weight="semibold">
              {user?.name}
            </Text>
            <Text type="supporting" size="xsm" color="secondary">
              {user ? formatRoleLabel(user.role) : ''}
            </Text>
          </VStack>
          <HStack gap={1.5} wrap="wrap">
            <Button
              label={t('staff_feedback')}
              size="sm"
              variant="ghost"
              icon={<MessageSquarePlus size={14} />}
              onClick={handleOpenFeedback}
            />
            <Button
              label="Workshop Site"
              size="sm"
              variant="ghost"
              icon={<ExternalLink size={14} />}
              href="/workshop"
              onClick={() => setMobileMenuOpen(false)}
            />
            <Button
              label={t('public_booking')}
              size="sm"
              variant="ghost"
              icon={<ExternalLink size={14} />}
              href="/book"
              onClick={() => setMobileMenuOpen(false)}
            />
            <Button
              label={t('sign_out')}
              size="sm"
              variant="secondary"
              icon={<LogOut size={14} />}
              onClick={handleLogout}
            />
          </HStack>
        </VStack>
      }
    >
      <NavSections
        unreadCount={unreadCount}
        pathname={location.pathname}
        role={user?.role}
        onNavigate={() => setMobileMenuOpen(false)}
      />
    </SideNav>
  );

  const bannerNode =
    workshop?.is_demo === 1 ? (
      <Banner
        status="info"
        container="section"
        title="This is a preview with sample records. Your changes stay in your own copy and are deleted later."
      />
    ) : workshop && workshop.profile_verified_by_owner === 0 ? (
      <Banner
        status="warning"
        container="section"
        title={`${workshop.name} profile has unverified details — Owner should confirm address, phone, hours & prices in Settings before live operation.`}
      />
    ) : workshop && workshop.pilot_mode_enabled === 1 ? (
      <Banner
        status="info"
        container="section"
        title={`${workshop.name} — Parallel Pilot Mode active: compare daily bookings, job cards, stock, and cash receipts with the workshop register.`}
      />
    ) : undefined;

  return (
    <AppShell
      height="auto"
      variant="wash"
      contentPadding={4}
      sideNav={sideNavNode}
      mobileNav={{
        hasToggle: true,
        isOpen: mobileMenuOpen,
        onOpenChange: setMobileMenuOpen,
      }}
      banner={bannerNode}
      topNav={
        <TopNav
          label="Workshop Top Navigation"
          heading={
            <Text type="label" weight="semibold" maxLines={1} textWrap="nowrap">
              {displayName}
            </Text>
          }
          endContent={
            <HStack gap={2} vAlign="center" wrap="nowrap" className="gf-top-links">
              <Button
                label={lang === 'en' ? 'اردو / UR' : 'English / EN'}
                size="sm"
                variant="ghost"
                icon={<Languages size={14} />}
                onClick={() => setLang(lang === 'en' ? 'ur' : 'en')}
              />
              <Button
                label="Workshop Site"
                size="sm"
                variant="ghost"
                href="/workshop"
                icon={<ExternalLink size={14} />}
              />
              <Button
                label={t('public_booking')}
                size="sm"
                variant="secondary"
                href="/book"
                icon={<ExternalLink size={14} />}
              />
            </HStack>
          }
        />
      }
    >
      <VStack key={location.pathname} className="gf-grain-reveal" gap={5} maxWidth={1320}>
        <Outlet />
      </VStack>

      <Dialog isOpen={feedbackOpen} onOpenChange={setFeedbackOpen} width={540} purpose="form">
        <VStack gap={3} padding={4}>
          <Heading level={2}>Submit Staff Pilot Feedback</Heading>
          <Text type="supporting" color="secondary">
            Report bugs, missing spare parts/services, or workflow improvements directly to the Workshop Owner.
          </Text>
          {fbNotice ? <Banner status="success" title={fbNotice} /> : null}
          {fbError ? <Banner status="error" title={fbError} /> : null}
          <form onSubmit={handleSubmitFeedback}>
            <VStack gap={2}>
              <HStack gap={2} wrap="wrap">
                <VStack width={150}>
                  <Selector
                    label="Category"
                    value={fbCategory}
                    onChange={(v) => setFbCategory(v || 'workflow')}
                    options={[
                      { value: 'workflow', label: 'Workflow' },
                      { value: 'usability', label: 'Usability' },
                      { value: 'bug', label: 'Bug / Error' },
                      { value: 'data', label: 'Data / Parts' },
                      { value: 'automation', label: 'Alerts / WhatsApp' },
                      { value: 'suggestion', label: 'Suggestion' },
                    ]}
                  />
                </VStack>
                <VStack width={180}>
                  <TextInput
                    label="Screen / Module"
                    value={fbModule}
                    onChange={setFbModule}
                    isRequired
                  />
                </VStack>
                <VStack width={130}>
                  <Selector
                    label="Urgency"
                    value={fbSeverity}
                    onChange={(v) => setFbSeverity(v || 'medium')}
                    options={[
                      { value: 'low', label: 'Low' },
                      { value: 'medium', label: 'Medium' },
                      { value: 'high', label: 'High' },
                    ]}
                  />
                </VStack>
              </HStack>
              <TextArea
                label="What happened or what would help?"
                value={fbMessage}
                onChange={setFbMessage}
                placeholder="Describe the step, vehicle/invoice number if relevant, and suggestion..."
                rows={3}
                isRequired
              />
              <HStack hAlign="end" gap={2}>
                <Button label="Close" variant="secondary" onClick={() => setFeedbackOpen(false)} />
                <Button
                  type="submit"
                  label={fbBusy ? 'Sending...' : 'Submit Feedback'}
                  variant="primary"
                  isLoading={fbBusy}
                />
              </HStack>
            </VStack>
          </form>

          {myFeedback.length > 0 ? (
            <VStack gap={2}>
              <Divider />
              <Heading level={4}>My Recent Submissions</Heading>
              <Table
                data={myFeedback}
                idKey="id"
                density="compact"
                columns={[
                  { key: 'module_area', header: 'Module' },
                  {
                    key: 'message',
                    header: 'Note',
                    renderCell: (item) => (
                      <VStack gap={0}>
                        <Text size="sm">{item.message}</Text>
                        <Text type="supporting" size="xsm" color="secondary">
                          {formatKarachiDateTime(item.created_at)}
                          {item.owner_notes ? ` · Owner: ${item.owner_notes}` : ''}
                        </Text>
                      </VStack>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    renderCell: (item) => (
                      <Badge
                        variant={item.status === 'resolved' ? 'success' : 'warning'}
                        label={item.status}
                      />
                    ),
                  },
                ]}
              />
            </VStack>
          ) : null}
        </VStack>
      </Dialog>
    </AppShell>
  );
}
