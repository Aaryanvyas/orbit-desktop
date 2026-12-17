import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { PhotoReviews } from '../src/main/photo-batches';
import { presets, type Attachment, type Connection, type PhotoBatchProgress } from '../src/shared';
import { imageBatchLimit } from '../src/upload-sharing';

afterEach(() => vi.unstubAllGlobals());

const synthetic = (n: number) => Buffer.from('synthetic photo ' + n);
function draft(count = 11) {
  const files = Array.from({ length: count }, (_, i): Attachment => ({
    id: (i + 1).toString(16).padStart(32, '0'), kind: 'image', name: 'private-name-' + i, mime: 'image/png',
    size: synthetic(i + 1).length, checksum: createHash('sha256').update(synthetic(i + 1)).digest('hex'),
  }));
  const connection: Connection = { id: 'one', kind: 'openai', name: 'Photos', url: presets.openai.url, model: 'gpt-5-mini' };
  return { chat: 'chat-one', question: 'Sort these receipts by date.', files, connection };
}

function response(content: string, finish: string | null = 'stop', extra = {}) {
  const choices = [{ delta: { content, ...extra }, finish_reason: finish }];
  const usage = { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 };
  return new Response('data: ' + JSON.stringify({ choices }) + '\n\ndata: ' + JSON.stringify({ choices: [], usage }) + '\n\ndata: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } });
}

function setup(count = 11, intercept?: (n: number) => Response | undefined) {
  const input = draft(count);
  const reviews = new PhotoReviews();
  const controller = new AbortController();
  const checkpoints: PhotoBatchProgress[] = [];
  const buffers: Buffer[] = [];
  const reader = { image: async (id: string) => {
    const n = parseInt(id, 16);
    const data = synthetic(n);
    buffers.push(data);
    return { data, file: input.files[n - 1] };
  } };
  const requests: { url: string; settings: RequestInit; body: Record<string, unknown> }[] = [];
  const fetcher = vi.fn(async (url: string, settings: RequestInit) => {
    const body = JSON.parse(String(settings.body));
    const labels = body.response_format?.json_schema.schema.required as string[] | undefined;
    requests.push({ url, settings, body });
    return intercept?.(requests.length) ?? response(labels
      ? JSON.stringify(Object.fromEntries(labels.map(label => [label, 'Note for ' + label])))
      : 'Earliest receipt: photo 37.');
  });
  vi.stubGlobal('fetch', fetcher);
  const run = { reader, signal: controller.signal, checkpoint: async (progress: PhotoBatchProgress) => { checkpoints.push(progress); } };
  const review = reviews.prepare(input);
  const take = () => reviews.take(review.token, input);
  return { input, reviews, controller, checkpoints, buffers, requests, run, review, take };
}

it('plans only reviewed images, preserving bytes, order and exact boundaries up to 500', () => {
  const input = draft(21);
  input.files[0].size = imageBatchLimit - input.files[1].size;
  const reviews = new PhotoReviews();
  expect(reviews.prepare(input).ranges).toEqual([{ first: 1, last: 2 }, { first: 3, last: 12 }, { first: 13, last: 21 }]);
  expect(reviews.prepare(draft(500)).ranges).toHaveLength(50);
  for (const n of [0, 10, 501]) expect(() => reviews.prepare(draft(n))).toThrow(/photos/);
  const large = draft(18);
  large.files.forEach(file => { file.size = imageBatchLimit; });
  expect(() => reviews.prepare(large)).toThrow(/photos/);
  for (const bad of [{ size: imageBatchLimit + 1 }, { size: 0 }, { size: NaN }, { kind: 'pdf' as const },
    { checksum: undefined }, { id: input.files[1].id }]) {
    const files = [{ ...input.files[0], ...bad }, ...input.files.slice(1)];
    expect(() => reviews.prepare({ ...input, files })).toThrow(/photos/);
  }
  for (const question of ['', '!run', '/do', '📷'.repeat(1025)]) expect(() => reviews.prepare({ ...input, question })).toThrow(/question/);
});

it('refuses gateways, aliases, unsupported destinations, search and context overflow without sending anything', () => {
  const { input, reviews, requests } = setup();
  for (const change of [{ kind: 'openrouter' }, { kind: 'custom' }, { url: 'https://example.org/v1' },
    { model: 'gpt-5-mini-custom' }, { model: 'unknown' }, { webSearch: true }, { contextTokens: 32_000 }] as Partial<Connection>[]) {
    expect(() => reviews.prepare({ ...input, connection: { ...input.connection, ...change } })).toThrow();
  }
  expect(requests).toEqual([]);
});

it('binds approval to this thread, question, exact ordered content, model, and connection generation', () => {
  const { input, reviews, requests } = setup();
  for (const change of [{ chat: 'chat-two' }, { question: 'A second question' }, { files: [...input.files].reverse() },
    { files: input.files.map(file => ({ ...file, checksum: '1'.repeat(64) })) },
    { connection: { ...input.connection, name: 'Work' } },
    { connection: { ...input.connection, id: 'two' } }, { connection: { ...input.connection, model: 'gpt-5.4' } }]) {
    const { token } = reviews.prepare(input);
    expect(() => reviews.take(token, { ...input, ...change })).toThrow(/again/);
    expect(() => reviews.take(token, input)).toThrow(/again/);
  }
  const { token } = reviews.prepare(input);
  reviews.invalidate();
  expect(() => reviews.take(token, input)).toThrow(/again/);
  expect(requests).toEqual([]);
});

it('revokes a cancelled review without cancelling the next one', () => {
  const { input, reviews, review } = setup();
  reviews.cancel(review.token);
  expect(() => reviews.take(review.token, input)).toThrow(/again/);
  const next = reviews.prepare(input);
  reviews.cancel(review.token);
  expect(reviews.take(next.token, input).receipt).toMatch(/^[0-9a-f]{64}$/);
});

it('expires stale previews and supersedes a previous review even when all content is identical', () => {
  const { input, reviews, review, requests } = setup();
  reviews.prepare(input);
  expect(() => reviews.take(review.token, input)).toThrow(/again/);
  const { token } = reviews.prepare(input);
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 301_000);
  try { expect(() => reviews.take(token, input)).toThrow(/again/); }
  finally { now.mockRestore(); }
  expect(requests).toEqual([]);
});

it('reads exactly 200 synthetic images once in order, then combines only numbered notes and the question', async () => {
  const { review, input, take, run, buffers, requests, checkpoints } = setup(200);
  expect(review).toMatchObject({ connection: 'Photos', model: 'gpt-5-mini', host: 'api.openai.com' });
  expect(requests).toHaveLength(0);
  const approved = take();
  expect(() => take()).toThrow();
  input.connection.model = 'changed';
  const outcome = await approved.run(run);
  expect(outcome).toMatchObject({ complete: true, text: 'Earliest receipt: photo 37.', usage: { input: 630, output: 210, total: 840 } });
  await expect(approved.run(run)).rejects.toThrow();
  expect(requests).toHaveLength(21);
  expect(buffers).toHaveLength(200);
  expect(buffers.every(data => data.every(byte => !byte))).toBe(true);
  expect(checkpoints[8]).toEqual({ total: 200, completed: 80, last: 90 });
  expect(checkpoints.at(-1)).toEqual({ total: 200, completed: 200, last: undefined });
  for (const [i, { url, settings, body }] of requests.entries()) {
    expect(url).toBe(presets.openai.url + '/chat/completions');
    expect(settings.redirect).toBe('error');
    expect(body).toMatchObject({ model: 'gpt-5-mini', max_completion_tokens: i < 20 ? 8192 : 16384 });
    expect(body).not.toHaveProperty('tools');
    expect(body).not.toHaveProperty('web_search_options');
    expect(String(settings.body)).not.toContain('private-name');
    const messages = body.messages as { role: string; content: unknown }[];
    expect(messages.map(m => m.role)).toEqual(['system', 'user']);
    const content = messages[1].content;
    if (i === 20) {
      expect(typeof content).toBe('string');
      expect(content).toContain(input.question);
      expect(content).toContain('photo 37: Note for photo 37');
      expect(content).toContain('photo 200: Note for photo 200');
      expect(content).not.toContain('base64');
      expect(body).not.toHaveProperty('response_format');
    } else {
      const labels = Array.from({ length: 10 }, (_, n) => 'photo ' + (i * 10 + n + 1));
      expect(body.response_format).toMatchObject({ json_schema: { strict: true, schema: { required: labels } } });
      expect(content).toEqual([{ type: 'text', text: input.question + '\nImages in order: ' + labels.join(', ') },
        ...labels.map((_, n) => ({ type: 'image_url', image_url: { detail: 'high',
          url: 'data:image/png;base64,' + synthetic(i * 10 + n + 1).toString('base64') } }))]);
    }
  }
});

it.each(['stop', 'change', '429', 'missing', 'length', 'no receipt', 'tool'])('stops after the first confirmed range on %s', async issue => {
  const { controller, reviews, take, run, requests } = setup(30, n => {
    if (n !== 2) return;
    if (issue === 'stop') controller.abort();
    if (issue === 'change') reviews.invalidate();
    if (issue === '429') return new Response('', { status: 429 });
    if (issue === 'missing') return response('{}');
    if (issue === 'length') return response('partial', 'length');
    if (issue === 'no receipt') return response('partial', null);
    if (issue === 'tool') return response('partial', 'stop', { tool_calls: [{ index: 0, id: 'one' }] });
  });
  const result = await take().run(run);
  expect(result.complete).toBe(false);
  expect(result.text).toContain('Confirmed notes for 10 of 30');
  expect(result.text).toContain('photo 10: Note for photo 10');
  expect(requests).toHaveLength(2);
});

it('rechecks bytes before sending, and cannot continue after a cancelled checkpoint', async () => {
  const { run, take, requests, buffers } = setup();
  const altered = await take().run({ ...run, reader: { image: async id => {
    const stored = await run.reader.image(id);
    stored.data[0] ^= 1;
    return stored;
  } } });
  expect(altered.text).toContain('A photo changed.');
  expect(requests).toHaveLength(0);
  expect(buffers[0].every(byte => !byte)).toBe(true);
  const next = setup();
  await next.take().run({ ...next.run, checkpoint: async () => next.controller.abort() });
  expect(next.requests).toHaveLength(0);
});

it('keeps all confirmed notes if the final text reply is interrupted, without sending any photo a second time', async () => {
  const { take, run, requests } = setup(11, n => n === 3 ? response('Unfinished', 'length') : undefined);
  const result = await take().run(run);
  expect(result.complete).toBe(false);
  expect(result.text).toContain('Confirmed notes for 11 of 11');
  expect(result.text).toContain('photo 11: Note for photo 11');
  expect(result.text).not.toContain('Unfinished');
  expect(requests).toHaveLength(3);
  expect(requests[2].settings.body).not.toContain('base64');
});

it('does not request a larger plan or truncate the question when notes exceed the final context', async () => {
  const { take, run, requests } = setup(200, n => response(JSON.stringify(Object.fromEntries(
    Array.from({ length: 10 }, (_, i) => ['photo ' + ((n - 1) * 10 + i + 1), '日'.repeat(365)])))));
  const result = await take().run(run);
  expect(result.text).toContain('context limit');
  expect(requests.length).toBeLessThan(20);
});
