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

/** Blank where the file says nothing. */
export type Facts = Record<(typeof READ_FIELDS)[number], string>;

export abstract class Writer {
  /** What a file says about the call. A suggestion only: a person checks it before it is saved. */
  abstract read(file: Material): Promise<Facts>;
  abstract generate(input: DraftInput): Promise<Draft>;
  /** A suggestion only. The caller decides whether to save it. */
  abstract regenerate(input: SectionInput): Promise<string>;
}
