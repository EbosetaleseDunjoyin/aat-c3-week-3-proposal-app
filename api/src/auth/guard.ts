import {
  CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { Db } from '../db.js';
import { Identity } from './identity.js';
import { Permission, PERMISSIONS, User } from './permissions.js';

type SignedInRequest = Request & { user: User };

export const Public = () => SetMetadata('public', true);
export const Require = (permission: Permission) => SetMetadata('permission', permission);
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<SignedInRequest>().user,
);

/** Runs on every route. A route is only open if it says @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly identity: Identity,
    private readonly db: Db,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('public', targets)) return true;

    const req = ctx.switchToHttp().getRequest<SignedInRequest>();
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const id = token && (await this.identity.verify(token));
    if (!id) throw new UnauthorizedException('Please sign in.');

    const { rows } = await this.db.query<User>(
      'select user_id as id, full_name, email, role from profiles where user_id = $1', [id],
    );
    if (!rows[0]) throw new ForbiddenException('Your account has no role yet. Ask an admin to add you.');
    if (rows[0].role === 'removed') throw new ForbiddenException('Your access has been removed. Ask an admin if this is a mistake.');
    req.user = rows[0];

    const permission = this.reflector.getAllAndOverride<Permission>('permission', targets);
    if (permission && !PERMISSIONS[req.user.role].includes(permission)) {
      throw new ForbiddenException(`Your role (${req.user.role}) cannot do this.`);
    }
    return true;
  }
}
