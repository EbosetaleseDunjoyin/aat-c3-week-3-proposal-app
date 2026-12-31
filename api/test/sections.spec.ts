import { enforceGaps, type Intake, unmatchedFigures } from '../src/proposals/sections.js';
import { CONTENT, INTAKE } from './harness.js';

const check = (pricing: string, ...sources: string[]) =>
  unmatchedFigures({ ...CONTENT, pricing }, sources).map((f) => f.figure);

describe('money figures without a source', () => {
  it.each([
    ['$12,000', '12000'],
    ['$12k', '$12,000'],
    ['₦4.5 million', 'N4,500,000'],
    ['NGN 4,500,000', '₦4.5m'],
    ['8000 dollars', '$8,000.00'],
    ['$500 per month', 'five sessions at 500 monthly'],
  ])('%s matches a source saying %s', (text, source) => expect(check(text, source)).toEqual([]));

  it('finds invented figures', () => {
    expect(check('$12,000 plus $1,500 setup and €20k later', '$12,000')).toEqual(['$1,500', '€20k']);
  });
  it.each(['NGN4,500,000', 'N4,500,000', 'N4.5m', 'N 4,500,000', 'USD500', '5,000USD'])('sees %s as money', (figure) => {
    expect(check(`The cost is ${figure}.`, '8 weeks')).toEqual([figure]);
  });
  it.each([
    ['It is $5,000.', '5,000USD', []],
    ['It is ₦4,500,000, paid twice.', 'N4.5m', []],
    ['It is $10,000 to $12,000.', '10k to 12k', []],
    ['It is $18,000 to $24,000.', '$18-24k', []],
    ['It is $18-24k.', '$18,000 to $24,000', []],
    ['It is ₦1.5 million to ₦2 million.', 'N1.5 - 2m, 12-18 wks', []],
    ['It is $18,000 to $30,000, or $12,000.', '$18-24k in 10-12 weeks', ['$30,000', '$12,000']],
    ['It is US$500 and NGN 2 million.', '', ['$500', 'NGN 2 million']],
    ['In 2026, 1,000 staff over 8 months', '', []],
  ])('compares amounts however they are written: %s', (pricing, source, unmatched) => {
    expect(check(pricing, source)).toEqual(unmatched);
  });
  it('does not take product codes for naira', () => expect(check('N95 masks and n8n, room N12', '')).toEqual([]));
  it('does not mistake dates, weeks or a following word for money', () => {
    expect(check('8 weeks from 2026, for 40 people', '')).toEqual([]);
    expect(check('$5 minimum', '5')).toEqual([]);
  });
});

describe('a price or timeline nobody gave', () => {
  const blank = { ...INTAKE, salesperson_name: 'Sam', estimated_pricing: '', proposed_timeline: '' } as Intake;
  const run = (pricing: string, needs: string, materials: { text?: string }[] = []) =>
    enforceGaps({ ...CONTENT, pricing }, [], { ...blank, client_needs_summary: needs }, materials);

  it('keeps a price that was given in another box', () => {
    expect(run('The cost is $10,000.', 'Budget agreed: $10,000').content.pricing).toBe('The cost is $10,000.');
  });
  it('keeps a price from an attachment, and removes one that is not in it', () => {
    const notes = [{ text: 'Budget agreed at $10,000.' }];
    expect(run('The cost is $10,000.', 'x', notes).content.pricing).toBe('The cost is $10,000.');
    const invented = run('The cost is $99,000.', 'x', notes);
    expect(invented.content.pricing).toMatch(/To be confirmed/);
    expect(invented.gaps.map((g) => g.section)).toContain('pricing');
  });
  it('leaves a price alone when it may come from a PDF, which the code cannot read', () => {
    expect(run('The cost is $99,000.', 'x', [{}]).content.pricing).toBe('The cost is $99,000.');
  });
});
