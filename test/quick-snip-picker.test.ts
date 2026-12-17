import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { chooseRegion, pickFailed } from '../src/main/quick-snip/picker';

vi.mock('node:child_process', async original => ({
  ...await original<typeof import('node:child_process')>(), spawn: vi.fn(),
}));

it.runIf(process.platform === 'win32')('verifies physical rectangles without a screen or input', () => {
  execFileSync(process.execPath, ['scripts/build-drive.mjs', '--test-snip'], { windowsHide: true });
}, 30_000);

const original = Object.getOwnPropertyDescriptor(process, 'platform')!;
afterEach(() => {
  Object.defineProperty(process, 'platform', original);
  vi.useRealTimers();
  vi.clearAllMocks();
});

const source = { app: 'Paint', exe: 'mspaint.exe' };
const image = () => Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS9kAAAAASUVORK5CYII=', 'base64');
const allowed = () => ({ only: [] as string[], never: [] as string[] });
function open() {
  Object.defineProperty(process, 'platform', { value: 'win32' });
  const helper = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn() });
  vi.mocked(spawn).mockReturnValueOnce(helper as unknown as ReturnType<typeof spawn>);
  const controller = new AbortController(), apps = allowed();
  const send = (value: unknown) => helper.stdout.write(Buffer.from(JSON.stringify(value) + '\r\n'));
  const result = chooseRegion(controller.signal, () => apps);
  return { helper, send, result, controller, apps };
}

describe('one visible region', () => {
  it('refuses a cancelled or unsupported request before starting anything', async () => {
    await expect(chooseRegion(AbortSignal.abort(), allowed)).rejects.toThrow(pickFailed);
    Object.defineProperty(process, 'platform', { value: 'linux' });
    await expect(chooseRegion(new AbortController().signal, allowed)).rejects.toThrow(pickFailed);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('checks the exact app before a one-shot selection and wipes received chunks', async () => {
    const { helper, result } = open();
    expect(spawn).toHaveBeenCalledWith(expect.stringMatching(/OrbitSnip\.exe$/), ['--choose-region'], expect.objectContaining({
      stdio: ['pipe', 'pipe', 'ignore'], env: { SystemRoot: process.env.SystemRoot },
    }));
    const header = Buffer.from(JSON.stringify(source) + '\r\n');
    helper.stdout.write(header.subarray(0, 5));
    expect(helper.stdin.read()).toBeNull();
    helper.stdout.write(header.subarray(5));
    expect(helper.stdin.read().toString()).toBe('choose\n');
    const data = image();
    helper.stdout.write(data.subarray(0, 24));
    helper.stdout.write(data.subarray(24));
    helper.emit('close', 0);
    expect(await result).toEqual({ ...source, png: image(), width: 1, height: 1 });
    expect(data.every(value => !value)).toBe(true);
  });

  it.each([{ ...source, app: '  ' }, { ...source, exe: '.exe' }, { ...source, exe: 'OrbitSnip.EXE' }, { ...source, exe: '' }, { ...source, exe: 'Keepass.exe' }, { ...source, code: 1 }, { ...source, app: 'Hidden' }, null])(
    'rejects ineligible applications before the picker is granted', async identity => {
      const { helper, result, send, apps } = open();
      apps.never.push('Hidden');
      send(identity);
      await expect(result).rejects.toThrow(pickFailed);
      expect(helper.stdin.read()).toBeNull();
      expect(helper.kill).toHaveBeenCalledOnce();
    });

  it('refuses image data sent ahead of user selection', async () => {
    const { helper, result } = open();
    helper.stdout.write(Buffer.concat([Buffer.from(JSON.stringify(source) + '\n'), image()]));
    await expect(result).rejects.toThrow(pickFailed);
    expect(helper.stdin.read()).toBeNull();
  });

  it.each(['revoke', 'cancel', 'timeout', 'wide', 'bad', 'large', 'crash', 'extra', 'broken-pipe', 'late'] as const)(
    'fails closed and clears bytes on %s', async mode => {
      vi.useFakeTimers();
      const { helper, result, send, apps, controller } = open();
      send(source);
      const data = mode === 'large' ? Buffer.alloc(4194305, 1) : image();
      if (mode === 'wide') data.writeUInt32BE(1601, 16);
      if (mode === 'bad') data[0] = 1;
      if (mode === 'late') controller.abort();
      helper.stdout.write(data);
      if (mode === 'revoke') apps.only.push('Notepad');
      if (mode === 'timeout') vi.advanceTimersByTime(60_000);
      if (mode === 'extra') helper.stdout.write(Buffer.from('unexpected'));
      if (mode === 'broken-pipe') helper.stdin.emit('error', new Error('untrusted'));
      helper.emit('close', mode === 'cancel' ? 2 : mode === 'crash' ? 1 : 0);
      if (mode === 'cancel' || mode === 'late') await expect(result).resolves.toBeUndefined();
      else await expect(result).rejects.toThrow(pickFailed);
      expect(data.every(value => !value)).toBe(true);
    });
});
