import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { Section } from '@astryxdesign/core/Section';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { CalendarPlus, Wrench } from 'lucide-react';
import { ApiClientError } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { BrushstrokeRule, ParticleHeaderBanner } from '../components/MotionPrimitives.js';
import { LoadingPanel } from '../components/PageHeader.js';

const DEMO_ACCOUNTS = [
  { role: 'Owner / Admin', email: 'owner@garageflow.demo', password: 'DemoPassword123!' },
  { role: 'Service Advisor', email: 'advisor@garageflow.demo', password: 'DemoPassword123!' },
  { role: 'Mechanic', email: 'mechanic@garageflow.demo', password: 'DemoPassword123!' },
  { role: 'Cashier', email: 'cashier@garageflow.demo', password: 'DemoPassword123!' },
];

export function LoginPage() {
  const { user, workshopName, needsSetup, demoModeEnabled, isDemoWorkshop, loading, login } =
    useAuth();
  const navigate = useNavigate();
  const showDemoBox = demoModeEnabled && isDemoWorkshop;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const prefilledRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (showDemoBox && !prefilledRef.current) {
      prefilledRef.current = true;
      setEmail('owner@garageflow.demo');
      setPassword('DemoPassword123!');
    }
  }, [showDemoBox]);

  if (loading) {
    return <LoadingPanel label="Checking workshop status..." />;
  }
  if (needsSetup) {
    return <Navigate to="/setup" replace />;
  }
  if (user) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to sign in. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VStack padding={4} minHeight="100dvh" vAlign="center" hAlign="center" className="gf-grain-reveal">
      <VStack gap={5} width="100%" maxWidth={480}>
        <ParticleHeaderBanner padding={4}>
          <HStack gap={2} vAlign="center">
            <Wrench size={22} />
            <VStack gap={0}>
              <Heading level={1}>{workshopName || 'Al Wahab Workshop'}</Heading>
              <Text type="supporting" color="secondary">
                Powered by GarageFlow · Workshop Operations &amp; Automation
              </Text>
            </VStack>
          </HStack>
          <BrushstrokeRule width={160} />
        </ParticleHeaderBanner>

        <Section padding={5}>
          <form onSubmit={handleSubmit}>
            <VStack gap={4}>
              <VStack gap={0.5}>
                <Heading level={2}>Staff Sign In</Heading>
                <Text type="supporting" color="secondary">
                  Access workshop job cards, inventory, billing, and automated reminders.
                </Text>
              </VStack>

              {error ? <Banner status="error" title={error} /> : null}

              <TextInput
                label="Email Address"
                type="email"
                value={email}
                onChange={setEmail}
                isRequired
                autoComplete="email"
              />

              <TextInput
                label="Password"
                type="password"
                value={password}
                onChange={setPassword}
                isRequired
                autoComplete="current-password"
              />

              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Signing in...' : 'Sign In'}
                isLoading={submitting}
                width="100%"
              />
            </VStack>
          </form>
        </Section>

        {showDemoBox ? (
          <Section padding={4}>
            <VStack gap={2}>
              <Heading level={3}>Demo Workshop Credentials</Heading>
              <Text type="supporting" color="secondary">
                Development demo environment active. Select any role below to test permissions.
              </Text>
              <List density="compact" hasDividers edge="bleed">
                {DEMO_ACCOUNTS.map((acc) => (
                  <ListItem
                    key={acc.email}
                    label={acc.role}
                    description={acc.email}
                    endContent={
                      <Button
                        label="Use"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEmail(acc.email);
                          setPassword(acc.password);
                          setError(null);
                        }}
                      />
                    }
                  />
                ))}
              </List>
              <Divider />
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <Text type="supporting" color="secondary">
                  Customer pages (no login):
                </Text>
                <HStack gap={1.5} wrap="wrap">
                  <Button
                    label="Workshop Front-End"
                    size="sm"
                    variant="secondary"
                    href="/workshop"
                  />
                  <Button
                    label="Public Booking"
                    size="sm"
                    variant="ghost"
                    icon={<CalendarPlus size={15} />}
                    href="/book"
                  />
                </HStack>
              </HStack>
            </VStack>
          </Section>
        ) : (
          <Section padding={3}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <Text type="supporting" color="secondary">
                Customer storefront &amp; booking:
              </Text>
              <HStack gap={1.5} wrap="wrap">
                <Button
                  label="Workshop Front-End"
                  size="sm"
                  variant="secondary"
                  href="/workshop"
                />
                <Button
                  label="Public Booking"
                  size="sm"
                  variant="ghost"
                  icon={<CalendarPlus size={15} />}
                  href="/book"
                />
              </HStack>
            </HStack>
          </Section>
        )}
      </VStack>
    </VStack>
  );
}
