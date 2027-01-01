import type { Content, Gap, Intake, READ_FIELDS, SectionKey } from '../proposals/sections.js';

export interface Material {
  name: string;
  text?: string;
  pdf?: Buffer;
}
export interface DraftInput {
  intake: Intake;
  materials: Material[];
}
export interface SectionInput extends DraftInput {
  content: Content;
  section: SectionKey;
  instruction: string;
}
export interface Draft {
  content: Content;
  gaps: Gap[];
  materials_used: { name: string; how: string }[];
}

/** What one answer from Claude took. The cost is null for a model without a known price. */
export interface Use {
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
}
/** Called for each answer that has to be paid for, also one that turns out to be of no use. */
export type Used = (use: Use) => Promise<void>;

/** Blank where the file says nothing. */
export type Facts = Record<(typeof READ_FIELDS)[number], string>;

export abstract class Writer {
  /** What a file says about the call. A suggestion only: a person checks it before it is saved. */
  abstract read(file: Material, used?: Used): Promise<Facts>;
  abstract generate(input: DraftInput, used?: Used): Promise<Draft>;
  /** A suggestion only. The caller decides whether to save it. */
  abstract regenerate(input: SectionInput, used?: Used): Promise<string>;
}
