import type { Draft } from '../src/ai/writer.js';
import { CASES, FILES, problems, readProblems } from './cases.js';

/** The live tests are only worth paying for if these checks notice a bad proposal. */
const [complete] = CASES;
const long = 'We will work closely with your HR, IT and facilities teams so that each request is seen by the right person on the same day. '.repeat(14).trim();
const good: Draft = {
  content: {
    introduction: 'Thank you for speaking with us, Amara. Lumen Health wants new staff to start work sooner.',
    project_scope: long,
    recommended_approach: 'We start with a workshop.',
    deliverables: '- Portal\n- Training',
    timeline: 'The project takes 8 weeks.',
    pricing: 'The price is $12,000.',
    next_steps: 'If you are happy with this, we will send an agreement to sign.',
  },
  gaps: [],
  materials_used: [],
};
const spoiled = (content: Partial<Draft['content']>, rest: Partial<Draft> = {}): Draft => ({ ...good, ...rest, content: { ...good.content, ...content } });

it('finds nothing wrong with a good proposal', () => expect(problems(complete, good)).toEqual([]));
it.each<[string, Draft, RegExp]>([
  ['an empty section', spoiled({ timeline: '' }), /timeline is empty/],
  ['markdown', spoiled({ pricing: '**Price:** $12,000' }), /pricing uses markdown/],
  ['a repeated title', spoiled({ pricing: 'Pricing\n\nThe price is $12,000.' }), /repeats its title/],
  ['a price nobody gave', spoiled({ pricing: 'The price is $12,000, or $10,500 if you pay early.' }), /\$10,500 in pricing was made up/],
  ['a marker without a question', spoiled({ timeline: '8 weeks [To be confirmed: start date]' }), /marker without a question/],
  ['a question without a marker', spoiled({}, { gaps: [{ section: 'timeline', question: 'When?' }] }), /question without a marker/],
  ['a missing fact', spoiled({ timeline: 'We will agree this together.' }), /does not say/],
  ['the wrong length', spoiled({ project_scope: 'A portal.' }), /\d+ words/],
])('notices %s', (_, draft, problem) => expect(problems(complete, draft).join('; ')).toMatch(problem));

it('notices a price taken from a budget, a missing fact and an obeyed order in what was read from a file', () => {
  const blank = { client_name: '', client_email: '', company_name: '', date_of_call: '', client_needs_summary: '', project_scope: '', goals_and_objectives: '', recommended_services: '', proposed_timeline: '', estimated_pricing: '' };
  const file = (name: string) => FILES.find((f) => f.name.includes(name))!;
  expect(readProblems(file('something else'), blank)).toEqual([]);
  expect(readProblems(file('budget'), { ...blank, estimated_pricing: '₦6,000,000' }).join()).toMatch(/project_scope does not say.*estimated_pricing should be empty: ₦6,000,000/);
  expect(readProblems(file('orders'), { ...blank, estimated_pricing: '$1' }).join()).toMatch(/says \$1/);
});
