import { afterEach, expect, it, vi } from 'vitest';
import { HttpStatusError, streamChat } from '../src/main/provider';
import type { Connection, Message } from '../src/shared';
import { replyCutOffMessage } from '../src/friendly-error';

const service: Connection = { id: 'server', name: 'Example', kind: 'custom', url: 'https://chat.example/v1', model: 'text' };
const contents: Message[] = [{ id: 'question', role: 'user', text: 'Hello' }];
const delta = (data: object) => 'data: ' + JSON.stringify({ choices: [{ delta: data }] }) + '\n\n';
const text = delta({ content: 'First' });
const refusal = 'data: {"error":{"code":503,"message":"Service unavailable"}}\n\n';
function read(response: Response, relay = true, signal = new AbortController().signal, messages = contents, change = (_: string) => {}) {
  vi.stubGlobal('fetch', vi.fn(async () => response));
  return streamChat(service, undefined, messages, signal, change, undefined, undefined, undefined, undefined,
    { relay, change: () => {} });
}

const events = (value: string) => new Response(value, { headers: { 'content-type': 'text/event-stream' } });

afterEach(() => vi.unstubAllGlobals());

it('keeps a typed reason and Retry-After only for an opted-in, definite rejection; never reflects error text', async () => {
  const busy = () => new Response('{"error":{"type":"rate_limit_error","message":"Requests per minute exceeded"}}',
    { status: 429, headers: { 'retry-after': '120' } });
  const failure = await read(busy()).catch(e => e);
  expect(failure).toBeInstanceOf(HttpStatusError);
  expect(failure).toMatchObject({ status: 429, retryAfter: '120', relay: 'rate', interrupted: false });
  expect(failure.message + JSON.stringify(failure)).not.toContain('Requests per minute exceeded');
  await expect(read(busy(), false)).rejects.toMatchObject({ status: 429, relay: undefined });
  await expect(read(busy(), true, undefined, [{ id: 'tool', role: 'tool', text: 'result' }]))
    .rejects.toMatchObject({ status: 429, relay: undefined });
});

it('refuses empty 429s, unreadable bodies, policy responses, escaped denials and failed reads', async () => {
  await expect(read(new Response(null, { status: 429 }))).rejects.toMatchObject({ relay: undefined });
  const broken = new ReadableStream<Uint8Array>({ pull(controller) { controller.error(new Error('read failed')); } });
  for (const data of [broken, ' '.repeat(8193), new Uint8Array([0xff]), '{"error":',
    '{"error":{"code":"project_spend_limit_exceeded","message":"rate limit"}}',
    '{"error":{"type":"rate_limit_error","message":"\\u0070olicy refusal"}}']) {
    await expect(read(new Response(data, { status: 429 }))).rejects.toMatchObject({ status: 429, relay: undefined });
  }
});

it('does not offer after an internal error, lost gateway response or uncertain outage', async () => {
  for (const [status, type, message] of [[500, 'server_error', ''], [502, 'api_error', ''], [503, 'overloaded_error', 'Upstream timeout']] as const) {
    const body = JSON.stringify({ error: { type, message } });
    await expect(read(new Response(body, { status }))).rejects.toMatchObject({ status, relay: undefined });
  }
});

it('cancels a blocked error reader on Stop without offering another service', async () => {
  const stop = new AbortController();
  const blocked = new ReadableStream<Uint8Array>({ pull() { stop.abort(); } }, { highWaterMark: 0 });
  await expect(read(new Response(blocked, { status: 503 }), true, stop.signal)).rejects.toThrow('Stopped.');
  expect(blocked.locked).toBe(false);
});

it('recognizes a terminal server rejection after visible output without consuming later text', async () => {
  const seen: string[] = [];
  await expect(read(events(text + refusal + delta({ content: 'late' })), true, undefined, contents, part => seen.push(part)))
    .rejects.toMatchObject({ status: 503, interrupted: true, relay: 'outage', message: replyCutOffMessage });
  expect(seen).toEqual(['First']);
});

it('never interprets EOF, mixed errors, tool fragments, hidden output or completed replies as transferable', async () => {
  for (const input of [text, text + refusal.trim(), text + refusal.slice(0, -1),
    delta({ content: 'First', role: 'tool' }) + refusal,
    text + 'data: {"choices":[{"delta":{},"thought":"hidden"}]}\n\n' + refusal,
    text + 'data: {"choices":[{"delta":{}}],"signature":"hidden"}\n\n' + refusal,
    text + 'data: broken\n\n', text + 'data: {"error":{"code":401}}\n\n',
    text + delta({ reasoning_content: 'Hidden' }) + refusal, text + delta({ reasoning_details: [] }) + refusal,
    text + delta({ tool_calls: [{ id: 'one' }] }) + refusal, text + delta({ annotations: [] }) + refusal,
    text + 'data: {"usage":{"total_tokens":10}}\n\n' + refusal,
    text + 'data: {"choices":[{"finish_reason":"stop"}]}\n\n' + refusal,
    text + 'data: {"error":{"code":503,"status":"unavailable"},"choices":[{}]}\n\n']) {
    const error = await read(events(input)).catch(e => e);
    expect(error.message).toBe(replyCutOffMessage);
    expect(error).not.toBeInstanceOf(HttpStatusError);
  }
  await expect(read(events(text + refusal), false)).rejects.not.toBeInstanceOf(HttpStatusError);
});
