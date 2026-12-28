/** The proposal's sections, in reading order (assets/proposal-template.md). */
export const SECTIONS = {
  introduction: 'Introduction',
  project_scope: 'Project scope',
  recommended_approach: 'Recommended approach',
  deliverables: 'Deliverables',
  timeline: 'Timeline',
  pricing: 'Pricing',
  next_steps: 'Next steps',
} as const;

export type SectionKey = keyof typeof SECTIONS;
export type Content = Record<SectionKey, string>;
export const SECTION_KEYS = Object.keys(SECTIONS) as [SectionKey, ...SectionKey[]];

export interface Gap {
  section: SectionKey;
  question: string;
}

export const INTAKE_FIELDS = [
  'client_name', 'client_email', 'company_name', 'date_of_call', 'salesperson_name', 'client_needs_summary',
  'project_scope', 'goals_and_objectives', 'recommended_services', 'proposed_timeline', 'estimated_pricing',
] as const;
export type Intake = Record<(typeof INTAKE_FIELDS)[number], string | null>;

const MARKER = /\[To be confirmed\b[^\]]*\]?/i;
export const hasMarker = (text: string) => MARKER.test(text);

// The two facts a client will hold us to. With no source for them, whatever Claude wrote is a guess.
const MUST_HAVE_SOURCE: { field: keyof Intake; section: SectionKey; question: string }[] = [
  { field: 'proposed_timeline', section: 'timeline', question: 'What timeline did you agree or want to propose?' },
  { field: 'estimated_pricing', section: 'pricing', question: 'What price or price range should this proposal quote?' },
];

/** Replace unsupported timeline or pricing with a marker, and make sure each has a question. */
export function enforceGaps(content: Content, gaps: Gap[], intake: Intake, hasMaterials: boolean) {
  const result = { content: { ...content }, gaps: [...gaps] };
  if (hasMaterials) return result;
  for (const { field, section, question } of MUST_HAVE_SOURCE) {
    if (intake[field]?.trim() || hasMarker(content[section])) continue;
    result.content[section] = `[To be confirmed: ${SECTIONS[section].toLowerCase()}]`;
    if (!gaps.some((g) => g.section === section)) result.gaps.push({ section, question });
  }
  return result;
}

const MONEY =
  /(?:[$€£₦]|\b(?:USD|EUR|GBP|NGN)\b)\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m|thousand|million)?\b|\b(\d[\d,]*(?:\.\d+)?)\s?(k|m|thousand|million)?\s?(?:dollars|euros|pounds|naira|USD|EUR|GBP|NGN)\b/gi;
const NUMBER = /(\d[\d,]*(?:\.\d+)?)\s?(k|m|thousand|million)?\b/gi;

const amount = (digits: string, unit?: string) => {
  const scale = !unit ? 1 : /^(k|thousand)$/i.test(unit) ? 1_000 : 1_000_000;
  return Math.round(Number(digits.replaceAll(',', '')) * scale * 100) / 100;
};

/** Money figures in the draft that appear nowhere in what the salesperson supplied. */
export function unmatchedFigures(content: Content, sources: string[]) {
  const known = new Set<number>();
  for (const [, digits, unit] of sources.join('\n').matchAll(NUMBER)) {
    known.add(amount(digits, unit));
  }
  const found: { section: SectionKey; figure: string }[] = [];
  for (const section of SECTION_KEYS) {
    for (const [figure, d1, u1, d2, u2] of content[section].matchAll(MONEY)) {
      if (!known.has(amount(d1 ?? d2, u1 ?? u2))) found.push({ section, figure: figure.trim() });
    }
  }
  return found;
}
