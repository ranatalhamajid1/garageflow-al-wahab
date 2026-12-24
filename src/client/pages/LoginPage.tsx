import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { ApiClientError } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { LoadingPanel } from '../components/PageHeader.js';
import { SignBoard } from '../components/SignBoard.js';

/** Sample staff. They exist only where demo mode is on. */
const DEMO_PASSWORD = 'DemoPassword123!';
const DEMO_ACCOUNTS = [
  { role: 'Owner', does: 'Sees everything, including money', email: 'owner@garageflow.demo' },
  { role: 'Service advisor', does: 'Bookings and estimates', email: 'advisor@garageflow.demo' },
  { role: 'Mechanic', does: 'Job cards and parts', email: 'mechanic@garageflow.demo' },
  { role: 'Cashier', does: 'Bills and payments', email: 'cashier@garageflow.demo' },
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
  const [taken, setTaken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (showDemoBox && !prefilledRef.current) {
      prefilledRef.current = true;
      setEmail('owner@garageflow.demo');
      setPassword(DEMO_PASSWORD);
    }
  }, [showDemoBox]);

  if (loading) {
    return <LoadingPanel label="Opening the workshop" />;
  }
  if (needsSetup) {
    return <Navigate to="/setup" replace />;
  }
  if (user) {
    return <Navigate to="/" replace />;
  }

  const enter = async (withEmail: string, withPassword: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await login(withEmail, withPassword);
      navigate('/', { replace: true });
    } catch (err) {
      setTaken(null);
      setError(err instanceof ApiClientError ? err.message : 'You were not signed in. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void enter(email, password);
  };

  return (
    <main className="aw aw-desk">
      <header className="aw-desk-top">
        <SignBoard name={workshopName || 'Al Wahab Workshop'} size="small" />
        <Link href="/workshop">Back to the workshop</Link>
      </header>
      <section className="aw-door" data-keys={showDemoBox}>
        {showDemoBox ? (
          <section className="aw-keys">
            <h1>Take a key to look inside</h1>
            <p>Each key opens the workshop as that person. You get your own copy with sample records, so change anything you like.</p>
            <ul>
              {DEMO_ACCOUNTS.map((a) => (
                <li key={a.email}>
                  <button
                    type="button"
                    data-taken={taken === a.email}
                    disabled={submitting}
                    onClick={() => {
                      setTaken(a.email);
                      void enter(a.email, DEMO_PASSWORD);
                    }}
                  >
                    <svg viewBox="0 0 60 120" aria-hidden="true">
                      <path className="aw-hook" d="M30 0v12c0 9 12 9 12 0" />
                      <g className="aw-key">
                        <circle cx="30" cy="26" r="14" />
                        <path d="M25 39h10v62l-5 7-5-7v-6h-9v-8h9v-6h-7v-8h7z" />
                      </g>
                    </svg>
                    <b>{a.role}</b>
                    <small>{a.does}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <form onSubmit={handleSubmit} className="aw-signin">
          <VStack gap={4}>
            {showDemoBox ? <h2>Or type the details</h2> : <h1>Staff sign in</h1>}
            {error ? <Banner status="error" title={error} /> : null}
            <TextInput label="Email" type="email" value={email} onChange={setEmail} isRequired autoComplete="email" />
            <TextInput label="Password" type="password" value={password} onChange={setPassword} isRequired autoComplete="current-password" />
            <Button type="submit" variant={showDemoBox ? 'secondary' : 'primary'} size="lg" label={submitting ? 'Signing in' : 'Sign in'} isLoading={submitting} width="100%" />
          </VStack>
        </form>
      </section>
    </main>
  );
}
