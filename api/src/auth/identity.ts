import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { AuthError, Session as SupabaseSession } from '@supabase/supabase-js';
import { StepError } from '../errors.js';
import { supabase } from '../supabase.js';

export interface Session {
  access_token: string;
  refresh_token: string;
  /** Seconds the access token is good for. */
  expires_in: number;
}

/** Who someone is. What they may do comes from the profiles table. */
export abstract class Identity {
  /** Null when the email and password do not match an account. */
  abstract signIn(email: string, password: string): Promise<Session | null>;
  /** Null when the session is over. */
  abstract refresh(refreshToken: string): Promise<Session | null>;
  abstract signOut(token: string): Promise<void>;
  /** The user's id, or null when the token is not valid. */
  abstract verify(token: string): Promise<string | null>;
  abstract create(email: string, password: string): Promise<string>;
  /** Ends every session that the person has. */
  abstract setPassword(id: string, password: string): Promise<void>;
  abstract remove(id: string): Promise<void>;
}

@Injectable()
export class SupabaseIdentity extends Identity {
  private readonly auth = supabase().auth;

  // Both use a new client each time. A client holds one session, so sharing it could hand one person another's.
  // shortcut: Supabase limits sign-in attempts per IP address, and they now all come from this server. Forward the caller's address if the team outgrows that.
  async signIn(email: string, password: string) {
    return session(await supabase().auth.signInWithPassword({ email, password }));
  }

  async refresh(refresh_token: string) {
    return session(await supabase().auth.refreshSession({ refresh_token }));
  }

  async signOut(token: string) {
    const { error } = await this.auth.admin.signOut(token, 'local');
    if (error && !refused(error)) throw unreachable(error);
  }

  async verify(token: string) {
    const { data, error } = await this.auth.getUser(token);
    if (!error) return data.user.id;
    if (error.status && error.status < 500) return null;
    throw unreachable(error);
  }

  async create(email: string, password: string) {
    const { data, error } = await this.auth.admin.createUser({ email, password, email_confirm: true });
    if (!error) return data.user.id;
    if (error.status === 422) throw new ConflictException(error.message);
    throw new StepError('sign-in', `Could not create the account: ${error.message}`, 502, { cause: error });
  }

  async setPassword(id: string, password: string) {
    const { error } = await this.auth.admin.updateUserById(id, { password });
    if (error?.status === 422) throw new BadRequestException(error.message); // the project's own password rules
    if (error) throw unreachable(error);
  }

  async remove(id: string) {
    const { error } = await this.auth.admin.deleteUser(id);
    if (error) throw error;
  }
}

const unreachable = (cause: unknown) => new StepError('sign-in', 'Sign-in is not available right now. Try again in a moment.', 503, { cause });
/** Supabase said no to the person. A 401 is about our own key, and 429 about how often. */
const refused = ({ status }: AuthError) => !!status && status >= 400 && status < 500 && status !== 401 && status !== 429;

function session({ data, error }: { data: { session: SupabaseSession | null }; error: AuthError | null }): Session | null {
  if (data.session) {
    const { access_token, refresh_token, expires_in } = data.session;
    return { access_token, refresh_token, expires_in };
  }
  if (error && refused(error)) return null;
  if (error?.status === 429) throw new StepError('sign-in', 'Too many sign-in attempts. Wait a few minutes, then try again.', 429, { cause: error });
  throw unreachable(error);
}
