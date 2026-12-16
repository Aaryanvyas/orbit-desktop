import { afterEach, expect, it, vi } from 'vitest';
import { listModels, probeLocalModels, streamChat } from '../src/main/provider';
import type { Connection } from '../src/shared';

const setup: Connection = { id: 'a', kind: 'custom', name: 'Fixture', url: 'https://mock.invalid/v1', model: 'test' };
const messages = [{ id: 'one', role: 'user' as const, text: 'Read' }];
const headers = { 'Content-Type': 'text/event-stream' };
const sse = (data: object) => 'data: ' + JSON.stringify(data) + '\n\n';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('does not start a request after Stop, even with a transport that ignores cancellation', async () => {
  const fetcher = vi.fn(async () => new Response('data: [DONE]\n\n', { headers }));
  vi.stubGlobal('fetch', fetcher);
  await expect(streamChat(setup, undefined, messages, AbortSignal.abort(), () => {})).rejects.toThrow('Stopped.');
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(['chat', 'native'])('discards remaining %s packets and receipts when Stop happens mid-chunk', async kind => {
  const controller = new AbortController();
  const native = kind === 'native';
  const connection = native ? { ...setup, kind: 'google' as const, model: 'gemini-2.5-flash', webSearch: true } : setup;
  const seen: string[] = [];
  const usage = vi.fn(), sources = vi.fn();
  const data = native
    ? sse({ candidates: [{ content: { parts: [{ text: 'first' }, { text: 'late' }] }, finishReason: 'STOP' }] })
    : sse({ choices: [{ delta: { content: 'first' } }] }) +
      sse({ choices: [{ delta: { content: 'late' } }] }) + 'data: [DONE]\n\n';
  vi.stubGlobal('fetch', async () => new Response(data, { headers }));
  const task = streamChat(connection, undefined, messages, controller.signal, text => {
    seen.push(text);
    controller.abort();
  }, undefined, undefined, undefined, undefined, { change: () => {}, usage, sources });
  await expect(task).rejects.toThrow('Stopped.');
  expect(seen).toEqual(['first']);
  expect(usage).not.toHaveBeenCalled();
  expect(sources).not.toHaveBeenCalled();
});

it('releases a blocked response reader even if transport cancellation never settles', async () => {
  const stop = new AbortController();
  const cancel = vi.fn(() => new Promise<void>(() => {}));
  const body = new ReadableStream<Uint8Array>({ pull() { stop.abort(); }, cancel }, { highWaterMark: 0 });
  vi.stubGlobal('fetch', async () => new Response(body, { headers }));
  const reply = streamChat(setup, undefined, messages, stop.signal, () => {});
  await expect(reply).rejects.toThrow('Stopped.');
  expect(cancel).toHaveBeenCalledOnce();
  expect(body.locked).toBe(false);
});

it.each(['catalog', 'local', 'chat', 'error'])('maps a %s timeout after response headers to a retry, not a parse error', async kind => {
  const clock = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);
  const fetcher = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
    pull(controller) {
      clock.abort(new DOMException('fixture', 'TimeoutError'));
      controller.error(clock.signal.reason);
    },
  }, { highWaterMark: 0 }), { status: kind === 'error' ? 500 : 200, headers }));
  vi.stubGlobal('fetch', fetcher);
  const result = kind === 'catalog' ? listModels(setup) : kind === 'local' ? probeLocalModels('ollama', fetcher)
    : streamChat(setup, undefined, messages, new AbortController().signal, () => {});
  await expect(result).rejects.toThrow(/too long.*try again/i);
  expect(timeout).toHaveBeenCalled();
});
