import { afterEach, expect, it, vi } from 'vitest';
import { decodeHistory, defaultData } from '../src/main/history-codec';
import { bookmark, budgetConnection, checkpointWriter, discardBookmark, joinContinuation, maxLaunches, readBookmark, recovery } from '../src/main/reply-journal';
import { replyWatch } from '../src/continuity-status';
import { approvalDeadline, deadline, maxBudgetMinutes, readBudget } from '../src/time-budget';
import { activePath, addChild, treeOf } from '../src/tree';
import type { Connection, Message, Thread } from '../src/shared';

function fixture(minutes?: number) {
  const data = defaultData();
  const connection: Connection = { id: 'model', kind: 'custom', model: 'local', name: 'Sky', url: 'http://localhost:1020' };
  const message: Message = { id: 'reply', role: 'assistant', status: 'streaming', model: connection.model, text: 'The moon' };
  const thread: Thread = { id: 'observatory', title: 'Night sky', updated: 100, mode: 'chat', options: { budgetMinutes: minutes },
    connectionId: connection.id, messages: [{ id: 'first', role: 'user', text: 'What can we see?' }, message] };
  thread.resume = bookmark(thread, connection, message, 1, 0, deadline(minutes, 100), 800);
  data.threads = [thread];
  data.connections = [connection];
  return { data, connection, message, thread };
}

afterEach(() => vi.useRealTimers());

it('keeps only a pointer and a fingerprint, even if saved again while waiting to restart', () => {
  const { data, connection, thread } = fixture(2);
  const json = JSON.stringify(thread.resume);
  for (const privateValue of ['What can we see?', 'The moon', connection.url, connection.name, connection.model]) {
    expect(json).not.toContain(privateValue);
  }
  const opened = decodeHistory(JSON.stringify(data));
  expect(opened.problem).toBeUndefined();
  const next = decodeHistory(JSON.stringify(opened.data)).data;
  const chat = next.threads[0];
  expect(chat.messages.at(-1)).toBe(chat.nodes?.reply);
  expect(recovery(next, chat, 500)).toMatchObject({ connection, entry: { launches: 1, retries: 1, retryAt: 800, deadline: 120100 } });
  discardBookmark(chat);
  expect(chat.resume).toBeUndefined();
  expect(chat.messages.at(-1)).toMatchObject({ status: 'error' });
});

it('binds the active reply and original model even if a different provider is selected', () => {
  const { data, thread, connection, message } = fixture();
  data.connections.unshift({ ...connection, id: 'other', url: 'http://localhost:9200' });
  data.activeConnection = 'other';
  connection.model = 'new default';
  expect(recovery(data, thread, 1)?.connection).toMatchObject({ model: 'local', id: 'model' });
  message.model = 'substitute';
  expect(recovery(data, thread, 1)).toBeUndefined();
  message.model = 'local';
  data.connections.push({ ...connection });
  expect(recovery(data, thread, 1)).toBeUndefined();
  data.connections.pop();
  connection.url = 'http://localhost:9200';
  expect(recovery(data, thread, 1)).toBeUndefined();
  data.connections = [];
  expect(recovery(data, thread, 1)).toBeUndefined();
});

it('respects the active branch, task boundaries and an explicit stop', () => {
  const { data, thread } = fixture();
  for (const change of [{ mode: 'act' }, { mode: 'plan' }, { archived: true }, { temporary: true }, { finished: true } ] as const) {
    expect(recovery(data, { ...thread, ...change }, 200)).toBeUndefined();
  }
  for (const change of [{ status: 'cancelled' }, { status: 'done' }, { status: 'error' }, { displayOnly: true },
    { role: 'user' }, { budgetReached: true }, { toolCalls: [{ id: 'call', name: 'read_file', arguments: '{}' }] }]) {
    const copy = structuredClone(thread);
    Object.assign(copy.messages.at(-1)!, change);
    expect(recovery(data, copy, 200)).toBeUndefined();
  }
  const tree = addChild(treeOf(thread), 'first', { id: 'alternative', role: 'assistant', status: 'streaming', text: 'Other' });
  Object.assign(thread, tree);
  thread.messages = activePath(tree);
  const decoded = decodeHistory(JSON.stringify(data)).data.threads[0];
  expect(decoded.resume).toBeUndefined();
  expect(decoded.nodes?.reply.status).toBe('cancelled');
  expect(decoded.nodes?.alternative.status).toBe('cancelled');
});

it('discards malformed bookmarks without losing the answer', () => {
  const { data, thread } = fixture(1);
  const original = thread.resume!;
  for (const change of [{ messageId: 'other' }, { source: 'short' }, { retries: -1 }, { launches: 2.5 },
    { retries: 3 }, { retries: 0 }, { stalled: true }, { stalled: 'true' }, { launches: maxLaunches + 1 },
    { retryAt: -1 }, { deadline: undefined }, { deadline: '1' }]) {
    Object.assign(thread, { resume: { ...original, ...change } });
    const loaded = decodeHistory(JSON.stringify(data));
    expect(loaded.problem).toBeUndefined();
    expect(loaded.data.threads[0].resume).toBeUndefined();
    expect(loaded.data.threads[0].messages.at(-1)).toMatchObject({ text: 'The moon', status: 'cancelled' });
  }
  thread.resume = { ...original, deadline: Date.now() };
  thread.options = {};
  expect(readBookmark(thread)).toBeUndefined();
});

it('does not automatically send after Off, repeated exits, or an expired budget', () => {
  const { data, thread, message } = fixture(1);
  data.continuity = { autoContinue: false, stallSeconds: 30 };
  expect(recovery(data, thread, 500)).toBeUndefined();
  data.continuity.autoContinue = true;
  thread.resume!.launches = maxLaunches;
  expect(recovery(data, thread, 500)).toBeUndefined();
  expect(message.error).toContain('repeated interruptions');
  message.status = 'streaming';
  thread.resume!.launches = 0;
  expect(recovery(data, thread, 60_100)).toBeUndefined();
  expect(replyWatch({ ...message, enabled: true, stallSeconds: 30 })?.label).toBe('Needs you');
  expect(message).toMatchObject({ text: 'The moon', budgetReached: true });
});

it('offers one last relaunch after a terminal stall', () => {
  const { data, thread, message } = fixture();
  message.status = 'error';
  thread.resume!.stalled = true;
  thread.resume!.retries = 2;
  const attempt = recovery(data, thread, 100);
  expect(attempt?.entry.launches).toBe(1);
  thread.resume = attempt!.entry;
  expect(recovery(data, thread, 150)).toBeUndefined();
});

it('binds an expired reply to its original provider even after saving and changing the time limit', () => {
  const { data, thread, message, connection } = fixture(1);
  expect(recovery(data, thread, 60_100)).toBeUndefined();
  expect(message.budgetSource).toMatch(/^[0-9a-f]{64}$/);
  discardBookmark(thread);
  const restored = decodeHistory(JSON.stringify(data)).data;
  const chat = restored.threads[0];
  chat.options = { budgetMinutes: 5 };
  const original = restored.connections[0];
  original.model = 'default-changed';
  expect(budgetConnection(restored, chat)).toMatchObject(connection);
  const other = { ...original, id: 'another' };
  restored.connections.push(other);
  chat.connectionId = other.id;
  expect(budgetConnection(restored, chat)).toBeUndefined();
  chat.connectionId = original.id;
  original.url += '/different';
  expect(budgetConnection(restored, chat)).toBeUndefined();
  original.url = connection.url;
  chat.messages.at(-1)!.model = 'tampered';
  expect(budgetConnection(restored, chat)).toBeUndefined();
});

it('does not restart a bookmark with an implausible remaining lifetime', () => {
  const { data, thread } = fixture(1);
  thread.resume!.deadline = Number.MAX_SAFE_INTEGER;
  expect(recovery(data, thread, 100)).toBeUndefined();
});

it('preserves the next sentence and removes only an exact replay, independent of stream chunks', () => {
  const previous = 'Clear sky 🌙';
  for (const [chunks, expected] of [
    [['Clear sky 🌙 today.'], ' today.'],
    [['Cl', 'ear sky ', '🌙', ' today.'], ' today.'],
    [['Clear sky ', '🌙 today', '.'], ' today.'],
    [['Cle', 'arly.'], 'Clearly.'],
    [['Cle'], 'Cle'],
    [['Clear sky 🌙'], ''],
    [[' at dusk.'], ' at dusk.'],
  ] as const) {
    let output = '';
    const append = joinContinuation(previous, text => { output += text; });
    for (const chunk of chunks) append(chunk);
    append('', true);
    expect(output).toBe(expected);
  }
});

it('joins a repeated phrase at the interruption point across every stream split', () => {
  const before = '145. Autumn brings fairs.\n146. Children carve';
  for (const reply of ['children carve pumpkins.', 'Children carve pumpkins.', '146. Children carve pumpkins.']) {
    for (let i = 0; i <= reply.length; i++) {
      let text = before;
      const append = joinContinuation(before, delta => { text += delta; });
      append(reply.slice(0, i));
      append(reply.slice(i));
      append('', true);
      expect(text).toBe(before + ' pumpkins.');
    }
  }
});

it('preserves partial matches, intentional repeats, identifiers and exact full replays', () => {
  for (const [before, reply, expected] of [
    ['146. Children carve', 'children car', 'children car'],
    ['146. Children carve', '145. Children carve again.', '145. Children carve again.'],
    ['```txt\nChildren carve', 'children carve here', 'children carve here'],
    ['146. Children carve', 'children carved', 'children carved'],
    ['146. Children carve', ' children carve again.', ' children carve again.'],
    ['146. Children carve', 'carve again.', 'carve again.'],
    ['146. Children carve.', 'Children carve again.', 'Children carve again.'],
    ['const example_value', 'example_value + 1', 'example_value + 1'],
    ['A line about winter nights', 'winter nights glow.', ' glow.'],
    ['A line about winter nights', 'A line about winter nights glow.', ' glow.'],
    ['A line about winter nights', 'A line about winter nightswinter nights glow.', 'winter nights glow.'],
  ]) {
    let output = '';
    const append = joinContinuation(before, delta => { output += delta; });
    for (const char of reply) append(char);
    append('', true);
    expect(output).toBe(expected);
  }
});

it('checkpoints the first token immediately, coalesces bursts and retires timers', async () => {
  vi.useFakeTimers();
  const save = vi.fn(async () => {});
  let enabled = true;
  const writer = checkpointWriter(save, () => enabled);
  writer.changed();
  for (let i = 0; i < 100; i++) writer.changed();
  await vi.advanceTimersByTimeAsync(999);
  expect(save).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(save).toHaveBeenCalledTimes(2);
  writer.changed();
  enabled = false;
  await vi.advanceTimersByTimeAsync(1500);
  expect(save).toHaveBeenCalledTimes(2);
  enabled = true;
  writer.changed();
  writer.changed();
  writer.dispose();
  await vi.advanceTimersByTimeAsync(2000);
  expect(save).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
});

it('pauses the budget at an approval and carries only unspent time into the next step', () => {
  expect(approvalDeadline(2, 8_000, 300_000)).toBe(308_000);
  expect(approvalDeadline(2, 0, 300_000)).toBe(300_000);
  expect(approvalDeadline(1, 90_000, 300_000)).toBe(360_000);
  expect(approvalDeadline(1, undefined, 0)).toBe(60_000);
  expect(approvalDeadline(undefined, 80, 0)).toBeUndefined();
  expect(approvalDeadline(1, -1, 100)).toBe(100);
  expect(readBudget(undefined)).toBeUndefined();
  expect(readBudget(maxBudgetMinutes)).toBe(maxBudgetMinutes);
  for (const bad of [0, -1, 2.5, '1', false, NaN, Infinity, maxBudgetMinutes + 1]) expect(() => readBudget(bad)).toThrow();
});
