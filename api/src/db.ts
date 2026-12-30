import { Injectable } from '@nestjs/common';
import { supabase } from './supabase.js';

export abstract class Db {
  /** Runs one of the functions in supabase/schema.sql. */
  abstract call<T>(fn: string, args?: object): Promise<T>;
}

@Injectable()
export class SupabaseDb extends Db {
  private readonly client = supabase();

  async call<T>(fn: string, args: object = {}) {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw Object.assign(new Error(error.message), { code: error.code }); // it is a plain object
    return data as T;
  }
}
