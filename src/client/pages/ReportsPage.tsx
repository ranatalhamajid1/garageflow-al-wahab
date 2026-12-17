import { useCallback, useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { Download } from 'lucide-react';
import { formatPkr } from '../../shared/money.js';
import { addDaysToDateString, karachiDateString } from '../../shared/time.js';
import { ApiClientError, api } from '../lib/api.js';
import { formatKarachiDate } from '../lib/format.js';
import { BarChart } from '../components/BarChart.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type CollectedMethodRow = {
  payment_method_code: string;
  payment_method_name: string;
  collected_paisa: number;
  count: number;
};

type OutstandingInvRow = {
  id: number;
  invoice_number: string;
  job_number: string;
  customer_name: string;
  due_date: string;
  status: string;
  balance_paisa: number;
};

type FrequentVehicleRow = {
  id: number;
  registration_number: string;
  make: string;
  model: string;
  customer_name: string;
  visits_count: number;
};

type CommonCategoryRow = {
  repair_category: string;
  job_count: number;
  total_revenue_paisa: number;
};

type RepeatCustomerRow = {
  id: number;
  name: string;
  phone: string;
  jobs_count: number;
  invoiced_total_paisa: number;
  last_visit_at: string;
};

type MechanicWorkloadRow = {
  id: number;
  name: string;
  active_jobs: number;
  completed_jobs: number;
  labour_billed_paisa: number;
};

type FrequentServiceRow = {
  service_name: string;
  usage_count: number;
  total_revenue_paisa: number;
};

interface OperationalReport {
  range: { from: string; to: string };
  summary: {
    collectedPaymentsPaisa: number;
    outstandingPaymentsPaisa: number;
    outstandingInvoicesCount: number;
    invoicedTotalPaisa: number;
    labourRevenuePaisa: number;
    partsRevenuePaisa: number;
    partsCogsPaisa: number;
    partsPurchasesPaisa: number;
    estimatedGrossProfitPaisa: number;
    completedJobsCount: number;
  };
  dailyRevenue: Array<{ day: string; collected_paisa: number; payment_count: number }>;
  weeklyRevenue: Array<{ week: string; collected_paisa: number; payment_count: number }>;
  monthlyRevenue: Array<{ month: string; collected_paisa: number; payment_count: number }>;
  collectedByMethod: CollectedMethodRow[];
  outstandingInvoices: OutstandingInvRow[];
  frequentVehicles: FrequentVehicleRow[];
  commonCategories: CommonCategoryRow[];
  repeatCustomers: RepeatCustomerRow[];
  mechanicWorkload: MechanicWorkloadRow[];
  mostFrequentServices: FrequentServiceRow[];
}

export function ReportsPage() {
  const today = karachiDateString();
  const [fromDate, setFromDate] = useState(() => addDaysToDateString(today, -30));
  const [toDate, setToDate] = useState(today);
  const [seriesMode, setSeriesMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [data, setData] = useState<OperationalReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ from: fromDate, to: toDate });
      const res = await api.get<OperationalReport>(`/api/reports/summary?${qs}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load financial reports.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportUrl = (kind: 'revenue' | 'invoices' | 'inventory' | 'job_cards') =>
    `/api/reports/export.csv?kind=${kind}&from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`;

  if (loading && !data) return <LoadingPanel label="Calculating workshop financial reports..." />;
  if (error && !data) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const { summary } = data;
  const chartData =
    seriesMode === 'daily'
      ? data.dailyRevenue.map((d) => ({
          label: d.day,
          value: d.collected_paisa,
          formattedValue: formatPkr(d.collected_paisa),
        }))
      : seriesMode === 'weekly'
        ? data.weeklyRevenue.map((w) => ({
            label: w.week,
            value: w.collected_paisa,
            formattedValue: formatPkr(w.collected_paisa),
          }))
        : data.monthlyRevenue.map((m) => ({
            label: m.month,
            value: m.collected_paisa,
            formattedValue: formatPkr(m.collected_paisa),
          }));

  return (
    <VStack gap={4}>
      <PageHeader
        title="Operational & Financial Reports"
        subtitle="Real-time revenue, collections, parts expenditure, gross profit, and service trends in PKR."
        actions={
          <>
            <Button
              label="Revenue CSV"
              size="sm"
              variant="secondary"
              icon={<Download size={14} />}
              onClick={() => window.location.assign(exportUrl('revenue'))}
            />
            <Button
              label="Invoices CSV"
              size="sm"
              variant="secondary"
              icon={<Download size={14} />}
              onClick={() => window.location.assign(exportUrl('invoices'))}
            />
            <Button
              label="Inventory CSV"
              size="sm"
              variant="secondary"
              icon={<Download size={14} />}
              onClick={() => window.location.assign(exportUrl('inventory'))}
            />
            <Button
              label="Jobs CSV"
              size="sm"
              variant="secondary"
              icon={<Download size={14} />}
              onClick={() => window.location.assign(exportUrl('job_cards'))}
            />
          </>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      <Section padding={3}>
        <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
          <HStack gap={2} wrap="wrap">
            <VStack gap={0.5}>
              <Text type="label" size="sm" weight="medium">
                From
              </Text>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                style={{
                  padding: '6px 10px',
                  borderRadius: 'var(--radius-element)',
                  border: '1px solid var(--color-border-control)',
                }}
              />
            </VStack>
            <VStack gap={0.5}>
              <Text type="label" size="sm" weight="medium">
                To
              </Text>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                style={{
                  padding: '6px 10px',
                  borderRadius: 'var(--radius-element)',
                  border: '1px solid var(--color-border-control)',
                }}
              />
            </VStack>
            <Button label="Apply" size="sm" variant="primary" onClick={load} />
          </HStack>
          <HStack gap={1.5} wrap="wrap">
            <Button
              label="7 Days"
              size="sm"
              variant="ghost"
              onClick={() => {
                setFromDate(addDaysToDateString(today, -7));
                setToDate(today);
              }}
            />
            <Button
              label="30 Days"
              size="sm"
              variant="ghost"
              onClick={() => {
                setFromDate(addDaysToDateString(today, -30));
                setToDate(today);
              }}
            />
            <Button
              label="90 Days"
              size="sm"
              variant="ghost"
              onClick={() => {
                setFromDate(addDaysToDateString(today, -90));
                setToDate(today);
              }}
            />
          </HStack>
        </HStack>
      </Section>

      <Banner
        status="info"
        title="Revenue vs. Margin Transparency"
        description="Collected Payments (cash received), Total Invoiced, Unpaid Receivables, Spare Parts Expenditure, and Estimated Gross Margin (Invoiced Net minus Parts COGS — excluding rent, salaries, and electricity) are separated cleanly."
      />

      <Grid columns={{ minWidth: 185, max: 3 }} gap={3}>
        <Card padding={4}>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Collected Payments (Cash In)
            </Text>
            <Heading level={2}>{formatPkr(summary.collectedPaymentsPaisa)}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Total Invoiced (Period)
            </Text>
            <Heading level={2}>{formatPkr(summary.invoicedTotalPaisa)}</Heading>
            <Text type="supporting" size="xsm" color="secondary">
              Completed Repair Jobs: {summary.completedJobsCount}
            </Text>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Unpaid Receivables
            </Text>
            <Heading level={2}>{formatPkr(summary.outstandingPaymentsPaisa)}</Heading>
            <Text type="supporting" size="xsm" color="secondary">
              {summary.outstandingInvoicesCount} open invoice(s)
            </Text>
          </VStack>
        </Card>
      </Grid>

      <Grid columns={{ minWidth: 185, max: 3 }} gap={3}>
        <Card padding={4}>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Labour Income (Invoiced)
            </Text>
            <Heading level={2}>{formatPkr(summary.labourRevenuePaisa)}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Spare Parts Expenditure
            </Text>
            <Heading level={2}>{formatPkr(summary.partsPurchasesPaisa)}</Heading>
            <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
              Consumed COGS on jobs: {formatPkr(summary.partsCogsPaisa)}
            </Text>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Estimated Gross Margin
            </Text>
            <Heading level={2}>{formatPkr(summary.estimatedGrossProfitPaisa)}</Heading>
            <Text type="supporting" size="xsm" color="secondary">
              Before workshop overheads
            </Text>
          </VStack>
        </Card>
      </Grid>

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <Heading level={3}>Revenue Collections</Heading>
              <TabList
                value={seriesMode}
                onChange={(v) => setSeriesMode(v as 'daily' | 'weekly' | 'monthly')}
                role="tablist"
                size="sm"
              >
                <Tab value="daily" label="Daily" />
                <Tab value="weekly" label="Weekly" />
                <Tab value="monthly" label="Monthly" />
              </TabList>
            </HStack>
            <BarChart data={chartData} emptyLabel="No payments collected in this date window." />
          </VStack>
        </Card>

        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Collections by Payment Method</Heading>
            <Table
              data={data.collectedByMethod}
              idKey="payment_method_code"
              density="compact"
              columns={[
                { key: 'payment_method_name', header: 'Payment Method' },
                {
                  key: 'count',
                  header: 'Receipts',
                  align: 'end',
                  renderCell: (m) => <Text hasTabularNumbers>{m.count}</Text>,
                },
                {
                  key: 'collected_paisa',
                  header: 'Collected',
                  align: 'end',
                  renderCell: (m) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {formatPkr(m.collected_paisa)}
                    </Text>
                  ),
                },
              ]}
            />
          </VStack>
        </Card>
      </Grid>

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Most Frequently Serviced Vehicles</Heading>
            <Table
              data={data.frequentVehicles}
              idKey="id"
              density="compact"
              columns={[
                {
                  key: 'registration_number',
                  header: 'Vehicle',
                  renderCell: (v) => (
                    <VStack gap={0}>
                      <Text weight="medium" size="sm">
                        {v.make} {v.model} ({v.registration_number})
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {v.customer_name}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'visits_count',
                  header: 'Visits',
                  align: 'end',
                  renderCell: (v) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {v.visits_count}
                    </Text>
                  ),
                },
              ]}
            />
          </VStack>
        </Card>

        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Most Common Repair Categories</Heading>
            <Table
              data={data.commonCategories}
              idKey="repair_category"
              density="compact"
              columns={[
                { key: 'repair_category', header: 'Category' },
                {
                  key: 'job_count',
                  header: 'Jobs',
                  align: 'end',
                  renderCell: (c) => <Text hasTabularNumbers>{c.job_count}</Text>,
                },
                {
                  key: 'total_revenue_paisa',
                  header: 'Invoiced',
                  align: 'end',
                  renderCell: (c) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {formatPkr(c.total_revenue_paisa)}
                    </Text>
                  ),
                },
              ]}
            />
          </VStack>
        </Card>
      </Grid>

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Mechanic Workload &amp; Labour Output</Heading>
            <Table
              data={data.mechanicWorkload}
              idKey="id"
              density="compact"
              columns={[
                { key: 'name', header: 'Mechanic' },
                {
                  key: 'active_jobs',
                  header: 'Active',
                  align: 'end',
                  renderCell: (m) => <Text hasTabularNumbers>{m.active_jobs}</Text>,
                },
                {
                  key: 'completed_jobs',
                  header: 'Completed',
                  align: 'end',
                  renderCell: (m) => <Text hasTabularNumbers>{m.completed_jobs}</Text>,
                },
                {
                  key: 'labour_billed_paisa',
                  header: 'Labour Billed',
                  align: 'end',
                  renderCell: (m) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {formatPkr(m.labour_billed_paisa)}
                    </Text>
                  ),
                },
              ]}
            />
          </VStack>
        </Card>

        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Repeat Customers (2+ Visits)</Heading>
            <Table
              data={data.repeatCustomers}
              idKey="id"
              density="compact"
              columns={[
                {
                  key: 'name',
                  header: 'Customer',
                  renderCell: (c) => (
                    <VStack gap={0}>
                      <Text weight="medium" size="sm">
                        {c.name}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {c.phone}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'jobs_count',
                  header: 'Jobs',
                  align: 'end',
                  renderCell: (c) => <Text hasTabularNumbers>{c.jobs_count}</Text>,
                },
                {
                  key: 'invoiced_total_paisa',
                  header: 'Invoiced',
                  align: 'end',
                  renderCell: (c) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {formatPkr(c.invoiced_total_paisa)}
                    </Text>
                  ),
                },
              ]}
            />
          </VStack>
        </Card>
      </Grid>

      <Section padding={4}>
        <VStack gap={3}>
          <Heading level={3}>Most Frequent Services &amp; Labour Items</Heading>
          <Table
            data={data.mostFrequentServices}
            idKey="service_name"
            density="compact"
            columns={[
              { key: 'service_name', header: 'Service / Operation' },
              {
                key: 'usage_count',
                header: 'Count',
                align: 'end',
                renderCell: (s) => <Text hasTabularNumbers>{s.usage_count}</Text>,
              },
              {
                key: 'total_revenue_paisa',
                header: 'Total Billed',
                align: 'end',
                renderCell: (s) => (
                  <Text weight="semibold" hasTabularNumbers>
                    {formatPkr(s.total_revenue_paisa)}
                  </Text>
                ),
              },
            ]}
          />
        </VStack>
      </Section>

      <Section padding={4}>
        <VStack gap={3}>
          <Heading level={3}>Outstanding Invoices</Heading>
          <Table
            data={data.outstandingInvoices}
            idKey="id"
            density="compact"
            columns={[
              { key: 'invoice_number', header: 'Invoice #' },
              { key: 'job_number', header: 'Job #' },
              { key: 'customer_name', header: 'Customer' },
              {
                key: 'due_date',
                header: 'Due Date',
                renderCell: (i) => <Text hasTabularNumbers>{formatKarachiDate(i.due_date)}</Text>,
              },
              {
                key: 'status',
                header: 'Status',
                renderCell: (i) => <StatusIndicator status={i.status} />,
              },
              {
                key: 'balance_paisa',
                header: 'Balance',
                align: 'end',
                renderCell: (i) => (
                  <Text weight="semibold" hasTabularNumbers>
                    {formatPkr(i.balance_paisa)}
                  </Text>
                ),
              },
            ]}
          />
        </VStack>
      </Section>
    </VStack>
  );
}
