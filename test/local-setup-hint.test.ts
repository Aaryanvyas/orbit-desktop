import { afterEach, expect, it, vi } from 'vitest';
import { firstLocalServer } from '../src/ui/onboarding';
import { probeLocalModels, streamChat } from '../src/main/provider';
import { presets } from '../src/shared';

afterEach(() => vi.unstubAllGlobals());

it('keeps setup usable with neither server or one empty catalog', async () => {
  expect(await firstLocalServer(async () => { throw Error('unreachable'); })).toBeUndefined();
  expect(await firstLocalServer(async kind => kind === 'ollama' ? { ok: false } : { ok: true, value: [] })).toBe('lmstudio');
  expect(await firstLocalServer(async kind => ({ ok: true, value: kind === 'ollama' ? [] : ['chat'] }))).toBe('lmstudio');
});

for (const kind of ['lmstudio', 'ollama'] as const) {
  it('detects and streams with only ' + kind + ' on loopback', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      const url = new URL(input);
      expect(url.hostname).toBe('127.0.0.1');
      expect(new Headers(init.headers).has('authorization')).toBe(false);
      expect(init.redirect).toBe('error');
      calls.push(init.method + ' ' + url.pathname);
      if (url.port !== new URL(presets[kind].url).port) throw Error('offline');
      if (init.method === 'GET') return Response.json(kind === 'ollama' ? { models: [{ name: 'loaded' }] } : { data: [{ id: 'loaded' }] });
      expect(JSON.parse(String(init.body))).toMatchObject({ model: 'loaded', stream: true });
      return new Response('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    });
    const detected = await firstLocalServer(async service => ({ ok: true, value: await probeLocalModels(service) }));
    expect(detected).toBe(kind);
    expect(calls.sort()).toEqual(['GET /api/tags', 'GET /v1/models']);
    const parts: string[] = [];
    const result = await streamChat({ id: 'local', kind, name: kind, url: '', model: 'loaded' }, undefined,
      [{ id: 'u', role: 'user', text: 'Hi' }], AbortSignal.timeout(1000), text => parts.push(text));
    expect(result.content).toBe('Hi');
    expect(parts).toEqual(['Hi']);
    expect(calls.at(-1)).toBe('POST /v1/chat/completions');
  });
}
