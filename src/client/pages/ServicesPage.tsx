import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { Edit3, Plus } from 'lucide-react';
import { formatPkr, pkrToPaisa } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';

type ServiceItem = {
  id: number;
  name: string;
  description: string | null;
  category: string;
  vehicle_type: 'car' | 'motorcycle' | 'both';
  default_labour_paisa: number;
  estimated_minutes: number;
  is_active: number;
};

export function ServicesPage() {
  const { can } = useAuth();
  const canManage = can('owner', 'service_advisor');

  const [items, setItems] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Periodic Maintenance');
  const [vehicleType, setVehicleType] = useState<'car' | 'motorcycle' | 'both'>('both');
  const [labourPkr, setLabourPkr] = useState('1500');
  const [minutes, setMinutes] = useState('60');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ items: ServiceItem[] }>('/api/services?includeInactive=true');
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load services catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openModal = (item?: ServiceItem) => {
    setFormError(null);
    if (item) {
      setEditingId(item.id);
      setName(item.name);
      setDescription(item.description ?? '');
      setCategory(item.category);
      setVehicleType(item.vehicle_type);
      setLabourPkr(String(item.default_labour_paisa / 100));
      setMinutes(String(item.estimated_minutes));
    } else {
      setEditingId(null);
      setName('');
      setDescription('');
      setCategory('Periodic Maintenance');
      setVehicleType('both');
      setLabourPkr('1500');
      setMinutes('60');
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
        description: description.trim() || null,
        category,
        vehicle_type: vehicleType,
        default_labour_paisa: pkrToPaisa(Number.parseFloat(labourPkr || '0')),
        estimated_minutes: Number.parseInt(minutes || '60', 10),
      };
      if (editingId) {
        await api.patch(`/api/services/${editingId}`, payload);
        setNotice('Service updated.');
      } else {
        await api.post('/api/services', payload);
        setNotice('Service added to catalog.');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Could not save service.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActive = async (item: ServiceItem) => {
    try {
      await api.patch(`/api/services/${item.id}`, { is_active: item.is_active === 0 });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to toggle service.');
    }
  };

  return (
    <VStack gap={4}>
      <PageHeader
        title="Workshop Services Catalog"
        subtitle="Standard labour rates and bay durations used across public bookings and job cards."
        actions={
          canManage ? (
            <Button
              label="Add Service"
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

      {loading ? (
        <LoadingPanel label="Loading services catalog..." />
      ) : (
        <Section padding={2}>
          <Table
            data={items}
            idKey="id"
            density="balanced"
            hasHover
            columns={[
              {
                key: 'name',
                header: 'Service Name',
                renderCell: (s) => (
                  <VStack gap={0}>
                    <Text weight="medium" size="sm">
                      {s.name}
                    </Text>
                    {s.description ? (
                      <Text type="supporting" size="xsm" color="secondary">
                        {s.description}
                      </Text>
                    ) : null}
                  </VStack>
                ),
              },
              { key: 'category', header: 'Category' },
              { key: 'vehicle_type', header: 'Applies To' },
              {
                key: 'estimated_minutes',
                header: 'Duration',
                align: 'end',
                renderCell: (s) => <Text hasTabularNumbers>{s.estimated_minutes} min</Text>,
              },
              {
                key: 'default_labour_paisa',
                header: 'Default Labour',
                align: 'end',
                renderCell: (s) => (
                  <Text weight="semibold" hasTabularNumbers>
                    {formatPkr(s.default_labour_paisa)}
                  </Text>
                ),
              },
              {
                key: 'is_active',
                header: 'Status',
                renderCell: (s) => (
                  <Text type="supporting" color={s.is_active ? 'primary' : 'secondary'}>
                    {s.is_active ? 'Active' : 'Inactive'}
                  </Text>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'end',
                renderCell: (s) =>
                  canManage ? (
                    <HStack gap={1} hAlign="end">
                      <Button
                        label="Edit"
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        icon={<Edit3 size={14} />}
                        onClick={() => openModal(s)}
                      />
                      <Button
                        label={s.is_active ? 'Disable' : 'Enable'}
                        size="sm"
                        variant="secondary"
                        onClick={() => toggleActive(s)}
                      />
                    </HStack>
                  ) : null,
              },
            ]}
          />
        </Section>
      )}

      <Dialog isOpen={modalOpen} onOpenChange={setModalOpen} width={460} purpose="form">
        <form onSubmit={handleSave}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>{editingId ? 'Edit Service' : 'Add Workshop Service'}</Heading>
            {formError ? <Banner status="error" title={formError} /> : null}
            <TextInput label="Service Name" value={name} onChange={setName} isRequired />
            <TextInput
              label="Description"
              isOptional
              value={description}
              onChange={setDescription}
              placeholder="Included inspection or work notes"
            />
            <TextInput label="Category" value={category} onChange={setCategory} isRequired />
            <Selector
              label="Vehicle Type"
              value={vehicleType}
              onChange={(v) => setVehicleType((v as 'car' | 'motorcycle' | 'both') || 'both')}
              options={[
                { value: 'both', label: 'Cars & Motorcycles' },
                { value: 'car', label: 'Cars Only' },
                { value: 'motorcycle', label: 'Motorcycles Only' },
              ]}
            />
            <HStack gap={2}>
              <VStack width={180}>
                <TextInput
                  label="Default Labour (PKR)"
                  inputMode="decimal"
                  value={labourPkr}
                  onChange={setLabourPkr}
                  isRequired
                />
              </VStack>
              <VStack width={160}>
                <TextInput
                  label="Duration (Minutes)"
                  inputMode="numeric"
                  value={minutes}
                  onChange={setMinutes}
                  isRequired
                />
              </VStack>
            </HStack>
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setModalOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Saving...' : 'Save Service'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}
