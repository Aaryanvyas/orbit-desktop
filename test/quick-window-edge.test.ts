import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { QuickWindow } from '../src/main/quick-window';

const bounds: { x: number; y: number; width: number; height: number }[] = [];
const loaded: string[] = [];

vi.mock('electron', () => {
  const display = { x: 0, y: 0, width: 1600, height: 900 };
  return {
    BrowserWindow: class extends EventEmitter {
      visible = false;
      destroyed = false;
      webContents = Object.assign(new EventEmitter(), { send: vi.fn(), setWindowOpenHandler: vi.fn(), getZoomFactor: () => 1 });
      setBounds(value: { x: number; y: number; width: number; height: number }) { bounds.push(value); }
      loadURL(url: string) { loaded.push(url); return Promise.resolve(); }
      show() { this.visible = true; }
      hide() { this.visible = false; }
      focus() {}
      destroy() { this.visible = false; this.destroyed = true; this.emit('closed'); }
      isDestroyed() { return this.destroyed; }
      isVisible() { return this.visible; }
    },
    screen: { getCursorScreenPoint: () => ({ x: 50, y: 50 }),
      getDisplayNearestPoint: () => ({ bounds: display, workArea: display }) },
  };
});

it('clamps the height between 72 and 480 and rounds fractional heights', async () => {
  const quick = new QuickWindow();
  try {
    await quick.show('orbit://app', false);
    bounds.length = 0;
    for (const height of [10, 72.4, 200.6, 9_999]) quick.resize(height);
    expect(bounds.map(item => item.height)).toEqual([72, 72, 201, 480]);
    expect(bounds.every(item => item.width === 640 && item.x === 480)).toBe(true);
  } finally { quick.close(); }
});

it('remembers the height across a hide and resets it after the window closes', async () => {
  const quick = new QuickWindow();
  await quick.show('orbit://app', false);
  quick.resize(300);
  quick.hide();
  bounds.length = 0;
  await quick.show('orbit://app', false);
  expect(bounds.at(-1)?.height).toBe(300);
  quick.close();
  expect(quick.window).toBeUndefined();
  bounds.length = 0;
  await quick.show('orbit://app', false);
  expect(bounds.at(-1)?.height).toBe(72);
  quick.close();
});

it('denies new windows, blocks navigation and only recognises its own contents', async () => {
  const quick = new QuickWindow();
  try {
    loaded.length = 0;
    const window = await quick.show('orbit://app', true);
    if (!window) throw new Error('Missing Quick ask window');
    expect(loaded).toEqual(['orbit://app/?quick-ask=1']);
    expect(window.isVisible()).toBe(false);
    const handler = vi.mocked(window.webContents.setWindowOpenHandler).mock.calls[0]![0] as () => unknown;
    expect(handler()).toEqual({ action: 'deny' });
    for (const event of ['will-navigate', 'will-frame-navigate', 'will-redirect', 'will-attach-webview']) {
      const preventDefault = vi.fn();
      window.webContents.emit(event, { preventDefault });
      expect(preventDefault).toHaveBeenCalledOnce();
    }
    const other = vi.fn();
    window.webContents.emit('before-input-event', { preventDefault: other }, { type: 'keyUp', key: 'Escape' });
    window.webContents.emit('before-input-event', { preventDefault: other }, { type: 'keyDown', key: 'Enter' });
    expect(other).not.toHaveBeenCalled();
    expect(quick.controlled(window.webContents)).toBe(true);
    expect(quick.controlled(new EventEmitter() as unknown as Electron.WebContents)).toBe(false);
    expect(window.webContents.send).toHaveBeenCalledWith('orbit:quickShown');
  } finally { quick.close(); }
});

it('sends nothing once the window is gone', async () => {
  const quick = new QuickWindow();
  quick.emit('quickShown');
  const window = await quick.show('orbit://app', false);
  if (!window) throw new Error('Missing Quick ask window');
  const send = vi.mocked(window.webContents.send);
  quick.close();
  send.mockClear();
  quick.emit('quickReset');
  quick.hide();
  quick.resize(200);
  expect(send).not.toHaveBeenCalled();
  expect(quick.controlled(window.webContents)).toBe(false);
});
