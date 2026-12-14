import { describe, expect, it } from 'vitest';
import { Fleet, type TurnRequest } from '../src/main/fleet/fleet';
import { KeyPool, fingerprintOf } from '../src/main/fleet/keys';
import { sanitizeTask } from '../src/main/fleet/store';
import { budgetFromHours, budgetRemainingMs, type FleetTask } from '../src/fleet-types';
import { formatBudget } from '../src/ui/fleet';

const goal = 'Audit the billing service for retry bugs and write the findings to a markdown report';
const hour = 3_600_000;

function setup() {
  const clock = { now: 1_000_000 };
  const pool = new KeyPool(() => clock.now);
  pool.add({ provider: 'openai', secretFingerprint: fingerprintOf('key-0'), mask: '••••0', label: 'K0' });
  const saved: FleetTask[] = [];
  const requests: TurnRequest[] = [];
  const fleet = new Fleet({
    pool,
    stallMs: 100 * hour,
    clock: () => clock.now,
    persist: async task => { saved.push(task); },
    // A turn that only ends when it is cancelled, so the task stays running.
    runTurn: request => {
      requests.push(request);
      return new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(new Error('Cancelled.'))));
    },
  });
  /** Advance the clock in steps the scheduler would see. */
  function advance(ms: number, step = 30_000) {
    for (let done = 0; done < ms; done += step) {
      clock.now += Math.min(step, ms - done);
      fleet.tick();
    }
  }
  return { clock, fleet, saved, requests, advance };
}

describe('fleet time budget', () => {
  it('has no budget by default and keeps running', async () => {
    const env = setup();
    const task = env.fleet.create({ goal, provider: 'openai', model: 'm' });
    expect(task.budgetMs).toBeUndefined();
    env.fleet.tick();
    env.advance(3 * hour, 60_000);
    expect(env.fleet.task(task.id)?.status).toBe('running');
    env.fleet.stop(task.id);
    await env.fleet.drain();
  });

  it('pauses with a plain note when the budget is used, then Resume grants a fresh budget', async () => {
    const env = setup();
    const task = env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 0.1 });
    expect(task.budgetMs).toBe(0.1 * hour);
    expect(task.budgetUsedMs).toBe(0);
    env.fleet.tick();
    expect(env.fleet.task(task.id)?.status).toBe('running');

    env.advance(5 * 60_000);
    const midway = env.fleet.snapshot().tasks[0];
    expect(midway.status).toBe('running');
    expect(budgetRemainingMs(midway)).toBe(60_000);

    env.advance(60_000);
    await env.fleet.drain();
    const paused = env.fleet.task(task.id)!;
    expect(paused.status).toBe('paused');
    expect(paused.healthNote).toBe('Time budget used.');
    expect(paused.budgetUsedMs).toBe(paused.budgetMs);
    expect(env.requests[0].signal.aborted).toBe(true);
    expect(env.saved.at(-1)?.status).toBe('paused');

    // Paused time does not count.
    env.advance(hour, 60_000);
    expect(env.fleet.task(task.id)?.budgetUsedMs).toBe(0.1 * hour);

    env.fleet.resume(task.id);
    const resumed = env.fleet.task(task.id)!;
    expect(resumed.status).toBe('queued');
    expect(resumed.healthNote).toBe('');
    expect(resumed.budgetUsedMs).toBe(0);
    env.fleet.tick();
    expect(env.fleet.task(task.id)?.status).toBe('running');
    env.advance(5 * 60_000);
    expect(env.fleet.task(task.id)?.status).toBe('running');
    env.fleet.stop(task.id);
    await env.fleet.drain();
  });

  it('counts at most one minute for a late tick, such as after sleep', async () => {
    const env = setup();
    const task = env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 1 });
    env.fleet.tick();
    env.clock.now += 10 * hour;
    env.fleet.tick();
    expect(env.fleet.task(task.id)?.status).toBe('running');
    expect(env.fleet.task(task.id)?.budgetUsedMs).toBe(60_000);
    env.fleet.stop(task.id);
    await env.fleet.drain();
  });

  it('clamps the budget to 0.1 to 72 hours and treats zero as no budget', () => {
    expect(budgetFromHours(undefined)).toBeUndefined();
    expect(budgetFromHours(0)).toBeUndefined();
    expect(budgetFromHours(0.01)).toBe(0.1 * hour);
    expect(budgetFromHours(500)).toBe(72 * hour);
    expect(budgetFromHours(2.5)).toBe(2.5 * hour);
    expect(() => budgetFromHours(Number.NaN)).toThrow();
    expect(() => budgetFromHours('3')).toThrow();
  });

  it('keeps a saved budget and drops one out of range', () => {
    const base = { id: 'abc-123', title: 'Audit', goal, provider: 'openai', model: 'm', status: 'paused', turns: [], createdAt: 1, updatedAt: 2, lastActivity: 3 };
    const kept = sanitizeTask({ ...base, budgetMs: 2 * hour, budgetUsedMs: 5 * hour });
    expect(kept?.budgetMs).toBe(2 * hour);
    expect(kept?.budgetUsedMs).toBe(2 * hour);
    expect(sanitizeTask({ ...base, budgetMs: 100 * hour })?.budgetMs).toBeUndefined();
    expect(sanitizeTask({ ...base, budgetMs: -1 })?.budgetMs).toBeUndefined();
    expect(sanitizeTask(base)).not.toHaveProperty('budgetMs');
  });

  it('shows the remaining budget in plain words', () => {
    expect(formatBudget({})).toBe('');
    expect(formatBudget({ budgetMs: 2 * hour, budgetUsedMs: 40 * 60_000 })).toBe('1 h 20 min left');
    expect(formatBudget({ budgetMs: 2 * hour, budgetUsedMs: 0 })).toBe('2 h left');
    expect(formatBudget({ budgetMs: 0.1 * hour, budgetUsedMs: 90_000 })).toBe('5 min left');
    expect(formatBudget({ budgetMs: hour, budgetUsedMs: hour })).toBe('Time budget used');
  });
});
