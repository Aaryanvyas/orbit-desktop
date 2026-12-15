import { describe, expect, it } from 'vitest';
import { Fleet, turnLimitOf } from '../src/main/fleet/fleet';
import { KeyPool, fingerprintOf } from '../src/main/fleet/keys';

const longReply = 'Traced the retry policy through the billing service and recorded the findings. Next, review the refund path.';

function setup() {
  const clock = { now: 1_000_000 };
  const pool = new KeyPool(() => clock.now);
  pool.add({ provider: 'openai', secretFingerprint: fingerprintOf('key-0'), mask: '••••0', label: 'K0' });
  const fleet = new Fleet({
    pool,
    clock: () => clock.now,
    runTurn: async () => ({ text: longReply + '\nSTATUS: CONTINUE', tokens: 10 }),
  });
  return fleet;
}

describe('Fleet turn limit', () => {
  it('keeps the limit the owner set when Resume grants more turns', async () => {
    const fleet = setup();
    const task = fleet.create({ goal: 'Trace the refund path', provider: 'openai', model: 'm', autonomy: 'review', maxTurns: 1 });
    fleet.tick();
    await fleet.drain();

    expect(task.status).toBe('needs-attention');
    expect(task.error).toBe('Reached the limit of 1 turn. Resume to continue.');

    fleet.resume(task.id);
    expect(task.maxTurns).toBe(1);
    expect(task.turnGrant).toBe(20);
    expect(turnLimitOf(task)).toBe(21);

    fleet.tick();
    await fleet.drain();
    expect(task.turns).toHaveLength(2);
    expect(task.maxTurns).toBe(1);
  });

  it('does not grant turns while the limit has not been reached', () => {
    const fleet = setup();
    const task = fleet.create({ goal: 'Trace the refund path', provider: 'openai', model: 'm', autonomy: 'review', maxTurns: 5 });
    task.status = 'paused';
    fleet.resume(task.id);
    expect(task.maxTurns).toBe(5);
    expect(task.turnGrant).toBeUndefined();
  });

  it('caps the effective limit at the app-wide maximum', () => {
    expect(turnLimitOf({ maxTurns: 195, turnGrant: 50 })).toBe(200);
    expect(turnLimitOf({ maxTurns: 40 })).toBe(40);
  });
});
