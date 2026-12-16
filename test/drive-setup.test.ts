import { afterEach, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { driveSetup } from '../src/main/drive/setup';
import type { Connection } from '../src/shared';

vi.mock('node:child_process', () => ({ execFile: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks(); });

const custom: Connection = { id: 'demo', name: 'Demo', kind: 'custom', url: 'https://models.example.invalid/v1', model: 'fixture' };

it('shows the selected origin without using a key or pinging a provider', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch');
  expect(await driveSetup(custom, false, true)).toEqual({
    desktop: 'unchecked', model: 'ready', recipient: 'https://models.example.invalid',
  });
  expect(await driveSetup({ ...custom, kind: 'openai' }, false, true)).toMatchObject({ model: 'missing-key' });
  expect(await driveSetup({ ...custom, url: 'malformed' }, false, true)).toEqual({
    desktop: 'unchecked', model: 'invalid-destination',
  });
  expect(await driveSetup(undefined, false, true)).toEqual({ desktop: 'unchecked', model: 'missing-model' });
  expect(fetcher).not.toHaveBeenCalled();
  expect(execFile).not.toHaveBeenCalled();
});

it('uses an explicit native readiness check only on Windows, and fails closed on a missing helper', async () => {
  const probe = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('unavailable'));
  expect(await driveSetup(custom, true, false, probe)).toMatchObject({ desktop: 'unsupported' });
  expect(probe).not.toHaveBeenCalled();
  expect(await driveSetup(custom, true, true, probe)).toMatchObject({ desktop: 'ready' });
  expect(await driveSetup(custom, true, true, probe)).toMatchObject({ desktop: 'unavailable' });
  expect(probe).toHaveBeenCalledTimes(2);
});
