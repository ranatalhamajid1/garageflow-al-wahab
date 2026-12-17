import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { Copy, ExternalLink, Printer, Receipt, Trash2 } from 'lucide-react';
import { formatPkr, pkrToPaisa } from '../../shared/money.js';
import { mergeWorkshopTemplates, renderWhatsAppTemplate } from '../../shared/templates.js';
import { buildWhatsAppUrl } from '../../shared/time.js';
import type { JobCardStatus } from '../../shared/types.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatKarachiDateTime } from '../lib/format.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';
import { WorkflowTrack } from '../components/WorkflowTrack.js';

type JobLabourRow = { id: number; description: string; hours: number; amount_paisa: number };
type JobPartRow = {
  id: number;
  inventory_item_id: number;
  sku_snapshot: string;
  part_name_snapshot: string;
  quantity: number;
  unit: string;
  unit_price_paisa: number;
  line_total_paisa: number;
};

interface JobCardDetailResponse {
  job: {
    id: number;
    job_number: string;
    status: JobCardStatus;
    assigned_mechanic_id: number | null;
    repair_category: string;
    customer_complaints: string;
    inspection_findings: string | null;
    repair_notes: string | null;
    odometer_reading: number | null;
    estimated_completion_at: string | null;
    actual_completion_at: string | null;
    customer_name: string;
    customer_phone: string;
    registration_number: string;
    make: string;
    model: string;
    mechanic_name: string | null;
    labour_total_paisa: number;
    parts_total_paisa: number;
    invoice_id: number | null;
    invoice_number: string | null;
  };
  customer: { whatsapp_opt_in?: number };
  labour: JobLabourRow[];
  parts: JobPartRow[];
  estimates: Array<{
    id: number;
    estimate_number: string;
    approval_token: string;
    status: string;
    grand_total_paisa: number;
    customer_feedback: string | null;
    created_at: string;
  }>;
  events: Array<{
    id: number;
    event_type: string;
    description: string;
    actor_name: string;
    created_at: string;
  }>;
}

export function JobCardDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can, workshop } = useAuth();

  const canWorkJob = can('owner', 'service_advisor', 'mechanic');
  const canManageEstimatesAndBilling = can('owner', 'service_advisor', 'cashier');
  const canIssueEstimate = can('owner', 'service_advisor');

  const [data, setData] = useState<JobCardDetailResponse | null>(null);
  const [mechanics, setMechanics] = useState<Array<{ id: number; name: string }>>([]);
  const [inventory, setInventory] = useState<
    Array<{ id: number; sku: string; name: string; quantity_on_hand: number; selling_price_paisa: number; unit: string }>
  >([]);
  const [services, setServices] = useState<
    Array<{ id: number; name: string; default_labour_paisa: number; estimated_minutes: number }>
  >([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editable job card fields
  const [selectedMech, setSelectedMech] = useState('');
  const [odometer, setOdometer] = useState('');
  const [findings, setFindings] = useState('');
  const [repairNotes, setRepairNotes] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  // Labour form
  const [labourServiceId, setLabourServiceId] = useState('');
  const [labourDesc, setLabourDesc] = useState('');
  const [labourHours, setLabourHours] = useState('1');
  const [labourPkr, setLabourPkr] = useState('');

  // Parts form
  const [partId, setPartId] = useState('');
  const [partQty, setPartQty] = useState('1');

  // Estimate form
  const [discountPkr, setDiscountPkr] = useState('0');
  const [estimateNotes, setEstimateNotes] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [detail, mechRes, invRes, svcRes] = await Promise.all([
        api.get<JobCardDetailResponse>(`/api/job-cards/${id}`),
        api.get<{ items: Array<{ id: number; name: string }> }>('/api/team?role=mechanic'),
        api.get<{
          items: Array<{
            id: number;
            sku: string;
            name: string;
            quantity_on_hand: number;
            selling_price_paisa: number;
            unit: string;
          }>;
        }>('/api/inventory'),
        api.get<{
          items: Array<{
            id: number;
            name: string;
            default_labour_paisa: number;
            estimated_minutes: number;
          }>;
        }>('/api/services'),
      ]);
      setData(detail);
      setMechanics(mechRes.items);
      setInventory(invRes.items);
      setServices(svcRes.items);

      setSelectedMech(detail.job.assigned_mechanic_id ? String(detail.job.assigned_mechanic_id) : '');
      setOdometer(detail.job.odometer_reading !== null ? String(detail.job.odometer_reading) : '');
      setFindings(detail.job.inspection_findings ?? '');
      setRepairNotes(detail.job.repair_notes ?? '');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load job card.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleStatusChange = async (nextStatus: JobCardStatus) => {
    if (!id) return;
    setError(null);
    try {
      await api.post(`/api/job-cards/${id}/status`, { status: nextStatus });
      setNotice(`Job card updated to ${nextStatus.replace(/_/g, ' ')}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Status update failed.');
    }
  };

  const handleSaveMeta = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSavingMeta(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        odometer_reading: odometer ? Number.parseInt(odometer, 10) : null,
        inspection_findings: findings || null,
        repair_notes: repairNotes || null,
      };
      if (canIssueEstimate) {
        payload.assigned_mechanic_id = selectedMech ? Number(selectedMech) : null;
      }
      await api.patch(`/api/job-cards/${id}`, payload);
      setNotice('Job card inspection & assignment saved.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not save details.');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleAddLabour = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setError(null);
    try {
      const pkrNum = Number.parseFloat(labourPkr);
      if (!Number.isFinite(pkrNum) || pkrNum < 0) {
        setError('Enter a valid labour amount in PKR.');
        return;
      }
      await api.post(`/api/job-cards/${id}/labour`, {
        service_id: labourServiceId ? Number(labourServiceId) : null,
        description: labourDesc,
        hours: Number.parseFloat(labourHours) || 1,
        amount_paisa: pkrToPaisa(pkrNum),
      });
      setLabourServiceId('');
      setLabourDesc('');
      setLabourPkr('');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not add labour.');
    }
  };

  const handleRemoveLabour = async (labourId: number) => {
    if (!id) return;
    try {
      await api.del(`/api/job-cards/${id}/labour/${labourId}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not remove labour line.');
    }
  };

  const handleAddPart = async (e: FormEvent) => {
    e.preventDefault();
    if (!id || !partId) return;
    setError(null);
    try {
      const qty = Number.parseInt(partQty, 10);
      await api.post(`/api/job-cards/${id}/parts`, {
        inventory_item_id: Number(partId),
        quantity: qty,
      });
      setPartId('');
      setPartQty('1');
      setNotice('Spare part issued and inventory updated.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not issue spare part.');
    }
  };

  const handleReturnPart = async (jobPartId: number) => {
    if (!id) return;
    try {
      await api.del(`/api/job-cards/${id}/parts/${jobPartId}`);
      setNotice('Spare part returned to inventory.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not return spare part.');
    }
  };

  const handleGenerateEstimate = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setError(null);
    try {
      const discNum = Number.parseFloat(discountPkr) || 0;
      const res = await api.post<{ estimate: { estimate_number: string; approval_token: string } }>(
        `/api/job-cards/${id}/estimates`,
        {
          discount_paisa: pkrToPaisa(discNum),
          notes: estimateNotes || null,
          send_immediately: true,
        }
      );
      setNotice(
        `Estimate ${res.estimate.estimate_number} generated. Public approval link is ready to share.`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to generate estimate.');
    }
  };

  const handleGenerateInvoice = async () => {
    if (!id) return;
    setError(null);
    try {
      const res = await api.post<{ invoice: { id: number } }>(`/api/invoices/from-job/${id}`, {});
      navigate(`/invoices/${res.invoice.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create invoice.');
    }
  };

  if (loading && !data) return <LoadingPanel label="Loading job card..." />;
  if (error && !data) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const { job, labour, parts, estimates, events } = data;
  const activeEstimate = estimates[0];

  return (
    <VStack gap={4}>
      <PageHeader
        title={`${job.job_number} — ${job.make} ${job.model} (${job.registration_number})`}
        subtitle={`Customer: ${job.customer_name} (${job.customer_phone}) · Category: ${job.repair_category}`}
        actions={
          <>
            <StatusIndicator status={job.status} />
            <Button
              label="Print Job Card"
              size="sm"
              variant="secondary"
              icon={<Printer size={14} />}
              href={`/print/job-card/${job.id}`}
            />
            {job.invoice_id ? (
              <Button
                label={`Invoice ${job.invoice_number}`}
                size="sm"
                variant="primary"
                icon={<Receipt size={14} />}
                href={`/invoices/${job.invoice_id}`}
              />
            ) : canManageEstimatesAndBilling ? (
              <Button
                label="Generate Invoice"
                size="sm"
                variant="primary"
                icon={<Receipt size={14} />}
                onClick={handleGenerateInvoice}
              />
            ) : null}
          </>
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} /> : null}

      <Section padding={4}>
        <VStack gap={2}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={3}>Repair Workflow Progress</Heading>
            {canWorkJob && job.status !== 'cancelled' && job.status !== 'delivered' ? (
              <Button
                label="Mark Delivered"
                size="sm"
                variant="secondary"
                onClick={() => handleStatusChange('delivered')}
              />
            ) : null}
          </HStack>
          <WorkflowTrack
            currentStatus={job.status}
            canAdvance={canWorkJob}
            onSelectStatus={handleStatusChange}
          />
        </VStack>
      </Section>

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={4}>
          <form onSubmit={handleSaveMeta}>
            <VStack gap={3}>
              <Heading level={3}>Inspection &amp; Mechanic Notes</Heading>
              <Text type="supporting" color="secondary">
                Customer Complaint: {job.customer_complaints}
              </Text>
              <HStack gap={2} wrap="wrap">
                <VStack width={240}>
                  <Selector
                    label="Assigned Mechanic"
                    hasClear
                    isDisabled={!canIssueEstimate}
                    value={selectedMech || null}
                    onChange={(v) => setSelectedMech(v ?? '')}
                    options={mechanics.map((m) => ({ value: String(m.id), label: m.name }))}
                  />
                </VStack>
                <VStack width={180}>
                  <TextInput
                    label="Odometer (km)"
                    inputMode="numeric"
                    isDisabled={!canWorkJob}
                    value={odometer}
                    onChange={setOdometer}
                  />
                </VStack>
              </HStack>
              <TextArea
                label="Inspection Findings"
                isDisabled={!canWorkJob}
                value={findings}
                onChange={setFindings}
                rows={2}
              />
              <TextArea
                label="Repair Notes"
                isDisabled={!canWorkJob}
                value={repairNotes}
                onChange={setRepairNotes}
                rows={2}
              />
              {canWorkJob ? (
                <Button
                  type="submit"
                  variant="secondary"
                  label={savingMeta ? 'Saving...' : 'Save Inspection & Notes'}
                  isLoading={savingMeta}
                />
              ) : null}
            </VStack>
          </form>
        </Card>

        <Card padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={3}>Estimates &amp; Customer Approval</Heading>
              <Text type="supporting" size="sm" color="secondary" hasTabularNumbers>
                Tax: {((workshop?.tax_rate_bps ?? 1600) / 100).toFixed(1)}%
              </Text>
            </HStack>

            {canIssueEstimate ? (
              <form onSubmit={handleGenerateEstimate}>
                <VStack gap={2}>
                  <HStack gap={2} wrap="wrap">
                    <VStack width={160}>
                      <TextInput
                        label="Discount (PKR)"
                        inputMode="decimal"
                        value={discountPkr}
                        onChange={setDiscountPkr}
                      />
                    </VStack>
                    <VStack width={260}>
                      <TextInput
                        label="Quotation Note"
                        isOptional
                        value={estimateNotes}
                        onChange={setEstimateNotes}
                        placeholder="Optional message to customer"
                      />
                    </VStack>
                  </HStack>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    label="Generate & Send Estimate Link"
                  />
                </VStack>
              </form>
            ) : null}

            {activeEstimate ? (
              <>
                <Divider />
                <VStack gap={1.5}>
                  <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                    <Text weight="semibold" hasTabularNumbers>
                      {activeEstimate.estimate_number} · {formatPkr(activeEstimate.grand_total_paisa)}
                    </Text>
                    <StatusIndicator status={activeEstimate.status} />
                  </HStack>
                  {activeEstimate.customer_feedback ? (
                    <Text type="supporting" color="secondary">
                      Customer Feedback: &ldquo;{activeEstimate.customer_feedback}&rdquo;
                    </Text>
                  ) : null}
                  <HStack gap={1.5} wrap="wrap">
                    <Button
                      label="Open Approval Page"
                      size="sm"
                      variant="secondary"
                      icon={<ExternalLink size={13} />}
                      href={`/estimate/${activeEstimate.approval_token}`}
                    />
                    <Button
                      label="Copy Link"
                      size="sm"
                      variant="ghost"
                      icon={<Copy size={13} />}
                      onClick={async () => {
                        const url = `${window.location.origin}/estimate/${activeEstimate.approval_token}`;
                        await navigator.clipboard.writeText(url).catch(() => undefined);
                        setNotice(`Copied approval link: ${url}`);
                      }}
                    />
                    {data.customer?.whatsapp_opt_in !== 0 &&
                    buildWhatsAppUrl(
                      job.customer_phone,
                      renderWhatsAppTemplate(
                        mergeWorkshopTemplates(workshop?.whatsapp_templates_json),
                        workshop?.message_language === 'ur' ? 'ur' : 'en',
                        'estimate_approval',
                        {
                          workshop_name: workshop?.name ?? 'Al Wahab Workshop',
                          customer_name: job.customer_name,
                          vehicle: `${job.make} ${job.model} (${job.registration_number})`,
                          job_number: job.job_number,
                          estimate_number: activeEstimate.estimate_number,
                          amount: formatPkr(activeEstimate.grand_total_paisa),
                          approval_link: `${window.location.origin}/estimate/${activeEstimate.approval_token}`,
                        }
                      )
                    ) ? (
                      <Button
                        label="Share via WhatsApp"
                        size="sm"
                        variant="ghost"
                        href={
                          buildWhatsAppUrl(
                            job.customer_phone,
                            renderWhatsAppTemplate(
                              mergeWorkshopTemplates(workshop?.whatsapp_templates_json),
                              workshop?.message_language === 'ur' ? 'ur' : 'en',
                              'estimate_approval',
                              {
                                workshop_name: workshop?.name ?? 'Al Wahab Workshop',
                                customer_name: job.customer_name,
                                vehicle: `${job.make} ${job.model} (${job.registration_number})`,
                                job_number: job.job_number,
                                estimate_number: activeEstimate.estimate_number,
                                amount: formatPkr(activeEstimate.grand_total_paisa),
                                approval_link: `${window.location.origin}/estimate/${activeEstimate.approval_token}`,
                              }
                            )
                          ) ?? '#'
                        }
                        target="_blank"
                      />
                    ) : null}
                  </HStack>
                </VStack>
              </>
            ) : (
              <Text type="supporting" color="secondary">
                No estimate generated for this job card yet.
              </Text>
            )}
          </VStack>
        </Card>
      </Grid>

      <Grid columns={{ minWidth: 340, max: 2 }} gap={4}>
        <Card padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={3}>Labour Charges</Heading>
              <Text weight="semibold" hasTabularNumbers>
                {formatPkr(job.labour_total_paisa)}
              </Text>
            </HStack>

            <Table
              data={labour}
              idKey="id"
              density="compact"
              columns={[
                { key: 'description', header: 'Operation' },
                {
                  key: 'hours',
                  header: 'Hrs',
                  align: 'end',
                  renderCell: (l) => <Text hasTabularNumbers>{l.hours}</Text>,
                },
                {
                  key: 'amount_paisa',
                  header: 'Amount',
                  align: 'end',
                  renderCell: (l) => <Text hasTabularNumbers>{formatPkr(l.amount_paisa)}</Text>,
                },
                ...(canIssueEstimate
                  ? [
                      {
                        key: 'del',
                        header: '',
                        align: 'end' as const,
                        renderCell: (l: JobLabourRow) => (
                          <Button
                            label="Remove"
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            icon={<Trash2 size={14} />}
                            onClick={() => handleRemoveLabour(l.id)}
                          />
                        ),
                      },
                    ]
                  : []),
              ]}
            />

            {canWorkJob ? (
              <form onSubmit={handleAddLabour}>
                <VStack gap={2}>
                  <Selector
                    label="Quick Fill from Services"
                    hasClear
                    value={labourServiceId || null}
                    onChange={(v) => {
                      setLabourServiceId(v ?? '');
                      const svc = services.find((s) => String(s.id) === v);
                      if (svc) {
                        setLabourDesc(svc.name);
                        setLabourHours(String(Math.max(0.5, Number((svc.estimated_minutes / 60).toFixed(1)))));
                        setLabourPkr(String(svc.default_labour_paisa / 100));
                      }
                    }}
                    options={services.map((s) => ({
                      value: String(s.id),
                      label: `${s.name} (${formatPkr(s.default_labour_paisa)})`,
                    }))}
                  />
                  <TextInput
                    label="Labour Description"
                    value={labourDesc}
                    onChange={setLabourDesc}
                    isRequired
                  />
                  <HStack gap={2} wrap="wrap">
                    <VStack width={110}>
                      <TextInput
                        label="Hours"
                        inputMode="decimal"
                        value={labourHours}
                        onChange={setLabourHours}
                      />
                    </VStack>
                    <VStack width={150}>
                      <TextInput
                        label="Amount (PKR)"
                        inputMode="decimal"
                        value={labourPkr}
                        onChange={setLabourPkr}
                        isRequired
                      />
                    </VStack>
                  </HStack>
                  <Button type="submit" label="Add Labour" size="sm" variant="secondary" />
                </VStack>
              </form>
            ) : null}
          </VStack>
        </Card>

        <Card padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={3}>Spare Parts Consumed</Heading>
              <Text weight="semibold" hasTabularNumbers>
                {formatPkr(job.parts_total_paisa)}
              </Text>
            </HStack>

            <Table
              data={parts}
              idKey="id"
              density="compact"
              columns={[
                {
                  key: 'part_name_snapshot',
                  header: 'Part',
                  renderCell: (p) => (
                    <VStack gap={0}>
                      <Text size="sm" weight="medium">
                        {p.part_name_snapshot}
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {p.sku_snapshot}
                      </Text>
                    </VStack>
                  ),
                },
                {
                  key: 'quantity',
                  header: 'Qty',
                  align: 'end',
                  renderCell: (p) => (
                    <Text hasTabularNumbers>
                      {p.quantity} {p.unit}
                    </Text>
                  ),
                },
                {
                  key: 'line_total_paisa',
                  header: 'Total',
                  align: 'end',
                  renderCell: (p) => <Text hasTabularNumbers>{formatPkr(p.line_total_paisa)}</Text>,
                },
                ...(canIssueEstimate
                  ? [
                      {
                        key: 'del',
                        header: '',
                        align: 'end' as const,
                        renderCell: (p: JobPartRow) => (
                          <Button
                            label="Return to stock"
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            icon={<Trash2 size={14} />}
                            onClick={() => handleReturnPart(p.id)}
                          />
                        ),
                      },
                    ]
                  : []),
              ]}
            />

            {canWorkJob ? (
              <form onSubmit={handleAddPart}>
                <VStack gap={2}>
                  <Selector
                    label="Select Spare Part from Inventory"
                    hasSearch
                    hasClear
                    isRequired
                    value={partId || null}
                    onChange={(v) => setPartId(v ?? '')}
                    placeholder="Choose part..."
                    options={inventory.map((i) => ({
                      value: String(i.id),
                      label: `${i.name} (${i.sku}) · Stock: ${i.quantity_on_hand} · ${formatPkr(i.selling_price_paisa)}`,
                    }))}
                  />
                  <HStack gap={2} vAlign="end">
                    <VStack width={120}>
                      <TextInput
                        label="Quantity"
                        inputMode="numeric"
                        value={partQty}
                        onChange={setPartQty}
                        isRequired
                      />
                    </VStack>
                    <Button type="submit" label="Issue Part" size="sm" variant="secondary" />
                  </HStack>
                </VStack>
              </form>
            ) : null}
          </VStack>
        </Card>
      </Grid>

      <Section padding={4}>
        <VStack gap={2}>
          <Heading level={3}>Activity Timeline</Heading>
          <List density="compact" hasDividers edge="bleed">
            {events.map((ev) => (
              <ListItem
                key={ev.id}
                label={ev.description}
                description={`${ev.actor_name} · ${formatKarachiDateTime(ev.created_at)}`}
              />
            ))}
          </List>
        </VStack>
      </Section>
    </VStack>
  );
}
