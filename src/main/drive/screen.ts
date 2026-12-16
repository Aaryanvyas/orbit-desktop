import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { review } from './gate';
import type { Action } from './planner';

export interface Control {
  id: number;
  kind: 'button' | 'editor';
  label: string;
  focused: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Reading {
  app: 'Notepad' | 'Calculator' | 'Paint';
  controls: Control[];
  frame?: Buffer;
}

const invalid = () => new Error('Drive could not verify the foreground window.');
const labels = new Set(('Zero|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Plus|Minus|Multiply by|Divide by|'
  + 'Equals|Clear|Clear entry|Backspace|Decimal separator|Percent|Square|Square root|Negate|History|Memory|'
  + 'Zoom in|Zoom out|Brushes|Eraser|Pencil|Fill|Text|Undo|Redo|Find|Next|Previous|Select all|New tab|Delete|Send|Pay|Sign in')
  .toLowerCase().split('|'));

export class ScreenReader {
  private previous?: string;

  decode(raw: unknown, vision: boolean): Reading {
    if (!raw || typeof raw !== 'object') throw invalid();
    const { app, items, png } = raw as Record<string, unknown>;
    if (Object.keys(raw).length !== 3 || (app !== 'Notepad' && app !== 'Calculator' && app !== 'Paint')
        || !Array.isArray(items) || !items.length || items.length > 100
        || typeof png !== 'string' || png.length > 512_000) throw invalid();
    const controls = items.map((item, index): Control => {
      if (!item || typeof item !== 'object') throw invalid();
      const { kind, label, x, y, width, height, focused } = item;
      if (Object.keys(item).length !== 7 || typeof focused !== 'boolean' || typeof label !== 'string'
          || !(kind === 'editor' ? app === 'Notepad' && label === 'Document' : kind === 'button' && labels.has(label.toLowerCase()))
          || ![x, y, width, height].every(v => Number.isSafeInteger(v) && Math.abs(v) <= 65536)
          || width < 6 || height < 6) throw invalid();
      return { id: index + 1, kind, label, x, y, width, height, focused };
    });
    if (!vision && png === '') return { app, controls };
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(png)) throw invalid();
    const image = Buffer.from(png, 'base64');
    if (image.length < 24 || image.toString('hex', 0, 8) !== '89504e470d0a1a0a'
        || [16, 20].some(i => !image.readUInt32BE(i) || image.readUInt32BE(i) > 800)) throw invalid();
    const hash = createHash('sha256').update(image).digest('hex');
    const frame = vision && hash !== this.previous ? image : undefined;
    if (vision) this.previous = hash;
    return { app, controls, frame };
  }
}

// One short-lived child per explicit session. No filesystem or chat history is involved.
export function openScreen(enabled: boolean, signal: AbortSignal, interrupt: () => void = () => {},
  app: Reading['app'] = 'Calculator', dry = true) {
  if (!enabled || signal.aborted || process.platform !== 'win32') throw invalid();
  const child = spawn(join(__dirname, 'OrbitDrive.exe'), ['--session', app, dry ? 'preview' : 'input'], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { SystemRoot: process.env.SystemRoot },
  });
  const reader = new ScreenReader();
  let buffer = '';
  let pending: { resolve(value: unknown): void; reject(error: Error): void } | undefined;
  let timeout: NodeJS.Timeout;
  let closed = false;
  let paused = false;
  let current: Reading | undefined;
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    signal.removeEventListener('abort', close);
    current = undefined;
    if (paused) setTimeout(() => child.kill(), 1200).unref();
    else child.kill();
    pending?.reject(invalid());
    pending = undefined;
    buffer = '';
  }
  signal.addEventListener('abort', close, { once: true });
  function lost() {
    if (!closed) {
      close();
      interrupt();
    }
  }
  child.on('error', lost).on('exit', lost);
  child.stdin.on('error', lost);
  child.stdout.on('error', lost).setEncoding('utf8').on('data', (chunk: string) => {
    buffer += chunk;
    if (buffer.length > 600_000) return lost();
    while (!closed && buffer.includes('\n')) {
      const end = buffer.indexOf('\n');
      try {
        const reply = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (reply?.paused === true) { paused = true; return lost(); }
        if (!pending || reply?.error) return lost();
        pending.resolve(reply);
        pending = undefined;
        clearTimeout(timeout);
      } catch { return lost(); }
    }
  });
  function request(line: string, ms: number) {
    if (pending || closed || signal.aborted) throw invalid();
    return new Promise<unknown>((resolve, reject) => {
      pending = { resolve, reject };
      timeout = setTimeout(lost, ms);
      child.stdin.write(line + '\n');
    });
  }
  return {
    close,
    async read(vision: boolean) {
      current = undefined;
      try {
        const raw = await request(vision ? 'read-image' : 'read', 10_000);
        if (closed) throw invalid();
        current = reader.decode(raw, vision);
        return current;
      } catch { close(); throw invalid(); }
    },
    async execute(action: Action, askEach: boolean) {
      if (dry || !current || action.op === 'done') throw invalid();
      const step = review(current, action, askEach);
      current = undefined;
      const result = await request((step.ask ? 'ask ' : 'auto ') + step.line, 35_000);
      if (closed || JSON.stringify(result) !== '{"executed":true}') { close(); throw invalid(); }
    },
  };
}
