/** The part of Claude's answer that says what it took. input_tokens leaves out what was cached. */
interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** US dollars for a million tokens, from https://platform.claude.com/docs/en/about-claude/pricing in December 2026. read: of what was cached. */
const PRICES: Record<string, { input: number; output: number; read: number; above?: { prompt: number; times: number } }> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, read: 0.01, above: { prompt: 100_000, times: 5 } },
  'claude-sonnet-5-5': { input: 2, output: 10, read: 0.1 },
  'claude-sonnet-5-6': { input: 2, output: 10, read: 0.1 },
};
const CACHING = 1.25; // keeping something for five minutes costs this much more than reading it

export const promptOf = (u: Usage) => u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);

/** In US dollars, or null for a model that is not in the list. */
export function costOf(model: string, u: Usage): number | null {
  const price = PRICES[model];
  if (!price) return null;
  const input = (u.input_tokens + (u.cache_creation_input_tokens ?? 0) * CACHING) * price.input + (u.cache_read_input_tokens ?? 0) * price.read;
  const times = price.above && promptOf(u) > price.above.prompt ? price.above.times : 1;
  return ((input + u.output_tokens * price.output) * times) / 1_000_000;
}
