import { expect, it, vi } from 'vitest';
import { driveShortcut } from '../src/drive-types';
import { DriveLauncher, launcherOptions } from '../src/main/drive/launcher';

it('starts off and rejects a taken shortcut without taking over another app', async () => {
  const register = vi.fn().mockReturnValue(false);
  const create = vi.fn();
  const launch = new DriveLauncher(register, vi.fn(), create, vi.fn(), vi.fn());
  expect(await launch.apply(launcherOptions(undefined))).toMatchObject({ options: { tray: false, shortcut: false } });
  expect(register).not.toHaveBeenCalled();
  const result = await launch.apply({ tray: false, shortcut: true });
  expect(result.options.shortcut).toBe(false);
  expect(result.notice).toContain('already be in use');
  expect(register).toHaveBeenCalledWith(driveShortcut, expect.any(Function));
  expect(create).not.toHaveBeenCalled();
});

it('only opens Settings or stops, and ignores input from a retired tray or shortcut', async () => {
  const register = vi.fn().mockReturnValue(true), unregister = vi.fn();
  const surface = { update: vi.fn(), close: vi.fn() };
  const create = vi.fn().mockResolvedValue(surface);
  const open = vi.fn(), stop = vi.fn();
  const launch = new DriveLauncher(register, unregister, create, open, stop);
  await launch.apply({ tray: true, shortcut: true });
  const [fromTray, stopFromTray] = create.mock.lastCall!;
  const fromShortcut = register.mock.lastCall![1];
  launch.update('confirm');
  expect(surface.update).toHaveBeenLastCalledWith('Waiting for your review');
  fromTray(); fromShortcut(); stopFromTray();
  expect(open).toHaveBeenCalledTimes(2);
  expect(stop).toHaveBeenCalledOnce();

  await launch.apply({ tray: true, shortcut: false });
  fromTray(); fromShortcut();
  expect(open).toHaveBeenCalledTimes(3);
  expect(unregister).toHaveBeenCalledExactlyOnceWith(driveShortcut);
  launch.close();
  fromTray(); stopFromTray();
  expect(surface.close).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledTimes(3);
  expect(stop).toHaveBeenCalledOnce();
});

it('disposes an icon that finishes loading after the launcher closes', async () => {
  const surface = { update: vi.fn(), close: vi.fn() };
  let finish!: () => void;
  const create = async () => new Promise<typeof surface>(resolve => { finish = () => resolve(surface); });
  const launch = new DriveLauncher(vi.fn(), vi.fn(), create, vi.fn(), vi.fn());
  const pending = launch.apply({ tray: true, shortcut: false });
  launch.close();
  finish();
  expect((await pending).options.tray).toBe(false);
  expect(surface.close).toHaveBeenCalledOnce();
  expect(surface.update).not.toHaveBeenCalled();
});
