import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Require } from '../auth/guard.js';
import type { User } from '../auth/permissions.js';
import { Db } from '../db.js';
import { Limits } from '../limits.js';

const Period = z.object({ from: z.iso.datetime().default('2000-01-01T00:00:00Z'), to: z.iso.datetime().default('2100-01-01T00:00:00Z') });
const Seen = z.object({ until: z.iso.datetime({ offset: true }) });
const Report = z.object({
  note: z.string().trim().min(1, 'Say what went wrong').max(2_000),
  reference: z.string().max(40).optional(),
  page: z.string().max(200).default(''),
});
const Solved = z.object({ solved: z.boolean() });

/** What staff are told, what went wrong, and what it adds up to. */
@Controller()
export class ReportsController {
  constructor(
    private readonly db: Db,
    private readonly limits: Limits,
  ) {}

  @Get('notices')
  notices(@CurrentUser() user: User) {
    return this.db.call<object>('notices', { p_user: user.id, p_role: user.role });
  }

  @Post('notices/seen')
  async seen(@CurrentUser() user: User, @Body() body: unknown) {
    await this.db.call<void>('seen_notices', { p_user: user.id, p_until: Seen.parse(body).until });
    return {};
  }

  @Get('problems')
  @Require('report.view')
  problems() {
    return this.db.call<object[]>('list_problems');
  }

  /** From anyone on the team: about an error they saw, or about something that gave none. */
  @Post('problems')
  async report(@CurrentUser() user: User, @Body() body: unknown) {
    const { note, reference, page } = Report.parse(body);
    await this.limits.use(`report:${user.id}`, 20, 60 * 60);
    const proposal = /^\/proposals\/([\da-f-]{36})$/.exec(page)?.[1];
    await this.db.call<void>('report_problem', { p_user: user.id, p_role: user.role, p_note: note, p_reference: reference, p_page: page, p_proposal: proposal });
    return {};
  }

  @Post('problems/:id/solved')
  @Require('report.view')
  async solve(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const found = await this.db.call<boolean>('solve_problem', { p_id: id, p_user: user.id, p_solved: Solved.parse(body).solved });
    if (!found) throw new NotFoundException('Problem not found.');
    return {};
  }

  @Get('reports/proposals')
  @Require('report.view')
  proposals(@Query() query: unknown) {
    const { from, to } = Period.parse(query);
    return this.db.call<object>('report_proposals', { p_from: from, p_to: to });
  }

  @Get('reports/claude')
  @Require('report.view')
  claude(@Query() query: unknown) {
    const { from, to } = Period.parse(query);
    return this.db.call<object>('report_claude', { p_from: from, p_to: to });
  }
}
