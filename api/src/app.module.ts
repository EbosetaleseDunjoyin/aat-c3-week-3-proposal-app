import { Controller, Get, type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ClaudeWriter } from './ai/claude.writer.js';
import { Writer } from './ai/writer.js';
import { AuthGuard, Public } from './auth/guard.js';
import { Identity, SupabaseIdentity } from './auth/identity.js';
import { env } from './config.js';
import { Db, PgDb } from './db.js';
import { Files, SupabaseFiles } from './delivery/files.js';
import { GmailMailer, Mailer } from './delivery/mailer.js';
import { ErrorFilter } from './errors.js';
import { ProposalsController, PublicController } from './proposals/proposals.controller.js';
import { ProposalsService } from './proposals/proposals.service.js';
import { UsersController } from './users/users.controller.js';

@Public()
@Controller()
class HealthController {
  @Get()
  health() {
    return { ok: true };
  }
}

@Module({
  controllers: [HealthController, UsersController, ProposalsController, PublicController],
  providers: [
    ProposalsService,
    { provide: Db, useClass: PgDb },
    { provide: Identity, useClass: SupabaseIdentity },
    { provide: Writer, useClass: ClaudeWriter },
    { provide: Files, useClass: SupabaseFiles },
    { provide: Mailer, useClass: GmailMailer },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class AppModule {}

/** Shared by main.ts and the tests, so both run the same app. */
export function configure(app: INestApplication) {
  app.enableCors({ origin: env('WEB_URL').replace(/\/$/, '') });
  (app as NestExpressApplication).useBodyParser('json', { limit: '1mb' }); // pasted notes
  return app;
}
