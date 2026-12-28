import type { Content, Gap, Intake, SectionKey } from '../proposals/sections.js';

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

export abstract class Writer {
  abstract generate(input: DraftInput): Promise<Draft>;
  /** A suggestion only. The caller decides whether to save it. */
  abstract regenerate(input: SectionInput): Promise<string>;
}
