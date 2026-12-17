import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import {
  ClipboardCheck,
  Download,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatKarachiDateTime, formatRoleLabel } from '../lib/format.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type FeedbackRow = {
  id: number;
  submitted_by_name: string;
  submitted_by_role: string;
  category: string;
  module_area: string;
  severity: 'low' | 'medium' | 'high';
  message: string;
  status: 'open' | 'in_review' | 'resolved' | 'deferred';
  owner_notes: string | null;
  created_at: string;
  resolved_at: string | null;
};

type ReconciliationRow = {
  id: number;
  check_date: string;
  area: string;
  records_checked: number;
  mismatches_found: number;
  status: 'matched' | 'discrepancy_logged' | 'resolved';
  notes: string | null;
  logged_by_name: string;
  created_at: string;
};

type PilotOverview = {
  pilotModeEnabled: boolean;
  profileVerifiedByOwner: boolean;
  staffAccountsApproved: boolean;
  permissionsVerified: boolean;
  ownerActivationApprovedAt: string | null;
  ownerActivationApprovedBy: string | null;
  prerequisitesPassed: boolean;
  activated: boolean;
  ownerVerification: Array<{
    key: string;
    label: string;
    verified: boolean;
    detail: string;
  }>;
  activationGate: Array<{
    key: string;
    label: string;
    passed: boolean;
    blocking: boolean;
    detail: string;
  }>;
  firstJobChecklist: Array<{
    step: number;
    label: string;
    count: number;
    completed: boolean;
  }>;
  feedbackCounts: {
    open: number;
    in_review: number;
    resolved: number;
    deferred: number;
    total: number;
  };
  recentFeedback: FeedbackRow[];
  reconciliations: ReconciliationRow[];
  backupHealth: {
    autoEnabled: boolean;
    scheduleHourPkt: number;
    retentionDays: number;
    lastBackupAt: string | null;
    lastStatus: string | null;
    totalBackups: number;
    latestBackupFilename: string | null;
    latestBackupChecksum: string | null;
  };
};

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PilotMonitorPage() {
  const { can, refreshAuth } = useAuth();
  const isOwner = can('owner');

  const [tab, setTab] = useState<'gate' | 'feedback' | 'parallel' | 'diagnostics'>('gate');
  const [overview, setOverview] = useState<PilotOverview | null>(null);
  const [feedbackFilter, setFeedbackFilter] = useState('all');
  const [allFeedback, setAllFeedback] = useState<FeedbackRow[]>([]);
  const [diagnostics, setDiagnostics] = useState<unknown | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Activation confirmation modal
  const [activateOpen, setActivateOpen] = useState(false);
  const [ownerSignOffName, setOwnerSignOffName] = useState('');
  const [activateConfirm, setActivateConfirm] = useState('');

  // Feedback triage modal
  const [editingFeedback, setEditingFeedback] = useState<FeedbackRow | null>(null);
  const [fbStatus, setFbStatus] = useState<FeedbackRow['status']>('open');
  const [fbOwnerNotes, setFbOwnerNotes] = useState('');

  // Reconciliation log form
  const [recDate, setRecDate] = useState(todayYmd());
  const [recArea, setRecArea] = useState('job_cards');
  const [recChecked, setRecChecked] = useState('0');
  const [recMismatches, setRecMismatches] = useState('0');
  const [recStatus, setRecStatus] = useState<'matched' | 'discrepancy_logged' | 'resolved'>(
    'matched'
  );
  const [recNotes, setRecNotes] = useState('');

  const load = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const statusQuery =
        feedbackFilter !== 'all' ? `?status=${encodeURIComponent(feedbackFilter)}` : '';
      const [ov, fb] = await Promise.all([
        api.get<PilotOverview>('/api/pilot/overview'),
        api.get<{ items: FeedbackRow[] }>(`/api/pilot/feedback${statusQuery}`),
      ]);
      setOverview(ov);
      setAllFeedback(fb.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load pilot monitor.');
    } finally {
      setLoading(false);
    }
  }, [isOwner, feedbackFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadDiagnostics = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.get<unknown>('/api/pilot/diagnostics');
      setDiagnostics(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to generate diagnostics.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleControl = async (
    field: 'pilot_mode_enabled' | 'staff_accounts_approved' | 'permissions_verified',
    value: boolean
  ) => {
    setBusy(true);
    setError(null);
    try {
      await api.patch('/api/pilot/controls', { [field]: value });
      await refreshAuth();
      setNotice('Pilot activation control updated.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update pilot control.');
    } finally {
      setBusy(false);
    }
  };

  const handleActivateProduction = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/pilot/activate', {
        confirmation: activateConfirm.trim(),
        ownerName: ownerSignOffName.trim(),
      });
      setActivateOpen(false);
      setActivateConfirm('');
      await refreshAuth();
      setNotice('Owner production activation recorded in database and audit log.');
      await load();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Production activation blocked by gate.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveFeedbackStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingFeedback) return;
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/api/pilot/feedback/${editingFeedback.id}`, {
        status: fbStatus,
        owner_notes: fbOwnerNotes.trim() || null,
      });
      setEditingFeedback(null);
      setNotice(`Feedback #${editingFeedback.id} updated to ${fbStatus}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update feedback.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateReconciliation = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/pilot/reconciliations', {
        check_date: recDate,
        area: recArea,
        records_checked: Math.max(0, Number.parseInt(recChecked || '0', 10) || 0),
        mismatches_found: Math.max(0, Number.parseInt(recMismatches || '0', 10) || 0),
        status: recStatus,
        notes: recNotes.trim() || null,
      });
      setRecNotes('');
      setNotice('Parallel register reconciliation check logged.');
      await load();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to save reconciliation entry.'
      );
    } finally {
      setBusy(false);
    }
  };

  if (!isOwner) {
    return (
      <VStack gap={4}>
        <PageHeader title="Pilot Activation &amp; Monitoring" />
        <Banner
          status="warning"
          title="Owner Permission Required"
          description="Only the Workshop Owner can inspect the production activation gate, triage pilot feedback, log parallel register checks, or export diagnostics. Staff can submit feedback from the sidebar."
        />
      </VStack>
    );
  }

  if (loading && !overview) {
    return <LoadingPanel label="Loading pilot readiness & verification gate..." />;
  }

  const verifiedCount = overview
    ? overview.ownerVerification.filter((i) => i.verified).length
    : 0;
  const gatePassedCount = overview
    ? overview.activationGate.filter((g) => g.passed).length
    : 0;

  return (
    <VStack gap={4}>
      <PageHeader
        title="Al Wahab Pilot Monitor &amp; Go-Live Gate"
        subtitle="Track owner verification, enforce pre-production readiness checks, review staff feedback, compare parallel manual register counts, and export sanitized diagnostics."
        actions={
          <Button
            label="Refresh"
            size="sm"
            variant="secondary"
            icon={<RefreshCw size={14} />}
            isLoading={loading}
            onClick={() => void load()}
          />
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      {overview ? (
        <Grid columns={{ minWidth: 180, max: 4 }} gap={3}>
          <Card padding={3} variant={overview.activated ? 'green' : 'orange'}>
            <Text type="supporting" size="xsm" color="secondary">
              Production Activation Gate
            </Text>
            <Heading level={3}>
              {overview.activated
                ? 'Approved'
                : `${gatePassedCount}/${overview.activationGate.length} Checks`}
            </Heading>
            <Text type="supporting" size="xsm" color="secondary">
              {overview.prerequisitesPassed
                ? 'All blocking checks passed'
                : 'Blocking requirements pending'}
            </Text>
          </Card>

          <Card padding={3} variant={overview.profileVerifiedByOwner ? 'green' : 'default'}>
            <Text type="supporting" size="xsm" color="secondary">
              Owner Verification Items
            </Text>
            <Heading level={3}>{verifiedCount}/15 Confirmed</Heading>
            <Text type="supporting" size="xsm" color="secondary">
              {overview.profileVerifiedByOwner ? 'Owner confirmed' : 'Unverified draft state'}
            </Text>
          </Card>

          <Card padding={3} variant={overview.feedbackCounts.open > 0 ? 'orange' : 'default'}>
            <Text type="supporting" size="xsm" color="secondary">
              Staff Pilot Feedback
            </Text>
            <Heading level={3}>{overview.feedbackCounts.open} Open</Heading>
            <Text type="supporting" size="xsm" color="secondary">
              {overview.feedbackCounts.resolved} resolved · {overview.feedbackCounts.total} total
            </Text>
          </Card>

          <Card padding={3}>
            <Text type="supporting" size="xsm" color="secondary">
              SQLite Snapshots
            </Text>
            <Heading level={3}>{overview.backupHealth.totalBackups} File(s)</Heading>
            <Text type="supporting" size="xsm" color="secondary">
              {overview.backupHealth.latestBackupChecksum
                ? `SHA ${overview.backupHealth.latestBackupChecksum.slice(0, 10)}...`
                : 'No backup yet'}
            </Text>
          </Card>
        </Grid>
      ) : null}

      <TabList
        value={tab}
        onChange={(v) => setTab(v as 'gate' | 'feedback' | 'parallel' | 'diagnostics')}
        role="tablist"
        size="md"
      >
        <Tab value="gate" label="Activation Gate &amp; Verification" />
        <Tab value="feedback" label="Staff Feedback" />
        <Tab value="parallel" label="Parallel Register &amp; First Job" />
        <Tab value="diagnostics" label="Sanitized Diagnostics" />
      </TabList>

      {tab === 'gate' && overview ? (
        <VStack gap={4}>
          <Section padding={4}>
            <VStack gap={3}>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <VStack gap={0.5}>
                  <Heading level={3}>Production Activation Gate (Server-Enforced)</Heading>
                  <Text type="supporting" color="secondary">
                    Production sign-off remains blocked until all 10 prerequisite checks pass with demo mode disabled and a validated backup snapshot on disk.
                  </Text>
                </VStack>
                <Button
                  label={
                    overview.activated
                      ? 'Production Sign-Off Recorded'
                      : 'Record Production Activation'
                  }
                  variant="primary"
                  size="sm"
                  icon={<ShieldCheck size={14} />}
                  isDisabled={overview.activated || !overview.prerequisitesPassed}
                  onClick={() => setActivateOpen(true)}
                />
              </HStack>

              <HStack gap={4} wrap="wrap">
                <Switch
                  label="Parallel Pilot Mode (Side-by-Side Register Banner)"
                  value={overview.pilotModeEnabled}
                  isDisabled={busy}
                  onChange={(v) => void handleToggleControl('pilot_mode_enabled', v)}
                />
                <Switch
                  label="Staff Accounts Reviewed &amp; Approved"
                  value={overview.staffAccountsApproved}
                  isDisabled={busy}
                  onChange={(v) => void handleToggleControl('staff_accounts_approved', v)}
                />
                <Switch
                  label="Role Permissions Verified (Backend &amp; Desk)"
                  value={overview.permissionsVerified}
                  isDisabled={busy}
                  onChange={(v) => void handleToggleControl('permissions_verified', v)}
                />
              </HStack>

              <Table
                data={overview.activationGate}
                idKey="key"
                density="compact"
                columns={[
                  { key: 'label', header: 'Activation Requirement' },
                  {
                    key: 'passed',
                    header: 'Gate Status',
                    renderCell: (g) => (
                      <Badge
                        variant={g.passed ? 'success' : g.blocking ? 'error' : 'warning'}
                        label={g.passed ? 'Passed' : g.blocking ? 'Blocked' : 'Pending'}
                      />
                    ),
                  },
                  {
                    key: 'detail',
                    header: 'Evidence / Status Detail',
                    renderCell: (g) => (
                      <Text type="supporting" size="sm" color="secondary">
                        {g.detail}
                      </Text>
                    ),
                  },
                ]}
              />
            </VStack>
          </Section>

          <Section padding={4}>
            <VStack gap={3}>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <VStack gap={0.5}>
                  <Heading level={3}>15-Point Owner Profile Verification Checklist</Heading>
                  <Text type="supporting" color="secondary">
                    Update workshop identity, Google Maps link, WhatsApp contact, hours, services, and confirm &quot;Business info verified by owner&quot; in Settings.
                  </Text>
                </VStack>
                <Button label="Open Settings" size="sm" variant="secondary" href="/settings" />
              </HStack>

              <Table
                data={overview.ownerVerification}
                idKey="key"
                density="compact"
                columns={[
                  { key: 'label', header: 'Owner Confirmation Item' },
                  {
                    key: 'verified',
                    header: 'Status',
                    renderCell: (item) => (
                      <StatusIndicator status={item.verified ? 'completed' : 'pending'} />
                    ),
                  },
                  {
                    key: 'detail',
                    header: 'Current Value',
                    renderCell: (item) => (
                      <Text type="supporting" size="sm" color="secondary">
                        {item.detail}
                      </Text>
                    ),
                  },
                ]}
              />
            </VStack>
          </Section>
        </VStack>
      ) : null}

      {tab === 'feedback' ? (
        <Section padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <Heading level={3}>Staff In-App Pilot Feedback</Heading>
              <VStack width={200}>
                <Selector
                  label="Filter Status"
                  value={feedbackFilter}
                  onChange={(v) => setFeedbackFilter(v || 'all')}
                  options={[
                    { value: 'all', label: 'All Feedback' },
                    { value: 'open', label: 'Open' },
                    { value: 'in_review', label: 'In Review' },
                    { value: 'resolved', label: 'Resolved' },
                    { value: 'deferred', label: 'Deferred' },
                  ]}
                />
              </VStack>
            </HStack>

            {allFeedback.length === 0 ? (
              <EmptyState
                title="No staff feedback logged yet"
                description="Any team member can click Pilot Feedback in the sidebar footer to report bugs, workflow friction, or missing spare-part/service requests."
              />
            ) : (
              <Table
                data={allFeedback}
                idKey="id"
                density="compact"
                columns={[
                  {
                    key: 'id',
                    header: 'ID',
                    renderCell: (f) => <Text hasTabularNumbers>#{f.id}</Text>,
                  },
                  {
                    key: 'submitted_by_name',
                    header: 'Staff / Role',
                    renderCell: (f) => (
                      <VStack gap={0}>
                        <Text size="sm" weight="medium">
                          {f.submitted_by_name}
                        </Text>
                        <Text type="supporting" size="xsm" color="secondary">
                          {formatRoleLabel(f.submitted_by_role as 'owner')}
                        </Text>
                      </VStack>
                    ),
                  },
                  {
                    key: 'category',
                    header: 'Area / Severity',
                    renderCell: (f) => (
                      <VStack gap={0}>
                        <Text size="sm">
                          {f.module_area} ({f.category})
                        </Text>
                        <Badge
                          variant={
                            f.severity === 'high'
                              ? 'error'
                              : f.severity === 'medium'
                                ? 'warning'
                                : 'neutral'
                          }
                          label={f.severity}
                        />
                      </VStack>
                    ),
                  },
                  {
                    key: 'message',
                    header: 'Details',
                    renderCell: (f) => (
                      <VStack gap={0.5}>
                        <Text size="sm">{f.message}</Text>
                        {f.owner_notes ? (
                          <Text type="supporting" size="xsm" color="secondary">
                            Owner Note: {f.owner_notes}
                          </Text>
                        ) : null}
                      </VStack>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    renderCell: (f) => (
                      <Badge
                        variant={
                          f.status === 'resolved'
                            ? 'success'
                            : f.status === 'open'
                              ? 'warning'
                              : 'neutral'
                        }
                        label={f.status}
                      />
                    ),
                  },
                  {
                    key: 'actions',
                    header: 'Manage',
                    align: 'end',
                    renderCell: (f) => (
                      <Button
                        label="Update"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingFeedback(f);
                          setFbStatus(f.status);
                          setFbOwnerNotes(f.owner_notes || '');
                        }}
                      />
                    ),
                  },
                ]}
              />
            )}
          </VStack>
        </Section>
      ) : null}

      {tab === 'parallel' && overview ? (
        <VStack gap={4}>
          <Section padding={4}>
            <VStack gap={3}>
              <Heading level={3}>13-Step First Real Job Card Workflow Check</Heading>
              <Text type="supporting" color="secondary">
                Live database counts showing how far real workshop entries have progressed through the end-to-end 13-stage repair lifecycle.
              </Text>
              <Table
                data={overview.firstJobChecklist}
                idKey="step"
                density="compact"
                columns={[
                  {
                    key: 'step',
                    header: 'Step',
                    renderCell: (s) => <Text hasTabularNumbers>#{s.step}</Text>,
                  },
                  { key: 'label', header: 'Workshop Stage' },
                  {
                    key: 'count',
                    header: 'DB Records',
                    align: 'end',
                    renderCell: (s) => <Text hasTabularNumbers>{s.count}</Text>,
                  },
                  {
                    key: 'completed',
                    header: 'Verified',
                    renderCell: (s) => (
                      <StatusIndicator status={s.completed ? 'completed' : 'pending'} />
                    ),
                  },
                ]}
              />
            </VStack>
          </Section>

          <Section padding={4}>
            <VStack gap={3}>
              <Heading level={3}>Parallel Manual Register Reconciliation Log</Heading>
              <Text type="supporting" color="secondary">
                Record daily comparisons between the workshop notebook/register and GarageFlow across bookings, job cards, stock balances, and cash collected.
              </Text>

              <form onSubmit={handleCreateReconciliation}>
                <HStack gap={2} wrap="wrap" vAlign="end">
                  <VStack width={150}>
                    <TextInput
                      label="Check Date"
                      placeholder="YYYY-MM-DD"
                      value={recDate}
                      onChange={setRecDate}
                      isRequired
                    />
                  </VStack>
                  <VStack width={210}>
                    <Selector
                      label="Operational Area"
                      value={recArea}
                      onChange={(v) => setRecArea(v || 'job_cards')}
                      options={[
                        { value: 'appointments', label: 'Appointment Accuracy' },
                        { value: 'job_cards', label: 'Job Card Accuracy' },
                        { value: 'repair_status', label: 'Repair Status' },
                        { value: 'inventory', label: 'Inventory Changes' },
                        { value: 'payments', label: 'Payment Accuracy' },
                        { value: 'outstanding_balances', label: 'Outstanding Balances' },
                        { value: 'staff_usability', label: 'Staff Usability' },
                        { value: 'automation_reliability', label: 'Automation Reliability' },
                      ]}
                    />
                  </VStack>
                  <VStack width={120}>
                    <TextInput
                      label="Checked"
                      inputMode="numeric"
                      value={recChecked}
                      onChange={setRecChecked}
                    />
                  </VStack>
                  <VStack width={120}>
                    <TextInput
                      label="Mismatches"
                      inputMode="numeric"
                      value={recMismatches}
                      onChange={setRecMismatches}
                    />
                  </VStack>
                  <VStack width={180}>
                    <Selector
                      label="Outcome"
                      value={recStatus}
                      onChange={(v) =>
                        setRecStatus(
                          (v as 'matched' | 'discrepancy_logged' | 'resolved') || 'matched'
                        )
                      }
                      options={[
                        { value: 'matched', label: 'Matched 100%' },
                        { value: 'discrepancy_logged', label: 'Discrepancy Logged' },
                        { value: 'resolved', label: 'Discrepancy Resolved' },
                      ]}
                    />
                  </VStack>
                  <VStack width={260}>
                    <TextInput
                      label="Notes (Actual Findings Only)"
                      value={recNotes}
                      onChange={setRecNotes}
                      placeholder="e.g. Verified 4 cash receipts matched manual register"
                    />
                  </VStack>
                  <Button
                    type="submit"
                    label="Log Check"
                    size="sm"
                    variant="primary"
                    icon={<ClipboardCheck size={14} />}
                    isLoading={busy}
                  />
                </HStack>
              </form>

              <Divider />

              {overview.reconciliations.length === 0 ? (
                <EmptyState
                  title="No reconciliation entries recorded yet"
                  description="Once real parallel workshop testing starts, log each day's manual vs GarageFlow cross-check here."
                />
              ) : (
                <Table
                  data={overview.reconciliations}
                  idKey="id"
                  density="compact"
                  columns={[
                    { key: 'check_date', header: 'Date' },
                    { key: 'area', header: 'Area' },
                    {
                      key: 'records_checked',
                      header: 'Checked',
                      align: 'end',
                      renderCell: (r) => <Text hasTabularNumbers>{r.records_checked}</Text>,
                    },
                    {
                      key: 'mismatches_found',
                      header: 'Mismatches',
                      align: 'end',
                      renderCell: (r) => <Text hasTabularNumbers>{r.mismatches_found}</Text>,
                    },
                    {
                      key: 'status',
                      header: 'Result',
                      renderCell: (r) => (
                        <Badge
                          variant={
                            r.status === 'matched' || r.status === 'resolved'
                              ? 'success'
                              : 'error'
                          }
                          label={r.status}
                        />
                      ),
                    },
                    {
                      key: 'notes',
                      header: 'Notes',
                      renderCell: (r) => (
                        <Text type="supporting" size="sm" color="secondary">
                          {r.notes || '—'} · Logged by {r.logged_by_name} (
                          {formatKarachiDateTime(r.created_at)})
                        </Text>
                      ),
                    },
                  ]}
                />
              )}
            </VStack>
          </Section>
        </VStack>
      ) : null}

      {tab === 'diagnostics' ? (
        <Section padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <VStack gap={0.5}>
                <Heading level={3}>Sanitized Diagnostic Bundle Export</Heading>
                <Text type="supporting" color="secondary">
                  Exports runtime versions, schema migration status, integrity status, backup metadata, automation rule statuses, and aggregate counts — with zero customer/staff names, phones, emails, passwords, secrets, or server file paths.
                </Text>
              </VStack>
              <HStack gap={2}>
                <Button
                  label={busy ? 'Generating...' : 'Preview Sanitized JSON'}
                  size="sm"
                  variant="secondary"
                  isLoading={busy}
                  onClick={() => void loadDiagnostics()}
                />
                <Button
                  label="Download Sanitized JSON"
                  size="sm"
                  variant="primary"
                  icon={<Download size={14} />}
                  href="/api/pilot/diagnostics?download=1"
                />
              </HStack>
            </HStack>

            {diagnostics ? (
              <TextArea
                label="Sanitized Diagnostics Preview"
                value={JSON.stringify(diagnostics, null, 2)}
                onChange={() => {}}
                rows={16}
                isReadOnly
              />
            ) : null}
          </VStack>
        </Section>
      ) : null}

      <Dialog isOpen={activateOpen} onOpenChange={setActivateOpen} width={480} purpose="required">
        <form onSubmit={handleActivateProduction}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>Record Final Owner Production Activation</Heading>
            <Banner
              status="warning"
              title="Real Workshop Responsibility"
              description="Only confirm after sitting with the Al Wahab Workshop owner to verify workshop address, telephone, operating hours, service prices, staff permissions, and a validated SQLite backup."
            />
            <TextInput
              label="Authorizing Owner Full Name"
              value={ownerSignOffName}
              onChange={setOwnerSignOffName}
              placeholder="Enter actual workshop owner name"
              isRequired
            />
            <TextInput
              label="Type ACTIVATE_PRODUCTION to confirm"
              value={activateConfirm}
              onChange={setActivateConfirm}
              placeholder="ACTIVATE_PRODUCTION"
              isRequired
            />
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setActivateOpen(false)} />
              <Button
                type="submit"
                label={busy ? 'Recording...' : 'Confirm Activation'}
                variant="primary"
                isDisabled={
                  activateConfirm.trim() !== 'ACTIVATE_PRODUCTION' ||
                  ownerSignOffName.trim().length < 2
                }
                isLoading={busy}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>

      <Dialog
        isOpen={editingFeedback !== null}
        onOpenChange={(open) => {
          if (!open) setEditingFeedback(null);
        }}
        width={480}
        purpose="form"
      >
        <form onSubmit={handleSaveFeedbackStatus}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>
              Triage Feedback #{editingFeedback?.id}
            </Heading>
            {editingFeedback ? (
              <Text type="body" color="secondary">
                {editingFeedback.submitted_by_name} ({editingFeedback.module_area}): &quot;
                {editingFeedback.message}&quot;
              </Text>
            ) : null}
            <Selector
              label="Status"
              value={fbStatus}
              onChange={(v) => setFbStatus((v as FeedbackRow['status']) || 'open')}
              options={[
                { value: 'open', label: 'Open' },
                { value: 'in_review', label: 'In Review' },
                { value: 'resolved', label: 'Resolved' },
                { value: 'deferred', label: 'Deferred' },
              ]}
            />
            <TextArea
              label="Owner Resolution Notes"
              value={fbOwnerNotes}
              onChange={setFbOwnerNotes}
              rows={3}
              placeholder="Document action taken or decision..."
            />
            <HStack hAlign="end" gap={2}>
              <Button
                label="Cancel"
                variant="secondary"
                onClick={() => setEditingFeedback(null)}
              />
              <Button
                type="submit"
                label={busy ? 'Saving...' : 'Save Status'}
                variant="primary"
                isLoading={busy}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}
