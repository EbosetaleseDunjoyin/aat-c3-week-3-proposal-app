import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ClaudeWriter } from '../src/ai/claude.writer.js';
import { costOf } from '../src/ai/price.js';
import type { Use } from '../src/ai/writer.js';
import { MODEL } from '../src/config.js';
import { CONTENT, INTAKE } from './harness.js';

/** The real SDK talking to a local server, so the request we send and the errors we show are both checked. */
type Reply = { status?: number; body?: object; drop?: boolean; hang?: boolean };
let server: Server;
let reply: Reply;
let requests: any[];

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c)).on('end', () => {
      requests.push(JSON.parse(raw));
      if (reply.drop) return req.socket.destroy();
      if (reply.hang) return;
      res.writeHead(reply.status ?? 200, { 'content-type': 'application/json', 'request-id': 'req_test' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  process.env.ANTHROPIC_API_KEY = 'test';
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => void (requests = []));
afterAll(() => {
  delete process.env.ANTHROPIC_BASE_URL;
  server.closeAllConnections();
  server.close();
});

const message = (value: unknown, stop_reason = 'end_turn') => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, stop_reason, stop_sequence: null,
  content: value === null ? [] : [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  usage: { input_tokens: 1, output_tokens: 1 },
});
const intake = { salesperson_name: 'Sam', ...INTAKE };
const draft = { content: CONTENT, gaps: [], materials_used: [] };
const generate = () => new ClaudeWriter().generate({ intake, materials: [] });

it('asks Claude for structured output, with attachments first and the client email left out', async () => {
  reply = { body: message(draft) };
  const result = await new ClaudeWriter().generate({
    intake: { ...intake, estimated_pricing: '' },
    materials: [{ name: 'notes', text: 'Lagos' }, { name: 'deck.pdf', pdf: Buffer.from('%PDF-') }],
  });
  expect(result).toEqual(draft);
  const [body] = requests;
  expect(body.model).toBe(MODEL);
  expect(body.output_config).toMatchObject({ effort: 'low', format: { type: 'json_schema' } });
  const [text, pdf, prompt] = body.messages[0].content;
  expect(text).toMatchObject({ type: 'document', title: 'notes', source: { type: 'text', data: 'Lagos' } });
  expect(pdf).toMatchObject({ source: { media_type: 'application/pdf' }, cache_control: { type: 'ephemeral' } });
  expect(prompt.text).toContain('Left blank by the salesperson: estimated_pricing.');
  expect(JSON.stringify(body)).not.toContain(INTAKE.client_email);
});

it('regenerates one section with the instruction and the rest as context', async () => {
  reply = { body: message({ text: 'New pricing' }) };
  const text = await new ClaudeWriter().regenerate({ intake, materials: [], content: CONTENT, section: 'pricing', instruction: 'Two payments' });
  expect(text).toBe('New pricing');
  expect(requests[0].messages[0].content.at(-1).text).toMatch(/Rewrite only the "pricing" section[\s\S]+Two payments/);
});

it('reads a file into the call details without the rules for writing a proposal', async () => {
  const found = {
    client_name: 'Amara Obi', client_email: 'amara@lumen.example', company_name: 'Lumen Health', date_of_call: '2026-12-20',
    client_needs_summary: 'Slow onboarding', project_scope: 'A portal', goals_and_objectives: '',
    recommended_services: '', proposed_timeline: '', estimated_pricing: '',
  };
  reply = { body: message(found) };
  expect(await new ClaudeWriter().read({ name: 'call.pdf', pdf: Buffer.from('%PDF-') })).toEqual(found);
  const [body] = requests;
  expect(body.messages[0].content[0]).toMatchObject({ type: 'document', title: 'call.pdf', source: { media_type: 'application/pdf' } });
  expect(Object.keys(body.output_config.format.schema.properties)).toEqual(Object.keys(found));
  expect(body.system).not.toMatch(/You write client proposals/);
});

it.each<[string, Reply, RegExp]>([
  ['a refusal', { body: message(null, 'refusal') }, /declined/],
  ['a cut-off answer', { body: message('{"content": {"introd', 'max_tokens') }, /cut off|incomplete/],
  ['a bad key', { status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } }, /ANTHROPIC_API_KEY.*req_test/],
  ['no credit left', { status: 402, body: { type: 'error', error: { type: 'billing_error', message: 'Payment required' } } }, /credit has run out.*admin.*req_test/],
  ['no credit left, sent as a bad request', { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } } }, /credit has run out/],
  ['an overload', { status: 529, body: { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } } }, /busy.*req_test/],
  ['a bad request', { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'PDF has too many pages' } } }, /too many pages/],
  ['a PDF with a password', { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'messages.0.content.0.pdf.source.base64.data: The PDF specified is password protected.' } } }, /^A PDF has a password.*without one/],
  ['a damaged PDF', { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'messages.0.content.0.pdf.source.base64.data: The PDF specified was not valid.' } } }, /^A PDF is damaged/],
  ['a lost connection', { drop: true }, /Could not reach Claude/],
])('explains %s', async (_, r, expected) => {
  reply = r;
  await expect(generate()).rejects.toMatchObject({ step: 'generation', message: expect.stringMatching(expected) });
}, 15_000);

it('gives up after two slow attempts', async () => {
  reply = { hang: true };
  const writer = new ClaudeWriter();
  Object.assign(writer, { client: writer['client'].withOptions({ timeout: 200 }) });
  await expect(writer.generate({ intake, materials: [] })).rejects.toMatchObject({ message: expect.stringMatching(/too long/) });
  expect(requests).toHaveLength(2);
}, 15_000);

describe('what a use costs', () => {
  const usage = { input_tokens: 2_000, cache_creation_input_tokens: 1_000, cache_read_input_tokens: 10_000, output_tokens: 6_000 };
  it('is reported with each answer, also one that cannot be used', async () => {
    const uses: Use[] = [];
    const used = async (use: Use) => void uses.push(use);
    reply = { body: { ...message(draft), usage } };
    await new ClaudeWriter().generate({ intake, materials: [] }, used);
    reply = { body: { ...message(null, 'refusal'), usage } };
    await expect(new ClaudeWriter().read({ name: 'a', text: 'b' }, used)).rejects.toThrow(/declined/);
    reply = { status: 529, body: { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } } };
    await expect(new ClaudeWriter().read({ name: 'a', text: 'b' }, used)).rejects.toThrow(/busy/); // no answer, so nothing to pay
    expect(uses).toEqual(Array(2).fill({ model: MODEL, input_tokens: 13_000, output_tokens: 6_000, cost_usd: expect.closeTo(0.0675, 9) }));
  });
  it('goes up for a long prompt, and is unknown for a model without a price', () => {
    expect(costOf(MODEL, { input_tokens: 2_000, output_tokens: 1_200 })).toBeCloseTo(0.016, 9); // the one in use always has a price
    expect(costOf('claude-haiku-5-5', { input_tokens: 100_000, output_tokens: 1_000 })).toBeCloseTo(0.0105, 9);
    expect(costOf('claude-haiku-5-5', { input_tokens: 100_001, output_tokens: 1_000 })).toBeCloseTo(0.0525005, 9);
    expect(costOf('claude-sonnet-5-5', { input_tokens: 1_000_000, output_tokens: 100_000 })).toBeCloseTo(3, 9);
    expect(costOf('claude-next', { input_tokens: 1, output_tokens: 1 })).toBeNull();
  });
});
