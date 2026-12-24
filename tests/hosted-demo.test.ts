import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nextOpeningLocal } from '../src/shared/time.js';
import { createHostedDemo, DEMO_COOKIE } from '../src/server/demo/hostedDemo.js';

type Demo = Awaited<ReturnType<typeof createHostedDemo>>;
const previous = { env: process.env.NODE_ENV, demo: process.env.HOSTED_DEMO, secure: process.env.COOKIE_SECURE };
let demo: Demo;

let workshop: { phone: string; operating_hours: Record<string, { open: string; close: string }>; weekly_holidays: string[] };
const nextSlot = () => new Date(`${nextOpeningLocal(workshop.operating_hours, workshop.weekly_holidays)}:00+05:00`).toISOString();
const visitor = async (target: Demo, ip: string) => {
  const agent = request.agent(target.app);
  await agent.get('/workshop').set('CF-Connecting-IP', ip);
  const send = (method: 'get' | 'post', url: string, body?: object) => {
    const r = agent[method](url).set('CF-Connecting-IP', ip);
    return body ? r.send(body) : r;
  };
  return {
    get: (url: string) => send('get', url),
    post: (url: string, body: object = {}) => send('post', url, body),
    book: (name: string) => send('post', '/api/public/appointments', {
      customer_name: name, customer_phone: '03001234567', vehicle_type: 'car', vehicle_summary: 'Suzuki Alto', service_type: 'Brakes', scheduled_start: nextSlot(), website: '',
    }),
    owner: () => send('post', '/api/auth/login', { email: 'owner@garageflow.demo', password: 'DemoPassword123!' }),
  };
};

beforeAll(async () => {
  process.env.NODE_ENV = 'production';
  process.env.HOSTED_DEMO = 'true';
  process.env.COOKIE_SECURE = 'false';
  demo = await createHostedDemo();
  workshop = (await request(demo.app).get('/api/public/workshop')).body.workshop;
});
afterAll(() => {
  demo.close();
  const put = (k: string, v?: string) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  put('NODE_ENV', previous.env); put('HOSTED_DEMO', previous.demo); put('COOKIE_SECURE', previous.secure);
});

describe('hosted preview', () => {
  it('shows the workshop without making a database for the visitor', async () => {
    const before = demo.copies();
    const v = await visitor(demo, '10.0.0.1');
    const res = await v.get('/api/public/workshop');
    expect(res.body.workshop.is_demo).toBe(1);
    expect(res.body.services.length).toBeGreaterThan(0);
    expect(res.body.workshop.phone).toBe('+92 333 6191567');
    expect(res.body.workshop.operating_hours.monday).toEqual({ open: '11:00', close: '21:00' });
    expect(res.body.workshop.weekly_holidays).toEqual(['friday']);
    expect(demo.copies()).toBe(before);
  });

  it('keeps one visitor\'s booking away from every other visitor', async () => {
    const a = await visitor(demo, '10.0.0.2');
    const b = await visitor(demo, '10.0.0.3');
    expect((await a.book('Private Person')).status).toBe(201);
    expect((await a.owner()).status).toBe(200);
    expect((await b.owner()).status).toBe(200);
    expect(JSON.stringify((await a.get('/api/appointments')).body)).toContain('Private Person');
    expect(JSON.stringify((await b.get('/api/appointments')).body)).not.toContain('Private Person');
    expect(JSON.stringify((await request(demo.app).get('/api/public/workshop')).body)).not.toContain('Private Person');
  });

  it('refuses changes without the cookie, and closes owner set-up', async () => {
    const bare = await request(demo.app).post('/api/auth/login').set('CF-Connecting-IP', '10.0.0.4').send({ email: 'owner@garageflow.demo', password: 'DemoPassword123!' });
    expect(bare.status).toBe(403);
    const forged = await request(demo.app).post('/api/auth/login').set('Cookie', `${DEMO_COOKIE}=../../etc/passwd`).set('CF-Connecting-IP', '10.0.0.4').send({});
    expect(forged.status).toBe(403);
    const v = await visitor(demo, '10.0.0.5');
    expect((await v.post('/api/setup/initialize', { name: 'Mine now' })).body.code).toBe('PREVIEW_ONLY');
    expect((await v.post('/API/Setup/Initialize/', { name: 'Mine now' })).body.code).toBe('PREVIEW_ONLY');
  });

  it('never keeps more copies than the limit', async () => {
    const small = await createHostedDemo({ maxCopies: 2 });
    try {
      for (let i = 0; i < 4; i += 1) expect((await (await visitor(small, `10.1.0.${i}`)).owner()).status).toBe(200);
      expect(small.copies()).toBe(2);
    } finally { small.close(); }
  });

  it('counts by the address Cloudflare reports, not one the visitor makes up', async () => {
    const strict = await createHostedDemo({ newCopiesPerHour: 1 });
    try {
      expect((await (await visitor(strict, '10.2.0.1')).owner()).status).toBe(200);
      const again = await visitor(strict, '10.2.0.1');
      expect((await again.owner()).status).toBe(429);
      expect((await (await visitor(strict, '10.2.0.2')).owner()).status).toBe(200);
    } finally { strict.close(); }
  });
});
