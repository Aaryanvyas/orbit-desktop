import { afterEach, describe, expect, it, vi } from 'vitest';
import { consumeStream, streamChat } from '../src/main/provider';
import type { Connection, Message } from '../src/shared';

const encoder = new TextEncoder();
const frame = (content: string) => encoder.encode('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n');
const connection: Connection = { id: 'a', kind: 'custom', name: 'Mock', url: 'https://models.example.test/v1', model: 'm' };
const messages: Message[] = [{ id: 'u', role: 'user', text: 'go' }];

/** Like a real fetch body: it serves frames on demand, then hangs, and errors when the request signal aborts. */
function hangingFetch(first: Uint8Array[]) {
  const log = { pulls: 0, cancelled: false };
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const signal = init.signal!;
    let next = 0;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
      },
      pull(controller) {
        log.pulls++;
        if (next < first.length) controller.enqueue(first[next++]);
        return new Promise<void>(() => {});
      },
      cancel() { log.cancelled = true; },
    }, { highWaterMark: 0 });
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  }));
  return log;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('cancelling a stream', () => {
  it('stops mid-stream with Stopped. and reads nothing more', async () => {
    const log = hangingFetch([frame('par'), frame('tial')]);
    const controller = new AbortController();
    const seen: string[] = [];
    const reply = streamChat(connection, undefined, messages, controller.signal, text => {
      seen.push(text);
      if (seen.length === 1) controller.abort();
    });
    await expect(reply).rejects.toThrow('Stopped.');
    expect(seen).toEqual(['par']);
    const pulls = log.pulls;
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(log.pulls).toBe(pulls);
  });

  it('reports a timeout abort as a slow server, not a stop', async () => {
    hangingFetch([frame('x')]);
    const controller = new AbortController();
    const reply = streamChat(connection, undefined, messages, controller.signal, () => {
      controller.abort(new DOMException('slow', 'TimeoutError'));
    });
    await expect(reply).rejects.toThrow('Mock took too long to respond');
  });

  it('leaves no timer pending after a stop during the first-token wait', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    hangingFetch([]);
    const controller = new AbortController();
    const changes: boolean[] = [];
    const reply = streamChat(connection, undefined, messages, controller.signal, () => {}, undefined, undefined, undefined,
      undefined, { change: waiting => changes.push(waiting), delayMs: 1000 });
    const settled = reply.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(changes).toEqual([true]);
    controller.abort();
    expect(String(await settled)).toContain('Stopped.');
    expect(changes).toEqual([true, false]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the wait timer once output arrives, and after a normal finish', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      'data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}\n\n',
      { headers: { 'content-type': 'text/event-stream' } })));
    const changes: boolean[] = [];
    const result = await streamChat(connection, undefined, messages, new AbortController().signal, () => {}, undefined,
      undefined, undefined, undefined, { change: waiting => changes.push(waiting), delayMs: 5000 });
    expect(result.content).toBe('hi');
    expect(changes).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops before fetching when the signal is already aborted', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      init.signal?.throwIfAborted();
      return new Response('', { headers: { 'content-type': 'text/event-stream' } });
    }));
    const controller = new AbortController();
    controller.abort();
    await expect(streamChat(connection, undefined, messages, controller.signal, () => {})).rejects.toThrow('Stopped.');
  });

  it('cancels the body when a delta handler throws', async () => {
    let cancelled = false;
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { pulls++; controller.enqueue(frame('chunk' + pulls)); },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    await expect(consumeStream(body, () => { throw new Error('handler gave up'); })).rejects.toThrow('handler gave up');
    expect(cancelled).toBe(true);
    expect(pulls).toBe(1);
  });
});
