import { Injectable } from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config.js';

export abstract class Files {
  abstract put(path: string, bytes: Buffer, contentType: string): Promise<void>;
  abstract get(path: string): Promise<Buffer>;
  abstract remove(path: string): Promise<void>;
}

@Injectable()
export class SupabaseFiles extends Files {
  private readonly bucket = createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from('proposals');

  async put(path: string, bytes: Buffer, contentType: string) {
    const { error } = await this.bucket.upload(path, bytes, { contentType, upsert: true });
    if (error) throw error;
  }

  async get(path: string) {
    const { data, error } = await this.bucket.download(path);
    if (error) throw error;
    return Buffer.from(await data.arrayBuffer());
  }

  async remove(path: string) {
    const { error } = await this.bucket.remove([path]);
    if (error) throw error;
  }
}
