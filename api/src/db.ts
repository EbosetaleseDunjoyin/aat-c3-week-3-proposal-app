import { Injectable, OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { env } from './config.js';

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export abstract class Db implements Queryable {
  abstract query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  abstract tx<T>(work: (q: Queryable) => Promise<T>): Promise<T>;
}

// Keep dates as 'YYYY-MM-DD'. The default turns them into a Date in the server's time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

@Injectable()
export class PgDb extends Db implements OnModuleDestroy {
  private readonly pool = new pg.Pool({
    connectionString: env('DATABASE_URL'),
    // shortcut: encrypted, but Supabase's certificate is not verified. Add their CA file here before handling real client data.
    ssl: /localhost|127\.0\.0\.1/.test(env('DATABASE_URL')) ? false : { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 10_000,
  });

  async query<T>(sql: string, params: unknown[] = []) {
    return (await this.pool.query(sql, params)) as unknown as { rows: T[] };
  }

  async tx<T>(work: (q: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('begin');
      const result = await work(client as unknown as Queryable);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch((e: Error) => (broken = e));
      throw error;
    } finally {
      client.release(broken);
    }
  }

  onModuleDestroy() {
    return this.pool.end();
  }
}
