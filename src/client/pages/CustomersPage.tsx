import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer } from '@astryxdesign/core/Drawer';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Pagination } from '@astryxdesign/core/Pagination';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { Archive, Edit3, Plus, Trash2 } from 'lucide-react';
import { formatPkr } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatKarachiDate, formatKarachiDateTime } from '../lib/format.js';
import {
  EmptyStatePanel,
  ErrorBanner,
  LoadingPanel,
  PageHeader,
} from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type CustomerRow = {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  address: string | null;
  notes: string | null;
  whatsapp_opt_in: number;
  is_archived: number;
  vehicles_count: number;
  jobs_count: number;
  outstanding_balance_paisa: number;
};

interface CustomerDetail {
  customer: CustomerRow;
  vehicles: Array<{
    id: number;
    registration_number: string;
    make: string;
    model: string;
    vehicle_type: string;
    current_mileage: number;
  }>;
  jobCards: Array<{
    id: number;
    job_number: string;
    status: string;
    registration_number: string;
    make: string;
    model: string;
    repair_category: string;
    created_at: string;
  }>;
  invoices: Array<{
    id: number;
    invoice_number: string;
    job_number: string;
    status: string;
    grand_total_paisa: number;
    balance_paisa: number;
    issue_date: string;
  }>;
}

export function CustomersPage() {
  const { can } = useAuth();
  const canEdit = can('owner', 'service_advisor', 'cashier');
  const canArchive = can('owner', 'service_advisor');

  const [search, setSearch] = useState('');
  const [archivedFilter, setArchivedFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [hasOutstanding, setHasOutstanding] = useState(false);
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<CustomerRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [whatsappOptIn, setWhatsappOptIn] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Detail Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        archived: archivedFilter,
      });
      if (search.trim()) qs.set('search', search.trim());
      if (hasOutstanding) qs.set('hasOutstanding', 'true');
      const res = await api.get<{ items: CustomerRow[]; total: number }>(`/api/customers?${qs}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load customers.');
    } finally {
      setLoading(false);
    }
  }, [page, archivedFilter, search, hasOutstanding]);

  useEffect(() => {
    void load();
  }, [load]);

  const openModal = (row?: CustomerRow) => {
    setFormError(null);
    if (row) {
      setEditingId(row.id);
      setName(row.name);
      setPhone(row.phone);
      setEmail(row.email ?? '');
      setAddress(row.address ?? '');
      setNotes(row.notes ?? '');
      setWhatsappOptIn(row.whatsapp_opt_in !== 0);
    } else {
      setEditingId(null);
      setName('');
      setPhone('');
      setEmail('');
      setAddress('');
      setNotes('');
      setWhatsappOptIn(true);
    }
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const payload = {
        name,
        phone,
        email: email.trim() || null,
        address: address.trim() || null,
        notes: notes.trim() || null,
        whatsapp_opt_in: whatsappOptIn,
      };
      if (editingId) {
        await api.patch(`/api/customers/${editingId}`, payload);
        setNotice('Customer updated.');
      } else {
        await api.post('/api/customers', payload);
        setNotice('Customer added.');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to save customer.');
    } finally {
      setSubmitting(false);
    }
  };

  const openDetail = async (id: number) => {
    setDrawerOpen(true);
    try {
      const d = await api.get<CustomerDetail>(`/api/customers/${id}`);
      setDetail(d);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load customer history.');
      setDrawerOpen(false);
    }
  };

  const handleArchive = async (row: CustomerRow) => {
    setError(null);
    try {
      await api.post(`/api/customers/${row.id}/archive`, { is_archived: row.is_archived === 0 });
      setNotice(row.is_archived === 0 ? 'Customer archived.' : 'Customer restored.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Archive operation failed.');
    }
  };

  const handleDelete = async (row: CustomerRow) => {
    setError(null);
    try {
      await api.del(`/api/customers/${row.id}`);
      setNotice(`Customer ${row.name} deleted.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Delete blocked.');
    }
  };

  return (
    <VStack gap={4}>
      <PageHeader
        title="Customers"
        subtitle="Customer profiles, vehicles owned, repair history, and outstanding PKR balances."
        actions={
          canEdit ? (
            <Button
              label="Add Customer"
              variant="primary"
              size="sm"
              icon={<Plus size={14} />}
              onClick={() => openModal()}
            />
          ) : null
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      <Section padding={3}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} wrap="wrap" vAlign="center">
            <TextInput
              label="Search Customers"
              isLabelHidden
              placeholder="Search name, phone, email..."
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              hasClear
              width={260}
            />
            <Selector
              label="Status"
              isLabelHidden
              value={archivedFilter}
              onChange={(v) => {
                setArchivedFilter((v as 'active' | 'archived' | 'all') || 'active');
                setPage(1);
              }}
              width={150}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'archived', label: 'Archived' },
                { value: 'all', label: 'All' },
              ]}
            />
            <Switch
              label="Outstanding Balance Only"
              value={hasOutstanding}
              onChange={(v) => {
                setHasOutstanding(v);
                setPage(1);
              }}
            />
          </HStack>
          <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>
            {total} customer{total === 1 ? '' : 's'}
          </Text>
        </HStack>
      </Section>

      {loading ? (
        <LoadingPanel label="Loading customers..." />
      ) : items.length === 0 ? (
        <EmptyStatePanel
          title="No customers found"
          description="Try clearing search filters or add a new customer record."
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
                  key: 'name',
                  header: 'Customer',
                  renderCell: (c) => (
                    <VStack gap={0}>
                      <Link
                        href={`#customer-${c.id}`}
                        weight="semibold"
                        onClick={(e) => {
                          e.preventDefault();
                          openDetail(c.id);
                        }}
                      >
                        {c.name}
                      </Link>
                      <Text type="supporting" size="xsm" color="secondary">
                        {c.address || c.email || 'No address recorded'}
                      </Text>
                    </VStack>
                  ),
                },
                { key: 'phone', header: 'Phone' },
                {
                  key: 'vehicles_count',
                  header: 'Vehicles',
                  align: 'end',
                  renderCell: (c) => <Text hasTabularNumbers>{c.vehicles_count}</Text>,
                },
                {
                  key: 'jobs_count',
                  header: 'Jobs',
                  align: 'end',
                  renderCell: (c) => <Text hasTabularNumbers>{c.jobs_count}</Text>,
                },
                {
                  key: 'outstanding_balance_paisa',
                  header: 'Outstanding',
                  align: 'end',
                  renderCell: (c) => (
                    <Text
                      weight={c.outstanding_balance_paisa > 0 ? 'semibold' : 'normal'}
                      hasTabularNumbers
                    >
                      {formatPkr(c.outstanding_balance_paisa)}
                    </Text>
                  ),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'end',
                  renderCell: (c) => (
                    <HStack gap={1} hAlign="end">
                      <Button
                        label="History"
                        size="sm"
                        variant="secondary"
                        onClick={() => openDetail(c.id)}
                      />
                      {canEdit ? (
                        <Button
                          label="Edit"
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          icon={<Edit3 size={14} />}
                          onClick={() => openModal(c)}
                        />
                      ) : null}
                      {canArchive ? (
                        <>
                          <Button
                            label={c.is_archived ? 'Restore' : 'Archive'}
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            icon={<Archive size={14} />}
                            onClick={() => handleArchive(c)}
                          />
                          <Button
                            label="Delete"
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            icon={<Trash2 size={14} />}
                            onClick={() => handleDelete(c)}
                          />
                        </>
                      ) : null}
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
        <form onSubmit={handleSave}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>{editingId ? 'Edit Customer' : 'Add Customer'}</Heading>
            {formError ? <Banner status="error" title={formError} /> : null}
            <TextInput label="Customer Name" value={name} onChange={setName} isRequired />
            <TextInput
              label="Phone Number"
              type="tel"
              value={phone}
              onChange={setPhone}
              placeholder="0300-1234567"
              isRequired
            />
            <TextInput label="Email" type="email" isOptional value={email} onChange={setEmail} />
            <TextInput label="Address" isOptional value={address} onChange={setAddress} />
            <TextArea label="Notes" isOptional value={notes} onChange={setNotes} rows={2} />
            <Switch
              label="Customer consents to WhatsApp reminders"
              value={whatsappOptIn}
              onChange={setWhatsappOptIn}
            />
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setModalOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Saving...' : 'Save Customer'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>

      <Drawer
        isOpen={drawerOpen}
        onOpenChange={setDrawerOpen}
        label="Customer History"
        width={500}
      >
        {detail ? (
          <VStack gap={4}>
            <VStack gap={0.5}>
              <Heading level={2}>{detail.customer.name}</Heading>
              <Text type="supporting" color="secondary">
                {detail.customer.phone} {detail.customer.email ? `· ${detail.customer.email}` : ''}
              </Text>
              {detail.customer.address ? (
                <Text type="supporting" color="secondary">
                  {detail.customer.address}
                </Text>
              ) : null}
              <Text weight="semibold" hasTabularNumbers>
                Outstanding Balance: {formatPkr(detail.customer.outstanding_balance_paisa)}
              </Text>
              <Text type="supporting" size="xsm" color="secondary">
                WhatsApp Reminders: {detail.customer.whatsapp_opt_in !== 0 ? 'Consented' : 'Opted Out'}
              </Text>
            </VStack>

            <Divider />

            <VStack gap={2}>
              <Heading level={3}>Vehicles ({detail.vehicles.length})</Heading>
              {detail.vehicles.length === 0 ? (
                <Text type="supporting" color="secondary">
                  No vehicles registered.
                </Text>
              ) : (
                <List density="compact" hasDividers edge="bleed">
                  {detail.vehicles.map((v) => (
                    <ListItem
                      key={v.id}
                      label={`${v.make} ${v.model} (${v.registration_number})`}
                      description={`${v.vehicle_type} · ${v.current_mileage.toLocaleString()} km`}
                    />
                  ))}
                </List>
              )}
            </VStack>

            <VStack gap={2}>
              <Heading level={3}>Repair History ({detail.jobCards.length})</Heading>
              {detail.jobCards.length === 0 ? (
                <Text type="supporting" color="secondary">
                  No job cards recorded.
                </Text>
              ) : (
                <List density="compact" hasDividers edge="bleed">
                  {detail.jobCards.map((j) => (
                    <ListItem
                      key={j.id}
                      label={`${j.job_number} · ${j.make} ${j.model} (${j.registration_number})`}
                      description={`${j.repair_category} · ${formatKarachiDateTime(j.created_at)}`}
                      endContent={
                        <HStack gap={1.5} vAlign="center">
                          <StatusIndicator status={j.status} />
                          <Link href={`/job-cards/${j.id}`} size="sm">
                            Open
                          </Link>
                        </HStack>
                      }
                    />
                  ))}
                </List>
              )}
            </VStack>

            <VStack gap={2}>
              <Heading level={3}>Invoices ({detail.invoices.length})</Heading>
              {detail.invoices.length === 0 ? (
                <Text type="supporting" color="secondary">
                  No invoices issued.
                </Text>
              ) : (
                <List density="compact" hasDividers edge="bleed">
                  {detail.invoices.map((inv) => (
                    <ListItem
                      key={inv.id}
                      label={`${inv.invoice_number} (${inv.job_number})`}
                      description={`Issued ${formatKarachiDate(inv.issue_date)} · Total ${formatPkr(inv.grand_total_paisa)} · Bal ${formatPkr(inv.balance_paisa)}`}
                      endContent={
                        <Link href={`/invoices/${inv.id}`} size="sm">
                          View
                        </Link>
                      }
                    />
                  ))}
                </List>
              )}
            </VStack>
          </VStack>
        ) : (
          <LoadingPanel label="Loading customer history..." />
        )}
      </Drawer>
    </VStack>
  );
}
