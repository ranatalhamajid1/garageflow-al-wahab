import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { EngineView } from '../engine/EngineView.js';
import { FAULTS, faultById } from '../engine/faults.js';

export function FaultFinder() {
  const [picked, setPicked] = useState<string | null>(null);
  const [revving, setRevving] = useState(false);
  const fault = faultById(picked);
  const stop = () => setRevving(false);
  return (
    <section className="aw-finder">
      <section className="aw-ask">
        <h1>What is your car doing?</h1>
        <p className="aw-lead">Pick what you notice. The engine will do the same, so you can see why.</p>
        <ul className="aw-signs">
          {FAULTS.map((f) => (
            <li key={f.id}>
              <button type="button" aria-pressed={picked === f.id} onClick={() => setPicked(picked === f.id ? null : f.id)}>
                <b>{f.label}</b>
                <bdi lang="ur" dir="rtl">{f.urdu}</bdi>
              </button>
            </li>
          ))}
        </ul>
        <section className="aw-answer" aria-live="polite" data-stop={fault?.stop ?? false}>
          {fault ? (
            <>
              <p>{fault.seen} {fault.causes}</p>
              <p className="aw-drive"><strong>{fault.stop ? 'Do not drive it.' : 'Can you drive it?'}</strong> {fault.drive}</p>
              <Button label="Book this problem" variant="primary" size="lg" href={`/book?problem=${fault.id}`} />
            </>
          ) : (
            <>
              <p>This engine is healthy. The four cylinders fire in turn, 1, 3, 4, 2, and each one pushes the crank half a turn.</p>
              <Button label="Book a visit" variant="primary" size="lg" href="/book" />
            </>
          )}
        </section>
      </section>
      <figure className="aw-bench">
        <EngineView
          fault={fault?.id ?? 'none'}
          revving={revving}
          label={`Cutaway of a four-cylinder engine. ${fault ? fault.seen : 'All four cylinders are firing.'}`}
        />
        <figcaption>
          <button
            type="button" className="aw-pedal" aria-pressed={revving} disabled={fault?.id === 'no-start'}
            onPointerDown={() => setRevving(true)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onBlur={stop}
            onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setRevving(true); } }} onKeyUp={stop}
            onContextMenu={(e) => e.preventDefault()}
          >
            <i aria-hidden="true" />Hold to press the pedal
          </button>
          <small>Slowed down so you can follow it. A real engine at rest turns about 13 times a second.</small>
        </figcaption>
      </figure>
    </section>
  );
}
