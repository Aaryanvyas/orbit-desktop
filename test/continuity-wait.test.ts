import { describe, expect, it } from 'vitest';
import { pauseFor } from '../src/main/continuity';

describe('pauseFor', () => {
  it('waits for the full delay when nothing stops it', async () => {
    const started = Date.now();
    await pauseFor(40, new AbortController().signal);
    expect(Date.now() - started).toBeGreaterThanOrEqual(35);
  });

  it('returns at once when the owner stops during the wait', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const done = pauseFor(60_000, controller.signal);
    controller.abort();
    await done;
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('returns at once when the signal was already stopped', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(pauseFor(60_000, controller.signal)).resolves.toBeUndefined();
  });
});
