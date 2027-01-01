import {
  BadRequestException, Body, Controller, Delete, Get, Header, Headers, Ip, Param, ParseUUIDPipe, Patch, Post, Put, StreamableFile, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { bearer, CurrentUser, Public, Require } from '../auth/guard.js';
import type { User } from '../auth/permissions.js';
import { pdfName } from '../delivery/pdf.js';
import { MAX_TEXT, ProposalsService } from './proposals.service.js';
import { SECTION_KEYS } from './sections.js';

const line = z.string().trim().max(200).regex(/^[^\r\n]*$/, 'must be one line');
const text = z.string().trim().max(10_000);
const Intake = z.object({
  client_name: line.min(1, 'is required'),
  client_email: line.toLowerCase().pipe(z.email('must be a valid email address')),
  company_name: line.min(1, 'is required'),
  date_of_call: z.iso.date('must be a date'),
  salesperson_name: line,
  client_needs_summary: text,
  project_scope: text,
  goals_and_objectives: text,
  recommended_services: text,
  proposed_timeline: text,
  estimated_pricing: text,
}).partial();
const NewProposal = Intake.required({ client_name: true, client_email: true, company_name: true, date_of_call: true })
  .extend({ separate: z.literal(true).optional() }); // saved even though this client and call date already have one
/** What a file says is only a suggestion. A detail that could not be saved is left blank, for the person to type. */
const Found = z.looseObject({
  client_name: Intake.shape.client_name.catch(''),
  client_email: Intake.shape.client_email.catch(''),
  company_name: Intake.shape.company_name.catch(''),
  date_of_call: Intake.shape.date_of_call.catch(''),
});
const Version = z.object({ version: z.int() });
const EditIntake = Intake.extend(Version.shape);
const Section = z.enum(SECTION_KEYS);
const SaveSections = Version.extend({
  content: z.partialRecord(Section, z.string().trim().min(1, 'cannot be empty').max(20_000)).refine((c) => Object.keys(c).length, 'has no sections'),
});
const Regenerate = z.object({ instruction: z.string().trim().max(2_000).default('') });
const Comment = Version.extend({ comment: z.string().trim().min(1, 'Say what needs to change').max(5_000) });
const Approval = z.object({ name: line.min(1, 'is required'), edition: z.string() });
const ChangeRequest = Approval.extend({ request: z.string().trim().min(1, 'Say what should change').max(5_000) });
const Rejection = Approval.extend({ reason: z.string().trim().max(5_000).default('') });
const Outcome = z.object({ outcome: z.enum(['sent', 'not_sent']) });
const PastedText = z.object({ name: line.min(1).default('Pasted notes'), text: z.string().trim().min(1, 'is empty').max(MAX_TEXT) });

/** Becomes the id of what is created, so a request that is sent again creates nothing new. */
const IdempotencyKey = z.uuid('Idempotency-Key must be a UUID').default(() => randomUUID());

const OneFile = FileInterceptor('file', { limits: { fileSize: 4 * 1024 * 1024, files: 1 } });
const uploaded = (file: Express.Multer.File) => {
  // Browsers send UTF-8 file names, which multer reads as latin1
  const name = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200);
  if (!file.size) throw new BadRequestException(`${name} is empty.`);
  return { name, file: file.buffer };
};

const pdfFile = (pdf: Buffer, company: string) =>
  new StreamableFile(pdf, {
    type: 'application/pdf',
    disposition: `inline; filename="${pdfName(company)}"`,
  });

@Controller('proposals')
export class ProposalsController {
  constructor(private readonly proposals: ProposalsService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.proposals.list(user);
  }

  @Post()
  @Require('proposal.write')
  create(@CurrentUser() user: User, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown) {
    return this.proposals.create(user, IdempotencyKey.parse(key), NewProposal.parse(body));
  }

  @Post('read-file')
  @Require('proposal.write')
  @UseInterceptors(OneFile)
  async readFile(@CurrentUser() user: User, @UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Choose a file to read.');
    return Found.parse(await this.proposals.readFile(user, uploaded(file)));
  }

  @Get(':id')
  detail(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.detail(user, id);
  }

  @Get(':id/pdf')
  async pdf(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return pdfFile(await this.proposals.previewPdf(user, id), 'Preview');
  }

  @Patch(':id')
  @Require('proposal.write')
  editIntake(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version, ...input } = EditIntake.parse(body);
    return this.proposals.editIntake(user, id, version, input);
  }

  @Post(':id/materials')
  @Require('proposal.write')
  @UseInterceptors(OneFile)
  addMaterial(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: unknown,
  ) {
    const key = IdempotencyKey.parse(idempotencyKey);
    return this.proposals.addMaterial(user, id, key, file ? uploaded(file) : PastedText.parse(body));
  }

  @Get(':id/materials/:materialId')
  async material(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Param('materialId', ParseUUIDPipe) materialId: string) {
    const { type, bytes } = await this.proposals.material(user, id, materialId);
    return new StreamableFile(bytes, { type, disposition: 'attachment' });
  }

  @Delete(':id/materials/:materialId')
  @Require('proposal.write')
  removeMaterial(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('materialId', ParseUUIDPipe) materialId: string,
  ) {
    return this.proposals.removeMaterial(user, id, materialId);
  }

  @Post(':id/generate')
  @Require('proposal.write')
  generate(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.proposals.generate(user, id, Version.parse(body).version);
  }

  @Post(':id/sections/:section/regenerate')
  @Require('proposal.write')
  regenerate(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Param('section') section: string, @Body() body: unknown) {
    return this.proposals.regenerate(user, id, Section.parse(section), Regenerate.parse(body ?? {}).instruction);
  }

  @Put(':id/sections')
  @Require('proposal.write')
  saveSections(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version, content } = SaveSections.parse(body);
    return this.proposals.saveSections(user, id, version, content);
  }

  @Post(':id/submit')
  @Require('proposal.write')
  submit(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.proposals.submit(user, id, Version.parse(body).version);
  }

  @Post(':id/request-changes')
  @Require('proposal.review')
  requestChanges(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version, comment } = Comment.parse(body);
    return this.proposals.requestChanges(user, id, version, comment);
  }

  @Post(':id/approve')
  @Require('proposal.review')
  approve(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.proposals.approve(user, id, Version.parse(body).version);
  }

  @Post(':id/reopen')
  @Require('proposal.write')
  reopen(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.reopen(user, id);
  }

  @Post(':id/archive')
  @Require('proposal.write')
  archive(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.archive(user, id);
  }

  @Post(':id/restore')
  @Require('proposal.write')
  restore(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.restore(user, id);
  }

  @Post(':id/close-link')
  @Require('proposal.write')
  closeLink(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.setLink(user, id, false);
  }

  @Post(':id/open-link')
  @Require('proposal.write')
  openLink(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.setLink(user, id, true);
  }

  @Post(':id/send')
  @Require('proposal.write')
  send(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.send(user, id);
  }

  @Post(':id/resolve-delivery')
  @Require('proposal.write')
  resolveDelivery(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.proposals.resolveDelivery(user, id, Outcome.parse(body).outcome);
  }
}

/** What a client can reach with the private link from their email. The password for it comes as a bearer token. */
@Public()
@Controller('public')
export class PublicController {
  constructor(private readonly proposals: ProposalsService) {}

  @Get(':token')
  @Header('Cache-Control', 'private, no-store')
  view(@Param('token') token: string, @Ip() ip: string, @Headers('authorization') password?: string) {
    return this.proposals.publicView({ token, ip, password: bearer(password) });
  }

  @Post(':token/approve')
  approve(@Param('token') token: string, @Ip() ip: string, @Body() body: unknown, @Headers('authorization') password?: string) {
    return this.proposals.answer({ token, ip, password: bearer(password) }, { ...Approval.parse(body), says: 'yes' });
  }

  @Post(':token/request-change')
  requestChange(@Param('token') token: string, @Ip() ip: string, @Body() body: unknown, @Headers('authorization') password?: string) {
    const { request, ...who } = ChangeRequest.parse(body);
    return this.proposals.answer({ token, ip, password: bearer(password) }, { ...who, says: 'change', words: request });
  }

  @Post(':token/reject')
  reject(@Param('token') token: string, @Ip() ip: string, @Body() body: unknown, @Headers('authorization') password?: string) {
    const { reason, ...who } = Rejection.parse(body);
    return this.proposals.answer({ token, ip, password: bearer(password) }, { ...who, says: 'no', words: reason });
  }

  @Get(':token/pdf')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex')
  async pdf(@Param('token') token: string, @Ip() ip: string, @Headers('authorization') password?: string) {
    const { pdf, company_name } = await this.proposals.publicPdf({ token, ip, password: bearer(password) });
    return pdfFile(pdf, company_name);
  }
}
