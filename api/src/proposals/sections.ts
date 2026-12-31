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
/** What they told us and what we offer: the boxes that can state a price. A number in a name, an email or the call date is not one. */
export const FACT_FIELDS = [
  'client_needs_summary', 'project_scope', 'goals_and_objectives', 'recommended_services', 'proposed_timeline', 'estimated_pricing',
] as const;
/** The boxes a file can fill. Not the salesperson, who is the person filling in the form. */
export const READ_FIELDS = ['client_name', 'client_email', 'company_name', 'date_of_call', ...FACT_FIELDS] as const;
export type Intake = Record<(typeof INTAKE_FIELDS)[number], string | null>;

const MARKER = /\[To be confirmed\b[^\]]*\]?/i;
export const hasMarker = (text: string) => MARKER.test(text);

/** What the writer was given that code can read. A PDF has no text here. */
export const sourcesOf = (intake: Pick<Intake, (typeof FACT_FIELDS)[number]>, materials: { text?: string | null }[]) => [
  ...FACT_FIELDS.map((f) => intake[f] ?? ''),
  ...materials.map((m) => m.text ?? ''),
];

/**
 * A client will hold us to the price and the timeline. When either has no source, whatever Claude wrote is a guess:
 * replace it with a marker, and make sure there is a question for it.
 */
export function enforceGaps(content: Content, gaps: Gap[], intake: Intake, materials: { text?: string }[]) {
  const result = { content: { ...content }, gaps: [...gaps] };
  const ask = (section: SectionKey, question: string) => {
    if (hasMarker(content[section])) return;
    result.content[section] = `[To be confirmed: ${SECTIONS[section].toLowerCase()}]`;
    if (!gaps.some((g) => g.section === section)) result.gaps.push({ section, question });
  };

  // Code cannot compare timelines, so with an attachment the text stays and people are asked to check it.
  if (!intake.proposed_timeline?.trim() && !materials.length) ask('timeline', 'What timeline did you agree or want to propose?');

  if (!intake.estimated_pricing?.trim() && !materials.some((m) => m.text === undefined)) {
    const invented = unmatchedFigures(content, sourcesOf(intake, materials)).some((f) => f.section === 'pricing');
    const hasFigure = content.pricing.search(MONEY) >= 0;
    if (invented || (!hasFigure && !materials.length)) ask('pricing', 'What price or price range should this proposal quote?');
  }
  return result;
}

const DIGITS = String.raw`(\d+(?:,\d+)*(?:\.\d+)?)`;
const UNIT = String.raw`(?:\s?(k|m|thousand|million)\b)?`;
// N is also naira, but only before an amount: N4,500,000 or N4.5m, not N95 or N12.
const NAIRA = String.raw`(?<![a-z\d])N(?=\s?(?:\d{1,3},\d{3}|\d{4}|\d[\d.]*\s?(?:k|m|thousand|million)\b))`;
const MONEY = new RegExp(
  String.raw`(?:[$€£₦]|(?<![a-z])(?:USD|EUR|GBP|NGN)|${NAIRA})\s?${DIGITS}${UNIT}|${DIGITS}${UNIT}\s?(?:dollars|euros|pounds|naira|USD|EUR|GBP|NGN)\b`,
  'gi',
);
const NUMBER = new RegExp(DIGITS + UNIT, 'gi');

// In "$18-24k" the k belongs to both numbers: read it as "$18k-24k".
const SHARED_UNIT = /(?<![\d,.])(\d{1,3}(?:\.\d+)?)(\s?(?:-|–|to)\s?[$€£₦]?\d+(?:\.\d+)?\s?(k|m|thousand|million)\b)/gi;
const eachWithUnit = (text: string) => text.replace(SHARED_UNIT, '$1$3$2');

const amount = (digits: string, unit?: string) => {
  const scale = !unit ? 1 : /^(k|thousand)$/i.test(unit) ? 1_000 : 1_000_000;
  return Math.round(Number(digits.replaceAll(',', '')) * scale * 100) / 100;
};

/** Money figures in the draft that appear nowhere in what the salesperson supplied. */
export function unmatchedFigures(content: Content, sources: string[]) {
  const known = new Set<number>();
  for (const [, digits, unit] of eachWithUnit(sources.join('\n')).matchAll(NUMBER)) {
    known.add(amount(digits, unit));
  }
  const found: { section: SectionKey; figure: string }[] = [];
  for (const section of SECTION_KEYS) {
    for (const [figure, d1, u1, d2, u2] of eachWithUnit(content[section]).matchAll(MONEY)) {
      if (!known.has(amount(d1 ?? d2, u1 ?? u2))) found.push({ section, figure: figure.trim() });
    }
  }
  return found;
}
