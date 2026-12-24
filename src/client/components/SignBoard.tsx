import type { ReactNode } from 'react';

/** The workshop's own board: blue enamel, white Nastaliq, yellow line. Hangs on two chains and swings once. */
const URDU_NAME = 'الوہاب آٹو موٹرز ورکشاپ';

export const plainName = (name: string) => name.replace(/\s*\((demo|sample)[^)]*\)/i, '').trim();
const isAlWahab = (name: string) => /al[\s-]*wahab/i.test(name);

export function SignBoard({ name, city, size = 'large', heading = false }: {
  name: string; city?: string; size?: 'large' | 'small'; heading?: boolean;
}) {
  const own = isAlWahab(name);
  const shown = own ? 'Al Wahab Auto Motor Workshop' : plainName(name);
  const Name = heading ? 'h1' : 'p';
  return (
    <section className={`aw-sign aw-sign-${size}`} aria-label={shown}>
      <svg className="aw-chain" viewBox="0 0 14 60" aria-hidden="true"><path d="M7 0v60" /></svg>
      <svg className="aw-chain" viewBox="0 0 14 60" aria-hidden="true"><path d="M7 0v60" /></svg>
      <section className="aw-sign-face">
        {own ? <p className="aw-sign-urdu" lang="ur" dir="rtl">{URDU_NAME}</p> : null}
        <Name className="aw-sign-name">{shown}{city && size === 'large' ? `, ${city}` : ''}</Name>
      </section>
    </section>
  );
}

/** Yellow and black kerb paint, as on the workshop's ramp. */
export const Kerb = ({ thin = false }: { thin?: boolean }) => <hr className={thin ? 'aw-kerb aw-kerb-thin' : 'aw-kerb'} aria-hidden="true" />;

/** A sheet from the job card pad. */
export function JobSheet({ children, stamp, stampTone = 'good' }: { children: ReactNode; stamp?: string; stampTone?: 'good' | 'bad' }) {
  return (
    <section className="aw-sheet">
      <i className="aw-clip" aria-hidden="true" />
      {children}
      {stamp ? <strong className={`aw-stamp aw-stamp-${stampTone}`} role="status">{stamp}</strong> : null}
    </section>
  );
}
