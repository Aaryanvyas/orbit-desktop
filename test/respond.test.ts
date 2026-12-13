import { afterEach, expect, it, vi } from 'vitest';
import { defaultData } from '../src/main/history-codec';
import { HttpStatusError, type streamChat } from '../src/main/provider';
import { respond } from '../src/main/index';
import { stalledNudge } from '../src/main/continuity';
import type { Thread, Connection } from '../src/shared';

vi.mock('electron', () => ({
  app: { isPackaged: true, commandLine: { appendSwitch() {}, removeSwitch() {}, getSwitchValue: () => '' },
    enableSandbox() {}, requestSingleInstanceLock: () => true, on() {}, whenReady: () => new Promise(() => {}) },
  protocol: { registerSchemesAsPrivileged() {} },
}));

const connection: Connection = { id: 'demo', model: 'main', kind: 'custom', name: 'Test', url: 'http://localhost' };
const silent: typeof streamChat = async (_connection, _key, _messages, signal, _delta, _sys, _tools, _thinking, _uploads, wait) => {
  wait?.change(true);
  return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Stopped'))));
};
function begin(stream: typeof streamChat, options?: Thread['options'], stallSeconds: 30 | 300 = 30) {
  const thread: Thread = { id: 'test', title: 'Test', updated: 0, mode: 'chat', options, messages: [{ id: 'm', role: 'user', text: 'Hello' }] };
  const data = defaultData();
  data.continuity = { stallSeconds, autoContinue: true };
  const controller = new AbortController();
  const result = respond(thread, connection, undefined, () => {}, { data, controller, stream, save: async () => {}, prompt: async () => '' });
  return { result, controller };
}

afterEach(() => vi.useRealTimers());

it('retries twice with a nudge, even while the wait indicator is active', async () => {
  vi.useFakeTimers();
  const mock = vi.fn(silent);
  const { result } = begin(mock);
  // Two silent stalls of 30 s, each followed by a wait of 30 s and then 60 s before the retry.
  await vi.advanceTimersByTimeAsync(200000);
  const thread = await result;
  expect(mock).toHaveBeenCalledTimes(3);
  expect(mock.mock.calls[1][2].at(-1)?.text).toBe(stalledNudge);
  expect(thread.messages.at(-1)).toMatchObject({ status: 'error', error: 'The model stopped responding. Try again.' });
});

it('still allows two retries at the five-minute stall setting', async () => {
  vi.useFakeTimers();
  const mock = vi.fn(silent);
  const { result } = begin(mock, undefined, 300);
  // Silent stalls of 5 minutes, with waits of 30 s and 60 s between attempts.
  await vi.advanceTimersByTimeAsync(1100000);
  expect((await result).messages.at(-1)?.status).toBe('error');
  expect(mock).toHaveBeenCalledTimes(3);
});

it('does not retry after Stop', async () => {
  vi.useFakeTimers();
  const mock = vi.fn(silent);
  const { result, controller } = begin(mock);
  await vi.advanceTimersByTimeAsync(1200);
  controller.abort();
  expect((await result).messages.at(-1)?.status).toBe('cancelled');
  expect(mock).toHaveBeenCalledTimes(1);
});

it('retries a rate limit once with the selected fallback', async () => {
  const { result } = begin(async (model, _key, _messages, _signal, delta) => {
    if (model.model === 'main') throw new HttpStatusError('Busy', 429);
    delta('Ready');
    return { content: 'Ready', calls: [], tokens: 4 };
  }, { fallback: 'backup' });
  expect((await result).messages.at(-1)).toMatchObject({ text: 'Ready', model: 'backup', status: 'done' });
});

it('labels continuations separately from the text', async () => {
  let count = 0;
  const { result } = begin(async (_model, _key, _messages, _signal, delta) => {
    const content = ++count === 1 ? 'Hello\nSTATUS: CONTINUE' : 'Done';
    delta(content);
    return { content, calls: [], tokens: 4 };
  });
  expect((await result).messages.at(-1)).toMatchObject({ text: 'Done', continuation: 1 });
});
