import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Grid } from '@astryxdesign/core/Grid';
import { Link } from '@astryxdesign/core/Link';
import { Selector } from '@astryxdesign/core/Selector';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { formatPkr } from '../../shared/money.js';
import { ApiClientError, api } from '../lib/api.js';
import { formatKarachiDateTime } from '../lib/format.js';
import { EngineView } from '../engine/EngineView.js';
import { faultById } from '../engine/faults.js';
import { LoadingPanel } from '../components/PageHeader.js';
import { JobSheet, SignBoard } from '../components/SignBoard.js';
import { clock } from './PublicWorkshopPage.js';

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
  const [params] = useSearchParams();
  const fault = faultById(params.get('problem'));
  const [info, setInfo] = useState<PublicWorkshopResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [vehicleType, setVehicleType] = useState<'car' | 'motorcycle' | 'other'>('car');
  const [vehicleSummary, setVehicleSummary] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState<string>(() => (/^\d+$/.test(params.get('service') ?? '') ? params.get('service')! : ''));
  const [customService, setCustomService] = useState(fault ? 'Find the fault' : '');
  const [scheduledLocal, setScheduledLocal] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    if (d.getDay() === 0) {
      d.setDate(d.getDate() + 1);
    }
    d.setHours(11, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
  });
  const [notes, setNotes] = useState(fault?.complaint ?? '');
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
      .catch(() => setError('The booking form did not load fully. Refresh the page and try again.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingPanel label="Getting a job card" />;

  const services = info?.services ?? [];
  const selectedService = services.find((s) => String(s.id) === selectedServiceId);
  const closedDays = (info?.workshop?.weekly_holidays ?? []).map((d) => `${d[0].toUpperCase()}${d.slice(1)}`).join(' and ');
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
      setError(err instanceof ApiClientError ? err.message : 'The request was not sent. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="aw aw-desk">
      <header className="aw-desk-top">
        <SignBoard name={info?.workshop?.name ?? 'Workshop'} size="small" />
        <Link href="/workshop">Back to the workshop</Link>
      </header>
      <section className="aw-desk-row">
        <JobSheet stamp={confirmed ? 'Request received' : undefined}>
          {confirmed ? (
            <section className="aw-slip">
              <h1>Job request {confirmed.id}</h1>
              <dl>
                <dt>Vehicle</dt><dd>{confirmed.vehicle_summary}</dd>
                <dt>Work</dt><dd>{confirmed.service_type}</dd>
                <dt>Time</dt><dd>{formatKarachiDateTime(confirmed.scheduled_start)}</dd>
              </dl>
              <p>
                {info?.workshop?.is_demo === 1
                  ? 'This is a preview, so the real workshop has not received it. Sign in as the owner to see it arrive on the appointments page.'
                  : 'The workshop will call you to confirm the time.'}
              </p>
              <section className="aw-actions">
                {info?.workshop?.is_demo === 1 ? <Button label="See it as the owner" variant="primary" href="/login" /> : null}
                <Button
                  label="Book another vehicle"
                  variant="secondary"
                  onClick={() => {
                    setConfirmed(null);
                    setVehicleSummary('');
                    setNotes('');
                  }}
                />
              </section>
            </section>
          ) : (
            <form onSubmit={handleSubmit}>
              <VStack gap={4}>
                <VStack gap={1}>
                  <h1>Book a visit</h1>
                  <p>You do not need an account.{mondayHours ? ` Open ${clock(mondayHours.open)} to ${clock(mondayHours.close)}${closedDays ? `, closed on ${closedDays}` : ''}.` : ''}</p>
                </VStack>

                {error ? <Banner status="error" title={error} /> : null}
                {info?.workshop?.is_demo === 1 ? (
                  <Banner status="info" title="This is a preview. Your booking stays on this site and does not reach the workshop." />
                ) : null}

                {/* Left empty by people, filled in by bots */}
                <input
                  type="text"
                  name="website"
                  value={websiteHoneypot}
                  onChange={(e) => setWebsiteHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="aw-trap"
                />

                <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                  <TextInput label="Your name" value={customerName} onChange={setCustomerName} autoComplete="name" isRequired />
                  <TextInput label="Mobile number" type="tel" value={customerPhone} onChange={setCustomerPhone} placeholder="0300 1234567" autoComplete="tel" isRequired />
                  <Selector
                    label="Vehicle"
                    value={vehicleType}
                    onChange={(val) => setVehicleType((val as 'car' | 'motorcycle' | 'other') || 'car')}
                    options={[
                      { value: 'car', label: 'Car or SUV' },
                      { value: 'motorcycle', label: 'Motorcycle' },
                      { value: 'other', label: 'Something else' },
                    ]}
                  />
                  <TextInput label="Make, model and number plate" value={vehicleSummary} onChange={setVehicleSummary} placeholder="Suzuki Alto 2021, MNA 1234" isRequired />
                </Grid>

                <Selector
                  label="Work you need"
                  value={selectedServiceId}
                  onChange={(val) => setSelectedServiceId(val ?? '')}
                  placeholder="Not on the list, I will describe it"
                  options={services.map((s) => ({ value: String(s.id), label: `${s.name}, labour ${formatPkr(s.default_labour_paisa)}` }))}
                />
                {!selectedServiceId ? (
                  <TextInput label="Describe the work" value={customService} onChange={setCustomService} placeholder="Check the brakes" isRequired />
                ) : null}

                <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                  <VStack gap={1}>
                    <label htmlFor="when" className="aw-label">Day and time</label>
                    <input id="when" className="aw-when" type="datetime-local" value={scheduledLocal} onChange={(e) => setScheduledLocal(e.target.value)} required />
                  </VStack>
                  <TextInput label="Email" type="email" isOptional value={customerEmail} onChange={setCustomerEmail} autoComplete="email" />
                </Grid>

                <TextArea label="What do you notice?" isOptional value={notes} onChange={setNotes} placeholder="When it started, sounds, smells, warning lights" rows={3} />
                <Button type="submit" variant="primary" size="lg" label={submitting ? 'Sending' : 'Send the request'} isLoading={submitting} />
              </VStack>
            </form>
          )}
        </JobSheet>
        {fault && !confirmed ? (
          <aside className="aw-told">
            <EngineView fault={fault.id} revving={false} label={fault.seen} />
            <p><strong>{fault.label}.</strong> {fault.seen}</p>
          </aside>
        ) : null}
      </section>
    </main>
  );
}
