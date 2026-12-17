import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { CreditCard, Printer } from 'lucide-react';
import { formatPkr, pkrToPaisa } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatKarachiDate, formatKarachiDateTime } from '../lib/format.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type InvoiceDetailPaymentRow = {
  id: number;
  receipt_number: string;
  amount_paisa: number;
  payment_method_name: string;
  reference_no: string | null;
  notes: string | null;
  paid_at: string;
  recorded_by_name: string | null;
};

interface InvoiceDetailResponse {
  invoice: {
    id: number;
    invoice_number: string;
    job_card_id: number;
    job_number: string;
    status: string;
    issue_date: string;
    due_date: string;
    labour_total_paisa: number;
    parts_total_paisa: number;
    subtotal_paisa: number;
    discount_paisa: number;
    tax_rate_bps: number;
    tax_paisa: number;
    grand_total_paisa: number;
    paid_paisa: number;
    balance_paisa: number;
    customer_name: string;
    customer_phone: string;
    registration_number: string;
    make: string;
    model: string;
  };
  workshop: { tax_label: string };
  labour: Array<{ id: number; description: string; hours: number; amount_paisa: number }>;
  parts: Array<{
    id: number;
    sku_snapshot: string;
    part_name_snapshot: string;
    quantity: number;
    unit_price_paisa: number;
    line_total_paisa: number;
  }>;
  payments: InvoiceDetailPaymentRow[];
}

export function InvoiceDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const canRecordPayment = can('owner', 'cashier', 'service_advisor');

  const [data, setData] = useState<InvoiceDetailResponse | null>(null);
  const [methods, setMethods] = useState<Array<{ code: string; name: string; is_active: number }>>(
    []
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [payOpen, setPayOpen] = useState(false);
  const [amountPkr, setAmountPkr] = useState('');
  const [methodCode, setMethodCode] = useState('cash');
  const [refNo, setRefNo] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [detail, settings] = await Promise.all([
        api.get<InvoiceDetailResponse>(`/api/invoices/${id}`),
        api.get<{ paymentMethods: Array<{ code: string; name: string; is_active: number }> }>(
          '/api/settings'
        ),
      ]);
      setData(detail);
      setMethods(settings.paymentMethods.filter((m) => m.is_active === 1));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load invoice.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const openPaymentModal = () => {
    if (!data) return;
    setFormError(null);
    setAmountPkr(String(data.invoice.balance_paisa / 100));
    setMethodCode(methods[0]?.code ?? 'cash');
    setRefNo('');
    setPayNotes('');
    setPayOpen(true);
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const paisa = pkrToPaisa(Number.parseFloat(amountPkr || '0'));
      await api.post(`/api/invoices/${id}/payments`, {
        amount_paisa: paisa,
        payment_method_code: methodCode,
        reference_no: refNo.trim() || null,
        notes: payNotes.trim() || null,
      });
      setPayOpen(false);
      setNotice('Payment recorded and receipt generated.');
      await load();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to record payment.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !data) return <LoadingPanel label="Loading invoice..." />;
  if (error && !data) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const { invoice, workshop, labour, parts, payments } = data;
  const lines = [
    ...labour.map((l) => ({
      id: `L-${l.id}`,
      type: 'Labour',
      description: l.description,
      qty: l.hours,
      unit: l.amount_paisa,
      total: l.amount_paisa,
    })),
    ...parts.map((p) => ({
      id: `P-${p.id}`,
      type: 'Part',
      description: `${p.part_name_snapshot} (${p.sku_snapshot})`,
      qty: p.quantity,
      unit: p.unit_price_paisa,
      total: p.line_total_paisa,
    })),
  ];

  return (
    <VStack gap={4}>
      <PageHeader
        title={`${invoice.invoice_number} — ${invoice.customer_name}`}
        subtitle={`${invoice.make} ${invoice.model} (${invoice.registration_number}) · Job ${invoice.job_number} · Due ${formatKarachiDate(invoice.due_date)}`}
        actions={
          <>
            <StatusIndicator status={invoice.status} />
            <Button
              label="Open Job Card"
              size="sm"
              variant="secondary"
              href={`/job-cards/${invoice.job_card_id}`}
            />
            <Button
              label="Print Receipt"
              size="sm"
              variant="secondary"
              icon={<Printer size={14} />}
              href={`/print/invoice/${invoice.id}`}
            />
            {canRecordPayment && invoice.balance_paisa > 0 ? (
              <Button
                label="Record Payment"
                size="sm"
                variant="primary"
                icon={<CreditCard size={14} />}
                onClick={openPaymentModal}
              />
            ) : null}
          </>
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} /> : null}

      <Grid columns={{ minWidth: 200, max: 3 }} gap={3}>
        <Card padding={4}>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Grand Total
            </Text>
            <Heading level={2}>{formatPkr(invoice.grand_total_paisa)}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Collected to Date
            </Text>
            <Heading level={2}>{formatPkr(invoice.paid_paisa)}</Heading>
          </VStack>
        </Card>
        <Card padding={4}>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Remaining Balance
            </Text>
            <Heading level={2}>{formatPkr(invoice.balance_paisa)}</Heading>
          </VStack>
        </Card>
      </Grid>

      <Section padding={4}>
        <VStack gap={3}>
          <Heading level={3}>Invoice Breakdown</Heading>
          <Table
            data={lines}
            idKey="id"
            density="compact"
            columns={[
              { key: 'type', header: 'Type' },
              { key: 'description', header: 'Description' },
              {
                key: 'qty',
                header: 'Qty/Hrs',
                align: 'end',
                renderCell: (r) => <Text hasTabularNumbers>{r.qty}</Text>,
              },
              {
                key: 'unit',
                header: 'Unit',
                align: 'end',
                renderCell: (r) => <Text hasTabularNumbers>{formatPkr(r.unit)}</Text>,
              },
              {
                key: 'total',
                header: 'Line Total',
                align: 'end',
                renderCell: (r) => (
                  <Text weight="semibold" hasTabularNumbers>
                    {formatPkr(r.total)}
                  </Text>
                ),
              },
            ]}
          />
          <Divider />
          <VStack gap={1} hAlign="end">
            <Text type="supporting" hasTabularNumbers>
              Subtotal: {formatPkr(invoice.subtotal_paisa)}
            </Text>
            {invoice.discount_paisa > 0 ? (
              <Text type="supporting" hasTabularNumbers>
                Discount: -{formatPkr(invoice.discount_paisa)}
              </Text>
            ) : null}
            <Text type="supporting" hasTabularNumbers>
              {workshop.tax_label} ({(invoice.tax_rate_bps / 100).toFixed(1)}%):{' '}
              {formatPkr(invoice.tax_paisa)}
            </Text>
          </VStack>
        </VStack>
      </Section>

      <Section padding={4}>
        <VStack gap={3}>
          <Heading level={3}>Payment History</Heading>
          {payments.length === 0 ? (
            <Text type="supporting" color="secondary">
              No payments recorded against this invoice yet.
            </Text>
          ) : (
            <Table
              data={payments}
              idKey="id"
              density="compact"
              columns={[
                { key: 'receipt_number', header: 'Receipt #' },
                {
                  key: 'paid_at',
                  header: 'Date (PKT)',
                  renderCell: (p) => (
                    <Text type="supporting" hasTabularNumbers>
                      {formatKarachiDateTime(p.paid_at)}
                    </Text>
                  ),
                },
                { key: 'payment_method_name', header: 'Method' },
                {
                  key: 'reference_no',
                  header: 'Reference',
                  renderCell: (p) => <Text>{p.reference_no || '—'}</Text>,
                },
                {
                  key: 'recorded_by_name',
                  header: 'Cashier',
                  renderCell: (p) => <Text>{p.recorded_by_name || '—'}</Text>,
                },
                {
                  key: 'amount_paisa',
                  header: 'Amount',
                  align: 'end',
                  renderCell: (p) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {formatPkr(p.amount_paisa)}
                    </Text>
                  ),
                },
              ]}
            />
          )}
        </VStack>
      </Section>

      <Dialog isOpen={payOpen} onOpenChange={setPayOpen} width={440} purpose="form">
        <form onSubmit={handleRecordPayment}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>Record Payment</Heading>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              Remaining Balance: {formatPkr(invoice.balance_paisa)}
            </Text>
            {formError ? <Banner status="error" title={formError} /> : null}
            <TextInput
              label="Amount (PKR)"
              inputMode="decimal"
              value={amountPkr}
              onChange={setAmountPkr}
              isRequired
            />
            <Selector
              label="Payment Method"
              value={methodCode}
              onChange={(v) => setMethodCode(v || 'cash')}
              options={methods.map((m) => ({ value: m.code, label: m.name }))}
            />
            <TextInput
              label="Reference / Transaction ID"
              isOptional
              value={refNo}
              onChange={setRefNo}
              placeholder="e.g. IBFT-88412 or receipt slip"
            />
            <TextInput label="Notes" isOptional value={payNotes} onChange={setPayNotes} />
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setPayOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Recording...' : 'Confirm Payment'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}
