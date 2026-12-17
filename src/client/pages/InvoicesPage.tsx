import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { Pagination } from '@astryxdesign/core/Pagination';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { Plus, Printer } from 'lucide-react';
import { formatPkr, pkrToPaisa } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatKarachiDate } from '../lib/format.js';
import {
  EmptyStatePanel,
  ErrorBanner,
  LoadingPanel,
  PageHeader,
} from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type InvoiceItem = {
  id: number;
  invoice_number: string;
  job_card_id: number;
  job_number: string;
  customer_name: string;
  registration_number: string;
  make: string;
  model: string;
  issue_date: string;
  due_date: string;
  status: string;
  grand_total_paisa: number;
  paid_paisa: number;
  balance_paisa: number;
};

export function InvoicesPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const canCreate = can('owner', 'service_advisor', 'cashier');

  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [uninvoicedJobs, setUninvoicedJobs] = useState<
    Array<{
      id: number;
      job_number: string;
      customer_name: string;
      registration_number: string;
      labour_total_paisa: number;
      parts_total_paisa: number;
    }>
  >([]);
  const [selectedJobId, setSelectedJobId] = useState('');
  const [discountPkr, setDiscountPkr] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await api.get<{ items: InvoiceItem[]; total: number }>(`/api/invoices?${qs}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load invoices.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const openGenerateModal = async () => {
    setFormError(null);
    setModalOpen(true);
    try {
      const res = await api.get<{
        items: Array<{
          id: number;
          job_number: string;
          customer_name: string;
          registration_number: string;
          labour_total_paisa: number;
          parts_total_paisa: number;
          invoice_id: number | null;
          status: string;
        }>;
      }>('/api/job-cards?pageSize=100');
      setUninvoicedJobs(
        res.items.filter(
          (j) => !j.invoice_id && j.status !== 'cancelled' && j.labour_total_paisa + j.parts_total_paisa > 0
        )
      );
    } catch {
      setFormError('Could not load open job cards.');
    }
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedJobId) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await api.post<{ invoice: { id: number } }>(
        `/api/invoices/from-job/${selectedJobId}`,
        { discount_paisa: pkrToPaisa(Number.parseFloat(discountPkr || '0') || 0) }
      );
      setModalOpen(false);
      navigate(`/invoices/${res.invoice.id}`);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to generate invoice.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VStack gap={4}>
      <PageHeader
        title="Invoices & Payments"
        subtitle="Issue PKR invoices from job cards, record partial settlements, and print customer receipts."
        actions={
          canCreate ? (
            <Button
              label="Generate Invoice"
              variant="primary"
              size="sm"
              icon={<Plus size={14} />}
              onClick={openGenerateModal}
            />
          ) : null
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      <Section padding={3}>
        <VStack gap={3}>
          <TabList
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v);
              setPage(1);
            }}
            role="tablist"
          >
            <Tab value="all" label="All" />
            <Tab value="unpaid" label="Unpaid" />
            <Tab value="partial" label="Partial" />
            <Tab value="overdue" label="Overdue" />
            <Tab value="paid" label="Paid" />
          </TabList>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <TextInput
              label="Search Invoices"
              isLabelHidden
              placeholder="Invoice #, job #, customer, plate..."
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              hasClear
              width={280}
            />
            <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>
              {total} invoice{total === 1 ? '' : 's'}
            </Text>
          </HStack>
        </VStack>
      </Section>

      {loading ? (
        <LoadingPanel label="Loading invoices..." />
      ) : items.length === 0 ? (
        <EmptyStatePanel
          title="No invoices found"
          description="Generate an invoice from any job card with labour or spare parts."
        />
      ) : (
        <Section padding={2}>
          <VStack gap={3}>
            <Table
              data={items}
              idKey="id"
              density="balanced"
              hasHover
              columns={[
                {
                  key: 'invoice_number',
                  header: 'Invoice #',
                  renderCell: (inv) => (
                    <VStack gap={0}>
                      <Link href={`/invoices/${inv.id}`} weight="semibold">
                        {inv.invoice_number}
                      </Link>
                      <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
                        {inv.job_number}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'customer_name',
                  header: 'Customer & Vehicle',
                  renderCell: (inv) => (
                    <VStack gap={0}>
                      <Text size="sm" weight="medium">
                        {inv.customer_name}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {inv.make} {inv.model} ({inv.registration_number})
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'due_date',
                  header: 'Due Date',
                  renderCell: (inv) => (
                    <Text type="supporting" size="sm" hasTabularNumbers>
                      {formatKarachiDate(inv.due_date)}
                    </Text>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  renderCell: (inv) => <StatusIndicator status={inv.status} />,
                },
                {
                  key: 'grand_total_paisa',
                  header: 'Total',
                  align: 'end',
                  renderCell: (inv) => (
                    <Text hasTabularNumbers>{formatPkr(inv.grand_total_paisa)}</Text>
                  ),
                },
                {
                  key: 'balance_paisa',
                  header: 'Balance',
                  align: 'end',
                  renderCell: (inv) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {formatPkr(inv.balance_paisa)}
                    </Text>
                  ),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'end',
                  renderCell: (inv) => (
                    <HStack gap={1} hAlign="end">
                      <Button
                        label="Open"
                        size="sm"
                        variant="secondary"
                        href={`/invoices/${inv.id}`}
                      />
                      <Button
                        label="Print"
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        icon={<Printer size={14} />}
                        href={`/print/invoice/${inv.id}`}
                      />
                    </HStack>
                  ),
                },
              ]}
            />
            {total > 20 ? (
              <Pagination page={page} pageSize={20} totalItems={total} onChange={setPage} />
            ) : null}
          </VStack>
        </Section>
      )}

      <Dialog isOpen={modalOpen} onOpenChange={setModalOpen} width={480} purpose="form">
        <form onSubmit={handleGenerate}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>Generate Invoice from Job Card</Heading>
            {formError ? <Banner status="error" title={formError} /> : null}
            <Selector
              label="Uninvoiced Job Card"
              hasSearch
              hasClear
              isRequired
              value={selectedJobId || null}
              onChange={(v) => setSelectedJobId(v ?? '')}
              placeholder="Select job card..."
              options={uninvoicedJobs.map((j) => ({
                value: String(j.id),
                label: `${j.job_number} · ${j.customer_name} (${j.registration_number}) · ${formatPkr(j.labour_total_paisa + j.parts_total_paisa)}`,
              }))}
            />
            <TextInput
              label="Discount (PKR)"
              inputMode="decimal"
              value={discountPkr}
              onChange={setDiscountPkr}
            />
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setModalOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Generating...' : 'Create Invoice'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}
