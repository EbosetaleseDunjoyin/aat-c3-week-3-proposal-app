import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Db } from '../db.js';

const PATIENCE_MS = 3_000;

/** The list of what went wrong, for admins. */
@Injectable()
export class Problems {
  private readonly logger = new Logger('Problems');

  constructor(private readonly db: Db) {}

  static reference = () => randomUUID().slice(0, 8);

  /** Never fails, and never holds someone up for long: what went wrong may well be the database. The server log has it either way. */
  async log(p: { reference?: string; step?: string; message: string; route?: string; user?: string; proposal?: string }) {
    const saving = this.db.call<void>('log_problem', {
      p_reference: p.reference ?? Problems.reference(), p_step: p.step ?? '', p_message: p.message, p_route: p.route ?? '', p_user: p.user, p_proposal: p.proposal,
    }).catch((e) => this.logger.error(`Could not save a problem: ${e instanceof Error ? e.message : e}`));
    await Promise.race([saving, new Promise((r) => setTimeout(r, PATIENCE_MS).unref())]);
  }
}
