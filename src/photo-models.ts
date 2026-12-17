import { presets, type Connection } from './shared';

// Direct chat completions with image input, strict structured output and >=400k context.
// Do not infer these from a model prefix or a compatible server's advertised name.
const supported = new Set(['gpt-5-mini', 'gpt-5.4-mini', 'gpt-5.4', 'gpt-5.5', 'gpt-6.3-astra']);
export function photoModel(connection: Connection) {
  return connection.kind === 'openai' && connection.url === presets.openai.url
    && supported.has(connection.model) && !connection.webSearch;
}
