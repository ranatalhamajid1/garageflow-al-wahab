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
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { Edit3, Plus, Trash2 } from 'lucide-react';
import { formatPkr } from '../../shared/money.js';
import type { VehicleType } from '../../shared/types.js';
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

type VehicleRow = {
  id: number;
  customer_id: number;
  registration_number: string;
  make: string;
  model: string;
  year: number | null;
  vehicle_type: VehicleType;
  engine_details: string | null;
  current_mileage: number;
  color: string | null;
  customer_name: string;
  customer_phone: string;
  jobs_count: number;
};

interface VehicleHistoryResponse {
  vehicle: VehicleRow;
  jobCards: Array<{
    id: number;
    job_number: string;
    status: string;
    repair_category: string;
    customer_complaints: string;
    odometer_reading: number | null;
    mechanic_name: string | null;
    labour_total_paisa: number;
    parts_total_paisa: number;
    created_at: string;
  }>;
}

export function VehiclesPage() {
  const { can } = useAuth();
  const canManage = can('owner', 'service_advisor');

  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<VehicleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [customers, setCustomers] = useState<Array<{ id: number; name: string; phone: string }>>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [regNo, setRegNo] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType>('car');
  const [engineDetails, setEngineDetails] = useState('');
  const [mileage, setMileage] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [history, setHistory] = useState<VehicleHistoryResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (typeFilter !== 'all') qs.set('vehicleType', typeFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await api.get<{ items: VehicleRow[]; total: number }>(`/api/vehicles?${qs}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load vehicles.');
    } finally {
      setLoading(false);
    }
  }, [page, typeFilter, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const openModal = async (row?: VehicleRow) => {
    setFormError(null);
    setModalOpen(true);
    try {
      const cRes = await api.get<{ items: Array<{ id: number; name: string; phone: string }> }>(
        '/api/customers?pageSize=100'
      );
      setCustomers(cRes.items);
    } catch {
      setFormError('Failed to load customers.');
    }
    if (row) {
      setEditingId(row.id);
      setCustomerId(String(row.customer_id));
      setRegNo(row.registration_number);
      setMake(row.make);
      setModel(row.model);
      setYear(row.year ? String(row.year) : '');
      setVehicleType(row.vehicle_type);
      setEngineDetails(row.engine_details ?? '');
      setMileage(String(row.current_mileage));
    } else {
      setEditingId(null);
      setCustomerId('');
      setRegNo('');
      setMake('');
      setModel('');
      setYear('');
      setVehicleType('car');
      setEngineDetails('');
      setMileage('0');
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      setFormError('Please assign a customer.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const payload = {
        customer_id: Number(customerId),
        registration_number: regNo,
        make,
        model,
        year: year ? Number.parseInt(year, 10) : null,
        vehicle_type: vehicleType,
        engine_details: engineDetails.trim() || null,
        current_mileage: Number.parseInt(mileage || '0', 10) || 0,
      };
      if (editingId) {
        await api.patch(`/api/vehicles/${editingId}`, payload);
        setNotice('Vehicle updated.');
      } else {
        await api.post('/api/vehicles', payload);
        setNotice('Vehicle registered.');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to save vehicle.');
    } finally {
      setSubmitting(false);
    }
  };

  const openHistory = async (id: number) => {
    setDrawerOpen(true);
    try {
      const res = await api.get<VehicleHistoryResponse>(`/api/vehicles/${id}`);
      setHistory(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not load vehicle history.');
      setDrawerOpen(false);
    }
  };

  const handleDelete = async (row: VehicleRow) => {
    setError(null);
    try {
      await api.del(`/api/vehicles/${row.id}`);
      setNotice(`Removed ${row.registration_number}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not remove vehicle.');
    }
  };

  return (
    <VStack gap={4}>
      <PageHeader
        title="Vehicles"
        subtitle="Cars and motorcycles linked to owners with odometer tracking and full service history."
        actions={
          canManage ? (
            <Button
              label="Register Vehicle"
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
          <TabList
            value={typeFilter}
            onChange={(v) => {
              setTypeFilter(v);
              setPage(1);
            }}
            role="tablist"
          >
            <Tab value="all" label="All Vehicles" />
            <Tab value="car" label="Cars" />
            <Tab value="motorcycle" label="Motorcycles" />
          </TabList>
          <TextInput
            label="Search Vehicles"
            isLabelHidden
            placeholder="Plate #, make, model, owner..."
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            hasClear
            width={260}
          />
        </HStack>
      </Section>

      {loading ? (
        <LoadingPanel label="Loading vehicles..." />
      ) : items.length === 0 ? (
        <EmptyStatePanel
          title="No vehicles match your filter"
          description="Register a customer vehicle to link appointments and repair job cards."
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
                  key: 'registration_number',
                  header: 'Plate #',
                  renderCell: (v) => (
                    <Button
                      label={v.registration_number}
                      variant="ghost"
                      size="sm"
                      onClick={() => openHistory(v.id)}
                    />
                  ),
                },
                {
                  key: 'make',
                  header: 'Make & Model',
                  renderCell: (v) => (
                    <VStack gap={0}>
                      <Text weight="medium" size="sm">
                        {v.make} {v.model} {v.year ? `(${v.year})` : ''}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {v.vehicle_type} {v.engine_details ? `· ${v.engine_details}` : ''}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'customer_name',
                  header: 'Owner',
                  renderCell: (v) => (
                    <VStack gap={0}>
                      <Text size="sm">{v.customer_name}</Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {v.customer_phone}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'current_mileage',
                  header: 'Mileage',
                  align: 'end',
                  renderCell: (v) => (
                    <Text hasTabularNumbers>{v.current_mileage.toLocaleString()} km</Text>
                  ),
                },
                {
                  key: 'jobs_count',
                  header: 'Visits',
                  align: 'end',
                  renderCell: (v) => <Text hasTabularNumbers>{v.jobs_count}</Text>,
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'end',
                  renderCell: (v) => (
                    <HStack gap={1} hAlign="end">
                      <Button
                        label="Service History"
                        size="sm"
                        variant="secondary"
                        onClick={() => openHistory(v.id)}
                      />
                      {canManage ? (
                        <>
                          <Button
                            label="Edit"
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            icon={<Edit3 size={14} />}
                            onClick={() => openModal(v)}
                          />
                          <Button
                            label="Delete"
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            icon={<Trash2 size={14} />}
                            onClick={() => handleDelete(v)}
                          />
                        </>
                      ) : null}
                    </HStack>
                  ),
                },
              ]}
            />
            {total > 25 ? (
              <Pagination page={page} pageSize={25} totalItems={total} onChange={setPage} />
            ) : null}
          </VStack>
        </Section>
      )}

      <Dialog isOpen={modalOpen} onOpenChange={setModalOpen} width={520} purpose="form">
        <form onSubmit={handleSave}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>{editingId ? 'Edit Vehicle' : 'Register Vehicle'}</Heading>
            {formError ? <Banner status="error" title={formError} /> : null}

            <Selector
              label="Assigned Customer"
              hasSearch
              hasClear
              isRequired
              value={customerId || null}
              onChange={(v) => setCustomerId(v ?? '')}
              placeholder="Select customer"
              options={customers.map((c) => ({ value: String(c.id), label: `${c.name} (${c.phone})` }))}
            />

            <HStack gap={2} wrap="wrap">
              <VStack width={220}>
                <TextInput
                  label="Registration #"
                  value={regNo}
                  onChange={setRegNo}
                  placeholder="LEA-21-4812"
                  isRequired
                />
              </VStack>
              <VStack width={220}>
                <Selector
                  label="Vehicle Type"
                  value={vehicleType}
                  onChange={(v) => setVehicleType((v as VehicleType) || 'car')}
                  options={[
                    { value: 'car', label: 'Car' },
                    { value: 'motorcycle', label: 'Motorcycle' },
                    { value: 'other', label: 'Other' },
                  ]}
                />
              </VStack>
            </HStack>

            <HStack gap={2} wrap="wrap">
              <VStack width={220}>
                <TextInput
                  label="Make"
                  value={make}
                  onChange={setMake}
                  placeholder="Honda / Toyota / Yamaha"
                  isRequired
                />
              </VStack>
              <VStack width={220}>
                <TextInput
                  label="Model"
                  value={model}
                  onChange={setModel}
                  placeholder="Civic / CD 70 / Alto"
                  isRequired
                />
              </VStack>
            </HStack>

            <HStack gap={2} wrap="wrap">
              <VStack width={140}>
                <TextInput
                  label="Year"
                  isOptional
                  inputMode="numeric"
                  value={year}
                  onChange={setYear}
                  placeholder="2022"
                />
              </VStack>
              <VStack width={160}>
                <TextInput
                  label="Current Mileage (km)"
                  inputMode="numeric"
                  value={mileage}
                  onChange={setMileage}
                />
              </VStack>
            </HStack>

            <TextInput
              label="Engine Details"
              isOptional
              value={engineDetails}
              onChange={setEngineDetails}
              placeholder="e.g. 1.8L i-VTEC or 125cc 4-Stroke"
            />

            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setModalOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Saving...' : 'Save Vehicle'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>

      <Drawer
        isOpen={drawerOpen}
        onOpenChange={setDrawerOpen}
        label="Vehicle Service History"
        width={500}
      >
        {history ? (
          <VStack gap={4}>
            <VStack gap={0.5}>
              <Heading level={2}>
                {history.vehicle.make} {history.vehicle.model} ({history.vehicle.registration_number})
              </Heading>
              <Text type="supporting" color="secondary">
                Owner: {history.vehicle.customer_name} · {history.vehicle.customer_phone}
              </Text>
              <Text type="supporting" hasTabularNumbers>
                Current Mileage: {history.vehicle.current_mileage.toLocaleString()} km
              </Text>
            </VStack>
            <Divider />
            <Heading level={3}>Service History ({history.jobCards.length})</Heading>
            {history.jobCards.length === 0 ? (
              <Text type="supporting" color="secondary">
                No past repairs recorded for this vehicle.
              </Text>
            ) : (
              <List density="compact" hasDividers edge="bleed">
                {history.jobCards.map((j) => (
                  <ListItem
                    key={j.id}
                    label={`${j.job_number} · ${j.repair_category}`}
                    description={`${formatKarachiDateTime(j.created_at)} · Work ${formatPkr(j.labour_total_paisa + j.parts_total_paisa)} · ${j.mechanic_name ?? 'Unassigned'}`}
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
        ) : (
          <LoadingPanel label="Loading vehicle service history..." />
        )}
      </Drawer>
    </VStack>
  );
}
