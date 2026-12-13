import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { FleetService } from '../src/main/fleet/service';

vi.mock('electron', () => ({ safeStorage: {} }));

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
