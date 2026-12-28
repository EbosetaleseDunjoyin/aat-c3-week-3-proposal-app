import { ConflictException, Injectable } from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config.js';
import { StepError } from '../errors.js';

/** Who someone is. What they may do comes from the profiles table. */
export abstract class Identity {
  /** The user's id, or null when the token is not valid. */
  abstract verify(token: string): Promise<string | null>;
  abstract create(email: string, password: string): Promise<string>;
  abstract remove(id: string): Promise<void>;
}

@Injectable()
export class SupabaseIdentity extends Identity {
  private readonly auth = createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth;

  async verify(token: string) {
    const { data, error } = await this.auth.getUser(token);
    if (!error) return data.user.id;
    if (error.status && error.status < 500) return null;
    throw new StepError('sign-in', 'Could not reach the sign-in service. Try again in a moment.', 503, { cause: error });
  }

  async create(email: string, password: string) {
    const { data, error } = await this.auth.admin.createUser({ email, password, email_confirm: true });
    if (!error) return data.user.id;
    if (error.status === 422) throw new ConflictException(error.message);
    throw new StepError('sign-in', `Could not create the account: ${error.message}`, 502, { cause: error });
  }

  async remove(id: string) {
    const { error } = await this.auth.admin.deleteUser(id);
    if (error) throw error;
  }
}
