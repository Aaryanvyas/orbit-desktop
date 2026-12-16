import { afterEach, expect, it, vi } from 'vitest';
import { checkGoal, describe, parseAction, plan } from '../src/main/drive/planner';
import type { Reading } from '../src/main/drive/screen';
import { providerBinding } from '../src/main/provider';
import type { Connection } from '../src/shared';

const local: Connection = { kind: 'ollama', id: 'fixture', name: 'Test', url: '', model: 'test' };
const screen: Reading = { app: 'Calculator', exe: 'CalculatorApp.exe', controls: [
  { id: 1, kind: 'button', label: 'Plus', focused: false, x: 0, y: 0, width: 24, height: 24 },
] };
afterEach(() => { vi.restoreAllMocks(); });

it('round trips a single canonical instruction, including split Windows line endings', () => {
  for (const line of ['click 1', 'click 150', 'type 3 "Hello there"', 'press 4 End', 'press 2 PageDown', 'press 2 Enter',
    'scroll 5 -2', 'wait 300', 'done'])
    expect(describe(parseAction(line + '\r\n'))).toBe(line);
});

it('never recovers a prefix, a chord, a shell command or a second instruction', () => {
  for (const bad of ['', 'done\n\n', 'click 1\nclick 2', 'click 01', 'click 1 ', ' click 1',
    'click 1 2', 'click 0', 'click 151', 'press 1 Escape', 'press 1 enter', 'press 1 Control+V', 'press 1 Win+R', 'scroll 1 0',
    'scroll 1 6', 'wait 1', 'wait 3001', 'type 1 "hello\\n"', 'type 1 "cmd"', 'type 1 "password"',
    'type 1 "hello";', 'type 1 "ok\u202e"', 'done\u0000', 'shell', 'Click 1', 'done followed by text'])
    expect(() => parseAction(bad)).toThrow();
  for (const bad of ['Enter a pin', 'use a private key', 'run a script', 'paste', 'a'.repeat(250), 'hello\nworld'])
    expect(() => checkGoal(bad)).toThrow();
});

function provider(delta: object) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\ndata: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } }));
}

it('accepts short multilingual goals without changing the executable action grammar', () => {
  for (const goal of ['Ouvrir Présentation', '設定を開く', 'إظهار الأزرار', '42']) expect(checkGoal(goal)).toBe(goal);
  for (const goal of ['a\u202eb', 'Click\n設定', 'ＰＡＳＳＷＯＲＤ', '文字1234', '\u0301'])
    expect(() => checkGoal(goal)).toThrow();
  expect(() => parseAction('type 3 "Bonjour é"')).toThrow();
});

it('plans through a local provider without touching saved keys', async () => {
  const read = vi.fn();
  const fetcher = provider({ content: 'click 1' });
  const action = await plan(local, read, 'Add two and three', screen, [], AbortSignal.timeout(1000));
  expect(action).toEqual({ op: 'click', id: 1 });
  expect(read).not.toHaveBeenCalled();
  expect(fetcher.mock.calls[0][1]?.headers).not.toHaveProperty('Authorization');
});

it('looks up a bound saved key only at use time and honours cancellation during lookup', async () => {
  const connection: Connection = { ...local, kind: 'custom', url: 'https://example.invalid', keyMask: 'masked' };
  const controller = new AbortController();
  const read = vi.fn(async () => { controller.abort(); return ''; });
  const send = provider({ content: 'done' });
  await expect(plan(connection, read, 'Add two and three', screen, [], controller.signal)).rejects.toThrow();
  expect(read).toHaveBeenCalledWith(connection.id, providerBinding(connection));
  expect(send).not.toHaveBeenCalled();
});

it('rejects missing targets, invented text, extra lines and provider tool calls', async () => {
  for (const delta of [{ content: 'click 2' }, { content: 'type 1 "unrelated"' }, { content: 'click 1\ndone' },
    { content: 'done', tool_calls: [{ index: 0, id: 'bad' }] }]) {
    const send = provider(delta);
    await expect(plan(local, vi.fn(), 'Add two and three', screen, [], AbortSignal.timeout(1000))).rejects.toThrow();
    send.mockRestore();
  }
});
