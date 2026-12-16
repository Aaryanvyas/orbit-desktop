import { describe, expect, it } from 'vitest';
import { consumeStream, sourceList, webSearchFields } from '../src/main/provider';
import { optionsFor, selectedModel } from '../src/preferences';
import { webSearchProblem, type Connection, type Thread } from '../src/shared';

const connection = (kind: Connection['kind'], model: string, webSearch = true): Connection =>
  ({ id: 'c', kind, name: 'Test', url: '', model, webSearch });

function stream(...packets: object[]) {
  const text = packets.map(packet => 'data: ' + JSON.stringify(packet) + '\n\n').join('') + 'data: [DONE]\n\n';
  return new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode(text)); controller.close(); } });
}

describe('web search', () => {
  it('runs only where the provider can search, and says why not elsewhere', () => {
    expect(webSearchProblem('openrouter', 'any/model')).toBeUndefined();
    expect(webSearchProblem('openai', 'gpt-5-search-api')).toBeUndefined();
    expect(webSearchProblem('openai', 'gpt-5-mini')).toContain('search model');
    expect(webSearchProblem('anthropic', 'claude')).toBeUndefined();
    expect(webSearchProblem('google', 'gemini')).toBeUndefined();
    expect(webSearchProblem('ollama', 'llama')).toBe('Local and custom servers do not search the web.');
  });

  it('adds the provider\'s own search fields only when the chat turned search on', () => {
    expect(webSearchFields(connection('openrouter', 'a/b'))).toEqual({ plugins: [{ id: 'web', max_results: 5 }] });
    expect(webSearchFields(connection('openai', 'gpt-5-search-api'))).toEqual({ web_search_options: {} });
    expect(webSearchFields(connection('openai', 'gpt-4o-search-preview'))).toEqual({});
    expect(webSearchFields(connection('openai', 'research'))).toEqual({});
    expect(webSearchFields(connection('openai', 'gpt-5-mini'))).toEqual({});
    expect(webSearchFields(connection('openrouter', 'a/b', false))).toEqual({});
    expect(webSearchFields(connection('openrouter', 'a/b:online'))).toEqual({});
  });

  it('keeps the switch per chat', () => {
    const thread = { id: 't', title: 'T', mode: 'chat', updated: 1, messages: [], options: optionsFor({ webSearch: true }) } as Thread;
    expect(selectedModel(thread, connection('openrouter', 'a/b', false)).webSearch).toBe(true);
    expect(selectedModel({ ...thread, options: optionsFor({ webSearch: 'yes' }) }, connection('openrouter', 'a/b', false)).webSearch).toBeFalsy();
  });

  it('lists cited pages once after the reply and ignores anything that is not a web link', async () => {
    const deltas: string[] = [];
    const citation = (url: string, title?: string) => ({ type: 'url_citation', url_citation: { url, title, start_index: 0, end_index: 4 } });
    const result = await consumeStream(stream(
      { choices: [{ delta: { content: 'Rain today.' } }] },
      { choices: [{ delta: { annotations: [citation('https://weather.example/today', 'Today [forecast]'), citation('javascript:alert(1)', 'x')] } }] },
      { choices: [{ delta: {}, finish_reason: 'stop', message: { annotations: [citation('https://weather.example/today', 'Again'), citation('https://news.example/a b')] } }] },
    ), delta => deltas.push(delta));
    expect(result.content).toBe('Rain today.\n\n**Sources**\n\n- [Today forecast](<https://weather.example/today>)\n- [news.example](<https://news.example/a%20b>)');
    expect(deltas.join('')).toBe(result.content);
  });

  it('formats each page as a Markdown link', () => {
    const sources = new Map(Array.from({ length: 3 }, (_, index) => ['https://example.com/' + index, 'Page ' + index]));
    expect(sourceList(sources).split('\n').filter(line => line.startsWith('- '))).toHaveLength(3);
  });
});
