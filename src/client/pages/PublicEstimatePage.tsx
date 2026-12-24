import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { VStack } from '@astryxdesign/core/VStack';
import { formatPkr } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { formatKarachiDateTime } from '../lib/format.js';
import { JobSheet, SignBoard } from '../components/SignBoard.js';
import { ErrorBanner, LoadingPanel } from '../components/PageHeader.js';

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

  if (loading) return <LoadingPanel label="Opening the estimate" />;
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
    <VStack padding={4} minHeight="100dvh" hAlign="center" className="aw aw-desk">
      <VStack gap={4} width="100%" maxWidth={820}>
        <SignBoard name={estimate.workshop_name} size="small" />

        {error ? <ErrorBanner message={error} /> : null}

        {isExpired ? (
          <Banner
            status="warning"
            title="This link has expired"
            description="Ask the workshop to send you a new one."
          />
        ) : null}

        {estimate.status === 'approved' ? (
          <Banner
            status="success"
            title={'You approved this work'}
            description={`Approved on ${formatKarachiDateTime(estimate.responded_at)}.${estimate.customer_feedback ? ` Note: ${estimate.customer_feedback}` : ''}`}
          />
        ) : null}

        {estimate.status === 'rejected' ? (
          <Banner
            status="warning"
            title={'You turned this down'}
            description={`Sent on ${formatKarachiDateTime(estimate.responded_at)}.${estimate.customer_feedback ? ` Note: ${estimate.customer_feedback}` : ''}`}
          />
        ) : null}

        {estimate.status === 'superseded' ? (
          <Banner
            status="info"
            title="There is a newer estimate"
            description="Ask the workshop for the new link."
          />
        ) : null}

        <JobSheet
          stamp={estimate.status === 'approved' ? 'Approved' : estimate.status === 'rejected' ? 'Declined' : undefined}
          stampTone={estimate.status === 'rejected' ? 'bad' : 'good'}
        >
          <VStack gap={3}>
            <HStack hAlign="between" wrap="wrap" gap={2}>
              <VStack gap={0.5}>
                <Heading level={2}>
                  Estimate {estimate.estimate_number}
                </Heading>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  Job card {estimate.job_number}, for {estimate.customer_name}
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
                What you told us
              </Text>
              <Text type="body" size="sm">
                {estimate.customer_complaints}
              </Text>
              {estimate.inspection_findings ? (
                <Text type="supporting" color="secondary">
                  What the mechanic found: {estimate.inspection_findings}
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
                <Heading level={3}>Total</Heading>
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
                    label="Note for the workshop"
                    isOptional
                    value={feedback}
                    onChange={setFeedback}
                    placeholder="A question, or when you will collect the car"
                    rows={2}
                  />
                  <HStack gap={2} wrap="wrap">
                    <Button
                      variant="primary"
                      label={submitting ? 'Sending' : 'Approve the work'}
                      isLoading={submitting}
                      onClick={() => handleRespond('approved')}
                    />
                    <Button
                      variant="destructive"
                      label="Turn it down"
                      isDisabled={submitting}
                      onClick={() => handleRespond('rejected')}
                    />
                  </HStack>
                </VStack>
              </>
            ) : null}
          </VStack>
        </JobSheet>
      </VStack>
    </VStack>
  );
}
