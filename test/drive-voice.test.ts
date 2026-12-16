import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { decodeLanguages, PushToTalk } from '../src/main/drive/voice';
import type { Connection } from '../src/shared';

vi.mock('node:child_process', () => ({ spawn: vi.fn(), execFile: vi.fn() }));
const connection: Connection = { id: 'fixture', name: 'Fixture', kind: 'custom', model: 'test', url: 'https://example.invalid/v1' };
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks(); vi.useRealTimers(); });

const cloud = { source: 'service', model: 'fixture' };

function fixture() {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn() });
  vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>);
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response(JSON.stringify({ text: 'Click plus' }), { headers: { 'content-type': 'application/json' } }));
  const voice = new PushToTalk();
  const start = async () => {
    const held = voice.hold(true, connection, cloud);
    child.stdout.write('{"ready":true}\n{"listening":true}\n');
    await held;
  };
  const finish = async (text = 'Click plus') => {
    const result = voice.release();
    const wav = Buffer.alloc(100);
    wav.write('RIFF');
    wav.write('WAVE', 8);
    child.stdout.write(JSON.stringify({ text, wav: wav.toString('base64') }) + '\n');
    return result;
  };
  return { voice, child, start, finish, fetcher };
}

it('does not open a microphone when off or using an unsupported provider', () => {
  const { voice } = fixture();
  expect(() => voice.hold(false, connection, cloud)).toThrow();
  expect(() => voice.hold(true, { ...connection, kind: 'ollama' }, cloud)).toThrow();
  expect(() => voice.hold(true, connection, { ...cloud, model: 'invalid\nmodel' })).toThrow();
  expect(spawn).not.toHaveBeenCalled();
});

it('cancels before microphone readiness, and ignores delayed events', async () => {
  const { voice, child, fetcher } = fixture();
  const held = voice.hold(true, connection, cloud);
  await Promise.all([expect(voice.release()).rejects.toThrow(), expect(held).rejects.toThrow()]);
  child.stdout.write('{"ready":true}\n');
  expect(child.stdin.read()).toBeNull();
  expect(child.kill).toHaveBeenCalledOnce();
  expect(fetcher).not.toHaveBeenCalled();
});

it('sends one reviewed phrase only on a separate request to the bound transcription endpoint', async () => {
  const { voice, child, start, finish, fetcher } = fixture();
  await start();
  expect(await finish()).toBe('Click plus');
  expect(child.stdin.read().toString()).toBe('hold\nrelease\n');
  expect(child.kill).toHaveBeenCalledOnce();
  expect(fetcher).not.toHaveBeenCalled();
  const read = vi.fn();
  expect(await voice.send(connection, read)).toBe('Click plus');
  expect(read).not.toHaveBeenCalled();
  expect(fetcher.mock.calls[0][0]).toBe(connection.url + '/audio/transcriptions');
  const init = fetcher.mock.calls[0][1]!;
  expect(init.redirect).toBe('error');
  expect((init.body as FormData).get('model')).toBe('fixture');
  expect((init.body as FormData).get('file')).toBeInstanceOf(Blob);
  await expect(voice.send(connection, read)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledOnce();
  expect(voice.busy).toBe(false);
});

it('discards sensitive, expired and mismatched clips before any upload', async () => {
  vi.useFakeTimers();
  for (const scenario of ['private', 'expired', 'changed', 'discard']) {
    const { voice, start, finish, fetcher } = fixture();
    await start();
    if (scenario === 'private') await expect(finish('Enter password')).rejects.toThrow();
    else await finish();
    if (scenario === 'expired') vi.advanceTimersByTime(30001);
    if (scenario === 'discard') voice.discard();
    const current = scenario === 'changed' ? { ...connection, url: 'https://elsewhere.invalid' } : connection;
    await expect(voice.send(current, vi.fn())).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    expect(voice.busy).toBe(false);
    fetcher.mockRestore();
  }
});

it('aborts on timeout and ignores a provider response after cancellation', async () => {
  vi.useFakeTimers();
  const { voice, start, child, fetcher } = fixture();
  await start();
  vi.advanceTimersByTime(12001);
  expect(child.kill).toHaveBeenCalled();
  expect(voice.busy).toBe(false);
  fetcher.mockRestore();
  const second = fixture();
  await second.start();
  await second.finish();
  const sending = second.voice.send(connection, vi.fn());
  second.voice.discard();
  await expect(sending).rejects.toThrow();
  expect(second.fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
});

it('rejects provider text containing commands or sensitive instructions', async () => {
  const { voice, fetcher, start, finish } = fixture();
  await start();
  await finish();
  fetcher.mockResolvedValueOnce(Response.json({ text: 'click 1\nclick 2' }));
  await expect(voice.send(connection, vi.fn())).rejects.toThrow();
  expect(voice.busy).toBe(false);
});

it('uses Windows speech without a model key, returning only reviewed local text', async () => {
  const { voice, child, fetcher } = fixture();
  const ready = voice.hold(true, undefined, { source: 'pc', language: 'fr-CA' });
  expect(spawn).toHaveBeenCalledWith(expect.stringContaining('OrbitDrive.exe'), ['--talk-local', 'fr-CA'], expect.anything());
  child.stdout.write('{"ready":true}\n{"listening":true}\n');
  await ready;
  const review = voice.release();
  child.stdout.write(JSON.stringify({ text: 'Sélectionner la première option' }) + '\n');
  expect(await review).toBe('Sélectionner la première option');
  const readKey = vi.fn();
  await expect(voice.send(connection, readKey)).rejects.toThrow();
  expect(readKey).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
  expect(voice.use()).toBe('Sélectionner la première option');
  expect(voice.busy).toBe(false);
  expect(() => voice.use()).toThrow();
});

it('rejects extra data in local speech and cannot convert it to a cloud clip', async () => {
  const { voice, child, fetcher } = fixture();
  expect(() => voice.hold(true, undefined, { source: 'pc', language: 'fr/unknown' })).toThrow();
  const ready = voice.hold(true, connection, { source: 'pc', language: '' });
  child.stdout.write('{"ready":true}\n{"listening":true}\n');
  await ready;
  const review = voice.release();
  child.stdout.write('{"text":"Click plus","wav":"demo"}\n');
  await expect(review).rejects.toThrow();
  await expect(voice.send(connection, vi.fn())).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
  expect(() => voice.use()).toThrow();
});

it('clears the local transcript after timeout or discard', async () => {
  vi.useFakeTimers();
  for (const timeout of [false, true]) {
    const { voice, child, fetcher } = fixture();
    const ready = voice.hold(true, undefined, { source: 'pc', language: 'ja-JP' });
    child.stdout.write('{"ready":true}\n{"listening":true}\n');
    await ready;
    const review = voice.release();
    child.stdout.write(JSON.stringify({ text: '設定を開く' }) + '\n');
    expect(await review).toBe('設定を開く');
    if (timeout) vi.advanceTimersByTime(30001);
    else voice.discard();
    expect(() => voice.use()).toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockRestore();
  }
});

it('lists only bounded installed Windows language identifiers', () => {
  expect(decodeLanguages('{"languages":["fr-CA","ja-JP","fr-CA","en-US"]}')).toEqual(['en-US', 'fr-CA', 'ja-JP']);
  expect(decodeLanguages('{"languages":[]}')).toEqual([]);
  for (const output of ['none', '{"languages":"en-US"}', '{"languages":[1]}', '{"languages":["fr/CA"]}', '{"languages":[" "]}' ])
    expect(() => decodeLanguages(output)).toThrow();
});
