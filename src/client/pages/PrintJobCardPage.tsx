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
import { useAuth } from '../lib/auth.js';
import { formatJobStatusLabel, formatKarachiDateTime } from '../lib/format.js';
import { ErrorBanner, LoadingPanel } from '../components/PageHeader.js';

type PrintLabourRow = { id: number; description: string; hours: number; amount_paisa: number };
type PrintPartRow = {
  id: number;
  sku_snapshot: string;
  part_name_snapshot: string;
  quantity: number;
  unit_price_paisa: number;
  line_total_paisa: number;
};

interface JobDetailPayload {
  job: {
    id: number;
    job_number: string;
    status: string;
    repair_category: string;
    customer_complaints: string;
    inspection_findings: string | null;
    repair_notes: string | null;
    odometer_reading: number | null;
    mechanic_name: string | null;
    advisor_name: string | null;
    estimated_completion_at: string | null;
    created_at: string;
    labour_total_paisa: number;
    parts_total_paisa: number;
  };
  customer: { name: string; phone: string; address: string | null };
  vehicle: {
    registration_number: string;
    make: string;
    model: string;
    year: number | null;
    vehicle_type: string;
    engine_details: string | null;
  };
  labour: PrintLabourRow[];
  parts: PrintPartRow[];
}

export function PrintJobCardPage() {
  const { id } = useParams();
  const { workshop } = useAuth();
  const [data, setData] = useState<JobDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api
      .get<JobDetailPayload>(`/api/job-cards/${id}`)
      .then(setData)
      .catch(() => setError('Could not load printable job card.'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <LoadingPanel label="Preparing printable job card..." />;
  if (error || !data) {
    return (
      <VStack padding={5}>
        <ErrorBanner message={error ?? 'Job card not found.'} />
      </VStack>
    );
  }

  const { job, customer, vehicle, labour, parts } = data;

  return (
    <VStack padding={4} gap={4}>
      <HStack hAlign="between" vAlign="center" className="gf-no-print" maxWidth={860}>
        <Button label="Back to Job Card" variant="secondary" href={`/job-cards/${job.id}`} />
        <Button
          label="Print Job Card"
          variant="primary"
          icon={<Printer size={16} />}
          onClick={() => window.print()}
        />
      </HStack>

      <VStack gap={4} className="gf-print-sheet" width="100%">
        <HStack hAlign="between" vAlign="start" wrap="wrap" gap={2}>
          <HStack gap={2} vAlign="center">
            {workshop?.logo_data_url ? (
              <img
                src={workshop.logo_data_url}
                alt={workshop.name}
                style={{ height: 44, width: 44, objectFit: 'contain', borderRadius: 4 }}
              />
            ) : null}
            <VStack gap={0.5}>
              <Heading level={1}>{workshop?.name ?? 'Workshop'}</Heading>
              <Text type="supporting" color="secondary">
                {workshop?.address} · {workshop?.phone}
              </Text>
            </VStack>
          </HStack>
          <VStack gap={0.5} hAlign="end">
            <Heading level={2}>{job.job_number}</Heading>
            <Text type="supporting">Status: {formatJobStatusLabel(job.status)}</Text>
            <Text type="supporting" color="secondary">
              Opened: {formatKarachiDateTime(job.created_at)}
            </Text>
          </VStack>
        </HStack>

        <Divider />

        <HStack hAlign="between" vAlign="start" wrap="wrap" gap={4}>
          <VStack gap={0.5}>
            <Text type="label" size="sm" weight="semibold">
              Customer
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
              {vehicle.make} {vehicle.model} {vehicle.year ? `(${vehicle.year})` : ''}
            </Text>
            <Text type="supporting" hasTabularNumbers>
              Reg: {vehicle.registration_number} · Odometer:{' '}
              {(job.odometer_reading ?? 0).toLocaleString()} km
            </Text>
            {vehicle.engine_details ? (
              <Text type="supporting">{vehicle.engine_details}</Text>
            ) : null}
          </VStack>
          <VStack gap={0.5}>
            <Text type="label" size="sm" weight="semibold">
              Assignment
            </Text>
            <Text type="supporting">Mechanic: {job.mechanic_name ?? 'Unassigned'}</Text>
            <Text type="supporting">Advisor: {job.advisor_name ?? '—'}</Text>
            <Text type="supporting">Category: {job.repair_category}</Text>
          </VStack>
        </HStack>

        <Divider />

        <VStack gap={1}>
          <Text type="label" size="sm" weight="semibold">
            Customer Complaints
          </Text>
          <Text type="body">{job.customer_complaints}</Text>
          <Text type="label" size="sm" weight="semibold">
            Inspection Findings &amp; Mechanic Notes
          </Text>
          <Text type="supporting">
            {job.inspection_findings || 'No inspection findings recorded yet.'}
          </Text>
          {job.repair_notes ? <Text type="supporting">{job.repair_notes}</Text> : null}
        </VStack>

        <VStack gap={2}>
          <Heading level={3}>Labour Operations</Heading>
          <Table
            data={labour}
            idKey="id"
            density="compact"
            columns={[
              { key: 'description', header: 'Operation' },
              {
                key: 'hours',
                header: 'Hours',
                align: 'end',
                renderCell: (r) => <Text hasTabularNumbers>{r.hours}</Text>,
              },
              {
                key: 'amount_paisa',
                header: 'Charge',
                align: 'end',
                renderCell: (r) => <Text hasTabularNumbers>{formatPkr(r.amount_paisa)}</Text>,
              },
            ]}
          />
        </VStack>

        <VStack gap={2}>
          <Heading level={3}>Spare Parts Issued</Heading>
          <Table
            data={parts}
            idKey="id"
            density="compact"
            columns={[
              { key: 'sku_snapshot', header: 'SKU' },
              { key: 'part_name_snapshot', header: 'Part Name' },
              {
                key: 'quantity',
                header: 'Qty',
                align: 'end',
                renderCell: (r) => <Text hasTabularNumbers>{r.quantity}</Text>,
              },
              {
                key: 'line_total_paisa',
                header: 'Total',
                align: 'end',
                renderCell: (r) => <Text hasTabularNumbers>{formatPkr(r.line_total_paisa)}</Text>,
              },
            ]}
          />
        </VStack>

        <Divider />
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <Text type="supporting" color="secondary">
            Estimated Subtotal (Excl. Tax):{' '}
            {formatPkr(job.labour_total_paisa + job.parts_total_paisa)}
          </Text>
          <Text type="supporting" color="secondary">
            Technician Sign-off: ______________________   Customer Sign-off: ______________________
          </Text>
        </HStack>
      </VStack>
    </VStack>
  );
}
