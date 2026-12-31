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
export const bearer = (authorization = '') => /^Bearer (.+)$/.exec(authorization)?.[1];

/** Who a token says it is from. It proves nothing until it is checked. */
function claimedId(token: string) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub as string;
  } catch {
    return null;
  }
}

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
    const token = bearer(req.headers.authorization);
    const profile = (id: string) => this.db.call<User | null>('get_profile', { p_id: id });
    // Both are trips to Supabase, so they go together. The profile is only used if the check gives the same id
    const claimed = token && claimedId(token);
    const early = claimed ? profile(claimed) : null;
    early?.catch(() => {}); // it is awaited below, unless the token turns out to be bad
    const id = token && (await this.identity.verify(token));
    if (!id) throw new UnauthorizedException('Please sign in.');

    const user = await (early && id === claimed ? early : profile(id));
    if (!user) throw new ForbiddenException('Your account has no role yet. Ask an admin to add you.');
    if (user.role === 'removed') throw new ForbiddenException('Your access has been removed. Ask an admin if this is a mistake.');
    req.user = user;

    const permission = this.reflector.getAllAndOverride<Permission>('permission', targets);
    if (permission && !PERMISSIONS[user.role].includes(permission)) {
      throw new ForbiddenException(`Your role (${user.role}) cannot do this.`);
    }
    return true;
  }
}
