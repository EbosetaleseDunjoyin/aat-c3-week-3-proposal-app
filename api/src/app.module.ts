import { Controller, Get, type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ClaudeWriter } from './ai/claude.writer.js';
import { Writer } from './ai/writer.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard, Public } from './auth/guard.js';
import { Identity, SupabaseIdentity } from './auth/identity.js';
import { env } from './config.js';
import { Db, SupabaseDb } from './db.js';
import { Files, SupabaseFiles } from './delivery/files.js';
import { GmailMailer, Mailer } from './delivery/mailer.js';
import { ErrorFilter } from './errors.js';
import { Limits } from './limits.js';
import { ProposalsController, PublicController } from './proposals/proposals.controller.js';
import { ProposalsService } from './proposals/proposals.service.js';
import { Problems } from './reports/problems.js';
import { ReportsController } from './reports/reports.controller.js';
import { UsersController } from './users/users.controller.js';

@Public()
@Controller()
class HealthController {
  @Get()
  health() {
    return { status: true, message: 'ok' };
  }
}

@Module({
  controllers: [HealthController, AuthController, UsersController, ProposalsController, PublicController, ReportsController],
  providers: [
    ProposalsService,
    Limits,
    Problems,
    { provide: Db, useClass: SupabaseDb },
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
  app.enableCors({ origin: env('WEB_URL').replace(/\/$/, ''), maxAge: 7200 }); // two hours, the most Chrome remembers
  const express = app as NestExpressApplication;
  express.useBodyParser('json', { limit: '1mb' }); // pasted notes
  express.disable('x-powered-by');
  // shortcut: only Vercel is trusted to say who is calling, since anyone can send that header. On another host behind a proxy, add it here or everyone shares one sign-in limit.
  if (process.env.VERCEL) express.set('trust proxy', 1);
  return app;
}
