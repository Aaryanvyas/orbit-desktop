import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FleetTask } from '../src/fleet-types';
import { FleetStore } from '../src/main/fleet/store';
import { fingerprintOf } from '../src/main/fleet/keys';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'orbit-fleet-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function task(overrides: Partial<FleetTask> = {}): FleetTask {
  return {
    id: 'task-1', title: 'Audit', goal: 'Audit the billing service', provider: 'openai', model: 'model-a', autonomy: 'review' as const,
    maxTurns: 40, status: 'queued', health: 'healthy', healthNote: '', checkpoint: 'Done: parsed logs.',
    turns: [{ index: 1, at: 10, keyLabel: 'OpenAI 1', nudge: 'Begin', status: 'done', text: 'Reply', tokens: 12 }],
    interventions: 0, stalls: 0, consecutiveErrors: 0, pendingNudge: 'Continue', createdAt: 1, updatedAt: 2, lastActivity: 3,
    ...overrides,
  };
}

describe('fleet store', () => {
  it('round-trips tasks and the key pool without any secret text', async () => {
    const store = new FleetStore(dir);
    await store.saveTask(task());
    await store.savePool({
      concurrency: 12,
      keys: [{
        id: 'key-1', provider: 'openai', label: 'OpenAI 1', mask: '••••1234', fingerprint: fingerprintOf('sk-secret-value-1234'),
        enabled: true, requests: 4, tokens: 900, rateLimits: 1, failures: 0,
      }],
    });

    const loaded = await new FleetStore(dir).loadTasks();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].turns[0].text).toBe('Reply');
    expect(loaded[0].checkpoint).toBe('Done: parsed logs.');

    const pool = await store.loadPool();
    expect(pool?.concurrency).toBe(12);
    expect(pool?.keys[0].requests).toBe(4);

    const raw = await readFile(join(dir, 'fleet', 'pool.json'), 'utf8');
    expect(raw).not.toContain('sk-secret-value');
  });

  it('resumes tasks that were running when Orbit closed, but keeps queued ones paused', async () => {
    const store = new FleetStore(dir);
    await store.saveTask(task({ status: 'running', health: 'stalled' }));
    const [loaded] = await new FleetStore(dir).loadTasks();
    expect(loaded.status).toBe('queued');
    expect(loaded.healthNote).toMatch(/continuing/i);
    await new FleetStore(dir).saveTask(task({ status: 'queued' }));
    const [kept] = await new FleetStore(dir).loadTasks();
    expect(kept.status).toBe('paused');
  });

  it('skips damaged files and keeps the rest of the fleet', async () => {
    const store = new FleetStore(dir);
    await store.saveTask(task({ id: 'good-1' }));
    await mkdir(join(dir, 'fleet', 'tasks'), { recursive: true });
    await writeFile(join(dir, 'fleet', 'tasks', 'broken.json'), '{ not json', 'utf8');
    await writeFile(join(dir, 'fleet', 'tasks', 'notes.txt'), 'ignore me', 'utf8');
    const loaded = await new FleetStore(dir).loadTasks();
    expect(loaded.map(item => item.id)).toEqual(['good-1']);
  });

  it('deletes a task file and refuses unsafe ids', async () => {
    const store = new FleetStore(dir);
    await store.saveTask(task({ id: 'to-delete' }));
    await store.deleteTask('../../escape');
    await store.deleteTask('to-delete');
    expect(await readdir(join(dir, 'fleet', 'tasks'))).toEqual([]);
  });

  it('ignores a pool file with the wrong shape', async () => {
    await mkdir(join(dir, 'fleet'), { recursive: true });
    await writeFile(join(dir, 'fleet', 'pool.json'), JSON.stringify({ keys: [{ id: 'x', provider: 'mystery' }] }), 'utf8');
    const pool = await new FleetStore(dir).loadPool();
    expect(pool?.keys).toEqual([]);
  });
});
