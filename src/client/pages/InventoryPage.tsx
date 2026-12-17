import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { ArrowUpDown, PackagePlus, Plus } from 'lucide-react';
import { formatPkr, pkrToPaisa } from '../../shared/money.js';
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

type PartItem = {
  id: number;
  sku: string;
  name: string;
  category: string;
  vehicle_compatibility: string;
  unit: string;
  purchase_cost_paisa: number;
  selling_price_paisa: number;
  quantity_on_hand: number;
  reorder_level: number;
  supplier_name: string | null;
  supplier_phone: string | null;
};

type MovementRow = {
  id: number;
  sku: string;
  part_name: string;
  movement_type: string;
  quantity_delta: number;
  balance_after: number;
  unit_cost_paisa: number;
  supplier_name: string | null;
  note: string | null;
  actor_name: string | null;
  created_at: string;
};

export function InventoryPage() {
  const { can } = useAuth();
  const canManage = can('owner', 'service_advisor');

  const [tab, setTab] = useState<'catalogue' | 'movements'>('catalogue');
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [items, setItems] = useState<PartItem[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add/Edit Part Dialog
  const [partModalOpen, setPartModalOpen] = useState(false);
  const [editingPartId, setEditingPartId] = useState<number | null>(null);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Lubricants');
  const [compat, setCompat] = useState('Universal');
  const [unit, setUnit] = useState('pcs');
  const [costPkr, setCostPkr] = useState('');
  const [sellPkr, setSellPkr] = useState('');
  const [initialQty, setInitialQty] = useState('0');
  const [reorderLevel, setReorderLevel] = useState('5');
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Purchase / Adjust Dialog
  const [stockDialogMode, setStockDialogMode] = useState<'purchase' | 'adjust' | null>(null);
  const [targetPart, setTargetPart] = useState<PartItem | null>(null);
  const [qtyInput, setQtyInput] = useState('5');
  const [purchaseCostPkr, setPurchaseCostPkr] = useState('');
  const [purchaseSupplier, setPurchaseSupplier] = useState('');
  const [stockNote, setStockNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (lowStockOnly) qs.set('lowStockOnly', 'true');
      const [partsRes, movRes] = await Promise.all([
        api.get<{ items: PartItem[] }>(`/api/inventory?${qs}`),
        api.get<{ items: MovementRow[] }>('/api/inventory/movements/all?limit=100'),
      ]);
      setItems(partsRes.items);
      setMovements(movRes.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load inventory.');
    } finally {
      setLoading(false);
    }
  }, [search, lowStockOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  const lowCount = items.filter((i) => i.quantity_on_hand <= i.reorder_level).length;

  const openPartModal = (part?: PartItem) => {
    setFormError(null);
    if (part) {
      setEditingPartId(part.id);
      setSku(part.sku);
      setName(part.name);
      setCategory(part.category);
      setCompat(part.vehicle_compatibility);
      setUnit(part.unit);
      setCostPkr(String(part.purchase_cost_paisa / 100));
      setSellPkr(String(part.selling_price_paisa / 100));
      setReorderLevel(String(part.reorder_level));
      setSupplierName(part.supplier_name ?? '');
      setSupplierPhone(part.supplier_phone ?? '');
    } else {
      setEditingPartId(null);
      setSku('');
      setName('');
      setCategory('Filters');
      setCompat('Universal');
      setUnit('pcs');
      setCostPkr('');
      setSellPkr('');
      setInitialQty('0');
      setReorderLevel('5');
      setSupplierName('');
      setSupplierPhone('');
    }
    setPartModalOpen(true);
  };

  const handleSavePart = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const payload = {
        sku,
        name,
        category,
        vehicle_compatibility: compat,
        unit,
        purchase_cost_paisa: pkrToPaisa(Number.parseFloat(costPkr || '0')),
        selling_price_paisa: pkrToPaisa(Number.parseFloat(sellPkr || '0')),
        reorder_level: Number.parseInt(reorderLevel || '5', 10),
        supplier_name: supplierName.trim() || null,
        supplier_phone: supplierPhone.trim() || null,
      };
      if (editingPartId) {
        await api.patch(`/api/inventory/${editingPartId}`, payload);
        setNotice(`Part ${sku.toUpperCase()} updated.`);
      } else {
        await api.post('/api/inventory', {
          ...payload,
          quantity_on_hand: Number.parseInt(initialQty || '0', 10),
        });
        setNotice(`Part ${sku.toUpperCase()} added to catalogue.`);
      }
      setPartModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to save spare part.');
    } finally {
      setSubmitting(false);
    }
  };

  const openStockDialog = (mode: 'purchase' | 'adjust', part: PartItem) => {
    setFormError(null);
    setTargetPart(part);
    setStockDialogMode(mode);
    setQtyInput(mode === 'purchase' ? '5' : '-1');
    setPurchaseCostPkr(String(part.purchase_cost_paisa / 100));
    setPurchaseSupplier(part.supplier_name ?? '');
    setStockNote(mode === 'purchase' ? 'Supplier restock' : '');
  };

  const handleStockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!targetPart || !stockDialogMode) return;
    setSubmitting(true);
    setFormError(null);
    try {
      if (stockDialogMode === 'purchase') {
        await api.post(`/api/inventory/${targetPart.id}/purchase`, {
          quantity: Number.parseInt(qtyInput, 10),
          unit_cost_paisa: pkrToPaisa(Number.parseFloat(purchaseCostPkr || '0')),
          supplier_name: purchaseSupplier.trim() || null,
          note: stockNote.trim() || null,
        });
        setNotice(`Recorded purchase for ${targetPart.name}.`);
      } else {
        await api.post(`/api/inventory/${targetPart.id}/adjust`, {
          quantity_delta: Number.parseInt(qtyInput, 10),
          note: stockNote,
        });
        setNotice(`Adjusted stock for ${targetPart.name}.`);
      }
      setStockDialogMode(null);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Stock update failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VStack gap={4}>
      <PageHeader
        title="Spare Parts Inventory"
        subtitle="Transactional stock ledger with purchase entries, job-card consumption, and reorder alerts."
        actions={
          canManage ? (
            <Button
              label="Add Spare Part"
              variant="primary"
              size="sm"
              icon={<Plus size={14} />}
              onClick={() => openPartModal()}
            />
          ) : null
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {lowCount > 0 ? (
        <Banner
          status="warning"
          title={`${lowCount} spare part${lowCount === 1 ? '' : 's'} at or below reorder threshold`}
          description="Record a supplier purchase entry to replenish stock before jobs stall."
        />
      ) : null}

      <Section padding={3}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <TabList
            value={tab}
            onChange={(v) => setTab(v as 'catalogue' | 'movements')}
            role="tablist"
          >
            <Tab value="catalogue" label="Parts Catalogue" />
            <Tab value="movements" label="Stock Movements" />
          </TabList>

          {tab === 'catalogue' ? (
            <HStack gap={2} wrap="wrap" vAlign="center">
              <TextInput
                label="Search Inventory"
                isLabelHidden
                placeholder="SKU, part name, supplier..."
                value={search}
                onChange={setSearch}
                hasClear
                width={250}
              />
              <Switch label="Low Stock Only" value={lowStockOnly} onChange={setLowStockOnly} />
            </HStack>
          ) : null}
        </HStack>
      </Section>

      {loading ? (
        <LoadingPanel label="Loading spare parts inventory..." />
      ) : tab === 'catalogue' ? (
        items.length === 0 ? (
          <EmptyStatePanel
            title="No spare parts found"
            description="Add parts to the workshop catalogue or clear active filters."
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
                  key: 'sku',
                  header: 'SKU & Part',
                  renderCell: (p) => (
                    <VStack gap={0}>
                      <Text weight="medium" size="sm">
                        {p.name}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
                        {p.sku} · {p.category} · {p.vehicle_compatibility}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'purchase_cost_paisa',
                  header: 'Cost',
                  align: 'end',
                  renderCell: (p) => (
                    <Text hasTabularNumbers>{formatPkr(p.purchase_cost_paisa)}</Text>
                  ),
                },
                {
                  key: 'selling_price_paisa',
                  header: 'Sell Price',
                  align: 'end',
                  renderCell: (p) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {formatPkr(p.selling_price_paisa)}
                    </Text>
                  ),
                },
                {
                  key: 'quantity_on_hand',
                  header: 'On Hand',
                  align: 'end',
                  renderCell: (p) => (
                    <VStack gap={0} hAlign="end">
                      <Text weight="semibold" hasTabularNumbers>
                        {p.quantity_on_hand} {p.unit}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
                        Reorder ≤ {p.reorder_level}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'status',
                  header: 'Alert',
                  renderCell: (p) => (
                    <StatusIndicator
                      status={
                        p.quantity_on_hand === 0
                          ? 'out_of_stock'
                          : p.quantity_on_hand <= p.reorder_level
                            ? 'low_stock'
                            : 'in_stock'
                      }
                    />
                  ),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'end',
                  renderCell: (p) =>
                    canManage ? (
                      <HStack gap={1} hAlign="end">
                        <Button
                          label="Purchase"
                          size="sm"
                          variant="secondary"
                          icon={<PackagePlus size={13} />}
                          onClick={() => openStockDialog('purchase', p)}
                        />
                        <Button
                          label="Adjust"
                          size="sm"
                          variant="ghost"
                          icon={<ArrowUpDown size={13} />}
                          onClick={() => openStockDialog('adjust', p)}
                        />
                        <Button
                          label="Edit"
                          size="sm"
                          variant="ghost"
                          onClick={() => openPartModal(p)}
                        />
                      </HStack>
                    ) : null,
                },
              ]}
            />
          </Section>
        )
      ) : (
        <Section padding={2}>
          <Table
            data={movements}
            idKey="id"
            density="compact"
            columns={[
              {
                key: 'created_at',
                header: 'Time (PKT)',
                renderCell: (m) => (
                  <Text type="supporting" size="xsm" hasTabularNumbers>
                    {formatKarachiDateTime(m.created_at)}
                  </Text>
                ),
              },
              {
                key: 'part_name',
                header: 'Part',
                renderCell: (m) => (
                  <VStack gap={0}>
                    <Text size="sm" weight="medium">
                      {m.part_name}
                    </Text>
                    <Text type="supporting" size="xsm" color="secondary">
                      {m.sku}
                    </Text>
                  </VStack>
                ),
              },
              { key: 'movement_type', header: 'Type' },
              {
                key: 'quantity_delta',
                header: 'Delta',
                align: 'end',
                renderCell: (m) => (
                  <Text weight="semibold" hasTabularNumbers>
                    {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                  </Text>
                ),
              },
              {
                key: 'balance_after',
                header: 'Balance',
                align: 'end',
                renderCell: (m) => <Text hasTabularNumbers>{m.balance_after}</Text>,
              },
              {
                key: 'note',
                header: 'Note',
                renderCell: (m) => <Text type="supporting">{m.note || m.supplier_name || '—'}</Text>,
              },
            ]}
          />
        </Section>
      )}

      <Dialog isOpen={partModalOpen} onOpenChange={setPartModalOpen} width={520} purpose="form">
        <form onSubmit={handleSavePart}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>{editingPartId ? 'Edit Spare Part' : 'Add Spare Part'}</Heading>
            {formError ? <Banner status="error" title={formError} /> : null}
            <HStack gap={2} wrap="wrap">
              <VStack width={180}>
                <TextInput label="SKU" value={sku} onChange={setSku} isRequired />
              </VStack>
              <VStack width={260}>
                <TextInput label="Part Name" value={name} onChange={setName} isRequired />
              </VStack>
            </HStack>
            <HStack gap={2} wrap="wrap">
              <VStack width={150}>
                <TextInput label="Category" value={category} onChange={setCategory} />
              </VStack>
              <VStack width={180}>
                <TextInput label="Compatibility" value={compat} onChange={setCompat} />
              </VStack>
              <VStack width={100}>
                <TextInput label="Unit" value={unit} onChange={setUnit} />
              </VStack>
            </HStack>
            <HStack gap={2} wrap="wrap">
              <VStack width={140}>
                <TextInput
                  label="Cost (PKR)"
                  inputMode="decimal"
                  value={costPkr}
                  onChange={setCostPkr}
                  isRequired
                />
              </VStack>
              <VStack width={140}>
                <TextInput
                  label="Sell Price (PKR)"
                  inputMode="decimal"
                  value={sellPkr}
                  onChange={setSellPkr}
                  isRequired
                />
              </VStack>
              {!editingPartId ? (
                <VStack width={120}>
                  <TextInput
                    label="Opening Qty"
                    inputMode="numeric"
                    value={initialQty}
                    onChange={setInitialQty}
                  />
                </VStack>
              ) : null}
              <VStack width={120}>
                <TextInput
                  label="Reorder Level"
                  inputMode="numeric"
                  value={reorderLevel}
                  onChange={setReorderLevel}
                />
              </VStack>
            </HStack>
            <HStack gap={2} wrap="wrap">
              <VStack width={220}>
                <TextInput
                  label="Supplier Name"
                  isOptional
                  value={supplierName}
                  onChange={setSupplierName}
                />
              </VStack>
              <VStack width={220}>
                <TextInput
                  label="Supplier Phone"
                  isOptional
                  value={supplierPhone}
                  onChange={setSupplierPhone}
                />
              </VStack>
            </HStack>
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setPartModalOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Saving...' : 'Save Part'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>

      <Dialog
        isOpen={stockDialogMode !== null}
        onOpenChange={(open) => {
          if (!open) setStockDialogMode(null);
        }}
        width={440}
        purpose="form"
      >
        <form onSubmit={handleStockSubmit}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>
              {stockDialogMode === 'purchase' ? 'Record Supplier Purchase' : 'Adjust Stock Balance'}
            </Heading>
            {targetPart ? (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {targetPart.name} ({targetPart.sku}) · Current On Hand: {targetPart.quantity_on_hand}{' '}
                {targetPart.unit}
              </Text>
            ) : null}
            {formError ? <Banner status="error" title={formError} /> : null}
            <TextInput
              label={stockDialogMode === 'purchase' ? 'Purchased Quantity' : 'Quantity Delta (+ / -)'}
              inputMode="numeric"
              value={qtyInput}
              onChange={setQtyInput}
              isRequired
            />
            {stockDialogMode === 'purchase' ? (
              <>
                <TextInput
                  label="Unit Purchase Cost (PKR)"
                  inputMode="decimal"
                  value={purchaseCostPkr}
                  onChange={setPurchaseCostPkr}
                />
                <TextInput
                  label="Supplier"
                  isOptional
                  value={purchaseSupplier}
                  onChange={setPurchaseSupplier}
                />
              </>
            ) : null}
            <TextInput
              label="Note / Reference"
              value={stockNote}
              onChange={setStockNote}
              isRequired={stockDialogMode === 'adjust'}
            />
            <HStack hAlign="end" gap={2}>
              <Button
                label="Cancel"
                variant="secondary"
                onClick={() => setStockDialogMode(null)}
              />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Recording...' : 'Confirm'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}
