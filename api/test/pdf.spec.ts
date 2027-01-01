import { writeFileSync } from 'node:fs';
import { extractText, getDocumentProxy } from 'unpdf';
import { renderPdf } from '../src/delivery/pdf.js';
import { CONTENT } from './harness.js';

const read = async (pdf: Buffer) => {
  const { text, totalPages } = await extractText(await getDocumentProxy(new Uint8Array(pdf)));
  return { pages: text, all: text.join('\n').replace(/\s+/g, ' '), totalPages };
};
const base = { client_name: 'Ọlámídé Adébáyọ̀', company_name: 'Café Ṣọlá', salesperson_name: 'Sam', date_of_call: '2026-12-20', content: CONTENT, draft: false };

describe('PDF (25)', () => {
  it('prints ₦ and accented names, with every section', async () => {
    const pdf = await renderPdf({ ...base, content: { ...CONTENT, pricing: 'The estimated cost is ₦4,500,000.' } });
    const { all, totalPages } = await read(pdf);
    expect(all).toContain('₦4,500,000');
    expect(all).toContain('Café Ṣọlá');
    expect(all).toContain('20 December 2026');
    expect(all).toMatch(/Introduction.*Project scope.*Recommended approach.*Deliverables.*Timeline.*Pricing.*Next steps/);
    expect(totalPages).toBeLessThanOrEqual(2);
    if (process.env.PDF_OUT) writeFileSync(process.env.PDF_OUT, pdf);
  });
  it('marks every page of a draft, and nothing else', async () => {
    const long = Array.from({ length: 60 }, () => '- One more item').join('\n');
    const draft = await read(await renderPdf({ ...base, draft: true, content: { ...CONTENT, deliverables: long } }));
    expect(draft.totalPages).toBeGreaterThan(1);
    draft.pages.forEach((page) => expect(page).toContain('Draft, not approved'));
    expect((await read(await renderPdf(base))).all).not.toContain('Draft');
  });
  it('flows long text over pages without losing any, and numbers them', async () => {
    const long = Array.from({ length: 60 }, (_, i) => `- Item ${i + 1} ${'with plenty of detail '.repeat(8)}`).join('\n');
    const pdf = await renderPdf({ ...base, content: { ...CONTENT, deliverables: long } });
    const { pages, all, totalPages } = await read(pdf);
    expect(totalPages).toBeGreaterThan(2);
    for (let i = 1; i <= 60; i++) expect(all).toContain(`Item ${i} with`);
    pages.forEach((page, i) => expect(page).toContain(`Page ${i + 1} of ${totalPages}`));
    const bodies = pages.map((page) => page.replace(/Koya Talent\s+·.*$/s, '').trim());
    bodies.forEach((body, i) => expect(body.length, `page ${i + 1}`).toBeGreaterThan(20)); // no blank pages
    if (process.env.PDF_OUT) writeFileSync(process.env.PDF_OUT.replace('.pdf', '-long.pdf'), pdf);
  });
  it('opens only with its password when it has one', async () => {
    const pdf = new Uint8Array(await renderPdf({ ...base, password: 'R4Z5-WXTA' }));
    expect(Buffer.from(pdf).toString('latin1')).not.toMatch(/Koya Talent|Proposal for/);
    await expect(getDocumentProxy(pdf.slice())).rejects.toThrow(/password/i);
    await expect(getDocumentProxy(pdf.slice(), { password: 'R4Z5-WXTB' })).rejects.toThrow(/password/i);
    const { text } = await extractText(await getDocumentProxy(pdf.slice(), { password: 'R4Z5-WXTA' }));
    expect(text.join(' ').replace(/\s+/g, ' ')).toContain('Café Ṣọlá');
  });
});
