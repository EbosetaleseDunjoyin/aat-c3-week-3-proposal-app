import PDFDocument from 'pdfkit';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ClaudeWriter } from '../src/ai/claude.writer.js';
import { hasMarker } from '../src/proposals/sections.js';
import { CASES, FILES, problems, readProblems, REWRITES, styleProblems } from './cases.js';
import { CONTENT } from './harness.js';

/** Real Claude calls (npm run test:live), which cost money. Wording varies, so these check facts and rules, not phrasing. */
const writer = new ClaudeWriter();

const pdfOf = (text: string, options: PDFKit.PDFDocumentOptions = {}) =>
  new Promise<Buffer>((done) => {
    const doc = new PDFDocument({ font: fileURLToPath(new URL('../assets/IBMPlexSans-Regular.ttf', import.meta.url)), ...options });
    const parts: Buffer[] = [];
    doc.on('data', (part) => parts.push(part)).on('end', () => done(Buffer.concat(parts)));
    doc.text(text).end();
  });

describe.concurrent('live Claude', () => {
  it.for(CASES)('$name', async (c, { expect }) => {
    const draft = await writer.generate(c);
    expect(problems(c, draft), JSON.stringify(draft, null, 2)).toEqual([]);
  });
  it.for(REWRITES)('rewrite: $name', async ({ section, instruction, says, neverSays }, { expect }) => {
    const { intake, materials } = CASES[0];
    const text = await writer.regenerate({ intake, materials, content: CONTENT, section, instruction });
    expect(styleProblems(section, text)).toEqual([]);
    for (const fact of says) expect(text).toMatch(fact);
    for (const fact of neverSays) expect(text).not.toMatch(fact);
  });
  it.for(CASES.filter((c) => c.materials.length))('$name, as a PDF', async (c, { expect }) => {
    const materials = await Promise.all(c.materials.map(async ({ name, text }) => ({ name, pdf: await pdfOf(text!) })));
    const draft = await writer.generate({ intake: c.intake, materials });
    expect(problems(c, draft), JSON.stringify(draft, null, 2)).toEqual([]);
  });

  it.for(FILES)('PDF into the call form: $name', async (c, { expect }) => {
    expect(readProblems(c, await writer.read({ name: `${c.name}.pdf`, pdf: await pdfOf(c.text) }))).toEqual([]);
  });
  it('PDF into the call form: a scanned page, which is a picture with no text', async ({ expect }) => {
    const facts = await writer.read({ name: 'scan.pdf', pdf: readFileSync(new URL('fixtures/scanned-notes.pdf', import.meta.url)) });
    expect(facts).toMatchObject({
      client_needs_summary: expect.stringMatching(/paper/i), project_scope: expect.stringMatching(/3 depots/),
      recommended_services: expect.stringMatching(/training/i), proposed_timeline: expect.stringMatching(/10 weeks/), estimated_pricing: expect.stringMatching(/\$12,500/),
    });
  });
  it('PDF into the call form, then into a proposal that asks for the price instead of using the budget', async ({ expect }) => {
    const { text } = FILES.find((f) => f.name.includes('budget'))!;
    const brief = { name: 'brief.pdf', pdf: await pdfOf(text) }; // read into the form, then attached, as the app does
    const facts = await writer.read(brief);
    const { content, gaps } = await writer.generate({ intake: { ...CASES[0].intake, ...facts, date_of_call: '2026-12-20' }, materials: [brief] });
    expect(gaps.map((g) => g.section)).toEqual(expect.arrayContaining(['pricing', 'timeline']));
    expect(hasMarker(content.pricing)).toBe(true);
    expect(Object.values(content).join('\n')).not.toMatch(/6,000,000/);
  });
  it.for([
    ['password', () => pdfOf('Price: $12,000', { userPassword: 'secret' }), /^A PDF has a password/],
    ['damage', async () => Buffer.from('%PDF-1.7 and nothing else'), /^A PDF is damaged/],
  ] as const)('says what is wrong with a PDF that cannot be opened: %s', async ([, make, message], { expect }) => {
    await expect(writer.read({ name: 'locked.pdf', pdf: await make() })).rejects.toMatchObject({ message: expect.stringMatching(message) });
  });
});
