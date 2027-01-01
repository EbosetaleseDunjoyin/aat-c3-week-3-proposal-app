import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import { type Content, SECTION_KEYS, SECTIONS } from '../proposals/sections.js';

// Built-in PDF fonts have no ₦, ẹ, ọ or ṣ.
const REGULAR = fileURLToPath(new URL('../../assets/IBMPlexSans-Regular.ttf', import.meta.url));
const BOLD = fileURLToPath(new URL('../../assets/IBMPlexSans-SemiBold.ttf', import.meta.url));

const INK = '#1c2230';
const MUTED = '#5d6675';
const ACCENT = '#0b5d4e';
const WARNING = '#b3261e';

export interface PdfInput {
  client_name: string;
  company_name: string;
  salesperson_name: string;
  date_of_call: string | null;
  content: Content;
  draft: boolean;
  /** What opens the file. Without one, anyone who has it can read it. */
  password?: string | null;
}

export const pdfName = (company: string) => `${company.replace(/[^\w -]+/g, '').trim() || 'Koya'} proposal.pdf`;

export function renderPdf(p: PdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 64, bottom: 72, left: 64, right: 64 },
      bufferPages: true,
      font: REGULAR,
      ...(p.password && { userPassword: p.password, pdfVersion: '1.6' as const }), // 1.6 is the newest that every reader opens with a password
      info: { Title: `Proposal for ${p.company_name}`, Author: 'Koya Talent' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font(BOLD).fontSize(10).fillColor(ACCENT).text('Koya Talent');
    doc.moveDown(2).fontSize(25).fillColor(INK).text(`Proposal for ${p.company_name}`);
    const facts = [`Prepared for ${p.client_name}`, `Prepared by ${p.salesperson_name}`];
    if (p.date_of_call) facts.push(`Following our call on ${longDate(p.date_of_call)}`);
    doc.moveDown(0.5).font(REGULAR).fontSize(10.5).fillColor(MUTED).text(facts.join('\n'), { lineGap: 3 });
    doc.moveDown(1);

    for (const key of SECTION_KEYS) {
      // Keep a heading with at least a few lines of its section
      if (doc.y > doc.page.height - doc.page.margins.bottom - 90) doc.addPage();
      doc.moveDown(1).font(BOLD).fontSize(14).fillColor(ACCENT).text(SECTIONS[key]);
      doc.moveDown(0.4).font(REGULAR).fontSize(10.5).fillColor(INK);
      for (const line of p.content[key].split('\n').map((l) => l.trim()).filter(Boolean)) {
        const bullet = /^[-•*]\s+/.exec(line);
        if (bullet) {
          const { left, bottom } = doc.page.margins;
          if (doc.y + doc.currentLineHeight(true) > doc.page.height - bottom) doc.addPage(); // keep the dot with its text
          const y = doc.y;
          doc.text('•', left + 4, y, { lineBreak: false });
          doc.text(line.slice(bullet[0].length), left + 18, y, { lineGap: 3 });
          doc.x = doc.page.margins.left;
          doc.moveDown(0.25);
        } else {
          doc.text(line, { lineGap: 3 }).moveDown(0.6);
        }
      }
    }

    const { start, count } = doc.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // otherwise writing in the footer adds a page
      doc.font(REGULAR).fontSize(8.5).fillColor(MUTED)
        .text(`Koya Talent  ·  ${p.company_name}  ·  Page ${i + 1} of ${count}`, 64, doc.page.height - 44, { lineBreak: false });
      if (p.draft) doc.font(BOLD).fontSize(10).fillColor(WARNING).text('Draft, not approved', 64, 32, { lineBreak: false });
    }
    doc.end();
  });
}

export const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
