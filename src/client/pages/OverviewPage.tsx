import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { CarFront, RefreshCw } from 'lucide-react';
import { formatPkr } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatJobStatusLabel, formatKarachiDateTime } from '../lib/format.js';
import { useUiLanguage } from '../lib/i18n.js';
import { BarChart } from '../components/BarChart.js';
import { LiquidMomentumCard } from '../components/MotionPrimitives.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type TodayApptRow = {
  id: number;
  customer_name: string;
  vehicle_summary: string;
  service_type: string;
  scheduled_start: string;
  status: string;
  mechanic_name: string | null;
};

type LowStockRow = {
  id: number;
  sku: string;
  name: string;
  unit: string;
  quantity_on_hand: number;
  reorder_level: number;
};

type RecentTxnRow = {
  id: number;
  receipt_number: string;
  invoice_number: string;
  customer_name: string;
  payment_method_name: string;
  amount_paisa: number;
  paid_at: string;
};

type MechanicJobRow = {
  id: number;
  job_number: string;
  status: string;
  repair_category: string;
  customer_name: string;
  registration_number: string;
  make: string;
  model: string;
  created_at: string;
};

interface OverviewResponse {
  todayDate: string;
  kpis: {
    todaysAppointments: number;
    activeRepairJobs: number;
    awaitingParts: number;
    readyForCollection: number;
    pendingCustomerApprovals: number;
    todaysCollectedPaisa: number;
    monthlyCollectedPaisa: number;
    totalCollectedPaisa: number;
    outstandingPaymentsPaisa: number;
    outstandingInvoicesCount: number;
    lowStockPartsCount: number;
  };
  todayAppointments: TodayApptRow[];
  awaitingParts: Array<{
    id: number;
    job_number: string;
    customer_name: string;
    registration_number: string;
    make: string;
    model: string;
  }>;
  readyForCollection: Array<{
    id: number;
    job_number: string;
    customer_name: string;
    registration_number: string;
    make: string;
    model: string;
    ready_for_collection_since: string | null;
  }>;
  pendingApprovals: Array<{
    id: number;
    job_number: string;
    customer_name: string;
    registration_number: string;
    make: string;
    model: string;
    estimate_number: string | null;
    approval_token: string | null;
    grand_total_paisa: number | null;
  }>;
  lowStockParts: LowStockRow[];
  recentTransactions: RecentTxnRow[];
  activityTimeline: Array<{
    id: number;
    job_card_id: number;
    job_number: string;
    registration_number: string;
    description: string;
    actor_name: string;
    created_at: string;
  }>;
  statusBreakdown: Array<{ status: string; count: number }>;
}

function MetricTile({
  label,
  value,
  hint,
  href,
}: {
  label: string;
  value: string;
  hint: string;
  href: string;
}) {
  return (
    <LiquidMomentumCard padding={4}>
      <VStack gap={1}>
        <Text type="supporting" size="sm" color="secondary">
          {label}
        </Text>
        <Heading level={2}>{value}</Heading>
        <HStack hAlign="between" vAlign="center">
          <Text type="supporting" size="xsm" color="secondary">
            {hint}
          </Text>
          <Link href={href} type="supporting" size="sm">
            View
          </Link>
        </HStack>
      </VStack>
    </LiquidMomentumCard>
  );
}

export function OverviewPage() {
  const { user, can } = useAuth();
  const { t } = useUiLanguage();
  const navigate = useNavigate();

  const isMechanic = user?.role === 'mechanic';
  const isCashier = user?.role === 'cashier';
  const canIntake = can('owner', 'service_advisor');

  const [data, setData] = useState<OverviewResponse | null>(null);
  const [mechanicJobs, setMechanicJobs] = useState<MechanicJobRow[]>([]);
  const [mechanics, setMechanics] = useState<Array<{ id: number; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Quick Walk-In Intake Dialog (Service Advisor / Owner)
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [wkName, setWkName] = useState('');
  const [wkPhone, setWkPhone] = useState('');
  const [wkPlate, setWkPlate] = useState('');
  const [wkMake, setWkMake] = useState('');
  const [wkModel, setWkModel] = useState('');
  const [wkVehicleType, setWkVehicleType] = useState<'car' | 'motorcycle' | 'other'>('car');
  const [wkMileage, setWkMileage] = useState('');
  const [wkCategory, setWkCategory] = useState('General Service');
  const [wkComplaints, setWkComplaints] = useState('');
  const [wkMechanicId, setWkMechanicId] = useState('');
  const [wkConsent, setWkConsent] = useState(true);
  const [wkSubmitting, setWkSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<OverviewResponse>('/api/dashboard/overview');
      setData(res);

      if (user?.role === 'mechanic') {
        const mjRes = await api.get<{ items: MechanicJobRow[] }>(
          `/api/job-cards?mechanicId=${user.id}&pageSize=30`
        );
        setMechanicJobs(
          mjRes.items.filter((j) => j.status !== 'delivered' && j.status !== 'cancelled')
        );
      } else if (user?.role === 'owner' || user?.role === 'service_advisor') {
        const mRes = await api.get<{ items: Array<{ id: number; name: string }> }>(
          '/api/team?role=mechanic'
        );
        setMechanics(mRes.items);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load workshop overview.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.role]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleWalkinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setWkSubmitting(true);
    setError(null);
    try {
      const res = await api.post<{ jobCard: { job: { id: number; job_number: string } } }>(
        '/api/customers/quick-walkin',
        {
          customer_name: wkName,
          customer_phone: wkPhone,
          whatsapp_opt_in: wkConsent,
          registration_number: wkPlate,
          make: wkMake,
          model: wkModel,
          vehicle_type: wkVehicleType,
          current_mileage: Number.parseInt(wkMileage || '0', 10) || 0,
          repair_category: wkCategory,
          customer_complaints: wkComplaints,
          assigned_mechanic_id: wkMechanicId ? Number(wkMechanicId) : null,
        }
      );
      setWalkinOpen(false);
      setNotice(`Walk-in job card ${res.jobCard.job.job_number} opened.`);
      navigate(`/job-cards/${res.jobCard.job.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to register walk-in intake.');
    } finally {
      setWkSubmitting(false);
    }
  };

  if (loading && !data) return <LoadingPanel label="Loading live workshop metrics..." />;
  if (error && !data) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const { kpis } = data;

  return (
    <VStack gap={5}>
      <PageHeader
        title={t('overview_title')}
        subtitle={`Live operational floor status for ${data.todayDate} (Asia/Karachi)`}
        actions={
          <>
            <Button
              label={t('refresh')}
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} />}
              isLoading={loading}
              onClick={load}
            />
            {canIntake ? (
              <Button
                label={t('walkin_button')}
                variant="secondary"
                size="sm"
                icon={<CarFront size={14} />}
                onClick={() => setWalkinOpen(true)}
              />
            ) : null}
            {canIntake ? (
              <Button label={t('open_job_card')} variant="primary" size="sm" href="/job-cards" />
            ) : isCashier ? (
              <Button label="Collect Payment" variant="primary" size="sm" href="/invoices" />
            ) : (
              <Button label="My Job Queue" variant="primary" size="sm" href="/job-cards" />
            )}
          </>
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      {isMechanic ? (
        <Banner
          status="info"
          title="Mechanic Bay Workspace"
          description="Open any assigned job card below to record inspection findings, request spare parts, update repair status, or mark vehicles Ready for Collection."
        />
      ) : isCashier ? (
        <Banner
          status="info"
          title="Cashier Billing & Collection Desk"
          description="Verify today's cash/IBFT receipts, record partial or full payments, and print customer receipts under Invoices."
        />
      ) : null}

      <Grid columns={{ minWidth: 185, max: 5 }} gap={3}>
        <MetricTile
          label="Today's Bookings"
          value={String(kpis.todaysAppointments)}
          hint="Scheduled & arrived today"
          href="/appointments"
        />
        <MetricTile
          label="Vehicles In Repair"
          value={String(kpis.activeRepairJobs)}
          hint="Active workshop job cards"
          href="/job-cards"
        />
        <MetricTile
          label="Awaiting Approval"
          value={String(kpis.pendingCustomerApprovals)}
          hint="Quotes pending response"
          href="/job-cards"
        />
        <MetricTile
          label="Awaiting Spare Parts"
          value={String(kpis.awaitingParts)}
          hint="Jobs in parts pending"
          href="/job-cards"
        />
        <MetricTile
          label="Ready for Collection"
          value={String(kpis.readyForCollection)}
          hint="Waiting for pickup"
          href="/job-cards"
        />
      </Grid>

      {!isMechanic ? (
        <Grid columns={{ minWidth: 200, max: 4 }} gap={3}>
          <MetricTile
            label="Today's Collected"
            value={formatPkr(kpis.todaysCollectedPaisa)}
            hint="Cash / IBFT collected today"
            href="/invoices"
          />
          <MetricTile
            label="Monthly Collected"
            value={formatPkr(kpis.monthlyCollectedPaisa)}
            hint={`Total to date: ${formatPkr(kpis.totalCollectedPaisa)}`}
            href="/reports"
          />
          <MetricTile
            label="Outstanding Payments"
            value={formatPkr(kpis.outstandingPaymentsPaisa)}
            hint={`${kpis.outstandingInvoicesCount} open invoice(s)`}
            href="/invoices"
          />
          <MetricTile
            label="Low-Stock Warnings"
            value={String(kpis.lowStockPartsCount)}
            hint="At or below reorder level"
            href="/inventory"
          />
        </Grid>
      ) : null}

      {isMechanic ? (
        <Section padding={4}>
          <VStack gap={3}>
            <Heading level={3}>My Assigned Repair Jobs ({mechanicJobs.length})</Heading>
            {mechanicJobs.length === 0 ? (
              <Text type="supporting" color="secondary">
                No active jobs currently assigned to you.
              </Text>
            ) : (
              <Table
                data={mechanicJobs}
                idKey="id"
                density="compact"
                columns={[
                  { key: 'job_number', header: 'Job #' },
                  {
                    key: 'registration_number',
                    header: 'Vehicle',
                    renderCell: (j) => (
                      <Text size="sm">
                        {j.make} {j.model} ({j.registration_number})
                      </Text>
                    ),
                  },
                  { key: 'repair_category', header: 'Category' },
                  {
                    key: 'status',
                    header: 'Stage',
                    renderCell: (j) => <StatusIndicator status={j.status} />,
                  },
                  {
                    key: 'actions',
                    header: 'Work',
                    align: 'end',
                    renderCell: (j) => (
                      <Button label="Open Job" size="sm" variant="primary" href={`/job-cards/${j.id}`} />
                    ),
                  },
                ]}
              />
            )}
          </VStack>
        </Section>
      ) : null}

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={3}>Today&apos;s Appointments</Heading>
              <Link href="/appointments" size="sm">
                Calendar
              </Link>
            </HStack>
            {data.todayAppointments.length === 0 ? (
              <Text type="supporting" color="secondary">
                No appointments scheduled for today.
              </Text>
            ) : (
              <Table
                data={data.todayAppointments}
                idKey="id"
                density="compact"
                columns={[
                  {
                    key: 'customer_name',
                    header: 'Customer / Vehicle',
                    renderCell: (a) => (
                      <VStack gap={0}>
                        <Text weight="medium" size="sm">
                          {a.customer_name}
                        </Text>
                        <Text type="supporting" size="xsm" color="secondary">
                          {a.vehicle_summary}
                        </Text>
                      </VStack>
                    ),
                  },
                  {
                    key: 'scheduled_start',
                    header: 'Slot',
                    renderCell: (a) => (
                      <Text type="supporting" size="sm" hasTabularNumbers>
                        {formatKarachiDateTime(a.scheduled_start)}
                      </Text>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    renderCell: (a) => <StatusIndicator status={a.status} />,
                  },
                ]}
              />
            )}
          </VStack>
        </Card>

        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Job Pipeline Distribution</Heading>
            <BarChart
              data={data.statusBreakdown.map((s) => ({
                label: formatJobStatusLabel(s.status),
                value: s.count,
                formattedValue: `${s.count} job${s.count === 1 ? '' : 's'}`,
              }))}
              emptyLabel="No active or completed jobs recorded yet."
            />
          </VStack>
        </Card>
      </Grid>

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Pending Approvals &amp; Parts Pending</Heading>
            {data.pendingApprovals.length === 0 && data.awaitingParts.length === 0 ? (
              <Text type="supporting" color="secondary">
                No estimates awaiting response or jobs stalled on spare parts.
              </Text>
            ) : (
              <List density="compact" hasDividers edge="bleed">
                {data.pendingApprovals.map((item) => (
                  <ListItem
                    key={`app-${item.id}`}
                    label={`${item.job_number} · ${item.customer_name} (Approval)`}
                    description={
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {item.make} {item.model} ({item.registration_number})
                        {item.grand_total_paisa !== null
                          ? ` · ${formatPkr(item.grand_total_paisa)}`
                          : ''}
                      </Text>
                    }
                    endContent={
                      <HStack gap={1.5}>
                        {item.approval_token ? (
                          <Button
                            label="Quote"
                            size="sm"
                            variant="ghost"
                            href={`/estimate/${item.approval_token}`}
                          />
                        ) : null}
                        <Button
                          label="Open"
                          size="sm"
                          variant="secondary"
                          href={`/job-cards/${item.id}`}
                        />
                      </HStack>
                    }
                  />
                ))}
                {data.awaitingParts.map((item) => (
                  <ListItem
                    key={`parts-${item.id}`}
                    label={`${item.job_number} · ${item.make} ${item.model} (Parts Pending)`}
                    description={`${item.registration_number} · ${item.customer_name}`}
                    endContent={
                      <Button
                        label="Issue Parts"
                        size="sm"
                        variant="secondary"
                        href={`/job-cards/${item.id}`}
                      />
                    }
                  />
                ))}
              </List>
            )}
          </VStack>
        </Card>

        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Vehicles Ready for Collection</Heading>
            {data.readyForCollection.length === 0 ? (
              <Text type="supporting" color="secondary">
                No vehicles waiting for pickup.
              </Text>
            ) : (
              <List density="compact" hasDividers edge="bleed">
                {data.readyForCollection.map((item) => (
                  <ListItem
                    key={item.id}
                    label={`${item.job_number} · ${item.make} ${item.model}`}
                    description={
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {item.registration_number} · {item.customer_name}
                      </Text>
                    }
                    endContent={
                      <Button
                        label="Deliver"
                        size="sm"
                        variant="secondary"
                        href={`/job-cards/${item.id}`}
                      />
                    }
                  />
                ))}
              </List>
            )}
          </VStack>
        </Card>
      </Grid>

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={3}>Inventory Shortage Warnings</Heading>
              <Link href="/inventory" size="sm">
                Inventory
              </Link>
            </HStack>
            {data.lowStockParts.length === 0 ? (
              <Text type="supporting" color="secondary">
                All active spare parts are above reorder thresholds.
              </Text>
            ) : (
              <Table
                data={data.lowStockParts}
                idKey="id"
                density="compact"
                columns={[
                  {
                    key: 'name',
                    header: 'Part',
                    renderCell: (p) => (
                      <VStack gap={0}>
                        <Text weight="medium" size="sm">
                          {p.name}
                        </Text>
                        <Text type="supporting" size="xsm" color="secondary">
                          {p.sku}
                        </Text>
                      </VStack>
                    ),
                  },
                  {
                    key: 'quantity_on_hand',
                    header: 'On Hand',
                    align: 'end',
                    renderCell: (p) => (
                      <Text weight="semibold" hasTabularNumbers>
                        {p.quantity_on_hand} {p.unit}
                      </Text>
                    ),
                  },
                  {
                    key: 'reorder_level',
                    header: 'Reorder At',
                    align: 'end',
                    renderCell: (p) => <Text hasTabularNumbers>{p.reorder_level}</Text>,
                  },
                ]}
              />
            )}
          </VStack>
        </Card>

        {!isMechanic ? (
          <Card padding={4}>
            <VStack gap={3}>
              <HStack hAlign="between" vAlign="center">
                <Heading level={3}>Recent Payments</Heading>
                <Link href="/invoices" size="sm">
                  Invoices
                </Link>
              </HStack>
              {data.recentTransactions.length === 0 ? (
                <Text type="supporting" color="secondary">
                  No payment receipts recorded yet.
                </Text>
              ) : (
                <Table
                  data={data.recentTransactions}
                  idKey="id"
                  density="compact"
                  columns={[
                    {
                      key: 'receipt_number',
                      header: 'Receipt',
                      renderCell: (tRow) => (
                        <VStack gap={0}>
                          <Text weight="medium" size="sm" hasTabularNumbers>
                            {tRow.receipt_number}
                          </Text>
                          <Text type="supporting" size="xsm" color="secondary">
                            {tRow.customer_name} · {tRow.invoice_number}
                          </Text>
                        </VStack>
                      ),
                    },
                    { key: 'payment_method_name', header: 'Method' },
                    {
                      key: 'amount_paisa',
                      header: 'Amount',
                      align: 'end',
                      renderCell: (tRow) => (
                        <Text weight="semibold" hasTabularNumbers>
                          {formatPkr(tRow.amount_paisa)}
                        </Text>
                      ),
                    },
                  ]}
                />
              )}
            </VStack>
          </Card>
        ) : null}
      </Grid>

      <Section padding={4}>
        <VStack gap={3}>
          <Heading level={3}>Operational Activity Feed</Heading>
          {data.activityTimeline.length === 0 ? (
            <Text type="supporting" color="secondary">
              No workshop job events logged yet.
            </Text>
          ) : (
            <List density="compact" hasDividers edge="bleed">
              {data.activityTimeline.map((ev) => (
                <ListItem
                  key={ev.id}
                  label={`${ev.job_number} (${ev.registration_number}) — ${ev.description}`}
                  description={`${ev.actor_name} · ${formatKarachiDateTime(ev.created_at)}`}
                  endContent={
                    <Button
                      label="Inspect"
                      size="sm"
                      variant="ghost"
                      href={`/job-cards/${ev.job_card_id}`}
                    />
                  }
                />
              ))}
            </List>
          )}
        </VStack>
      </Section>

      <Dialog isOpen={walkinOpen} onOpenChange={setWalkinOpen} width={540} purpose="form">
        <form onSubmit={handleWalkinSubmit}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>Quick Walk-In Intake</Heading>
            <Text type="supporting" color="secondary">
              Registers customer (or matches phone), registers vehicle (or matches plate), and opens a tracked Job Card in one step.
            </Text>
            <Grid columns={{ minWidth: 200, max: 2 }} gap={2}>
              <TextInput
                label="Customer Name"
                value={wkName}
                onChange={setWkName}
                isRequired
              />
              <TextInput
                label="Phone Number"
                type="tel"
                value={wkPhone}
                onChange={setWkPhone}
                placeholder="0300-1234567"
                isRequired
              />
            </Grid>
            <Grid columns={{ minWidth: 160, max: 3 }} gap={2}>
              <TextInput
                label="Plate Number"
                value={wkPlate}
                onChange={setWkPlate}
                placeholder="MNA-22-410"
                isRequired
              />
              <TextInput
                label="Make"
                value={wkMake}
                onChange={setWkMake}
                placeholder="Suzuki"
                isRequired
              />
              <TextInput
                label="Model"
                value={wkModel}
                onChange={setWkModel}
                placeholder="Alto VXR"
                isRequired
              />
            </Grid>
            <Grid columns={{ minWidth: 160, max: 3 }} gap={2}>
              <Selector
                label="Vehicle Type"
                value={wkVehicleType}
                onChange={(v) =>
                  setWkVehicleType((v as 'car' | 'motorcycle' | 'other') || 'car')
                }
                options={[
                  { value: 'car', label: 'Car / SUV' },
                  { value: 'motorcycle', label: 'Motorcycle' },
                  { value: 'other', label: 'Other' },
                ]}
              />
              <TextInput
                label="Odometer (km)"
                inputMode="numeric"
                value={wkMileage}
                onChange={setWkMileage}
              />
              <TextInput
                label="Category"
                value={wkCategory}
                onChange={setWkCategory}
              />
            </Grid>
            <Selector
              label="Assign Mechanic (Optional)"
              value={wkMechanicId}
              onChange={(v) => setWkMechanicId(v ?? '')}
              placeholder="Unassigned"
              options={mechanics.map((m) => ({ value: String(m.id), label: m.name }))}
            />
            <TextArea
              label="Reported Complaints / Work Requested"
              value={wkComplaints}
              onChange={setWkComplaints}
              rows={2}
              isRequired
            />
            <Switch
              label="Customer consents to WhatsApp service reminders"
              value={wkConsent}
              onChange={setWkConsent}
            />
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setWalkinOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={wkSubmitting ? 'Opening...' : 'Open Walk-In Job Card'}
                isLoading={wkSubmitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}
