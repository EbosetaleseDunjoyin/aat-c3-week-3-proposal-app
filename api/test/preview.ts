import { createServer } from 'node:http';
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

// Just enough of Supabase Auth for signInWithPassword and signOut
const people: Record<string, string> = Object.fromEntries((['sam', 'sue', 'ava', 'ada'] as const).map((n) => [`${n}@koya.example`, t[n].id]));
createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c)).on('end', () => {
    const send = (status: number, body?: object) =>
      res.writeHead(status, {
        'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*',
      }).end(body && JSON.stringify(body));
    if (req.method !== 'POST' || !req.url?.startsWith('/auth/v1/token')) return send(204);
    const { email, password } = JSON.parse(raw);
    const id = password === 'preview' && people[email];
    if (!id) return send(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    send(200, {
      access_token: `good:${id}`, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(Date.now() / 1000) + 86_400,
      refresh_token: 'preview', user: { id, aud: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
    });
  });
}).listen(4001);

await t.app.listen(4000);
say('API on 4000, sign-in on 4001. Password "preview" for sam@ and sue@ (salespeople), ava@ (approver), ada@ (admin) at koya.example.');
