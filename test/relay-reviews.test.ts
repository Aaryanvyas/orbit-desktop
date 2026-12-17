import { afterEach, expect, it, vi } from 'vitest';
import { relayTarget, type RelayPreview, type RelayReview, type RelayRoute } from '../src/relay';
import { defaultData } from '../src/main/history-codec';
import { RelayReviews } from '../src/main/relay-reviews';
import type { Connection } from '../src/shared';

const connections: Connection[] = ['First', 'Second'].map(name =>
  ({ id: name, name, kind: 'custom', model: 'text', url: 'https://' + name.toLowerCase() + '.example/v1' }));
const route: RelayRoute = { enabled: true, order: connections.map(item => relayTarget(item)!), carry: 'balanced' };
const preview: RelayPreview = { from: route.order[0], to: route.order[1], carry: 'balanced', reason: 'Busy', continuing: false,
  messages: [{ role: 'user', text: 'Example question' }], system: 'Example', carried: 10, full: 20, summarized: 2 };
function setup() {
  const post = vi.fn<(_?: RelayReview) => boolean>(() => true);
  const gate = new RelayReviews(post);
  const stop = new AbortController();
  const open = () => gate.access('chat', vi.fn())!.review(preview, stop.signal);
  const token = () => post.mock.lastCall![0]!.token;
  return { gate, post, stop, open, token };
}
afterEach(() => vi.useRealTimers());

it('only the current one-use token and a strict boolean can approve one desktop request', async () => {
  const { gate, open, post, token } = setup();
  const first = open();
  expect(post.mock.calls[0][0]).toMatchObject({ chat: 'chat', share: preview });
  const old = token();
  gate.decide('unrelated', true);
  expect(await open()).toBe(false);
  gate.decide(old, 'yes');
  expect(await first).toBe(false);
  expect(post).toHaveBeenLastCalledWith();
  const next = open();
  expect(token()).not.toBe(old);
  gate.decide(old, true);
  gate.decide(token(), true);
  expect(await next).toBe(true);
  gate.decide(old, true);
  expect(post).toHaveBeenCalledTimes(4);
});

it('declines on Stop, window loss, a settings revision, or a missed deadline', async () => {
  vi.useFakeTimers();
  for (const reason of ['stop', 'change', 'timer', 'late', 'closed', 'error']) {
    const { gate, post, open, stop, token } = setup();
    if (reason === 'closed') post.mockReturnValue(false);
    if (reason === 'error') post.mockImplementation(() => { throw new Error('Window closed'); });
    const answer = open();
    if (reason === 'stop') stop.abort();
    if (reason === 'change') gate.invalidate();
    if (reason === 'timer') vi.advanceTimersByTime(120_000);
    if (reason === 'late') { vi.setSystemTime(Date.now() + 121_000); gate.decide(token(), true); }
    expect(await answer).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  }
});

it('blocks new relay access until every overlapping connection edit has settled', async () => {
  const { gate, open } = setup();
  const answer = open();
  let finish!: () => void;
  const pending = gate.edit(() => new Promise<void>(done => { finish = done; }));
  await gate.edit(async () => undefined);
  expect(await answer).toBe(false);
  expect(gate.access('chat', vi.fn())).toBeUndefined();
  finish();
  await pending;
  expect(gate.access('chat', vi.fn())).toBeDefined();
});

it('refuses stale or invalid routes, rolls back failed storage and supports an explicit off switch', async () => {
  const { gate } = setup();
  const data = defaultData();
  data.connections = connections;
  const persist = vi.fn(async () => {});
  for (const invalid of [undefined, false, { ...route, order: [] }, { ...route, order: [route.order[0], route.order[0]] }])
    await expect(gate.save(invalid, data, persist)).rejects.toThrow();
  expect(persist).not.toHaveBeenCalled();
  await gate.save(route, data, persist);
  expect(data.relay).toEqual(route);
  await expect(gate.save(null, data, async () => { throw new Error('Save failed'); })).rejects.toThrow();
  expect(data.relay).toEqual(route);
  await gate.save(null, data, persist);
  expect(data.relay).toBeUndefined();
});
