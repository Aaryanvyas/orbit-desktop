import type { Connection } from './shared';

// Standard paid USD per million tokens. Exact provider + model IDs only. See docs/USAGE.md.
type Rate = [input: number, cached: number, output: number, write?: number];
const direct = new Map<string, Rate>([
  ['gpt-4o', [2.5, 1.25, 10]], ['gpt-4o-mini', [.15, .075, .6]],
  ['gpt-4.1', [2, .5, 8]], ['gpt-4.1-mini', [.4, .1, 1.6]], ['gpt-4.1-nano', [.1, .025, .4]],
  ['gpt-5', [1.25, .125, 10]], ['gpt-5-mini', [.25, .025, 2]], ['gpt-5-nano', [.05, .005, .4]],
  ['gpt-5.1', [1.25, .125, 10]], ['gpt-5.2', [1.75, .175, 14]],
  ['gpt-5.4', [2.5, .25, 15]], ['gpt-5.4-mini', [.75, .075, 4.5]], ['gpt-5.4-nano', [.2, .02, 1.25]],
  ['gpt-5.5', [5, .5, 30]], ['gpt-5.6-sol', [5, .5, 30, 6.25]],
  ['gpt-6.3-astra', [8, .4, 40, 10]], ['gpt-6.2-astra', [8, .4, 40, 10]],
  ['gpt-6.2-sol', [2, .1, 10, 2.5]], ['gpt-6.1-terra', [1, .05, 5, 1.25]], ['gpt-6-luna', [.1, .01, .5, .125]],
]);
const messages = new Map<string, Rate>([
  ['claude-opus-5-5', [4, .2, 20]], ['claude-sonnet-5-5', [2, .1, 10]],
  ['claude-opus-4-6', [5, .5, 25]], ['claude-sonnet-4-6', [3, .3, 15]], ['claude-haiku-4-5', [1, .1, 5]],
]);
const generate = new Map<string, Rate>([
  ['gemini-2.5-flash-lite', [.1, .01, .4]], ['gemini-3.5-flash-lite', [.3, .03, 2.5]],
  ['gemini-3.1-pro-preview', [2, .2, 12]],
]);

export function standardRate(connection?: Connection) {
  if (!connection || connection.webSearch) return;
  switch (connection.kind) {
    case 'openai': return direct.get(connection.model);
    case 'anthropic': return messages.get(connection.model);
    case 'google': return generate.get(connection.model.replace(/^models\//, ''));
  }
}

/** Standard US dollars per million tokens for a known model. Undefined means unknown, never free. */
export function standardPrice(kind: Connection['kind'], model: string) {
  const rate = standardRate({ id: '', name: '', url: '', kind, model });
  return rate && { input: rate[0], output: rate[2] };
}
