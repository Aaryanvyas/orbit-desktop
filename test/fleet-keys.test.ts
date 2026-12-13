import { describe, expect, it } from 'vitest';
import { KeyPool, classifyStatus, fingerprintOf, parseKeyLines, retryAfterMs } from '../src/main/fleet/keys';

function poolWith(count: number, provider: 'openai' | 'google' = 'openai', clock = { now: 1_000_000 }) {
  const pool = new KeyPool(() => clock.now);
  for (let index = 0; index < count; index++) {
    pool.add({ provider, secretFingerprint: fingerprintOf(`secret-${provider}-${index}`), mask: `••••${index}`, label: `K${index}` });
  }
  return { pool, clock };
}

describe('key pool', () => {
  it('parses pasted keys, skipping blanks and duplicates and rejecting malformed lines', () => {
    const parsed = parseKeyLines('sk-one\n\n  sk-two  \nsk-one\nhttps://example.com/key\nbad key\n' + 'x'.repeat(600));
    expect(parsed.keys).toEqual(['sk-one', 'sk-two']);
    expect(parsed.rejected).toBe(3);
  });

  it('refuses duplicate secrets by fingerprint and caps the pool at 50 keys', () => {
    const { pool } = poolWith(0);
    pool.add({ provider: 'openai', secretFingerprint: fingerprintOf('same'), mask: '••••same' });
    expect(() => pool.add({ provider: 'openai', secretFingerprint: fingerprintOf('same'), mask: '••••same' })).toThrow(/already/);
    const full = poolWith(50).pool;
    expect(() => full.add({ provider: 'openai', secretFingerprint: fingerprintOf('extra'), mask: '••••xtra' })).toThrow(/50/);
  });

  it('spreads work across keys by taking the least-used free key first', () => {
    const { pool } = poolWith(3);
    const first = pool.lease('openai');
    expect(first?.key.label).toBe('K0');
    pool.settle(first!, { kind: 'ok', tokens: 100 });
    const second = pool.lease('openai');
    expect(second?.key.label).toBe('K1');
    pool.settle(second!, { kind: 'ok', tokens: 10 });
    const third = pool.lease('openai');
    expect(third?.key.label).toBe('K2');
    const fourth = pool.lease('openai');
    expect(fourth?.key.label).toBe('K0');
    expect(pool.lease('openai')?.key.label).toBe('K1');
    expect(pool.lease('openai')).toBeUndefined();
  });

  it('never hands the same key to two leases at once', () => {
    const { pool } = poolWith(1);
    const lease = pool.lease('any');
    expect(lease?.key.state).toBe('busy');
    expect(pool.lease('any')).toBeUndefined();
    pool.settle(lease!, { kind: 'released' });
    expect(pool.lease('any')).toBeDefined();
  });

  it('only leases keys for the requested provider unless the task accepts any', () => {
    const pool = new KeyPool(() => 0);
    pool.add({ provider: 'google', secretFingerprint: fingerprintOf('g'), mask: '••••g' });
    expect(pool.lease('openai')).toBeUndefined();
    expect(pool.lease('any')?.key.provider).toBe('google');
  });

  it('cools a key down after a rate limit using Retry-After, then frees it', () => {
    const clock = { now: 0 };
    const { pool } = poolWith(1, 'openai', clock);
    const lease = pool.lease('openai')!;
    pool.settle(lease, classifyStatus(429, '12', 0));
    expect(pool.list()[0].state).toBe('cooling');
    expect(pool.list()[0].rateLimits).toBe(1);
    expect(pool.lease('openai')).toBeUndefined();
    expect(pool.nextFreeAt('openai')).toBe(12_000 + clock.now);
    clock.now = 12_000;
    expect(pool.lease('openai')).toBeDefined();
  });

  it('backs off exponentially on repeated rate limits without a header', () => {
    const clock = { now: 0 };
    const { pool } = poolWith(1, 'openai', clock);
    const first = pool.lease('openai')!;
    pool.settle(first, { kind: 'rate-limited' });
    const firstUntil = pool.list()[0].cooldownUntil!;
    clock.now = firstUntil;
    const second = pool.lease('openai')!;
    pool.settle(second, { kind: 'rate-limited' });
    const secondWait = pool.list()[0].cooldownUntil! - clock.now;
    expect(firstUntil).toBe(30_000);
    expect(secondWait).toBe(60_000);
  });

  it('turns a key off when the provider rejects it, and keeps the reason', () => {
    const { pool } = poolWith(2);
    const lease = pool.lease('openai')!;
    pool.settle(lease, classifyStatus(401));
    const key = pool.list().find(item => item.id === lease.key.id)!;
    expect(key.enabled).toBe(false);
    expect(key.state).toBe('disabled');
    expect(key.disabledReason).toMatch(/rejected/);
    expect(pool.lease('openai')?.key.id).not.toBe(lease.key.id);
    pool.setEnabled(lease.key.id, true);
    expect(pool.list().find(item => item.id === lease.key.id)?.enabled).toBe(true);
  });

  it('counts tokens and requests only for successful calls', () => {
    const { pool } = poolWith(1);
    pool.settle(pool.lease('openai')!, { kind: 'ok', tokens: 250 });
    pool.settle(pool.lease('openai')!, { kind: 'failed' });
    const key = pool.list()[0];
    expect(key.requests).toBe(1);
    expect(key.tokens).toBe(250);
    expect(key.failures).toBe(1);
  });

  it('will not remove a key while a request is using it', () => {
    const { pool } = poolWith(1);
    const lease = pool.lease('openai')!;
    expect(() => pool.remove(lease.key.id)).toThrow(/Stop the task/);
    pool.settle(lease, { kind: 'released' });
    expect(pool.remove(lease.key.id)).toBe(true);
  });

  it('parses Retry-After as seconds or as a date, and ignores nonsense', () => {
    const now = Date.parse('2026-12-12T10:00:00Z');
    expect(retryAfterMs('5', now)).toBe(5000);
    expect(retryAfterMs(new Date(now + 9000).toUTCString(), now)).toBe(9000);
    expect(retryAfterMs('soon', now)).toBeUndefined();
    expect(retryAfterMs(undefined, now)).toBeUndefined();
    expect(retryAfterMs('999999', now)).toBe(60 * 60_000);
  });

  it('never stores the secret, only a fingerprint and a mask', () => {
    const { pool } = poolWith(1);
    const serialized = JSON.stringify(pool.records());
    expect(serialized).not.toContain('secret-openai-0');
    expect(fingerprintOf('abc')).toHaveLength(24);
  });
});
