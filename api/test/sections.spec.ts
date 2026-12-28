import { unmatchedFigures } from '../src/proposals/sections.js';
import { CONTENT } from './harness.js';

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
  it('does not mistake dates, weeks or a following word for money', () => {
    expect(check('8 weeks from 2026, for 40 people', '')).toEqual([]);
    expect(check('$5 minimum', '5')).toEqual([]);
  });
});
