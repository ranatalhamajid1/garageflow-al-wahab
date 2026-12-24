import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { formatPkr } from '../../shared/money.js';
import { buildWhatsAppUrl } from '../../shared/time.js';
import { api } from '../lib/api.js';
import { FaultFinder } from '../components/FaultFinder.js';
import { ErrorBanner, LoadingPanel } from '../components/PageHeader.js';
import { Shutter } from '../components/Shutter.js';
import { JobSheet, Kerb, SignBoard, plainName } from '../components/SignBoard.js';

interface PublicService {
  id: number;
  name: string;
  description?: string | null;
  category: string;
  vehicle_type: 'car' | 'motorcycle' | 'both';
  default_labour_paisa: number;
  estimated_minutes: number;
}

interface PublicWorkshopData {
  workshop: {
    name: string;
    city: string;
    address: string;
    phone: string;
    operating_hours: Record<string, { open: string; close: string }>;
    weekly_holidays: string[];
    google_maps_url: string | null;
    whatsapp_phone: string | null;
    profile_verified_by_owner: number;
    is_demo: number;
  } | null;
  services: PublicService[];
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const STEPS = [
  { title: 'Bring it in, or book first', text: 'A mechanic looks at the car and writes down what is wrong on a job card like this one.' },
  { title: 'Get the price in writing', text: 'You receive a link with every part and all the labour listed, before any work starts.' },
  { title: 'Say yes or no', text: 'Approve it on your phone, or turn it down. Nothing is fitted until you agree.' },
  { title: 'Collect the car and the bill', text: 'The bill matches the job card, and the next visit starts with this record.' },
];

export const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
};

function RateList({ title, services }: { title: string; services: PublicService[] }) {
  if (services.length === 0) return null;
  return (
    <section className="aw-rates">
      <h3>{title}</h3>
      <ul>
        {services.map((s) => (
          <li key={s.id}>
            <Link to={`/book?service=${s.id}`} className="aw-rate">
              <b>{s.name}</b>
              <i aria-hidden="true" />
              <strong>{s.default_labour_paisa > 0 ? formatPkr(s.default_labour_paisa) : 'After a look'}</strong>
              <small>{s.description}{s.description ? '. ' : ''}About {s.estimated_minutes} minutes.</small>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PublicWorkshopPage() {
  const [data, setData] = useState<PublicWorkshopData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setError(null);
    api.get<PublicWorkshopData>('/api/public/workshop').then(setData).catch(() => setError('The workshop details did not load. Check your connection and try again.'));
  };
  useEffect(load, []);

  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return <LoadingPanel label="Opening the workshop" />;

  const { workshop, services } = data;
  if (!workshop) {
    return (
      <main className="aw aw-small">
        <JobSheet>
          <h1>This workshop is not set up yet</h1>
          <p>The owner needs to add the name, services and opening hours first.</p>
          <Button label="Set up the workshop" variant="primary" href="/setup" />
        </JobSheet>
      </main>
    );
  }

  const isDemo = workshop.is_demo === 1;
  const verified = workshop.profile_verified_by_owner === 1 && !isDemo;
  const closed = new Set(workshop.weekly_holidays.map((d) => d.toLowerCase()));
  const address = workshop.address.replace(/\s*\([^)]*sample[^)]*\)/i, '');
  const whatsapp = verified || isDemo
    ? buildWhatsAppUrl(workshop.whatsapp_phone || workshop.phone, `Assalam-o-Alaikum ${plainName(workshop.name)}, I would like to ask about my car.`)
    : null;

  return (
    <main className="aw">
      <header className="aw-top">
        <nav aria-label="Main">
          <a href="#rates">Services and rates</a>
          <a href="#how">How it works</a>
          <a href="#find">Find us</a>
          <Link to="/login">Staff</Link>
        </nav>
        <Button label="Book a visit" variant="primary" href="/book" />
      </header>

      <SignBoard name={workshop.name} city={workshop.city} />
      <FaultFinder />
      <Kerb />

      <section id="rates" className="aw-wall">
        <Shutter>
          <section className="aw-board">
            <header>
              <h2>Rate list</h2>
              <p>Labour only, and AC includes the gas. Parts are added after a mechanic has looked at the car.{isDemo ? ' These are market estimates for Multan. Ask the workshop for its own price.' : ''}</p>
            </header>
            <RateList title="Cars" services={services.filter((s) => s.vehicle_type !== 'motorcycle')} />
            <RateList title="Motorcycles" services={services.filter((s) => s.vehicle_type === 'motorcycle')} />
          </section>
        </Shutter>
      </section>

      <section id="how" className="aw-how">
        <JobSheet>
          <h2>No surprise on the bill</h2>
          <ol className="aw-steps">
            {STEPS.map((s) => (
              <li key={s.title}>
                <svg viewBox="0 0 40 40" aria-hidden="true"><rect x="5" y="9" width="26" height="26" rx="2" /><path d="M10 20l8 9L36 5" pathLength="1" /></svg>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
          {isDemo ? <Button label="Open a sample estimate" variant="secondary" href="/estimate/demo-approval-alto-2026" /> : null}
        </JobSheet>
      </section>

      <section id="find" className="aw-find">
        <section>
          <h2>Find us</h2>
          <address>{address}</address>
          {workshop.phone && (verified || isDemo) ? <p><a href={`tel:${workshop.phone.replace(/[^+\d]/g, '')}`}>{workshop.phone}</a></p> : null}
          <section className="aw-actions">
            {workshop.google_maps_url ? <Button label="Open in Google Maps" variant="primary" size="lg" href={workshop.google_maps_url} target="_blank" /> : null}
            {whatsapp ? <Button label="Message on WhatsApp" variant="secondary" size="lg" href={whatsapp} target="_blank" /> : null}
          </section>
        </section>
        <table className="aw-hours">
          <caption>{verified || isDemo ? 'Opening hours' : 'Opening hours (not confirmed yet, please call first)'}</caption>
          <tbody>
            {DAYS.map((day) => {
              const slot = workshop.operating_hours[day.toLowerCase()];
              return (
                <tr key={day}>
                  <th scope="row">{day}</th>
                  <td>{closed.has(day.toLowerCase()) || !slot ? 'Closed' : `${clock(slot.open)} to ${clock(slot.close)}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <Kerb />
      <footer className="aw-foot">
        <p>
          {isDemo
            ? 'This is a preview, not the workshop’s official site. Bookings here do not reach it. To visit, call or message the workshop.'
            : verified ? `${workshop.name}, ${workshop.city}` : 'The owner has not confirmed these details yet.'}
        </p>
        <Link to="/login">Staff sign in</Link>
      </footer>
    </main>
  );
}
