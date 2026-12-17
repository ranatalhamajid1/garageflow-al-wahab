import type { ReactNode } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <HStack
      hAlign="between"
      vAlign="center"
      gap={3}
      wrap="wrap"
    >
      <VStack gap={0.5}>
        <Heading level={1}>{title}</Heading>
        {subtitle ? (
          <Text type="supporting" color="secondary">
            {subtitle}
          </Text>
        ) : null}
      </VStack>
      {actions ? (
        <HStack gap={2} wrap="wrap" className="gf-page-actions">
          {actions}
        </HStack>
      ) : null}
    </HStack>
  );
}

export function LoadingPanel({ label = 'Loading workshop records...' }: { label?: string }) {
  return (
    <Section variant="transparent" padding={6}>
      <HStack gap={2} vAlign="center" hAlign="center">
        <Spinner size="md" />
        <Text type="supporting" color="secondary">
          {label}
        </Text>
      </HStack>
    </Section>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Banner
      status="error"
      title={message}
      endContent={
        onRetry ? <Button label="Retry" size="sm" variant="secondary" onClick={onRetry} /> : undefined
      }
    />
  );
}

export function EmptyStatePanel({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Section variant="muted" padding={5}>
      <VStack gap={2} hAlign="start">
        <Heading level={4}>{title}</Heading>
        <Text type="supporting" color="secondary">
          {description}
        </Text>
        {action}
      </VStack>
    </Section>
  );
}
