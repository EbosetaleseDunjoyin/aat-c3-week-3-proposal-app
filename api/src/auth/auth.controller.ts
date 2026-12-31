import { Body, Controller, Headers, HttpCode, Ip, Post, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { Limits } from '../limits.js';
import { bearer, Public } from './guard.js';
import { Identity } from './identity.js';

const WINDOW = 15 * 60;
const Login = z.object({ email: z.string().trim().toLowerCase().min(1, 'is required').max(320), password: z.string().min(1, 'is required') });
const Refresh = z.object({ refresh_token: z.string().min(1) });

/** Signing in. Who is signed in, and what they may do, is GET /me. */
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly identity: Identity,
    private readonly limits: Limits,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(@Ip() ip: string, @Body() body: unknown) {
    const { email, password } = Login.parse(body);
    // By address against trying many accounts, by both against guessing at one, and by account against guessing from many addresses.
    // The last is high, so that nobody can lock someone else out with a few wrong passwords.
    await this.limits.use(`login:${ip}`, 30, WINDOW);
    await this.limits.use(`login:${email}:${ip}`, 10, WINDOW);
    await this.limits.use(`login:${email}`, 100, WINDOW);
    const session = await this.identity.signIn(email, password);
    if (!session) throw new UnauthorizedException('That email and password do not match an account.');
    return session;
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Ip() ip: string, @Body() body: unknown) {
    const { refresh_token } = Refresh.parse(body);
    await this.limits.use(`refresh:${ip}`, 60, WINDOW);
    const session = await this.identity.refresh(refresh_token);
    if (!session) throw new UnauthorizedException('Please sign in.');
    return session;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Headers('authorization') authorization?: string) {
    const token = bearer(authorization);
    if (token) await this.identity.signOut(token);
  }
}
