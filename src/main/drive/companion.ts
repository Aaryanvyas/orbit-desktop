import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import type { DriveView } from '../../drive-types';

const width = 340;
const height = 210;

/**
 * A small always-on-top Orbit window that shows what Drive is doing. It never takes focus, is left out of
 * screen captures, and lets clicks through except over its buttons, so Drive reads and acts on the
 * app behind it as if it were not there. Any real mouse movement pauses Drive anyway.
 */
export class DriveCompanion {
  private window?: BrowserWindow;
  private loading?: Promise<void>;
  private latest?: DriveView;
  private hideTimer?: ReturnType<typeof setTimeout>;
  private receipt?: { id: number; complete: () => void };

  constructor(private readonly origin: string, private readonly look: () => { theme: string; accent?: string }) {}

  controlled(contents: Electron.WebContents) {
    return this.window?.webContents === contents;
  }

  private create() {
    const window = new BrowserWindow({
      width, height, frame: false, show: false, transparent: true, resizable: false, movable: false,
      alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: false, minimizable: false, maximizable: false,
      webPreferences: { preload: join(__dirname, '..', 'preload', 'index.cjs'),
        sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
        spellcheck: false, navigateOnDragDrop: false, devTools: false },
    });
    this.window = window;
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setContentProtection(true);
    window.setIgnoreMouseEvents(true, { forward: true });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('will-frame-navigate', event => event.preventDefault());
    window.webContents.on('will-redirect', event => event.preventDefault());
    window.webContents.on('will-attach-webview', event => event.preventDefault());
    window.on('closed', () => { this.window = undefined; this.loading = undefined; });
    this.loading = window.loadURL(this.origin + '/?drive-companion=1');
    return window;
  }

  private place(window: BrowserWindow, avoid?: Electron.Point) {
    const area = screen.getPrimaryDisplay().workArea;
    const current = window.isVisible() ? window.getBounds() :
      { x: area.x + area.width - width - 16, y: area.y + area.height - height - 16, width, height };
    if (avoid) {
      // Only the overlay uses DIPs. Never round-trip an input target through Electron.
      const point = screen.screenToDipPoint(avoid);
      if (point.x >= current.x - 12 && point.x < current.x + current.width + 12 &&
          point.y >= current.y - 12 && point.y < current.y + current.height + 12) {
        this.hover(false);
        current.x = point.x < area.x + area.width / 2 ? area.x + area.width - width - 16 : area.x + 16;
        current.y = point.y < area.y + area.height / 2 ? area.y + area.height - height - 16 : area.y + 16;
      }
    }
    window.setBounds(current);
  }

  /** Called for each Drive change. Shows the window on the first one and closes it a while after the end. */
  update(view: DriveView, avoid?: Electron.Point) {
    this.latest = view;
    clearTimeout(this.hideTimer);
    const window = this.window && !this.window.isDestroyed() ? this.window : this.create();
    if (avoid || !window.isVisible()) this.place(window, avoid);
    void this.loading?.then(() => {
      if (window.isDestroyed() || this.latest !== view) return;
      if (view.state === 'finished' || view.state === 'stopped') this.hover(false);
      if (!window.isVisible()) window.showInactive();
      window.webContents.send('orbit:driveView', view, this.look());
    }).catch(() => undefined);
    if (view.state === 'finished' || view.state === 'stopped') this.hideTimer = setTimeout(() => this.close(), 6000);
  }

  /** A renderer receipt only proves the proposal appeared. It is not an approval. */
  presented(id: number, signal: AbortSignal) {
    signal.throwIfAborted();
    return new Promise<void>((resolve, reject) => {
      const clear = () => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
        this.receipt = undefined;
      };
      const cancel = () => { clear(); reject(new Error('The Drive preview closed.')); };
      const timeout = setTimeout(cancel, 5000);
      signal.addEventListener('abort', cancel, { once: true });
      this.receipt = { id, complete: () => { clear(); resolve(); } };
    });
  }

  acknowledge(id: unknown) {
    const view = this.latest;
    if (this.window?.isVisible() && this.receipt && this.receipt.id === id && view?.proposalId === id &&
        (view.state === 'confirm' || view.state === 'running')) this.receipt.complete();
  }

  /** Replay after the lazy renderer has subscribed, even if the first view arrived during loading. */
  ready() {
    if (this.latest && this.window && !this.window.isDestroyed())
      this.window.webContents.send('orbit:driveView', this.latest, this.look());
  }

  /** Clicks reach the window only while the pointer is over its buttons. */
  hover(over: boolean) {
    const ended = this.latest?.state === 'finished' || this.latest?.state === 'stopped';
    this.window?.setIgnoreMouseEvents(ended || !over, { forward: true });
  }

  close() {
    clearTimeout(this.hideTimer);
    this.window?.destroy();
    this.window = undefined;
  }
}
