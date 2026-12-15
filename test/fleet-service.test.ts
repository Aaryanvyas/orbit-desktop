import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { FleetService } from '../src/main/fleet/service';

vi.mock('electron', () => ({ safeStorage: {} }));

it('runs local workspace tasks against the fixed loopback servers without accessing a secret', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'orbit-fleet-'));
  const secrets = { read: vi.fn(), store: vi.fn(), forget: vi.fn() };
  const service = new FleetService({ directory, userData: directory, secrets });
  const requests: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    const call = { name: 'finish', arguments: JSON.stringify({ summary: 'Ready.' }) };
    const packet = { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-1', function: call }] } }], usage: { total_tokens: 42 } };
    return new Response('data: ' + JSON.stringify(packet) + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
  });
  try {
    await service.start();
    for (const provider of ['lmstudio', 'ollama']) {
      await service.createTask({ provider, workspace: directory, goal: 'Review notes', model: 'local' });
    }
    await vi.waitFor(() => expect(service.snapshot().tasks.filter(task => task.status === 'done')).toHaveLength(2), { timeout: 5000 });
    expect(requests.map(req => req.url).sort()).toEqual([
      'http://127.0.0.1:11434/v1/chat/completions', 'http://127.0.0.1:1234/v1/chat/completions',
    ]);
    for (const { init } of requests) {
      expect(new Headers(init.headers).has('authorization')).toBe(false);
      expect(JSON.parse(String(init.body)).tools).toContainEqual(expect.objectContaining({
        function: expect.objectContaining({ name: 'edit_file' }),
      }));
    }
    expect(service.snapshot().totals).toMatchObject({ keys: 0, requests: 2, tokens: 84 });
    expect(secrets.read).not.toHaveBeenCalled();
    expect(secrets.store).not.toHaveBeenCalled();
    expect(secrets.forget).not.toHaveBeenCalled();
  } finally {
    await service.dispose();
    vi.unstubAllGlobals();
    await rm(directory, { recursive: true, force: true });
  }
}, 10000);

it('rotates on Retry-After, receives a native question and returns the answer once', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'orbit-fleet-'));
  const keys = new Map<string, string>();
  const finished = vi.fn();
  const service = new FleetService({ directory, userData: directory, onFinished: finished, secrets: {
    store: async (id, value) => { keys.set(id, value); },
    read: async id => keys.get(id)!,
    forget: async id => { keys.delete(id); },
  } });
  const requests: RequestInit[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    requests.push(init);
    if (requests.length === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
    const call = requests.length === 2
      ? { name: 'ask_user', arguments: JSON.stringify({ question: 'Which file?' }) }
      : { name: 'finish', arguments: JSON.stringify({ summary: 'Reviewed.' }) };
    const data = { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-1', function: call }] } }] };
    return new Response('data: ' + JSON.stringify(data) + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
  });
  try {
    await service.start();
    await service.addKeys({ provider: 'openai', text: 'key-1\nkey-2' });
    await expect(service.createTask({ goal: 'Update a guide', provider: 'openai', model: 'demo', workspace: directory,
      autonomy: 'auto', confirmedWorkspace: join(directory, 'other') })).rejects.toThrow('Confirm automatic changes');
    const task = await service.createTask({ goal: 'Review a guide', provider: 'openai', model: 'demo', workspace: directory });
    await vi.waitFor(() => expect(service.snapshot().tasks[0].question).toBe('Which file?'), { timeout: 6500 });
    expect(requests[1].headers).not.toEqual(requests[0].headers);
    expect(service.snapshot().keys.filter(key => key.state === 'cooling')).toHaveLength(1);
    expect(JSON.parse(String(requests[1].body)).tools).toContainEqual(expect.objectContaining({
      function: expect.objectContaining({ name: 'ask_user' }),
    }));
    service.answer(task.id, 'guide.md');
    await vi.waitFor(() => expect(service.snapshot().tasks[0].status).toBe('done'), { timeout: 5000 });
    expect(String(requests[2].body).match(/guide\.md/g)).toHaveLength(1);
    expect(finished).toHaveBeenCalledTimes(1);
  } finally {
    await service.dispose();
    vi.unstubAllGlobals();
    await rm(directory, { recursive: true, force: true, maxRetries: 3 });
  }
}, 15000);
