import { CONTENT, start } from './harness.js';
import { MailError } from '../src/delivery/mailer.js';

/**
 * The real API with an in-memory database, canned Claude answers and no real email.
 * For trying the web app without any accounts, and for the browser test. Never deploy it.
 */
const t = await start();
const say = (...parts: unknown[]) => console.log('[preview]', ...parts);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

t.writer.generate = async ({ intake }) => {
  await pause(800);
  const listed = (text: string | null) => (text ?? '').split(/,|\n/).map((x) => `- ${x.trim()}`).filter((x) => x !== '- ').join('\n');
  return {
    content: {
      ...CONTENT,
      introduction: `Thank you for your time, ${intake.client_name}. You told us: ${intake.client_needs_summary}`,
      project_scope: intake.project_scope || '[To be confirmed: project scope]',
      deliverables: listed(intake.recommended_services) || '[To be confirmed: deliverables]',
      timeline: `We expect this to take ${intake.proposed_timeline}.`,
      pricing: `The estimated cost for this work is ${intake.estimated_pricing}.`,
    },
    gaps: [],
    materials_used: [],
  };
};
t.writer.read = async ({ name }) => {
  await pause(800);
  // A file with "freight" in its name stands in for one about another client, and "menu" for one that has nothing to do with a call
  if (name.includes('freight')) return { ...t.writer.found, client_name: 'Chidi Eze', client_email: 'chidi@freight.example', company_name: 'Harbour Freight Ltd' };
  return name.includes('menu') ? Object.fromEntries(Object.keys(t.writer.found).map((k) => [k, ''])) as typeof t.writer.found : t.writer.found;
};
t.writer.regenerate = async ({ content, section, instruction }) => {
  await pause(500);
  return `${content[section]}\n\nRevised${instruction ? `: ${instruction}` : ' version.'}`;
};
t.mailer.send = async (email) => {
  await pause(300);
  // An address starting with "fail" stands in for a Gmail failure
  if (email.to.startsWith('fail')) throw new MailError('Invalid login: 535 Username and Password not accepted', false);
  t.mailer.sent.push(email);
  say(`email to ${email.to}\n${email.text}`);
};

await t.app.listen(4000);
say('API on 4000. Password "preview" for sam@ and sue@ (salespeople), ava@ (approver), ada@ (admin) at koya.example.');
