import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { JOB_CARD_STATUS_FLOW, type JobCardStatus } from '../../shared/types.js';
import { formatJobStatusLabel } from '../lib/format.js';

interface WorkflowTrackProps {
  currentStatus: JobCardStatus;
  canAdvance: boolean;
  isUpdating?: boolean;
  onSelectStatus?: (nextStatus: JobCardStatus) => void;
}

export function WorkflowTrack({
  currentStatus,
  canAdvance,
  isUpdating = false,
  onSelectStatus,
}: WorkflowTrackProps) {
  const currentIdx = JOB_CARD_STATUS_FLOW.indexOf(currentStatus);

  return (
    <VStack gap={2} className="gf-workflow-track">
      {JOB_CARD_STATUS_FLOW.map((step, index) => {
        const state =
          currentStatus === 'cancelled'
            ? 'upcoming'
            : index < currentIdx
              ? 'done'
              : index === currentIdx
                ? 'active'
                : 'upcoming';

        return (
          <button
            key={step}
            type="button"
            className="gf-workflow-step"
            data-state={state}
            disabled={!canAdvance || isUpdating || step === currentStatus}
            onClick={() => onSelectStatus?.(step)}
          >
            <VStack gap={0.5} className="gf-workflow-bar" />
            <HStack gap={1} hAlign="between" vAlign="center">
              <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
                {String(index + 1).padStart(2, '0')}
              </Text>
              {state === 'active' ? (
                <Text type="supporting" size="xsm" color="accent" weight="semibold">
                  Active
                </Text>
              ) : null}
            </HStack>
            <Text
              type="label"
              size="sm"
              weight={state === 'active' ? 'semibold' : 'medium'}
              color={state === 'upcoming' ? 'secondary' : 'primary'}
            >
              {formatJobStatusLabel(step)}
            </Text>
          </button>
        );
      })}
    </VStack>
  );
}
