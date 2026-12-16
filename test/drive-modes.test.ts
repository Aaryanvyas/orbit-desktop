import { expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DriveSession } from '../src/main/drive/session';
import type { Action } from '../src/main/drive/planner';
import { DriveSettings } from '../src/ui/drive-settings';

const local = { kind: 'ollama' as const, id: 'test', name: 'Test', model: 'fixture', url: '' };
const request = { mode: 'dry', vision: false, goal: 'Click plus' };
const click: Action = { op: 'click', id: 1 };

function fixture() {
  const port = {
    close: vi.fn(), execute: vi.fn(),
    read: vi.fn().mockResolvedValue({ app: 'Calculator', exe: 'CalculatorApp.exe', controls: [{ id: 1, label: 'Plus', kind: 'button' }] }),
  };
  const next = vi.fn().mockResolvedValueOnce(click).mockResolvedValue({ op: 'done' });
  const open = vi.fn(() => port);
  const apps = { only: [] as string[], never: [] as string[] };
  const session = new DriveSession(open, next, () => apps);
  const run = (raw: unknown = request) => session.run(raw, local, vi.fn(), vi.fn());
  return { session, next, port, run, open, apps };
}

it('has no capture entry point until enabled and refuses invalid modes or extra fields', async () => {
  const html = renderToStaticMarkup(createElement(DriveSettings, { connection: local, onApps: vi.fn() }));
  expect(html).toContain('Enable Drive');
  expect(html).not.toContain('checked');
  expect(html).not.toContain('Start dry-run');
  const { session, open, run } = fixture();
  await expect(run()).rejects.toThrow();
  session.enable(true);
  for (const extra of [{ mode: 'auto' }, { mode: undefined }, { app: 'Calculator' }, { vision: 1 }, { key: '' }])
    await expect(run({ ...request, ...extra })).rejects.toThrow();
  expect(open).not.toHaveBeenCalled();
});

it('previews one step and closes without sending input', async () => {
  const { session, port, run, open } = fixture();
  session.enable(true);
  expect(await run()).toContain('click 1');
  expect(open).toHaveBeenCalledWith(true, expect.any(AbortSignal), expect.any(Function), 'any', true);
  expect(port.execute).not.toHaveBeenCalled();
  expect(port.close).toHaveBeenCalledOnce();
});

it.each(['ask', 'drive'])('re-reads after execution in %s mode', async mode => {
  const { session, port, run } = fixture();
  session.enable(true);
  expect(await run({ ...request, mode })).toContain('Finished');
  expect(port.execute).toHaveBeenCalledWith(click, mode === 'ask');
  expect(port.read).toHaveBeenCalledTimes(2);
});

it('does not send an app the lists refuse or act on a late result after disabling', async () => {
  const { session, next, port, run, apps } = fixture();
  session.enable(true);
  apps.never = ['calculator'];
  expect(await run()).toContain('not allowed in Calculator');
  apps.never = [];
  apps.only = ['Paint', 'notepad.exe'];
  expect(await run()).toContain('not allowed');
  expect(next).not.toHaveBeenCalled();
  apps.only = ['CalculatorApp'];
  next.mockReset().mockImplementation(async () => { session.enable(false); return click; });
  expect(await run({ ...request, mode: 'drive' })).toContain('Paused');
  expect(port.execute).not.toHaveBeenCalled();
  await expect(run()).rejects.toThrow();
});
