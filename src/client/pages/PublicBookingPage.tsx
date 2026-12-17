import { useEffect, useState, type FormEvent } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { formatPkr } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { formatKarachiDateTime } from '../lib/format.js';
import { BrushstrokeRule, ParticleHeaderBanner } from '../components/MotionPrimitives.js';
import { LoadingPanel } from '../components/PageHeader.js';

interface PublicWorkshopResponse {
  workshop: {
    name: string;
    city: string;
    address: string;
    phone: string;
    email: string | null;
    logo_data_url: string | null;
    weekly_holidays: string[];
    operating_hours: Record<string, { open: string; close: string }>;
    is_demo: number;
  } | null;
  services: Array<{
    id: number;
    name: string;
    category: string;
    vehicle_type: 'car' | 'motorcycle' | 'both';
    default_labour_paisa: number;
    estimated_minutes: number;
  }>;
}

export function PublicBookingPage() {
  const [info, setInfo] = useState<PublicWorkshopResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [vehicleType, setVehicleType] = useState<'car' | 'motorcycle' | 'other'>('car');
  const [vehicleSummary, setVehicleSummary] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [customService, setCustomService] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    if (d.getDay() === 0) {
      d.setDate(d.getDate() + 1);
    }
    d.setHours(11, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
  });
  const [notes, setNotes] = useState('');
  const [websiteHoneypot, setWebsiteHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    id: number;
    scheduled_start: string;
    service_type: string;
    vehicle_summary: string;
  } | null>(null);

  useEffect(() => {
    api
      .get<PublicWorkshopResponse>('/api/public/workshop')
      .then(setInfo)
      .catch(() => setError('Could not load workshop booking details.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingPanel label="Loading workshop booking form..." />;

  const services = info?.services ?? [];
  const selectedService = services.find((s) => String(s.id) === selectedServiceId);
  const holidaysText =
    info?.workshop?.weekly_holidays?.length
      ? info.workshop.weekly_holidays
          .map((d) => d.charAt(0).toUpperCase() + d.slice(1))
          .join(', ')
      : 'None';
  const mondayHours = info?.workshop?.operating_hours?.monday;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const startIso = new Date(`${scheduledLocal}:00+05:00`).toISOString();
      const serviceType = selectedService?.name || customService.trim() || 'General Inspection';
      const res = await api.post<{
        appointment: {
          id: number;
          scheduled_start: string;
          service_type: string;
          vehicle_summary: string;
        };
      }>('/api/public/appointments', {
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail || undefined,
        vehicle_type: vehicleType,
        vehicle_summary: vehicleSummary,
        service_id: selectedService?.id ?? null,
        service_type: serviceType,
        scheduled_start: startIso,
        notes: notes || null,
        website: websiteHoneypot,
      });
      setConfirmed(res.appointment);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to submit booking request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VStack padding={4} minHeight="100dvh" hAlign="center" className="gf-grain-reveal">
      <VStack gap={4} width="100%" maxWidth={680}>
        <ParticleHeaderBanner padding={4}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <HStack gap={2} vAlign="center">
              {info?.workshop?.logo_data_url ? (
                <img
                  src={info.workshop.logo_data_url}
                  alt={info.workshop.name}
                  style={{ height: 40, width: 40, objectFit: 'contain', borderRadius: 4 }}
                />
              ) : null}
              <VStack gap={0.5}>
                <Heading level={1}>{info?.workshop?.name ?? 'Workshop Booking'}</Heading>
                <Text type="supporting" color="secondary">
                  {info?.workshop?.address} · Phone: {info?.workshop?.phone}
                </Text>
              </VStack>
            </HStack>
            <HStack gap={1.5} wrap="wrap">
              <Button label="Workshop Front-End" variant="ghost" size="sm" href="/workshop" />
              <Button label="Staff Login" variant="secondary" size="sm" href="/login" />
            </HStack>
          </HStack>
          <BrushstrokeRule width={160} />
          {mondayHours ? (
            <Text type="supporting" size="xsm" color="secondary">
              Operating Hours: {mondayHours.open} – {mondayHours.close} PKT · Weekly Holiday: {holidaysText}
            </Text>
          ) : null}
        </ParticleHeaderBanner>

        {confirmed ? (
          <Section padding={5}>
            <VStack gap={3}>
              <Banner
                status="success"
                title={`Booking Request #${confirmed.id} Received`}
                description="Our service advisor will confirm your bay slot shortly. No account is required."
              />
              <Divider />
              <Text type="body">Service: {confirmed.service_type}</Text>
              <Text type="body">Vehicle: {confirmed.vehicle_summary}</Text>
              <Text type="body">
                Requested Slot (Asia/Karachi): {formatKarachiDateTime(confirmed.scheduled_start)}
              </Text>
              <Button
                label="Book Another Vehicle"
                variant="primary"
                onClick={() => {
                  setConfirmed(null);
                  setVehicleSummary('');
                  setNotes('');
                }}
              />
            </VStack>
          </Section>
        ) : (
          <Section padding={5}>
            <form onSubmit={handleSubmit}>
              <VStack gap={4}>
                <VStack gap={0.5}>
                  <Heading level={2}>Book a Car or Motorcycle Service</Heading>
                  <Text type="supporting" color="secondary">
                    Schedule an inspection, periodic oil service, or repair slot without creating an account.
                  </Text>
                </VStack>

                {error ? <Banner status="error" title={error} /> : null}

                {/* Anti-bot honeypot field hidden from real customers */}
                <input
                  type="text"
                  name="website"
                  value={websiteHoneypot}
                  onChange={(e) => setWebsiteHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  style={{ position: 'absolute', left: '-9999px', width: 1, height: 1 }}
                />

                <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
                  <TextInput
                    label="Your Full Name"
                    value={customerName}
                    onChange={setCustomerName}
                    placeholder="e.g. Hamza Siddiqui"
                    isRequired
                  />
                  <TextInput
                    label="Mobile / WhatsApp Number"
                    type="tel"
                    value={customerPhone}
                    onChange={setCustomerPhone}
                    placeholder="0300-1234567"
                    isRequired
                  />
                </Grid>

                <TextInput
                  label="Email Address"
                  type="email"
                  isOptional
                  value={customerEmail}
                  onChange={setCustomerEmail}
                  placeholder="Optional for email confirmations"
                />

                <Grid columns={{ minWidth: 240, max: 2 }} gap={3}>
                  <Selector
                    label="Vehicle Type"
                    value={vehicleType}
                    onChange={(val) =>
                      setVehicleType((val as 'car' | 'motorcycle' | 'other') || 'car')
                    }
                    options={[
                      { value: 'car', label: 'Car / SUV' },
                      { value: 'motorcycle', label: 'Motorcycle' },
                      { value: 'other', label: 'Other Vehicle' },
                    ]}
                  />
                  <TextInput
                    label="Vehicle Make, Model & Plate"
                    value={vehicleSummary}
                    onChange={setVehicleSummary}
                    placeholder="e.g. Honda Civic 2021 (LEA-21-4812)"
                    isRequired
                  />
                </Grid>

                <Selector
                  label="Requested Service"
                  value={selectedServiceId}
                  onChange={(val) => setSelectedServiceId(val ?? '')}
                  placeholder="Select a service or specify below"
                  options={services.map((s) => ({
                    value: String(s.id),
                    label: `${s.name} — Est. Labour ${formatPkr(s.default_labour_paisa)}`,
                  }))}
                />

                {!selectedServiceId ? (
                  <TextInput
                    label="Service / Repair Description"
                    value={customService}
                    onChange={setCustomService}
                    placeholder="e.g. Brake inspection, oil change, engine tuning"
                    isRequired
                  />
                ) : null}

                <VStack gap={1}>
                  <Text type="label" size="sm" weight="medium">
                    Preferred Date &amp; Time (Asia/Karachi)
                  </Text>
                  <input
                    type="datetime-local"
                    value={scheduledLocal}
                    onChange={(e) => setScheduledLocal(e.target.value)}
                    required
                    style={{
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-element)',
                      border: '1px solid var(--color-border-control)',
                      backgroundColor: 'var(--color-background-surface)',
                      color: 'var(--color-text-primary)',
                    }}
                  />
                </VStack>

                <TextArea
                  label="Complaints or Notes"
                  isOptional
                  value={notes}
                  onChange={setNotes}
                  placeholder="Describe any symptoms, noises, or requested parts"
                  rows={3}
                />

                <Button
                  type="submit"
                  variant="primary"
                  label={submitting ? 'Submitting Request...' : 'Submit Booking Request'}
                  isLoading={submitting}
                />
              </VStack>
            </form>
          </Section>
        )}
      </VStack>
    </VStack>
  );
}
