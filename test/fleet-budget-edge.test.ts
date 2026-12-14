import { describe, expect, it } from 'vitest';
import { Fleet } from '../src/main/fleet/fleet';
import { KeyPool, fingerprintOf } from '../src/main/fleet/keys';
import { sanitizeTask } from '../src/main/fleet/store';
import { budgetFromHours, budgetRemainingMs, budgetUsedNote, fleetLimits, type FleetTask } from '../src/fleet-types';
import { formatBudget } from '../src/ui/fleet';

const goal = 'Review the logging module for dropped errors and list each one with a fix';
const hour = 3_600_000;
const minute = 60_000;

function setup() {
  const clock = { now: 5_000_000 };
  const pool = new KeyPool(() => clock.now);
  pool.add({ provider: 'openai', secretFingerprint: fingerprintOf('key-edge'), mask: '••••e', label: 'E' });
  const saved: FleetTask[] = [];
  const fleet = new Fleet({
    pool,
    stallMs: 100 * hour,
    clock: () => clock.now,
    persist: async task => { saved.push(task); },
    runTurn: request => new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(new Error('Cancelled.')))),
  });
  const tick = (ms: number) => { clock.now += ms; fleet.tick(); };
  return { clock, fleet, saved, tick };
}

describe('time budget input', () => {
  it('treats zero, negative zero and negative hours as no budget', () => {
    for (const hours of [0, -0, -1, -0.0001, -1e9]) expect(budgetFromHours(hours), String(hours)).toBeUndefined();
  });

  it('treats empty values as no budget', () => {
    expect(budgetFromHours(null)).toBeUndefined();
    expect(budgetFromHours('')).toBeUndefined();
  });

  it('refuses values that are not finite numbers', () => {
    for (const hours of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '1', true, {}, [], 1n])
      expect(() => budgetFromHours(hours), String(hours)).toThrow('Enter the time budget in hours.');
  });

  it('clamps huge and tiny values to the allowed range', () => {
    expect(budgetFromHours(Number.MAX_VALUE)).toBe(fleetLimits.maxBudgetHours * hour);
    expect(budgetFromHours(72.0001)).toBe(72 * hour);
    expect(budgetFromHours(Number.MIN_VALUE)).toBe(fleetLimits.minBudgetHours * hour);
    expect(budgetFromHours(0.1)).toBe(6 * minute);
    expect(budgetFromHours(72)).toBe(72 * hour);
  });

  it('always returns whole milliseconds', () => {
    for (const hours of [0.1, 0.3, 1 / 3, 2.7182818, 71.99999]) expect(Number.isInteger(budgetFromHours(hours))).toBe(true);
  });
});

describe('remaining budget', () => {
  it('has no remaining time when there is no budget or a zero budget', () => {
    expect(budgetRemainingMs({})).toBeUndefined();
    expect(budgetRemainingMs({ budgetMs: 0, budgetUsedMs: 0 })).toBeUndefined();
  });

  it('never goes below zero and treats missing used time as zero', () => {
    expect(budgetRemainingMs({ budgetMs: hour, budgetUsedMs: 5 * hour })).toBe(0);
    expect(budgetRemainingMs({ budgetMs: hour })).toBe(hour);
  });

  it('rounds partial minutes up and switches to hours at sixty minutes', () => {
    expect(formatBudget({ budgetMs: hour, budgetUsedMs: hour - 1 })).toBe('1 min left');
    expect(formatBudget({ budgetMs: hour, budgetUsedMs: hour - 59_000 })).toBe('1 min left');
    expect(formatBudget({ budgetMs: hour, budgetUsedMs: 1 })).toBe('1 h left');
    expect(formatBudget({ budgetMs: 2 * hour, budgetUsedMs: hour + 1 })).toBe('1 h left');
    expect(formatBudget({ budgetMs: 2 * hour, budgetUsedMs: hour + minute })).toBe('59 min left');
    expect(formatBudget({ budgetMs: 72 * hour, budgetUsedMs: 0 })).toBe('72 h left');
    expect(formatBudget({ budgetMs: 72 * hour, budgetUsedMs: 61 * minute })).toBe('70 h 59 min left');
    expect(formatBudget({ budgetMs: hour, budgetUsedMs: 2 * hour })).toBe('Time budget used');
  });
});

describe('fleet budget charging', () => {
  it('creates no budget for zero or negative hours and refuses NaN', () => {
    const env = setup();
    expect(env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 0 }).budgetMs).toBeUndefined();
    expect(env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: -3 })).not.toHaveProperty('budgetUsedMs');
    expect(() => env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: Number.NaN })).toThrow('Enter the time budget in hours.');
  });

  it('clamps a huge budget to 72 hours when the task is created', async () => {
    const env = setup();
    const task = env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 1e12 });
    expect(task.budgetMs).toBe(72 * hour);
    env.fleet.stop(task.id);
    await env.fleet.drain();
  });

  it('starts charging from the first tick, not from creation', async () => {
    const env = setup();
    const task = env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 1 });
    env.clock.now += 30 * minute;
    env.fleet.tick();
    expect(env.fleet.task(task.id)?.budgetUsedMs).toBe(0);
    env.tick(30_000);
    expect(env.fleet.task(task.id)?.budgetUsedMs).toBe(30_000);
    env.fleet.stop(task.id);
    await env.fleet.drain();
  });

  it('charges nothing when the clock goes backwards', async () => {
    const env = setup();
    const task = env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 1 });
    env.fleet.tick();
    env.tick(-10 * minute);
    expect(env.fleet.task(task.id)?.budgetUsedMs).toBe(0);
    env.tick(20_000);
    expect(env.fleet.task(task.id)?.budgetUsedMs).toBe(20_000);
    env.fleet.stop(task.id);
    await env.fleet.drain();
  });

  it('pauses exactly when the used time reaches the budget, not a tick before', async () => {
    const env = setup();
    const task = env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 0.1 });
    env.fleet.tick();
    for (let step = 0; step < 5; step++) env.tick(minute);
    env.tick(minute - 1);
    expect(env.fleet.task(task.id)?.status).toBe('running');
    expect(budgetRemainingMs(env.fleet.task(task.id)!)).toBe(1);
    env.tick(1);
    await env.fleet.drain();
    const paused = env.fleet.task(task.id)!;
    expect(paused.status).toBe('paused');
    expect(paused.healthNote).toBe(budgetUsedNote);
    expect(paused.budgetUsedMs).toBe(paused.budgetMs);
  });

  it('caps the used time at the budget when one late tick overshoots', async () => {
    const env = setup();
    const task = env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 0.1 });
    env.fleet.tick();
    for (let step = 0; step < 5; step++) env.tick(minute);
    env.tick(10 * hour);
    await env.fleet.drain();
    expect(env.fleet.task(task.id)?.budgetUsedMs).toBe(6 * minute);
    expect(formatBudget(env.fleet.task(task.id)!)).toBe('Time budget used');
  });

  it('does not charge a stopped task, and a stopped task keeps its used time', async () => {
    const env = setup();
    const task = env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 1 });
    env.fleet.tick();
    env.tick(minute);
    env.fleet.stop(task.id);
    await env.fleet.drain();
    const used = env.fleet.task(task.id)?.budgetUsedMs;
    env.tick(minute);
    env.tick(minute);
    expect(env.fleet.task(task.id)?.budgetUsedMs).toBe(used);
  });

  it('charges each budgeted task on its own', async () => {
    const env = setup();
    const short = env.fleet.create({ goal, provider: 'openai', model: 'm', budgetHours: 0.1 });
    const open = env.fleet.create({ goal, provider: 'openai', model: 'm' });
    env.fleet.tick();
    for (let step = 0; step < 6; step++) env.tick(minute);
    await env.fleet.drain();
    expect(env.fleet.task(short.id)?.status).toBe('paused');
    expect(env.fleet.task(open.id)?.status).not.toBe('paused');
    expect(env.fleet.task(open.id)?.budgetUsedMs).toBeUndefined();
    env.fleet.stop(open.id);
    await env.fleet.drain();
  });
});

describe('saved budgets', () => {
  const base = { id: 'edge-1', title: 'Edge', goal, provider: 'openai', model: 'm', status: 'paused', turns: [], createdAt: 1, updatedAt: 2, lastActivity: 3 };

  it('keeps budgets at the exact range limits', () => {
    expect(sanitizeTask({ ...base, budgetMs: 6 * minute })?.budgetMs).toBe(6 * minute);
    expect(sanitizeTask({ ...base, budgetMs: 72 * hour })?.budgetMs).toBe(72 * hour);
    expect(sanitizeTask({ ...base, budgetMs: 6 * minute - 1 })).not.toHaveProperty('budgetMs');
    expect(sanitizeTask({ ...base, budgetMs: 72 * hour + 1 })).not.toHaveProperty('budgetMs');
  });

  it('drops budgets that are not whole, finite numbers', () => {
    for (const budgetMs of [Number.NaN, Number.POSITIVE_INFINITY, 2.5 * hour + 0.5, '7200000', null])
      expect(sanitizeTask({ ...base, budgetMs }), String(budgetMs)).not.toHaveProperty('budgetMs');
  });

  it('resets used time that is negative, fractional or not a number', () => {
    for (const budgetUsedMs of [-5, 1.5, Number.NaN, 'lots', undefined])
      expect(sanitizeTask({ ...base, budgetMs: hour, budgetUsedMs })?.budgetUsedMs, String(budgetUsedMs)).toBe(0);
  });
});
