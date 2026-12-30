import { HttpException, Injectable } from '@nestjs/common';
import { Db } from './db.js';

export class TooMany extends HttpException {
  constructor(readonly retryAfter: number) {
    const minutes = Math.ceil(retryAfter / 60);
    super(`Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`, 429);
  }
}

/** Counted in the database, because the API can run as several copies that share no memory. */
@Injectable()
export class Limits {
  constructor(private readonly db: Db) {}

  async use(key: string, max: number, seconds: number) {
    const wait = await this.db.call<number>('use_limit', { p_key: key, p_max: max, p_seconds: seconds });
    if (wait) throw new TooMany(wait);
  }
}
