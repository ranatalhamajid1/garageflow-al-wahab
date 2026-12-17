import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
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
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { Plus } from 'lucide-react';
import { formatPkr } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatKarachiDateTime } from '../lib/format.js';
import {
  EmptyStatePanel,
  ErrorBanner,
  LoadingPanel,
  PageHeader,
} from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type JobCardRow = {
  id: number;
  job_number: string;
  status: string;
  repair_category: string;
  customer_name: string;
  customer_phone: string;
  registration_number: string;
  make: string;
  model: string;
  vehicle_type: string;
  mechanic_name: string | null;
  labour_total_paisa: number;
  parts_total_paisa: number;
  invoice_id: number | null;
  invoice_number: string | null;
  created_at: string;
};

export function JobCardsPage() {
  const { user, can } = useAuth();
  const navigate = useNavigate();
  const canCreate = can('owner', 'service_advisor');

  const [statusFilter, setStatusFilter] = useState('all');
  const [mineOnly, setMineOnly] = useState(user?.role === 'mechanic');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<JobCardRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [customers, setCustomers] = useState<Array<{ id: number; name: string; phone: string }>>([]);
  const [vehicles, setVehicles] = useState<
    Array<{ id: number; customer_id: number; registration_number: string; make: string; model: string }>
  >([]);
  const [mechanics, setMechanics] = useState<Array<{ id: number; name: string }>>([]);

  const [customerId, setCustomerId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [mechanicId, setMechanicId] = useState('');
  const [category, setCategory] = useState('General Service');
  const [complaints, setComplaints] = useState('');
  const [odometer, setOdometer] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (mineOnly && user?.id) qs.set('mechanicId', String(user.id));
      if (search.trim()) qs.set('search', search.trim());
      const res = await api.get<{ items: JobCardRow[]; total: number }>(`/api/job-cards?${qs}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load job cards.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, mineOnly, user?.id, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const openNewModal = async () => {
    setFormError(null);
    setModalOpen(true);
    try {
      const [cRes, vRes, mRes] = await Promise.all([
        api.get<{ items: Array<{ id: number; name: string; phone: string }> }>(
          '/api/customers?pageSize=100'
        ),
        api.get<{
          items: Array<{
            id: number;
            customer_id: number;
            registration_number: string;
            make: string;
            model: string;
          }>;
        }>('/api/vehicles?pageSize=100'),
        api.get<{ items: Array<{ id: number; name: string }> }>('/api/team?role=mechanic'),
      ]);
      setCustomers(cRes.items);
      setVehicles(vRes.items);
      setMechanics(mRes.items);
    } catch {
      setFormError('Failed to load customers and vehicles.');
    }
  };

  const customerVehicles = useMemo(
    () => (customerId ? vehicles.filter((v) => String(v.customer_id) === customerId) : []),
    [vehicles, customerId]
  );

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!customerId || !vehicleId) {
      setFormError('Please select both a customer and a vehicle.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const created = await api.post<{ job: { id: number } }>('/api/job-cards', {
        customer_id: Number(customerId),
        vehicle_id: Number(vehicleId),
        assigned_mechanic_id: mechanicId ? Number(mechanicId) : null,
        repair_category: category,
        customer_complaints: complaints,
        odometer_reading: odometer ? Number.parseInt(odometer, 10) : null,
      });
      setModalOpen(false);
      navigate(`/job-cards/${created.job.id}`);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Could not create job card.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VStack gap={4}>
      <PageHeader
        title="Job Cards"
        subtitle="Track inspections, customer approvals, technician labour, spare parts, and vehicle delivery."
        actions={
          canCreate ? (
            <Button
              label="Open Job Card"
              variant="primary"
              size="sm"
              icon={<Plus size={14} />}
              onClick={openNewModal}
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
            <Tab value="booked" label="Booked" />
            <Tab value="inspection" label="Inspection" />
            <Tab value="awaiting_approval" label="Awaiting Approval" />
            <Tab value="in_progress" label="In Progress" />
            <Tab value="parts_pending" label="Parts Pending" />
            <Tab value="ready_for_collection" label="Ready" />
            <Tab value="delivered" label="Delivered" />
          </TabList>

          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <TextInput
                label="Search Job Cards"
                isLabelHidden
                placeholder="Search job #, plate, customer..."
                value={search}
                onChange={(val) => {
                  setSearch(val);
                  setPage(1);
                }}
                hasClear
                width={280}
              />
              <Switch
                label="My Assigned Jobs"
                value={mineOnly}
                onChange={(checked) => {
                  setMineOnly(checked);
                  setPage(1);
                }}
              />
            </HStack>
            <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>
              {total} total job card{total === 1 ? '' : 's'}
            </Text>
          </HStack>
        </VStack>
      </Section>

      {loading ? (
        <LoadingPanel label="Loading job cards..." />
      ) : items.length === 0 ? (
        <EmptyStatePanel
          title="No job cards match this filter"
          description="Open a new job card or convert a scheduled appointment from the Appointments page."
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
                  key: 'job_number',
                  header: 'Job Card #',
                  renderCell: (j) => (
                    <VStack gap={0}>
                      <Link href={`/job-cards/${j.id}`} weight="semibold">
                        {j.job_number}
                      </Link>
                      <Text type="supporting" size="xsm" color="secondary">
                        {j.repair_category}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'customer_name',
                  header: 'Customer & Vehicle',
                  renderCell: (j) => (
                    <VStack gap={0}>
                      <Text size="sm" weight="medium">
                        {j.customer_name}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
                        {j.make} {j.model} · {j.registration_number}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'mechanic_name',
                  header: 'Mechanic',
                  renderCell: (j) => <Text size="sm">{j.mechanic_name || 'Unassigned'}</Text>,
                },
                {
                  key: 'status',
                  header: 'Workflow Stage',
                  renderCell: (j) => <StatusIndicator status={j.status} />,
                },
                {
                  key: 'total',
                  header: 'Work Subtotal',
                  align: 'end',
                  renderCell: (j) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {formatPkr(j.labour_total_paisa + j.parts_total_paisa)}
                    </Text>
                  ),
                },
                {
                  key: 'created_at',
                  header: 'Opened',
                  renderCell: (j) => (
                    <Text type="supporting" size="xsm" color="secondary">
                      {formatKarachiDateTime(j.created_at)}
                    </Text>
                  ),
                },
              ]}
            />
            {total > 20 ? (
              <Pagination
                page={page}
                pageSize={20}
                totalItems={total}
                onChange={setPage}
              />
            ) : null}
          </VStack>
        </Section>
      )}

      <Dialog isOpen={modalOpen} onOpenChange={setModalOpen} width={520} purpose="form">
        <form onSubmit={handleCreate}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>Open New Job Card</Heading>
            {formError ? <Banner status="error" title={formError} /> : null}

            <Selector
              label="Customer"
              hasSearch
              hasClear
              isRequired
              value={customerId || null}
              onChange={(v) => {
                setCustomerId(v ?? '');
                setVehicleId('');
              }}
              placeholder="Select customer"
              options={customers.map((c) => ({ value: String(c.id), label: `${c.name} (${c.phone})` }))}
            />

            <Selector
              label="Vehicle"
              hasClear
              isRequired
              isDisabled={!customerId}
              value={vehicleId || null}
              onChange={(v) => setVehicleId(v ?? '')}
              placeholder={customerId ? 'Select vehicle' : 'Select customer first'}
              options={customerVehicles.map((v) => ({
                value: String(v.id),
                label: `${v.make} ${v.model} (${v.registration_number})`,
              }))}
            />

            <HStack gap={2} wrap="wrap">
              <VStack width={220}>
                <Selector
                  label="Repair Category"
                  value={category}
                  onChange={(v) => setCategory(v || 'General Service')}
                  options={[
                    'General Service',
                    'Periodic Maintenance',
                    'Motorcycle Service',
                    'Brakes',
                    'Diagnostics',
                    'AC & Cooling',
                    'Suspension',
                    'Transmission',
                    'Electrical',
                  ]}
                />
              </VStack>
              <VStack width={220}>
                <Selector
                  label="Assign Mechanic"
                  hasClear
                  value={mechanicId || null}
                  onChange={(v) => setMechanicId(v ?? '')}
                  placeholder="Optional"
                  options={mechanics.map((m) => ({ value: String(m.id), label: m.name }))}
                />
              </VStack>
            </HStack>

            <TextInput
              label="Odometer Reading (km)"
              isOptional
              inputMode="numeric"
              value={odometer}
              onChange={setOdometer}
            />

            <TextArea
              label="Customer Complaints / Requested Work"
              isRequired
              value={complaints}
              onChange={setComplaints}
              rows={3}
              placeholder="Describe symptoms, noises, or requested maintenance"
            />

            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setModalOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Opening...' : 'Create Job Card'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}
