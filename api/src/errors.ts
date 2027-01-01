import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import type { User } from './auth/permissions.js';
import { TooMany } from './limits.js';
import { Problems } from './reports/problems.js';

/** A failure in a named step (log, generation, pdf, storage, email, record), so people can see what broke. */
export class StepError extends Error {
  constructor(
    readonly step: string,
    message: string,
    readonly status = 502,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** Some errors carry no message: a refused database connection has only a code, or a list of errors inside. */
export function messageOf(error: unknown): string {
  if (error instanceof AggregateError && !error.message) return error.errors.map(messageOf).join('; ');
  if (!(error instanceof Error)) return String(error);
  return error.message || (error as { code?: string }).code || error.name;
}

const refusal = (status: number, message: string) => (status === 413 ? 'That is too large. Files can be up to 4 MB.' : message);

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  constructor(private readonly problems: Problems) {}

  async catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) {
      if (error instanceof TooMany) res.setHeader('Retry-After', error.retryAfter);
      const { existing } = error.getResponse() as { existing?: string | null }; // the proposal that this one repeats
      return res.status(error.getStatus()).json({ message: refusal(error.getStatus(), error.message), existing });
    }
    if (error instanceof ZodError) {
      const message = error.issues.map((i) => `${i.path.join('.') || 'request'}: ${i.message}`).join('; ');
      return res.status(400).json({ message });
    }
    // body-parser and multer refuse oversized requests before a route runs
    const http = error as { status?: number; expose?: boolean };
    if (http?.expose && http.status) return res.status(http.status).json({ message: refusal(http.status, messageOf(error)) });

    const reference = Problems.reference();
    this.logger.error(`[${reference}] ${messageOf(error)}`, error instanceof Error ? error.stack : undefined);
    if (error instanceof StepError) {
      if (error.cause) this.logger.error(`[${reference}] cause: ${messageOf(error.cause)}`);
    }
    // Too many sign-ins, for one, is nobody's to solve
    if (!(error instanceof StepError) || error.status >= 500) {
      const req = host.switchToHttp().getRequest<Request & { user?: User }>();
      const route = (req.route as { path?: string } | undefined)?.path ?? ''; // as it is in the code, without what a client's link is made of
      const proposal = route.startsWith('/proposals/:id') ? String(req.params.id) : undefined;
      await this.problems.log({ reference, step: error instanceof StepError ? error.step : '', message: messageOf(error), route: `${req.method} ${route}`, user: req.user?.id, proposal });
    }
    if (error instanceof StepError) {
      return res.status(error.status).json({ message: error.message, step: error.step, reference });
    }
    res.status(500).json({ message: `Something went wrong on the server. Reference: ${reference}`, reference });
  }
}
