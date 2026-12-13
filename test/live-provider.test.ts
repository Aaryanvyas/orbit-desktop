import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { presets, type Connection } from '../src/shared';
import { listModels, streamChat } from '../src/main/provider';
import { toolDefinitions } from '../src/main/tools';
import { FleetService } from '../src/main/fleet/service';

vi.mock('electron', () => ({ safeStorage: {} }));

// Explicit opt-in. Only the built-in HTTPS destinations can receive a credential.
const cases = [
  ['lmstudio', '', 'orbit-qa'],
  ['google', 'ORBIT_GEMINI_KEY_01', 'gemini-2.5-flash'],
  ['openai', 'OPENAI_API_KEY', 'gpt-4.1-mini'],
  ['anthropic', 'ANTHROPIC_API_KEY', 'claude-sonnet-4-5'],
  ['openrouter', 'OPENROUTER_API_KEY', 'openai/gpt-4.1-mini'],
] as const;
for (const [kind, variable, model] of cases) {
  describe.skipIf(process.env.ORBIT_VERIFY !== kind || (!!variable && !process.env[variable]))(kind, () => {
    const connection: Connection = { kind, name: kind, model: process.env.ORBIT_TEST_MODEL || model, id: 'live', url: presets[kind].url };
    it.runIf(kind === 'google')('lists compatible models', async () => {
      const models = await listModels(connection, process.env[variable]);
      console.info(models.filter(name => /^((models\/)?gemini-)[0-9].*flash/.test(name)).slice(0, 12));
      expect(models.length).toBeGreaterThan(0);
    });
    for (const mode of ['chat', 'plan', 'act'] as const) {
      it('streams ' + mode, async () => {
        const prompt = mode === 'chat' ? 'What is 15 plus 4? Reply with digits only.' : 'Call list_files once with path ".". Do not explain.';
        let chunks = 0;
        let thoughts = 0;
        const result = await streamChat(connection, process.env[variable], [{ id: '1', role: 'user', text: prompt }],
          AbortSignal.timeout(30000), () => chunks++, undefined, toolDefinitions(mode, 5), () => thoughts++);
        if (mode === 'chat') expect(chunks).toBeGreaterThan(0);
        else expect(result.calls[0]?.name).toBe('list_files');
        console.info(kind, mode, { chunks, thoughts, calls: result.calls.length });
      }, 35000);
    }
    it('completes a one-turn task through the pool', async () => {
      const directory = await mkdtemp(join(tmpdir(), 'orbit-provider-'));
      const keys = new Map<string, string>();
      const service = new FleetService({ directory, userData: directory, secrets: {
        store: async (id, value) => { keys.set(id, value); }, read: async id => keys.get(id)!, forget: async id => { keys.delete(id); },
      } });
      try {
        await service.start();
        const provider = kind === 'lmstudio' ? 'custom' : kind;
        await service.addKeys({ provider, text: variable ? process.env[variable] : 'key-1', baseUrl: connection.url });
        await service.createTask({ goal: 'Reply with just STATUS: DONE', provider, model: connection.model, maxTurns: 1 });
        await vi.waitFor(() => expect(service.snapshot().tasks[0]?.status).toBe('done'), { timeout: 25000, interval: 500 });
      } finally {
        await service.dispose();
        await rm(directory, { recursive: true, force: true });
      }
    }, 40000);
  });
}
