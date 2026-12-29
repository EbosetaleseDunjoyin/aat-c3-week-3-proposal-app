import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import request from 'supertest';
import { AppModule, configure } from '../src/app.module.js';
import { Identity } from '../src/auth/identity.js';
import type { Role } from '../src/auth/permissions.js';
import { Db, PgDb, type Queryable } from '../src/db.js';
import { Files } from '../src/delivery/files.js';
import { type Email, Mailer, MailError } from '../src/delivery/mailer.js';
import { type Draft, type DraftInput, type SectionInput, Writer } from '../src/ai/writer.js';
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

class MemoryDb extends Db {
  constructor(private readonly pg: PGlite) {
    super();
  }
  query<T>(sql: string, params?: unknown[]) {
    return this.pg.query<T>(sql, params);
  }
  tx<T>(work: (q: Queryable) => Promise<T>) {
    return this.pg.transaction((t) => work(t as unknown as Queryable)) as Promise<T>;
  }
}

/**
 * An empty database with our schema. In memory by default.
 * Set TEST_DATABASE_URL to a throwaway Postgres server to run the same tests through PgDb, as in production.
 */
async function openDb(): Promise<{ db: Db; close: () => Promise<unknown> }> {
  const schema = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');
  const setup = [
    // The parts of Supabase the schema relies on. Roles are shared by a whole server, so they may already exist.
    `do $$ begin create role anon; exception when others then null; end $$;
     do $$ begin create role authenticated; exception when others then null; end $$;
     create schema auth; create table auth.users (id uuid primary key);
     create schema storage; create table storage.buckets (id text primary key, name text, public boolean);`,
    schema,
    schema, // it says it is safe to run again
  ];

  const server = process.env.TEST_DATABASE_URL;
  if (!server) {
    const pg = await PGlite.create({ parsers: { 1082: (v: string) => v } });
    for (const sql of setup) await pg.exec(sql);
    return { db: new MemoryDb(pg), close: () => pg.close() };
  }
  const admin = new pg.Client(server);
  await admin.connect();
  const name = `koya_test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`create database ${name}`);
  process.env.DATABASE_URL = Object.assign(new URL(server), { pathname: `/${name}` }).href;
  const db = new PgDb();
  for (const sql of setup) await db.query(sql);
  return {
    db,
    close: async () => {
      await db.onModuleDestroy();
      await admin.query(`drop database ${name}`);
      await admin.end();
    },
  };
}

/** Set failOn to make matching SQL fail as if the database had. */
class TestDb extends Db {
  failOn: RegExp | null = null;
  private gate: { size: number; waiting: (() => void)[] } | null = null;
  constructor(private readonly inner: Db) {
    super();
  }
  private guard(q: Queryable): Queryable {
    return {
      query: async <T>(sql: string, params?: unknown[]) => {
        if (this.failOn?.test(`${sql} ${JSON.stringify(params)}`)) throw new Error('simulated database failure');
        return q.query<T>(sql, params);
      },
    };
  }
  query<T>(sql: string, params?: unknown[]) {
    return this.guard(this.inner).query<T>(sql, params);
  }
  /** Hold the next n transactions until all n are ready, so they truly race. */
  raceNext(n: number) {
    this.gate = { size: n, waiting: [] };
  }
  async tx<T>(work: (q: Queryable) => Promise<T>): Promise<T> {
    const gate = this.gate;
    if (gate) {
      await new Promise<void>((go) => {
        gate.waiting.push(go);
        if (gate.waiting.length < gate.size) return;
        this.gate = null;
        gate.waiting.forEach((release) => release());
      });
    }
    return this.inner.tx((q) => work(this.guard(q)));
  }
}

class FakeIdentity extends Identity {
  removed: string[] = [];
  constructor(private readonly pg: Db) {
    super();
  }
  async verify(token: string) {
    return token.startsWith('good:') ? token.slice(5) : null;
  }
  async create() {
    const id = randomUUID();
    await this.pg.query('insert into auth.users (id) values ($1)', [id]);
    return id;
  }
  async remove(id: string) {
    this.removed.push(id);
  }
}

class FakeWriter extends Writer {
  draft: Draft = { content: CONTENT, gaps: [], materials_used: [] };
  section = 'The estimated cost is $12,000, paid in two parts.';
  error: Error | null = null;
  calls: (DraftInput | SectionInput)[] = [];
  async generate(input: DraftInput) {
    this.calls.push(input);
    if (this.error) throw this.error;
    return structuredClone(this.draft);
  }
  async regenerate(input: SectionInput) {
    this.calls.push(input);
    if (this.error) throw this.error;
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
  sent: Email[] = [];
  error: MailError | null = null;
  async send(email: Email) {
    await new Promise((r) => setTimeout(r, 5)); // long enough for a second click to race
    if (this.error) throw this.error;
    this.sent.push(email);
  }
}

export async function start() {
  process.env.WEB_URL ??= 'https://proposals.example';
  const { db: inner, close } = await openDb();
  const db = new TestDb(inner);
  const identity = new FakeIdentity(inner);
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
    await inner.query('insert into profiles (user_id, full_name, email, role) values ($1, $2, $3, $4)', [
      id, name, `${name.toLowerCase()}@koya.example`, role,
    ]);
    return as(id);
  };
  const sam = await user('Sam', 'salesperson');
  const sue = await user('Sue', 'salesperson');
  const ava = await user('Ava', 'approver');
  const ada = await user('Ada', 'admin');
  type Actor = typeof sam;

  /** A proposal moved along the real endpoints to the given point. */
  const proposal = async (by: Actor, to: 'intake' | 'draft' | 'pending' = 'draft', intake: object = INTAKE) => {
    let p = (await by.post('/proposals', intake).expect(201)).body;
    if (to === 'intake') return p;
    p = (await by.post(`/proposals/${p.id}/generate`, { version: p.version }).expect(201)).body;
    if (to === 'draft') return p;
    return (await by.post(`/proposals/${p.id}/submit`, { version: p.version }).expect(201)).body;
  };
  const events = async (id: string) =>
    (await inner.query<{ action: string; step: string | null; outcome: string; detail: string }>(
      'select action, step, outcome, detail from proposal_events where proposal_id = $1 order by id', [id],
    )).rows;
  const reset = () => {
    db.failOn = null;
    writer.error = null;
    writer.draft = { content: CONTENT, gaps: [], materials_used: [] };
    writer.calls = [];
    files.failPut = false;
    mailer.error = null;
    mailer.sent = [];
  };
  return {
    app, pg: inner, db, identity, writer, files, mailer, as, sam, sue, ava, ada, proposal, events, reset,
    http: () => request(app.getHttpServer()),
    stop: async () => {
      await app.close();
      await close();
    },
  };
}
export type Harness = Awaited<ReturnType<typeof start>>;
