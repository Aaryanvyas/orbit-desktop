import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addSource } from '../src/main/search-sources';
import { checkSearch, searchQuestion } from '../src/main/search-question';
import { streamChat } from '../src/main/provider';
import { searchConfirmation, type Connection } from '../src/shared';
import { SearchAnswer } from '../src/ui/search-answer';

const model: Connection = { id: 'hosted', name: 'Service', kind: 'openrouter', url: '', model: 'reader', webSearch: true };
const question = 'When is high tide?';
const consent = { searchConfirmation: searchConfirmation(model, question) };
const citation = (url: string, title: string) => ({ type: 'url_citation', url_citation: { url, title } });

function reply(...packets: unknown[]) {
  const frames = packets.map(data => 'data: ' + JSON.stringify(data) + '\n\n').join('') + 'data: [DONE]\n\n';
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    requests.push(JSON.parse(String(options.body)));
    return new Response(frames, { headers: { 'Content-Type': 'text/event-stream' } });
  });
  return requests;
}

afterEach(() => vi.unstubAllGlobals());

describe('a direct, read-only search', () => {
  it('requires the displayed provider, model and exact typed question, without files or queue', () => {
    expect(() => checkSearch(model, question, true, consent)).not.toThrow();
    expect(() => checkSearch(model, question, false, consent)).toThrow(/directly/);
    for (const text of ['/init', ' !run']) {
      expect(() => checkSearch(model, text, true, { searchConfirmation: searchConfirmation(model, text) })).toThrow(/commands/);
    }
    expect(() => checkSearch(model, question, true, { ...consent, fromQueue: true })).toThrow(/directly/);
    expect(() => checkSearch(model, question, true, { ...consent, uploads: ['x'] })).toThrow(/files/);
    expect(() => checkSearch(model, question, true, { ...consent, workspaceFiles: ['file.txt'] })).toThrow(/files/);
    expect(() => checkSearch(model, question + ' extra', true, consent)).toThrow(/directly/);
    expect(() => checkSearch({ ...model, model: 'changed' }, question, true, consent)).toThrow(/directly/);
    expect(() => checkSearch({ ...model, kind: 'ollama' }, question, true, consent)).toThrow(/do not search/);
  });

  it('sends a single text question, never a tool schema, and separates real source metadata from reply text', async () => {
    const requests = reply({ choices: [{ delta: { content: 'Tide chart.', annotations: [
      citation('https://tides.example/day#morning', 'Day'), citation('https://tides.example/day#noon', 'Again'),
      citation('https://', 'Missing host'), citation('http://localhost/', 'Local'),
    ], tool_calls: [{ id: 'ignored', function: { name: 'list_files', arguments: '{}' } }] } }] });
    const parts: string[] = [];
    const result = await searchQuestion(model, question, undefined, new AbortController().signal, part => parts.push(part));
    expect(parts.join('')).toBe('Tide chart.');
    expect(requests).toEqual([{ model: 'reader', stream: true, plugins: [{ id: 'web', max_results: 5 }],
      messages: [{ role: 'user', content: question }] }]);
    expect(result).toMatchObject({ text: 'Tide chart.', search: {
      cited: true, sources: [{ title: 'Day', url: 'https://tides.example/day' }],
    } });
    expect(result).not.toHaveProperty('calls');
  });

  it('rejects extra context and implicit web routes before dispatch', async () => {
    const requests = reply();
    const user = { role: 'user' as const, id: 'u', text: question };
    const signal = new AbortController().signal;
    await expect(streamChat(model, undefined, [user, user], signal, () => {})).rejects.toThrow(/search/i);
    await expect(streamChat(model, undefined, [{ ...user, id: '' }], signal, () => {})).rejects.toThrow(/search/i);
    await expect(streamChat({ ...model, model: 'reader:online', webSearch: false }, undefined, [user], signal, () => {}))
      .rejects.toThrow(/search/i);
    await expect(searchQuestion(model, question, undefined, AbortSignal.abort(), () => {})).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });

  it('reports missing citations honestly and keeps page labels, addresses and reply text passive', async () => {
    reply({ choices: [{ delta: { content: 'See the chart.' } }] });
    const answer = await searchQuestion(model, question, undefined, new AbortController().signal, () => {});
    expect(renderToStaticMarkup(<SearchAnswer text={answer.text} report={answer.search}/>)).toContain('No sources returned');
    const markup = renderToStaticMarkup(<SearchAnswer text={'<b>Text</b>'} report={{ cited: false,
      sources: [{ title: 'A <b>label</b>', url: 'https://example.org/' }] }}/>);
    expect(markup).toContain('Pages found, not cited');
    expect(markup).toContain('https://example.org/');
    expect(markup).not.toMatch(/<a |<b>|<img |<iframe |href=/);
  });

  it('normalizes public URLs and plain titles and caps unique results', () => {
    const sources = new Map<string, string>();
    for (const url of ['file:///local', 'https://', 'https://docs.local/', 'http://127.0.0.1/', 'https://example.org/?token='])
      addSource(sources, url, 'No');
    expect(sources.size).toBe(0);
    for (let i = 0; i < 30; i++) addSource(sources, 'https://example.org/' + i, 'A\n\npage');
    expect(sources.size).toBe(20);
    expect(sources.get('https://example.org/0')).toBe('A page');
  });
});
