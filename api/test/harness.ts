import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { AppModule, configure } from '../src/app.module.js';
import { Identity, type Session } from '../src/auth/identity.js';
import type { Role } from '../src/auth/permissions.js';
import { Db } from '../src/db.js';
import { Files } from '../src/delivery/files.js';
import { type Email, Mailer, MailError } from '../src/delivery/mailer.js';
import { type Draft, type DraftInput, type Facts, type Material, type SectionInput, type Use, type Used, Writer } from '../src/ai/writer.js';
import type { Content } from '../src/proposals/sections.js';

export const CONTENT: Content = {
  introduction: 'Thank you for speaking with us, Amara.',
  project_scope: 'An onboarding portal for Lumen Health.',
  recommended_approach: 'We start with a two-week discovery.',
  deliverables: '- Portal\n- Training',
  timeline: '8 weeks',
  pricing: 'The estimated cost is $12,000.',
  next_steps: 'Reply to this email and we will send an agreement.',
};

export const INTAKE = {
  client_name: 'Amara Obi',
  client_email: 'amara@lumen.example',
  company_name: 'Lumen Health',
  date_of_call: '2026-12-20',
  client_needs_summary: 'New staff wait three weeks for access to systems.',
  project_scope: 'An onboarding portal.',
  goals_and_objectives: 'Cut onboarding to three days.',
  recommended_services: 'Portal build and training',
  proposed_timeline: '8 weeks',
  estimated_pricing: '$12,000',
};

/** Calls a function the way Supabase does: JSON in and out, one transaction, with only the API's own rights. */
class MemoryDb extends Db {
  constructor(private readonly pg: PGlite) {
    super();
  }
  call<T>(fn: string, args: object = {}) {
    const sent = Object.entries(JSON.parse(JSON.stringify(args)));
    return this.pg.transaction(async (t) => {
      await t.exec('set local role service_role');
      const { rows } = await t.query<{ result: T }>(
        `select ${fn}(${sent.map(([name], i) => `${name} => $${i + 1}`).join(', ')}) as result`, sent.map(([, value]) => value),
      );
      return rows[0].result;
    });
  }
}

/** An empty in-memory database with our schema. */
async function openDb() {
  const schema = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');
  const pg = await PGlite.create();
  // The parts of Supabase the schema relies on, including that everyone may use new tables and functions
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
    create schema auth; create table auth.users (id uuid primary key);
    create schema storage; create table storage.buckets (id text primary key, name text, public boolean);`);
  await pg.exec(schema);
  await pg.exec(schema); // it says it is safe to run again
  return pg;
}

/** Set failOn to make matching calls fail as if the database had. */
class TestDb extends Db {
  failOn: RegExp | null = null;
  private gate: { size: number; waiting: (() => void)[] } | null = null;
  constructor(private readonly inner: Db) {
    super();
  }
  /** Hold the next n changes until all n are ready, so they truly race. */
  raceNext(n: number) {
    this.gate = { size: n, waiting: [] };
  }
  async call<T>(fn: string, args?: object) {
    if (this.failOn?.test(`${fn} ${JSON.stringify(args)}`)) throw new Error('simulated database failure');
    const gate = this.gate;
    if (gate && fn === 'change_proposal') {
      await new Promise<void>((go) => {
        gate.waiting.push(go);
        if (gate.waiting.length < gate.size) return;
        this.gate = null;
        gate.waiting.forEach((release) => release());
      });
    }
    return this.inner.call<T>(fn, args);
  }
}

class FakeIdentity extends Identity {
  removed: string[] = [];
  signedOut: string[] = [];
  private passwords = new Map<string, string>();
  constructor(private readonly pg: PGlite) {
    super();
  }
  /** Everyone's password is "preview", until it is changed. */
  async signIn(email: string, password: string) {
    const { rows } = await this.pg.query<{ user_id: string }>('select user_id from profiles where email = $1', [email]);
    return rows[0] && password === this.passwords.get(rows[0].user_id) ? this.session(rows[0].user_id) : null;
  }
  async refresh(token: string) {
    return token.startsWith('refresh:') ? this.session(token.slice(8)) : null;
  }
  async signOut(token: string) {
    this.signedOut.push(token);
  }
  private session = (id: string): Session => ({ access_token: `good:${id}`, refresh_token: `refresh:${id}`, expires_in: 3600 });
  async verify(token: string) {
    return token.startsWith('good:') ? token.slice(5) : null;
  }
  async create(_email = '', password = 'preview') {
    const id = randomUUID();
    this.passwords.set(id, password);
    await this.pg.query('insert into auth.users (id) values ($1)', [id]);
    return id;
  }
  async setPassword(id: string, password: string) {
    this.passwords.set(id, password);
  }
  async remove(id: string) {
    this.removed.push(id);
  }
}

class FakeWriter extends Writer {
  draft: Draft = { content: CONTENT, gaps: [], materials_used: [] };
  section = 'The estimated cost is $12,000, paid in two parts.';
  found: Facts = {
    client_name: 'Amara Obi', client_email: '', company_name: 'Lumen Health', date_of_call: '2026-12-18',
    client_needs_summary: 'New staff wait three weeks for access.', project_scope: 'An onboarding portal.', goals_and_objectives: 'Three days.',
    recommended_services: 'Portal build and training', proposed_timeline: '', estimated_pricing: '$12,000',
  };
  error: Error | null = null;
  use: Use = { model: 'claude-haiku-5-5', input_tokens: 2_000, output_tokens: 8_000, cost_usd: 0.0042 };
  calls: (DraftInput | SectionInput)[] = [];
  reads: Material[] = [];
  async read(file: Material, used?: Used) {
    this.reads.push(file);
    if (this.error) throw this.error;
    await used?.(this.use);
    return this.found;
  }
  async generate(input: DraftInput, used?: Used) {
    this.calls.push(input);
    if (this.error) throw this.error;
    await used?.(this.use);
    return structuredClone(this.draft);
  }
  async regenerate(input: SectionInput, used?: Used) {
    this.calls.push(input);
    if (this.error) throw this.error;
    await used?.(this.use);
    return this.section;
  }
}

class FakeFiles extends Files {
  stored = new Map<string, Buffer>();
  failPut = false;
  async put(path: string, bytes: Buffer) {
    if (this.failPut) throw new Error('storage is down');
    this.stored.set(path, bytes);
  }
  async get(path: string) {
    const bytes = this.stored.get(path);
    if (!bytes) throw new Error('not found');
    return bytes;
  }
  async remove(path: string) {
    this.stored.delete(path);
  }
}

class FakeMailer extends Mailer {
  /** To clients. */
  sent: Email[] = [];
  /** To colleagues. */
  alerts: Email[] = [];
  error: MailError | null = null;
  async send(email: Email) {
    await new Promise((r) => setTimeout(r, 5)); // long enough for a second click to race
    if (this.error) throw this.error;
    (email.to.includes('@koya.example') ? this.alerts : this.sent).push(email);
  }
}

export async function start() {
  process.env.WEB_URL ??= 'https://proposals.example';
  const pg = await openDb();
  const db = new TestDb(new MemoryDb(pg));
  const identity = new FakeIdentity(pg);
  const writer = new FakeWriter();
  const files = new FakeFiles();
  const mailer = new FakeMailer();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Db).useValue(db)
    .overrideProvider(Identity).useValue(identity)
    .overrideProvider(Writer).useValue(writer)
    .overrideProvider(Files).useValue(files)
    .overrideProvider(Mailer).useValue(mailer)
    .setLogger(false as never)
    .compile();
  const app: INestApplication = configure(module.createNestApplication({ logger: false }));
  await app.init();

  const as = (id: string) => {
    const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete') => (path: string, body?: object) =>
      request(app.getHttpServer())[method](path).set('Authorization', `Bearer good:${id}`).send(body);
    return { id, get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), delete: call('delete') };
  };
  const user = async (name: string, role: Role) => {
    const id = await identity.create();
    await pg.query('insert into profiles (user_id, full_name, email, role) values ($1, $2, $3, $4)', [
      id, name, `${name.toLowerCase()}@koya.example`, role,
    ]);
    return as(id);
  };
  const sam = await user('Sam', 'salesperson');
  const sue = await user('Sue', 'salesperson');
  const ava = await user('Ava', 'approver');
  const ada = await user('Ada', 'admin');
  type Actor = typeof sam;

  /** A proposal moved along the real endpoints to the given point. Most share a client and a call, so each is saved as a separate one. */
  const proposal = async (by: Actor, to: 'intake' | 'draft' | 'pending' = 'draft', intake: object = INTAKE) => {
    let p = (await by.post('/proposals', { client_email: 'a@b.example', date_of_call: '2026-12-20', separate: true, ...intake }).expect(201)).body;
    if (to === 'intake') return p;
    p = (await by.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(201)).body;
    if (to === 'draft') return p;
    return (await by.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(201)).body;
  };
  const events = async (id: string) =>
    (await pg.query<{ action: string; step: string | null; outcome: string; detail: string }>(
      'select action, step, outcome, detail from proposal_events where proposal_id = $1 order by id', [id],
    )).rows;
  const reset = () => {
    db.failOn = null;
    writer.error = null;
    writer.draft = { content: CONTENT, gaps: [], materials_used: [] };
    writer.calls = [];
    writer.reads = [];
    files.failPut = false;
    mailer.error = null;
    mailer.sent = [];
    mailer.alerts = [];
  };
  return {
    app, pg, db, identity, writer, files, mailer, as, sam, sue, ava, ada, proposal, events, reset,
    http: () => request(app.getHttpServer()),
    stop: async () => {
      await app.close();
      await pg.close();
    },
  };
}
export type Harness = Awaited<ReturnType<typeof start>>;
