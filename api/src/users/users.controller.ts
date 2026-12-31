import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Require } from '../auth/guard.js';
import { Identity } from '../auth/identity.js';
import { PERMISSIONS, ROLES, type User } from '../auth/permissions.js';
import { Db } from '../db.js';
import { StepError } from '../errors.js';
import { Limits } from '../limits.js';

const password = z.string().min(10, 'must be at least 10 characters').max(72);
const NewUser = z.object({
  full_name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z.enum(ROLES).exclude(['removed']),
  password,
});
const NewPassword = z.object({ password });
const OwnPassword = NewPassword.extend({ current: z.string().min(1, 'is required') })
  .refine((x) => x.password !== x.current, { path: ['password'], message: 'must be different from the current one' });
const RoleChange = z.object({ role: z.enum(ROLES) });

@Controller()
export class UsersController {
  constructor(
    private readonly db: Db,
    private readonly identity: Identity,
    private readonly limits: Limits,
  ) {}

  @Get('me')
  me(@CurrentUser() user: User) {
    return { ...user, permissions: PERMISSIONS[user.role] };
  }

  /** Changing it signs the person out everywhere, so this answers with a new session. */
  @Post('me/password')
  async changePassword(@CurrentUser() user: User, @Body() body: unknown) {
    const { current, password } = OwnPassword.parse(body);
    await this.limits.use(`password:${user.id}`, 10, 15 * 60);
    if (!(await this.identity.signIn(user.email, current))) throw new BadRequestException('Your current password is not right.');
    await this.identity.setPassword(user.id, password);
    return this.identity.signIn(user.email, password).catch((cause) => {
      throw new StepError('sign-in', 'Your password is changed. Sign in again with the new one.', 503, { cause });
    });
  }

  @Get('users')
  @Require('user.manage')
  list() {
    return this.db.call<User[]>('list_profiles');
  }

  @Post('users')
  @Require('user.manage')
  async create(@Body() body: unknown) {
    const input = NewUser.parse(body);
    const id = await this.identity.create(input.email, input.password);
    try {
      return await this.db.call<User>('create_profile', { p_id: id, p_full_name: input.full_name, p_email: input.email, p_role: input.role });
    } catch (error) {
      // Without a profile the login is useless and would block a second attempt with the same email.
      await this.identity.remove(id);
      throw error;
    }
  }

  /** For someone who forgot theirs. */
  @Post('users/:id/password')
  @Require('user.manage')
  async setPassword(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { password } = NewPassword.parse(body);
    if (id === user.id) throw new BadRequestException('Change your own password under your name at the top.');
    const person = await this.db.call<User | null>('get_profile', { p_id: id });
    if (!person) throw new NotFoundException('User not found.');
    await this.identity.setPassword(id, password);
    return person;
  }

  @Patch('users/:id')
  @Require('user.manage')
  async changeRole(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { role } = RoleChange.parse(body);
    if (id === user.id) throw new BadRequestException('You cannot change your own role. Ask another admin.');
    const changed = await this.db.call<User | null>('set_role', { p_id: id, p_role: role });
    if (!changed) throw new NotFoundException('User not found.');
    return changed;
  }
}
