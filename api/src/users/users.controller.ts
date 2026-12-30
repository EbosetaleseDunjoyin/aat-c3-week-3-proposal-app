import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Require } from '../auth/guard.js';
import { Identity } from '../auth/identity.js';
import { PERMISSIONS, ROLES, type User } from '../auth/permissions.js';
import { Db } from '../db.js';

const NewUser = z.object({
  full_name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z.enum(ROLES).exclude(['removed']),
  password: z.string().min(10, 'must be at least 10 characters').max(72),
});
const RoleChange = z.object({ role: z.enum(ROLES) });

@Controller()
export class UsersController {
  constructor(
    private readonly db: Db,
    private readonly identity: Identity,
  ) {}

  @Get('me')
  me(@CurrentUser() user: User) {
    return { ...user, permissions: PERMISSIONS[user.role] };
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
