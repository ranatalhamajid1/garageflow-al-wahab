import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { Printer } from 'lucide-react';
import { formatPkr } from '../../shared/money.js';
import { api } from '../lib/api.js';
import { formatKarachiDate, formatKarachiDateTime } from '../lib/format.js';
import { ErrorBanner, LoadingPanel } from '../components/PageHeader.js';

type PrintInvPaymentRow = {
  id: number;
  receipt_number: string;
  amount_paisa: number;
  payment_method_name: string;
  reference_no: string | null;
  paid_at: string;
};

interface InvoiceDetailPayload {
  invoice: {
    id: number;
    invoice_number: string;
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
    registration_number: string;
    make: string;
    model: string;
  };
  workshop: {
    name: string;
    address: string;
    phone: string;
    logo_data_url?: string | null;
    tax_label: string;
  };
  customer: { name: string; phone: string; address: string | null };
  labour: Array<{ id: number; description: string; hours: number; amount_paisa: number }>;
  parts: Array<{
    id: number;
    part_name_snapshot: string;
    sku_snapshot: string;
    quantity: number;
    unit_price_paisa: number;
    line_total_paisa: number;
  }>;
  payments: PrintInvPaymentRow[];
}

export function PrintInvoicePage() {
  const { id } = useParams();
  const [data, setData] = useState<InvoiceDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api
      .get<InvoiceDetailPayload>(`/api/invoices/${id}`)
      .then(setData)
      .catch(() => setError('Could not load printable invoice receipt.'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <LoadingPanel label="Preparing printable receipt..." />;
  if (error || !data) {
    return (
      <VStack padding={5}>
        <ErrorBanner message={error ?? 'Invoice not found.'} />
      </VStack>
    );
  }

  const { invoice, workshop, customer, labour, parts, payments } = data;
  const lineRows = [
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
    <VStack padding={4} gap={4}>
      <HStack hAlign="between" vAlign="center" className="gf-no-print" maxWidth={860}>
        <Button label="Back to Invoice" variant="secondary" href={`/invoices/${invoice.id}`} />
        <Button
          label="Print Receipt"
          variant="primary"
          icon={<Printer size={16} />}
          onClick={() => window.print()}
        />
      </HStack>

      <VStack gap={4} className="gf-print-sheet" width="100%">
        <HStack hAlign="between" vAlign="start" wrap="wrap" gap={2}>
          <HStack gap={2} vAlign="center">
            {workshop.logo_data_url ? (
              <img
                src={workshop.logo_data_url}
                alt={workshop.name}
                style={{ height: 44, width: 44, objectFit: 'contain', borderRadius: 4 }}
              />
            ) : null}
            <VStack gap={0.5}>
              <Heading level={1}>{workshop.name}</Heading>
              <Text type="supporting" color="secondary">
                {workshop.address} · {workshop.phone}
              </Text>
            </VStack>
          </HStack>
          <VStack gap={0.5} hAlign="end">
            <Heading level={2}>{invoice.invoice_number}</Heading>
            <Text type="supporting" hasTabularNumbers>
              Job: {invoice.job_number} · Status: {invoice.status.toUpperCase()}
            </Text>
            <Text type="supporting" color="secondary">
              Issued: {formatKarachiDate(invoice.issue_date)} · Due: {formatKarachiDate(invoice.due_date)}
            </Text>
          </VStack>
        </HStack>

        <Divider />

        <HStack hAlign="between" wrap="wrap" gap={3}>
          <VStack gap={0.5}>
            <Text type="label" size="sm" weight="semibold">
              Billed To
            </Text>
            <Text weight="medium">{customer.name}</Text>
            <Text type="supporting">{customer.phone}</Text>
            {customer.address ? <Text type="supporting">{customer.address}</Text> : null}
          </VStack>
          <VStack gap={0.5}>
            <Text type="label" size="sm" weight="semibold">
              Vehicle
            </Text>
            <Text weight="medium">
              {invoice.make} {invoice.model}
            </Text>
            <Text type="supporting" hasTabularNumbers>
              {invoice.registration_number}
            </Text>
          </VStack>
        </HStack>

        <Table
          data={lineRows}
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
              header: 'Total',
              align: 'end',
              renderCell: (r) => (
                <Text weight="semibold" hasTabularNumbers>
                  {formatPkr(r.total)}
                </Text>
              ),
            },
          ]}
        />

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
          <Heading level={3}>Grand Total: {formatPkr(invoice.grand_total_paisa)}</Heading>
          <Text type="body" hasTabularNumbers>
            Paid to Date: {formatPkr(invoice.paid_paisa)}
          </Text>
          <Heading level={4}>Remaining Balance: {formatPkr(invoice.balance_paisa)}</Heading>
        </VStack>

        {payments.length > 0 ? (
          <VStack gap={2}>
            <Heading level={4}>Payment Receipts</Heading>
            <Table
              data={payments}
              idKey="id"
              density="compact"
              columns={[
                { key: 'receipt_number', header: 'Receipt #' },
                {
                  key: 'paid_at',
                  header: 'Date',
                  renderCell: (p) => <Text>{formatKarachiDateTime(p.paid_at)}</Text>,
                },
                { key: 'payment_method_name', header: 'Method' },
                {
                  key: 'reference_no',
                  header: 'Ref',
                  renderCell: (p) => <Text>{p.reference_no || '—'}</Text>,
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
          </VStack>
        ) : null}
      </VStack>
    </VStack>
  );
}
