import { afterEach, expect, it, vi } from 'vitest';
import { listModels, sendSetupTest, streamChat } from '../src/main/provider';
import { presets, type Connection } from '../src/shared';
import { pooledProviders } from '../src/main/fleet/service';
import { setupProblem } from '../src/ui/onboarding';

afterEach(() => vi.unstubAllGlobals());

const routes = [
  ['mistral', 'https://api.mistral.ai/v1'],
  ['groq', 'https://api.groq.com/openai/v1'],
  ['deepseek', 'https://api.deepseek.com'],
] as const;

for (const [kind, base] of routes) {
  it('tests ' + kind + ' with the model its own catalog returned', async () => {
    const connection: Connection = { kind, id: 'test', name: presets[kind].label, model: '', url: 'https://wrong.invalid' };
    const credential = crypto.randomUUID();
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      expect(init.redirect).toBe('error');
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer ' + credential);
      if (url === base + '/models' && init.method === 'GET')
        return Response.json({ data: [{ id: 'listed-model' }] });
      expect(url).toBe(base + '/chat/completions');
      expect(init.method).toBe('POST');
      expect(JSON.parse(String(init.body))).toMatchObject({ model: 'listed-model', stream: true });
      return new Response('data: {"choices":[{"delta":{"content":"It "}}]}\n\ndata: {"choices":[{"delta":{"content":"works."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } });
    });
    vi.stubGlobal('fetch', fetcher);
    const [model] = await listModels(connection, credential);
    expect(model).toBe('listed-model');
    expect(setupProblem({ ...connection, model }, '', [model])?.field).toBe('key');
    expect(await sendSetupTest({ ...connection, model }, credential)).toBe('It works.');
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(pooledProviders).toContain(kind);
  });
}

it.each([false, true])('does not quietly use a hosted agent with its own tools (search: %s)', async webSearch => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  const connection: Connection = { kind: 'groq', id: 'test', name: 'Groq', model: 'groq/compound-mini', url: '', webSearch };
  await expect(streamChat(connection, undefined, [{ role: 'user', id: 'u', text: 'Hello' }], AbortSignal.timeout(1000), () => {})).rejects.toThrow(/search/);
  expect(fetcher).not.toHaveBeenCalled();
});
