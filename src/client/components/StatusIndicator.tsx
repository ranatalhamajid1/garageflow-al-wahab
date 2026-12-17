import { HStack } from '@astryxdesign/core/HStack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { formatJobStatusLabel } from '../lib/format.js';

type DotVariant = 'success' | 'warning' | 'error' | 'accent' | 'neutral';

function resolveStatusMeta(status: string): { variant: DotVariant; label: string } {
  switch (status) {
    case 'delivered':
    case 'paid':
    case 'approved':
    case 'completed':
    case 'success':
    case 'in_stock':
      return { variant: 'success', label: formatLabel(status) };
    case 'in_progress':
    case 'confirmed':
    case 'arrived':
    case 'converted':
    case 'ready_for_collection':
    case 'sent':
      return { variant: 'accent', label: formatLabel(status) };
    case 'awaiting_approval':
    case 'parts_pending':
    case 'partial':
    case 'requested':
    case 'warning':
    case 'low_stock':
      return { variant: 'warning', label: formatLabel(status) };
    case 'overdue':
    case 'rejected':
    case 'cancelled':
    case 'no_show':
    case 'failed':
    case 'urgent':
    case 'out_of_stock':
      return { variant: 'error', label: formatLabel(status) };
    default:
      return { variant: 'neutral', label: formatLabel(status) };
  }
}

function formatLabel(status: string): string {
  const jobLabel = formatJobStatusLabel(status);
  if (jobLabel !== status) return jobLabel;
  switch (status) {
    case 'no_show':
      return 'No Show';
    case 'unpaid':
      return 'Unpaid';
    case 'partial':
      return 'Partial';
    case 'paid':
      return 'Paid';
    case 'overdue':
      return 'Overdue';
    case 'void':
      return 'Void';
    case 'requested':
      return 'Requested';
    case 'confirmed':
      return 'Confirmed';
    case 'arrived':
      return 'Arrived';
    case 'converted':
      return 'Converted';
    case 'completed':
      return 'Completed';
    case 'draft':
      return 'Draft';
    case 'sent':
      return 'Sent';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'superseded':
      return 'Superseded';
    case 'urgent':
      return 'Urgent';
    case 'warning':
      return 'Warning';
    case 'info':
      return 'Info';
    case 'in_stock':
      return 'In Stock';
    case 'low_stock':
      return 'Low Stock';
    case 'out_of_stock':
      return 'Out of Stock';
    default:
      return status;
  }
}

export function StatusIndicator({ status }: { status: string }) {
  const meta = resolveStatusMeta(status);
  return (
    <HStack gap={1.5} vAlign="center" wrap="nowrap">
      <StatusDot variant={meta.variant} label={meta.label} />
      <Text type="supporting" size="sm" weight="medium">
        {meta.label}
      </Text>
    </HStack>
  );
}
