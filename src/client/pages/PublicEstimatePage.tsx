import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { VStack } from '@astryxdesign/core/VStack';
import { formatPkr } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { formatKarachiDateTime } from '../lib/format.js';
import { BrushstrokeRule } from '../components/MotionPrimitives.js';
import { ErrorBanner, LoadingPanel } from '../components/PageHeader.js';
import { StatusIndicator } from '../components/StatusIndicator.js';

type EstimateLineItem = {
  id: number;
  item_type: 'labour' | 'part';
  description: string;
  quantity: number;
  unit_price_paisa: number;
  line_total_paisa: number;
};

interface PublicEstimatePayload {
  estimate: {
    id: number;
    estimate_number: string;
    status: string;
    labour_total_paisa: number;
    parts_total_paisa: number;
    subtotal_paisa: number;
    discount_paisa: number;
    tax_rate_bps: number;
    tax_paisa: number;
    grand_total_paisa: number;
    customer_feedback: string | null;
    notes: string | null;
    responded_at: string | null;
    is_expired?: boolean;
    workshop_logo_url?: string | null;
    workshop_name: string;
    workshop_city: string;
    workshop_address: string;
    workshop_phone: string;
    tax_label: string;
    job_number: string;
    customer_complaints: string;
    inspection_findings: string | null;
    customer_name: string;
    registration_number: string;
    make: string;
    model: string;
    year: number | null;
  };
  items: EstimateLineItem[];
}

export function PublicEstimatePage() {
  const { token } = useParams();
  const [data, setData] = useState<PublicEstimatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<PublicEstimatePayload>(`/api/public/estimates/${token}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load quotation.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRespond = async (decision: 'approved' | 'rejected') => {
    if (!token) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post<PublicEstimatePayload>(
        `/api/public/estimates/${token}/respond`,
        { decision, feedback: feedback.trim() || null }
      );
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to record your decision.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingPanel label="Loading repair quotation..." />;
  if (error && !data) {
    return (
      <VStack padding={5} maxWidth={720}>
        <ErrorBanner message={error} onRetry={load} />
      </VStack>
    );
  }
  if (!data) return null;

  const { estimate, items } = data;
  const isExpired = Boolean(estimate.is_expired);
  const canRespond = estimate.status === 'sent' && !isExpired;

  return (
    <VStack padding={4} minHeight="100dvh" hAlign="center" className="gf-grain-reveal">
      <VStack gap={4} width="100%" maxWidth={780}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <HStack gap={2} vAlign="center">
            {estimate.workshop_logo_url ? (
              <img
                src={estimate.workshop_logo_url}
                alt={estimate.workshop_name}
                style={{ height: 40, width: 40, objectFit: 'contain', borderRadius: 4 }}
              />
            ) : null}
            <VStack gap={0.5}>
              <Heading level={1}>{estimate.workshop_name}</Heading>
              <Text type="supporting" color="secondary">
                {estimate.workshop_address} · {estimate.workshop_phone}
              </Text>
            </VStack>
          </HStack>
          <StatusIndicator status={isExpired ? 'overdue' : estimate.status} />
        </HStack>

        <BrushstrokeRule width={180} />

        {error ? <ErrorBanner message={error} /> : null}

        {isExpired ? (
          <Banner
            status="warning"
            title="Approval Link Expired"
            description="This repair quotation link has expired. Please call the workshop advisor to issue a refreshed estimate link."
          />
        ) : null}

        {estimate.status === 'approved' ? (
          <Banner
            status="success"
            title={`Estimate ${estimate.estimate_number} Approved`}
            description={`Approved on ${formatKarachiDateTime(estimate.responded_at)}.${estimate.customer_feedback ? ` Note: ${estimate.customer_feedback}` : ''}`}
          />
        ) : null}

        {estimate.status === 'rejected' ? (
          <Banner
            status="warning"
            title={`Estimate ${estimate.estimate_number} Declined`}
            description={`Submitted on ${formatKarachiDateTime(estimate.responded_at)}.${estimate.customer_feedback ? ` Note: ${estimate.customer_feedback}` : ''}`}
          />
        ) : null}

        {estimate.status === 'superseded' ? (
          <Banner
            status="info"
            title="Estimate Superseded"
            description="A newer quotation has been prepared for your vehicle. Please contact the workshop advisor for the updated link."
          />
        ) : null}

        <Section padding={5}>
          <VStack gap={3}>
            <HStack hAlign="between" wrap="wrap" gap={2}>
              <VStack gap={0.5}>
                <Heading level={2}>
                  Quotation {estimate.estimate_number}
                </Heading>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  Job Card: {estimate.job_number} · Customer: {estimate.customer_name}
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="body" weight="semibold">
                  {estimate.make} {estimate.model} {estimate.year ? `(${estimate.year})` : ''}
                </Text>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  Plate: {estimate.registration_number}
                </Text>
              </VStack>
            </HStack>

            <Divider />

            <VStack gap={1}>
              <Text type="label" size="sm" weight="semibold">
                Reported Concerns &amp; Inspection
              </Text>
              <Text type="body" size="sm">
                {estimate.customer_complaints}
              </Text>
              {estimate.inspection_findings ? (
                <Text type="supporting" color="secondary">
                  Inspection Findings: {estimate.inspection_findings}
                </Text>
              ) : null}
            </VStack>

            <Table
              data={items}
              idKey="id"
              density="balanced"
              columns={[
                {
                  key: 'item_type',
                  header: 'Type',
                  renderCell: (row) => (
                    <Text type="supporting" size="sm">
                      {row.item_type === 'labour' ? 'Labour' : 'Spare Part'}
                    </Text>
                  ),
                },
                { key: 'description', header: 'Description' },
                {
                  key: 'quantity',
                  header: 'Qty / Hrs',
                  align: 'end',
                  renderCell: (row) => <Text hasTabularNumbers>{row.quantity}</Text>,
                },
                {
                  key: 'unit_price_paisa',
                  header: 'Unit Price',
                  align: 'end',
                  renderCell: (row) => (
                    <Text hasTabularNumbers>{formatPkr(row.unit_price_paisa)}</Text>
                  ),
                },
                {
                  key: 'line_total_paisa',
                  header: 'Line Total',
                  align: 'end',
                  renderCell: (row) => (
                    <Text weight="semibold" hasTabularNumbers>
                      {formatPkr(row.line_total_paisa)}
                    </Text>
                  ),
                },
              ]}
            />

            <VStack gap={1.5} hAlign="end">
              <HStack gap={4}>
                <Text type="supporting" color="secondary">
                  Subtotal:
                </Text>
                <Text weight="medium" hasTabularNumbers>
                  {formatPkr(estimate.subtotal_paisa)}
                </Text>
              </HStack>
              {estimate.discount_paisa > 0 ? (
                <HStack gap={4}>
                  <Text type="supporting" color="secondary">
                    Discount:
                  </Text>
                  <Text weight="medium" hasTabularNumbers>
                    -{formatPkr(estimate.discount_paisa)}
                  </Text>
                </HStack>
              ) : null}
              <HStack gap={4}>
                <Text type="supporting" color="secondary">
                  {estimate.tax_label} ({(estimate.tax_rate_bps / 100).toFixed(1)}%):
                </Text>
                <Text weight="medium" hasTabularNumbers>
                  {formatPkr(estimate.tax_paisa)}
                </Text>
              </HStack>
              <Divider />
              <HStack gap={4}>
                <Heading level={3}>Grand Total:</Heading>
                <Heading level={3}>{formatPkr(estimate.grand_total_paisa)}</Heading>
              </HStack>
            </VStack>

            {estimate.notes ? (
              <Text type="supporting" color="secondary">
                Notes: {estimate.notes}
              </Text>
            ) : null}

            {canRespond ? (
              <>
                <Divider />
                <VStack gap={3}>
                  <TextArea
                    label="Comments or Instructions for Workshop"
                    isOptional
                    value={feedback}
                    onChange={setFeedback}
                    placeholder="Optional note (e.g. preferred pickup time or questions)"
                    rows={2}
                  />
                  <HStack gap={2} wrap="wrap">
                    <Button
                      variant="primary"
                      label={submitting ? 'Submitting...' : 'Approve Estimate'}
                      isLoading={submitting}
                      onClick={() => handleRespond('approved')}
                    />
                    <Button
                      variant="destructive"
                      label="Reject Estimate"
                      isDisabled={submitting}
                      onClick={() => handleRespond('rejected')}
                    />
                  </HStack>
                </VStack>
              </>
            ) : null}
          </VStack>
        </Section>
      </VStack>
    </VStack>
  );
}
