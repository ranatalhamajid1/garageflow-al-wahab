import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';

export interface BarDatum {
  label: string;
  value: number;
  formattedValue: string;
}

export function BarChart({
  data,
  emptyLabel = 'No records in selected range.',
}: {
  data: BarDatum[];
  emptyLabel?: string;
}) {
  if (data.length === 0) {
    return (
      <Text type="supporting" color="secondary">
        {emptyLabel}
      </Text>
    );
  }

  const maxValue = Math.max(1, ...data.map((d) => d.value));

  return (
    <VStack gap={2}>
      {data.map((item) => {
        const pct = Math.max(2, Math.round((item.value / maxValue) * 100));
        return (
          <VStack key={item.label} gap={0.5}>
            <HStack hAlign="between" vAlign="center" gap={2}>
              <Text type="body" size="sm" weight="medium">
                {item.label}
              </Text>
              <Text type="body" size="sm" weight="semibold" hasTabularNumbers>
                {item.formattedValue}
              </Text>
            </HStack>
            <VStack className="gf-bar-track">
              <VStack className="gf-bar-fill" style={{ width: `${pct}%` }} />
            </VStack>
          </VStack>
        );
      })}
    </VStack>
  );
}
