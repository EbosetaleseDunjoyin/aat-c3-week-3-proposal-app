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
const COLUMNS = 'user_id as id, full_name, email, role';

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
  async list() {
    return (await this.db.query<User>(`select ${COLUMNS} from profiles order by full_name`)).rows;
  }

  @Post('users')
  @Require('user.manage')
  async create(@Body() body: unknown) {
    const input = NewUser.parse(body);
    const id = await this.identity.create(input.email, input.password);
    try {
      const { rows } = await this.db.query<User>(
        `insert into profiles (user_id, full_name, email, role) values ($1, $2, $3, $4) returning ${COLUMNS}`,
        [id, input.full_name, input.email, input.role],
      );
      return rows[0];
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
    const { rows } = await this.db.query<User>(
      `update profiles set role = $2 where user_id = $1 returning ${COLUMNS}`, [id, role],
    );
    if (!rows[0]) throw new NotFoundException('User not found.');
    return rows[0];
  }
}
