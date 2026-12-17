import { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import {
  CalendarPlus,
  Clock,
  LogIn,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { formatPkr } from '../../shared/money.js';
import { buildWhatsAppUrl } from '../../shared/time.js';
import { api } from '../lib/api.js';
import {
  BrushstrokeRule,
  LiquidMomentumCard,
  ParticleHeaderBanner,
} from '../components/MotionPrimitives.js';
import { LoadingPanel } from '../components/PageHeader.js';

interface PublicWorkshopData {
  workshop: {
    name: string;
    city: string;
    address: string;
    phone: string;
    email: string | null;
    logo_data_url: string | null;
    currency: string;
    timezone: string;
    operating_hours: Record<string, { open: string; close: string }>;
    weekly_holidays: string[];
    appointment_slot_minutes: number;
    max_concurrent_bookings: number;
    brand_tagline: string;
    google_maps_url: string | null;
    whatsapp_phone: string | null;
    supports_motorcycles: number;
    profile_verified_by_owner: number;
    is_demo: number;
  } | null;
  services: Array<{
    id: number;
    name: string;
    description?: string | null;
    category: string;
    vehicle_type: 'car' | 'motorcycle' | 'both';
    default_labour_paisa: number;
    estimated_minutes: number;
  }>;
}

const WEEKDAYS = [
  { key: 'monday', label: 'Monday' },
  { key: 'tuesday', label: 'Tuesday' },
  { key: 'wednesday', label: 'Wednesday' },
  { key: 'thursday', label: 'Thursday' },
  { key: 'friday', label: 'Friday' },
  { key: 'saturday', label: 'Saturday' },
  { key: 'sunday', label: 'Sunday' },
];

export function PublicWorkshopPage() {
  const [data, setData] = useState<PublicWorkshopData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<PublicWorkshopData>('/api/public/workshop')
      .then(setData)
      .catch(() => setError('Unable to load workshop storefront details right now.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <LoadingPanel label="Loading workshop website..." />;
  }

  const workshop = data?.workshop ?? null;
  const services = data?.services ?? [];

  if (!workshop) {
    return (
      <VStack padding={4} minHeight="100dvh" hAlign="center" vAlign="center">
        <Section padding={5} width="100%" maxWidth={560}>
          <VStack gap={3}>
            <Heading level={1}>GarageFlow Workshop Portal</Heading>
            <Text type="body" color="secondary">
              This workshop has not completed its initial owner onboarding yet. Complete the setup wizard to publish your service catalog and customer booking portal.
            </Text>
            <HStack gap={2} wrap="wrap">
              <Button label="Open First-Run Setup" variant="primary" href="/setup" />
              <Button label="Staff Sign In" variant="secondary" href="/login" />
            </HStack>
          </VStack>
        </Section>
      </VStack>
    );
  }

  const isVerified = workshop.profile_verified_by_owner === 1;
  const isDemo = workshop.is_demo === 1;
  const holidaySet = new Set(workshop.weekly_holidays.map((d) => d.toLowerCase()));
  const weekdayHours = workshop.operating_hours?.monday;
  const whatsappTarget = workshop.whatsapp_phone || workshop.phone;
  const whatsappUrl = isVerified
    ? buildWhatsAppUrl(
        whatsappTarget,
        `Assalam-o-Alaikum ${workshop.name}, I would like to inquire about vehicle service.`
      )
    : null;

  return (
    <VStack padding={4} minHeight="100dvh" hAlign="center" className="gf-grain-reveal">
      <VStack gap={5} width="100%" maxWidth={1120}>
        {/* Top Bar */}
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center">
            {workshop.logo_data_url ? (
              <img
                src={workshop.logo_data_url}
                alt={workshop.name}
                style={{ width: 38, height: 38, objectFit: 'contain', borderRadius: 4 }}
              />
            ) : (
              <Wrench size={20} />
            )}
            <VStack gap={0}>
              <Text type="label" weight="semibold">
                {workshop.name}
              </Text>
              <Text type="supporting" size="xsm" color="secondary">
                {workshop.brand_tagline} · {workshop.city}
              </Text>
            </VStack>
          </HStack>

          <HStack gap={2} wrap="wrap">
            <Button
              label="Book Appointment"
              variant="primary"
              size="sm"
              icon={<CalendarPlus size={14} />}
              href="/book"
            />
            <Button
              label="Staff Portal"
              variant="secondary"
              size="sm"
              icon={<LogIn size={14} />}
              href="/login"
            />
          </HStack>
        </HStack>

        {isDemo ? (
          <Banner
            status="info"
            title="Demo Storefront Preview"
            description="Showing sample demo catalog records for preview purposes."
          />
        ) : !isVerified ? (
          <Banner
            status="warning"
            title="Preliminary Workshop Profile — Awaiting Owner Verification"
            description="Listed hours, services, contact details, and estimates are draft staging records until confirmed by the workshop owner in Settings."
          />
        ) : null}

        {error ? <Banner status="error" title={error} /> : null}

        {/* Operational Workshop Hero */}
        <ParticleHeaderBanner padding={5}>
          <VStack gap={3}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Badge variant="neutral" label={`${workshop.city}, Pakistan`} />
              <Badge
                variant={isVerified ? 'success' : 'warning'}
                label={isVerified ? 'Owner Verified' : 'Unverified Draft'}
              />
              <Badge
                variant="info"
                label={
                  workshop.supports_motorcycles === 1
                    ? 'Cars & Motorcycles'
                    : 'Automobile Service Center'
                }
              />
            </HStack>

            <Heading level={1}>{workshop.name}</Heading>
            <BrushstrokeRule width={180} />
            <VStack maxWidth={720}>
              <Text type="body" color="secondary">
                Independent vehicle maintenance, computerized diagnostics, transparent written repair estimates, tracked spare parts, and exact {workshop.currency} service billing in {workshop.city}.
              </Text>
            </VStack>

            <HStack gap={2} wrap="wrap">
              <Button
                label="Book Service Slot"
                variant="primary"
                size="md"
                icon={<CalendarPlus size={16} />}
                href="/book"
              />
              {workshop.google_maps_url ? (
                <Button
                  label="Google Maps Location"
                  variant="secondary"
                  size="md"
                  icon={<MapPin size={16} />}
                  href={workshop.google_maps_url}
                  target="_blank"
                />
              ) : null}
              {whatsappUrl ? (
                <Button
                  label="Message on WhatsApp"
                  variant="ghost"
                  size="md"
                  icon={<MessageCircle size={16} />}
                  href={whatsappUrl}
                  target="_blank"
                />
              ) : null}
            </HStack>
          </VStack>
        </ParticleHeaderBanner>

        {/* Grounded Operational Highlights (Real DB Config — Zero Fake Stats) */}
        <Grid columns={{ minWidth: 210, max: 4 }} gap={3}>
          <LiquidMomentumCard padding={3}>
            <VStack gap={1}>
              <Text type="supporting" size="xsm" color="secondary">
                Active Services Listed
              </Text>
              <Heading level={3}>{services.length}</Heading>
              <Text type="supporting" size="xsm" color="secondary">
                Maintained in live catalog
              </Text>
            </VStack>
          </LiquidMomentumCard>

          <LiquidMomentumCard padding={3}>
            <VStack gap={1}>
              <Text type="supporting" size="xsm" color="secondary">
                Service Bay Capacity
              </Text>
              <Heading level={3}>{workshop.max_concurrent_bookings} Concurrent</Heading>
              <Text type="supporting" size="xsm" color="secondary">
                {workshop.appointment_slot_minutes}-min scheduling slots
              </Text>
            </VStack>
          </LiquidMomentumCard>

          <LiquidMomentumCard padding={3}>
            <VStack gap={1}>
              <Text type="supporting" size="xsm" color="secondary">
                Workshop Timings ({workshop.timezone})
              </Text>
              <Heading level={3}>
                {weekdayHours ? `${weekdayHours.open}–${weekdayHours.close}` : 'By Schedule'}
              </Heading>
              <Text type="supporting" size="xsm" color="secondary">
                {workshop.weekly_holidays.length > 0
                  ? `Closed: ${workshop.weekly_holidays.join(', ')}`
                  : 'Open all week'}
              </Text>
            </VStack>
          </LiquidMomentumCard>

          <LiquidMomentumCard padding={3}>
            <VStack gap={1}>
              <Text type="supporting" size="xsm" color="secondary">
                Digital Estimate Approval
              </Text>
              <Heading level={3}>No Login Needed</Heading>
              <Text type="supporting" size="xsm" color="secondary">
                Approve parts &amp; labour by private link
              </Text>
            </VStack>
          </LiquidMomentumCard>
        </Grid>

        {/* Live Services Menu */}
        <Section padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <VStack gap={0.5}>
                <Heading level={2}>Workshop Services Catalog</Heading>
                <Text type="supporting" color="secondary">
                  Services loaded directly from {workshop.name}&apos;s active catalog. Final inspection estimates are shared for customer approval before work proceeds.
                </Text>
              </VStack>
              <Button
                label="Request Booking"
                size="sm"
                variant="secondary"
                icon={<CalendarPlus size={14} />}
                href="/book"
              />
            </HStack>

            {services.length === 0 ? (
              <Banner
                status="info"
                title="Services catalog is being configured"
                description="Use the online booking page to submit your vehicle complaint or scheduled inspection request."
              />
            ) : (
              <Table
                data={services}
                idKey="id"
                density="compact"
                columns={[
                  {
                    key: 'name',
                    header: 'Service',
                    renderCell: (s) => (
                      <VStack gap={0}>
                        <Text size="sm" weight="semibold">
                          {s.name}
                        </Text>
                        {s.description ? (
                          <Text type="supporting" size="xsm" color="secondary">
                            {s.description}
                          </Text>
                        ) : null}
                      </VStack>
                    ),
                  },
                  { key: 'category', header: 'Category' },
                  {
                    key: 'vehicle_type',
                    header: 'Vehicle Support',
                    renderCell: (s) => (
                      <Badge
                        variant="neutral"
                        label={
                          s.vehicle_type === 'both'
                            ? 'Car & Bike'
                            : s.vehicle_type === 'motorcycle'
                              ? 'Motorcycle'
                              : 'Automobile'
                        }
                      />
                    ),
                  },
                  {
                    key: 'estimated_minutes',
                    header: 'Est. Time',
                    align: 'end',
                    renderCell: (s) => (
                      <Text size="sm" hasTabularNumbers>
                        {s.estimated_minutes} min
                      </Text>
                    ),
                  },
                  {
                    key: 'default_labour_paisa',
                    header: `Labour (${workshop.currency})`,
                    align: 'end',
                    renderCell: (s) => (
                      <Text size="sm" weight="medium" hasTabularNumbers>
                        {s.default_labour_paisa > 0
                          ? formatPkr(s.default_labour_paisa)
                          : 'Quote on Inspection'}
                      </Text>
                    ),
                  },
                  {
                    key: 'action',
                    header: 'Book',
                    align: 'end',
                    renderCell: () => (
                      <Button label="Book" size="sm" variant="ghost" href="/book" />
                    ),
                  },
                ]}
              />
            )}
          </VStack>
        </Section>

        {/* Transparent 4-Step Workshop Workflow + Location & Schedule */}
        <Grid columns={{ minWidth: 300, max: 2 }} gap={4}>
          <Section padding={4}>
            <VStack gap={3}>
              <HStack gap={1.5} vAlign="center">
                <ShieldCheck size={18} />
                <Heading level={3}>How Service Works Here</Heading>
              </HStack>
              <VStack gap={2}>
                <VStack gap={0.5}>
                  <Text size="sm" weight="semibold">
                    1. Book Online or Visit the Reception Desk
                  </Text>
                  <Text type="supporting" size="sm" color="secondary">
                    Submit your slot request online in 30 seconds with no account required, or arrive as a walk-in customer.
                  </Text>
                </VStack>
                <Divider />
                <VStack gap={0.5}>
                  <Text size="sm" weight="semibold">
                    2. Bay Inspection &amp; Digital Estimate
                  </Text>
                  <Text type="supporting" size="sm" color="secondary">
                    Mechanics record inspection findings first. You receive a clear itemized spare-parts and labour link to approve or decline.
                  </Text>
                </VStack>
                <Divider />
                <VStack gap={0.5}>
                  <Text size="sm" weight="semibold">
                    3. Tracked Parts &amp; Job Card Execution
                  </Text>
                  <Text type="supporting" size="sm" color="secondary">
                    Every repair job carries a sequential job card number tracking mechanic assignment, parts issued, and completion status.
                  </Text>
                </VStack>
                <Divider />
                <VStack gap={0.5}>
                  <Text size="sm" weight="semibold">
                    4. Clear {workshop.currency} Invoice &amp; Vehicle History
                  </Text>
                  <Text type="supporting" size="sm" color="secondary">
                    Receive a printed receipt covering cash or bank transfer settlements, while preserving complete vehicle service records.
                  </Text>
                </VStack>
              </VStack>
            </VStack>
          </Section>

          <Section padding={4}>
            <VStack gap={3}>
              <HStack gap={1.5} vAlign="center">
                <Clock size={18} />
                <Heading level={3}>Location, Contact &amp; Hours</Heading>
              </HStack>

              <VStack gap={1}>
                <HStack gap={1.5} vAlign="center">
                  <MapPin size={15} />
                  <Text size="sm" weight="semibold">
                    {workshop.address}, {workshop.city}
                  </Text>
                </HStack>
                <HStack gap={1.5} vAlign="center">
                  <Phone size={15} />
                  <Text size="sm" color="secondary">
                    {isVerified
                      ? `Phone: ${workshop.phone}`
                      : `Preliminary Contact: ${workshop.phone} (Unverified until owner confirms)`}
                  </Text>
                </HStack>
              </VStack>

              <Table
                data={WEEKDAYS.map((d) => {
                  const slot = workshop.operating_hours?.[d.key];
                  const isHoliday = holidaySet.has(d.key);
                  return {
                    day: d.label,
                    hours: isHoliday
                      ? 'Closed (Weekly Holiday)'
                      : slot
                        ? `${slot.open} – ${slot.close} PKT`
                        : 'By Appointment',
                  };
                })}
                idKey="day"
                density="compact"
                columns={[
                  { key: 'day', header: 'Day' },
                  { key: 'hours', header: 'Schedule' },
                ]}
              />

              <HStack gap={2} wrap="wrap">
                <Button
                  label="Open Public Booking Page"
                  size="sm"
                  variant="primary"
                  href="/book"
                />
                {workshop.google_maps_url ? (
                  <Button
                    label="Open Map Pin"
                    size="sm"
                    variant="secondary"
                    href={workshop.google_maps_url}
                    target="_blank"
                  />
                ) : null}
              </HStack>
            </VStack>
          </Section>
        </Grid>

        <Divider />

        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <Text type="supporting" size="xsm" color="secondary">
            {workshop.name} | {workshop.brand_tagline} · {workshop.city}
          </Text>
          <HStack gap={2}>
            <Button label="Book Appointment" size="sm" variant="ghost" href="/book" />
            <Button label="Staff Portal Login" size="sm" variant="ghost" href="/login" />
          </HStack>
        </HStack>
      </VStack>
    </VStack>
  );
}
