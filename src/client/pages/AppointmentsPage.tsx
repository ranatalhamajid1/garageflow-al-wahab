import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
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
import { CalendarPlus, ChevronLeft, ChevronRight, Copy, Wrench } from 'lucide-react';
import { addDaysToDateString, karachiDateString } from '../../shared/time.js';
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

type AppointmentItem = {
  id: number;
  customer_id: number | null;
  vehicle_id: number | null;
  assigned_mechanic_id: number | null;
  service_type: string;
  customer_name: string;
  customer_phone: string;
  vehicle_summary: string;
  vehicle_type: 'car' | 'motorcycle' | 'other';
  scheduled_start: string;
  scheduled_end: string;
  status: string;
  is_walk_in: number;
  source: string;
  notes: string | null;
  job_card_id: number | null;
  job_number: string | null;
  mechanic_name: string | null;
};

interface CustomerOption {
  id: number;
  name: string;
  phone: string;
}

interface VehicleOption {
  id: number;
  customer_id: number;
  registration_number: string;
  make: string;
  model: string;
  vehicle_type: 'car' | 'motorcycle' | 'other';
}

interface MechanicOption {
  id: number;
  name: string;
}

interface ServiceOption {
  id: number;
  name: string;
}

function toKarachiDateKey(iso: string): string {
  return karachiDateString(new Date(iso));
}

export function AppointmentsPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const canManage = can('owner', 'service_advisor');

  const [viewMode, setViewMode] = useState<'list' | 'week' | 'month'>('list');
  const [anchorDate, setAnchorDate] = useState(() => karachiDateString());
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<AppointmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Dialog & dropdown data
  const [modalOpen, setModalOpen] = useState(false);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [mechanics, setMechanics] = useState<MechanicOption[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);

  const [isWalkIn, setIsWalkIn] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInVehicle, setWalkInVehicle] = useState('');
  const [walkInVehicleType, setWalkInVehicleType] = useState<'car' | 'motorcycle' | 'other'>('car');
  const [mechanicId, setMechanicId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [serviceType, setServiceType] = useState('Periodic Engine Oil & Filter Service');
  const [startLocal, setStartLocal] = useState(() => `${karachiDateString()}T10:00`);
  const [endLocal, setEndLocal] = useState(() => `${karachiDateString()}T11:00`);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await api.get<{ items: AppointmentItem[] }>(`/api/appointments?${qs.toString()}`);
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load appointments.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadFormOptions = useCallback(async () => {
    const [custRes, vehRes, mechRes, svcRes] = await Promise.all([
      api.get<{ items: CustomerOption[] }>('/api/customers?pageSize=100'),
      api.get<{ items: VehicleOption[] }>('/api/vehicles?pageSize=100'),
      api.get<{ items: MechanicOption[] }>('/api/team?role=mechanic'),
      api.get<{ items: ServiceOption[] }>('/api/services'),
    ]);
    setCustomers(custRes.items);
    setVehicles(vehRes.items);
    setMechanics(mechRes.items);
    setServices(svcRes.items);
  }, []);

  const openModal = async () => {
    setFormError(null);
    setModalOpen(true);
    try {
      await loadFormOptions();
    } catch {
      setFormError('Could not load customers or mechanics list.');
    }
  };

  const customerVehicles = useMemo(
    () => (customerId ? vehicles.filter((v) => String(v.customer_id) === customerId) : vehicles),
    [vehicles, customerId]
  );

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const startIso = new Date(`${startLocal}:00+05:00`).toISOString();
      const endIso = new Date(`${endLocal}:00+05:00`).toISOString();
      const selectedSvc = services.find((s) => String(s.id) === serviceId);
      await api.post('/api/appointments', {
        customer_id: customerId ? Number(customerId) : null,
        vehicle_id: vehicleId ? Number(vehicleId) : null,
        assigned_mechanic_id: mechanicId ? Number(mechanicId) : null,
        service_id: selectedSvc?.id ?? null,
        service_type: selectedSvc?.name || serviceType,
        customer_name: customerId ? undefined : walkInName,
        customer_phone: customerId ? undefined : walkInPhone,
        vehicle_summary: vehicleId ? undefined : walkInVehicle,
        vehicle_type: vehicleId ? undefined : walkInVehicleType,
        scheduled_start: startIso,
        scheduled_end: endIso,
        is_walk_in: isWalkIn,
        notes: notes || null,
      });
      setModalOpen(false);
      setNotice('Appointment scheduled successfully.');
      await load();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError ? err.message : 'Unable to create appointment.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (id: number, status: string) => {
    setError(null);
    try {
      await api.patch(`/api/appointments/${id}`, { status });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update status.');
    }
  };

  const handleConvert = async (id: number) => {
    setError(null);
    try {
      const res = await api.post<{ job: { id: number } }>(`/api/appointments/${id}/convert`, {});
      navigate(`/job-cards/${res.job.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to convert appointment.');
    }
  };

  const copyBookingLink = async () => {
    const url = `${window.location.origin}/book`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice(`Copied public booking link: ${url}`);
    } catch {
      setNotice(`Public booking URL: ${url}`);
    }
  };

  const weekDays = useMemo(() => {
    const base = new Date(`${anchorDate}T12:00:00+05:00`);
    const dayOfWeek = base.getUTCDay();
    const startOffset = -dayOfWeek;
    return Array.from({ length: 7 }, (_, i) => addDaysToDateString(anchorDate, startOffset + i));
  }, [anchorDate]);

  const monthDays = useMemo(() => {
    const [yrStr, moStr] = anchorDate.split('-');
    const year = Number(yrStr);
    const month = Number(moStr);
    const firstOfMonth = new Date(Date.UTC(year, month - 1, 1, 12));
    const daysInMonth = new Date(Date.UTC(year, month, 0, 12)).getUTCDate();
    const padStart = firstOfMonth.getUTCDay();
    const cells: Array<{ dateStr: string; inMonth: boolean }> = [];
    const firstDateStr = `${yrStr}-${moStr}-01`;
    for (let i = -padStart; i < daysInMonth; i += 1) {
      const ds = addDaysToDateString(firstDateStr, i);
      cells.push({ dateStr: ds, inMonth: i >= 0 && i < daysInMonth });
    }
    return cells;
  }, [anchorDate]);

  const byDate = useMemo(() => {
    const map = new Map<string, AppointmentItem[]>();
    for (const appt of items) {
      const key = toKarachiDateKey(appt.scheduled_start);
      const list = map.get(key) ?? [];
      list.push(appt);
      map.set(key, list);
    }
    return map;
  }, [items]);

  return (
    <VStack gap={4}>
      <PageHeader
        title="Appointments & Bays"
        subtitle="Manage bookings, walk-ins, mechanic slot conflicts, and public web requests."
        actions={
          <>
            <Button
              label="Copy Public Booking Link"
              variant="secondary"
              size="sm"
              icon={<Copy size={14} />}
              onClick={copyBookingLink}
            />
            {canManage ? (
              <Button
                label="New Appointment / Walk-in"
                variant="primary"
                size="sm"
                icon={<CalendarPlus size={14} />}
                onClick={openModal}
              />
            ) : null}
          </>
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      <Section padding={3}>
        <VStack gap={3}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <TabList
              value={viewMode}
              onChange={(v) => setViewMode(v as 'list' | 'week' | 'month')}
              role="tablist"
            >
              <Tab value="list" label="Agenda List" />
              <Tab value="week" label="Weekly Calendar" />
              <Tab value="month" label="Monthly Calendar" />
            </TabList>

            <HStack gap={2} wrap="wrap">
              <TextInput
                label="Search Appointments"
                isLabelHidden
                placeholder="Search customer, plate, service..."
                value={search}
                onChange={setSearch}
                hasClear
                width={240}
              />
              <Selector
                label="Status"
                isLabelHidden
                value={statusFilter}
                onChange={(v) => setStatusFilter(v ?? 'all')}
                width={170}
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'requested', label: 'Requested (Web)' },
                  { value: 'confirmed', label: 'Confirmed' },
                  { value: 'arrived', label: 'Arrived' },
                  { value: 'converted', label: 'Converted' },
                  { value: 'cancelled', label: 'Cancelled' },
                ]}
              />
            </HStack>
          </HStack>

          {viewMode !== 'list' ? (
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <HStack gap={1.5}>
                <Button
                  label="Prev"
                  size="sm"
                  variant="secondary"
                  icon={<ChevronLeft size={14} />}
                  onClick={() =>
                    setAnchorDate(addDaysToDateString(anchorDate, viewMode === 'week' ? -7 : -30))
                  }
                />
                <Button
                  label="Today"
                  size="sm"
                  variant="ghost"
                  onClick={() => setAnchorDate(karachiDateString())}
                />
                <Button
                  label="Next"
                  size="sm"
                  variant="secondary"
                  icon={<ChevronRight size={14} />}
                  onClick={() =>
                    setAnchorDate(addDaysToDateString(anchorDate, viewMode === 'week' ? 7 : 30))
                  }
                />
              </HStack>
              <Text type="label" weight="semibold" hasTabularNumbers>
                {viewMode === 'week'
                  ? `Week of ${weekDays[0]} to ${weekDays[6]}`
                  : `Month of ${anchorDate.slice(0, 7)}`}
              </Text>
            </HStack>
          ) : null}
        </VStack>
      </Section>

      {loading ? (
        <LoadingPanel label="Loading appointments..." />
      ) : viewMode === 'list' ? (
        items.length === 0 ? (
          <EmptyStatePanel
            title="No appointments found"
            description="Schedule a new booking or share the public booking link with customers."
          />
        ) : (
          <Section padding={2}>
            <Table
              data={items}
              idKey="id"
              density="balanced"
              hasHover
              columns={[
                {
                  key: 'scheduled_start',
                  header: 'Date & Time (PKT)',
                  renderCell: (a) => (
                    <VStack gap={0}>
                      <Text size="sm" weight="medium" hasTabularNumbers>
                        {formatKarachiDateTime(a.scheduled_start)}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {a.is_walk_in ? 'Walk-in' : a.source === 'public_web' ? 'Web Request' : 'Booked'}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'customer_name',
                  header: 'Customer & Vehicle',
                  renderCell: (a) => (
                    <VStack gap={0}>
                      <Text size="sm" weight="medium">
                        {a.customer_name} ({a.customer_phone})
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {a.vehicle_summary}
                      </Text>
                    </VStack>
                  ),
                },
                { key: 'service_type', header: 'Service' },
                {
                  key: 'mechanic_name',
                  header: 'Mechanic',
                  renderCell: (a) => <Text size="sm">{a.mechanic_name || 'Unassigned'}</Text>,
                },
                {
                  key: 'status',
                  header: 'Status',
                  renderCell: (a) => <StatusIndicator status={a.status} />,
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'end',
                  renderCell: (a) => (
                    <HStack gap={1} hAlign="end" wrap="wrap">
                      {a.job_card_id ? (
                        <Button
                          label={String(a.job_number || 'View Job')}
                          size="sm"
                          variant="secondary"
                          href={`/job-cards/${a.job_card_id}`}
                        />
                      ) : canManage && a.status !== 'cancelled' ? (
                        <>
                          {a.status === 'requested' ? (
                            <Button
                              label="Confirm"
                              size="sm"
                              variant="secondary"
                              onClick={() => handleStatusChange(a.id, 'confirmed')}
                            />
                          ) : null}
                          <Button
                            label="Convert to Job"
                            size="sm"
                            variant="primary"
                            icon={<Wrench size={13} />}
                            onClick={() => handleConvert(a.id)}
                          />
                          <Button
                            label="Cancel"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleStatusChange(a.id, 'cancelled')}
                          />
                        </>
                      ) : null}
                    </HStack>
                  ),
                },
              ]}
            />
          </Section>
        )
      ) : (
        <VStack className="gf-calendar-grid">
          {(viewMode === 'week'
            ? weekDays.map((d) => ({ dateStr: d, inMonth: true }))
            : monthDays
          ).map((cell) => {
            const dayItems = byDate.get(cell.dateStr) ?? [];
            return (
              <VStack
                key={cell.dateStr}
                gap={1}
                className="gf-calendar-cell"
                data-muted={!cell.inMonth}
              >
                <Text
                  type="label"
                  size="xsm"
                  weight={cell.dateStr === karachiDateString() ? 'bold' : 'semibold'}
                  color={cell.dateStr === karachiDateString() ? 'accent' : 'secondary'}
                  hasTabularNumbers
                >
                  {cell.dateStr}
                </Text>
                {dayItems.map((a) => (
                  <Card key={a.id} variant="muted" padding={1.5}>
                    <VStack gap={0.5}>
                      <Text size="xsm" weight="semibold" maxLines={1}>
                        {a.customer_name}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary" maxLines={1}>
                        {a.vehicle_summary}
                      </Text>
                      <StatusIndicator status={a.status} />
                      {a.job_card_id ? (
                        <Button
                          label={a.job_number || 'Job'}
                          size="sm"
                          variant="secondary"
                          href={`/job-cards/${a.job_card_id}`}
                        />
                      ) : canManage && a.status !== 'cancelled' ? (
                        <Button
                          label="Convert"
                          size="sm"
                          variant="secondary"
                          onClick={() => handleConvert(a.id)}
                        />
                      ) : null}
                    </VStack>
                  </Card>
                ))}
              </VStack>
            );
          })}
        </VStack>
      )}

      <Dialog isOpen={modalOpen} onOpenChange={setModalOpen} width={560} purpose="form">
        <form onSubmit={handleCreate}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>Schedule Appointment / Walk-in</Heading>
            {formError ? <Banner status="error" title={formError} /> : null}

            <Switch
              label="Walk-in Customer (Arrived Now)"
              value={isWalkIn}
              onChange={setIsWalkIn}
            />

            <Selector
              label="Existing Customer"
              hasClear
              hasSearch
              value={customerId || null}
              onChange={(val) => {
                setCustomerId(val ?? '');
                setVehicleId('');
              }}
              placeholder="Select registered customer or enter walk-in below"
              options={customers.map((c) => ({
                value: String(c.id),
                label: `${c.name} (${c.phone})`,
              }))}
            />

            {customerId ? (
              <Selector
                label="Customer Vehicle"
                hasClear
                value={vehicleId || null}
                onChange={(val) => setVehicleId(val ?? '')}
                placeholder="Select vehicle"
                options={customerVehicles.map((v) => ({
                  value: String(v.id),
                  label: `${v.make} ${v.model} (${v.registration_number})`,
                }))}
              />
            ) : (
              <VStack gap={2}>
                <TextInput
                  label="Customer Name"
                  value={walkInName}
                  onChange={setWalkInName}
                  isRequired={!customerId}
                />
                <TextInput
                  label="Phone Number"
                  type="tel"
                  value={walkInPhone}
                  onChange={setWalkInPhone}
                  placeholder="0300-1234567"
                  isRequired={!customerId}
                />
                <HStack gap={2} wrap="wrap">
                  <VStack width={180}>
                    <Selector
                      label="Type"
                      value={walkInVehicleType}
                      onChange={(v) =>
                        setWalkInVehicleType((v as 'car' | 'motorcycle' | 'other') || 'car')
                      }
                      options={[
                        { value: 'car', label: 'Car' },
                        { value: 'motorcycle', label: 'Motorcycle' },
                        { value: 'other', label: 'Other' },
                      ]}
                    />
                  </VStack>
                  <VStack width={290}>
                    <TextInput
                      label="Vehicle & Plate"
                      value={walkInVehicle}
                      onChange={setWalkInVehicle}
                      placeholder="e.g. Honda CG 125 (LEB-23-707)"
                      isRequired={!vehicleId}
                    />
                  </VStack>
                </HStack>
              </VStack>
            )}

            <Selector
              label="Service Catalog Item"
              hasClear
              value={serviceId || null}
              onChange={(val) => setServiceId(val ?? '')}
              placeholder="Choose standard service or type custom"
              options={services.map((s) => ({ value: String(s.id), label: s.name }))}
            />

            {!serviceId ? (
              <TextInput
                label="Service Type"
                value={serviceType}
                onChange={setServiceType}
                isRequired
              />
            ) : null}

            <Selector
              label="Assigned Mechanic"
              hasClear
              value={mechanicId || null}
              onChange={(val) => setMechanicId(val ?? '')}
              placeholder="Optional (enforces conflict detection when set)"
              options={mechanics.map((m) => ({ value: String(m.id), label: m.name }))}
            />

            <HStack gap={3} wrap="wrap">
              <VStack gap={0.5}>
                <Text type="label" size="sm" weight="medium">
                  Start (Asia/Karachi)
                </Text>
                <input
                  type="datetime-local"
                  value={startLocal}
                  onChange={(e) => setStartLocal(e.target.value)}
                  required
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-element)',
                    border: '1px solid var(--color-border-control)',
                  }}
                />
              </VStack>
              <VStack gap={0.5}>
                <Text type="label" size="sm" weight="medium">
                  End (Asia/Karachi)
                </Text>
                <input
                  type="datetime-local"
                  value={endLocal}
                  onChange={(e) => setEndLocal(e.target.value)}
                  required
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-element)',
                    border: '1px solid var(--color-border-control)',
                  }}
                />
              </VStack>
            </HStack>

            <TextArea label="Notes" isOptional value={notes} onChange={setNotes} rows={2} />

            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setModalOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Saving...' : 'Save Appointment'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}
