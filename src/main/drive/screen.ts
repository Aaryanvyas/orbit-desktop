import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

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
        || typeof png !== 'string' || png.length > 512_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(png)) throw invalid();
    const controls = items.map((item, index): Control => {
      if (!item || typeof item !== 'object') throw invalid();
      const { kind, label, x, y, width, height, focused } = item;
      if (Object.keys(item).length !== 7 || typeof focused !== 'boolean' || typeof label !== 'string'
          || !(kind === 'editor' ? app === 'Notepad' && label === 'Document' : kind === 'button' && labels.has(label.toLowerCase()))
          || ![x, y, width, height].every(v => Number.isSafeInteger(v) && Math.abs(v) <= 65536)
          || width < 6 || height < 6) throw invalid();
      return { id: index + 1, kind, label, x, y, width, height, focused };
    });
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
export function openScreen(enabled: boolean, signal: AbortSignal) {
  if (!enabled || signal.aborted || process.platform !== 'win32') throw invalid();
  const child = spawn(join(__dirname, 'OrbitDrive.exe'), ['--session'], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { SystemRoot: process.env.SystemRoot },
  });
  const reader = new ScreenReader();
  let buffer = '';
  let pending: { resolve(value: unknown): void; reject(error: Error): void } | undefined;
  let timeout: NodeJS.Timeout;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    signal.removeEventListener('abort', close);
    child.kill();
    pending?.reject(invalid());
    pending = undefined;
    buffer = '';
  }
  signal.addEventListener('abort', close, { once: true });
  child.on('error', close).on('exit', close);
  child.stdin.on('error', close);
  child.stdout.on('error', close).setEncoding('utf8').on('data', (chunk: string) => {
    buffer += chunk;
    if (buffer.length > 600_000) return close();
    const end = buffer.indexOf('\n');
    if (end < 0) return;
    if (!pending || end !== buffer.length - 1) return close();
    try {
      pending.resolve(JSON.parse(buffer));
      pending = undefined;
      clearTimeout(timeout);
      buffer = '';
    } catch { close(); }
  });
  return {
    close,
    async read(vision: boolean) {
      if (pending || closed) throw invalid();
      try {
        const raw = await new Promise<unknown>((resolve, reject) => {
          pending = { resolve, reject };
          timeout = setTimeout(close, 10_000);
          child.stdin.write('read\n');
        });
        if (closed) throw invalid();
        return reader.decode(raw, vision);
      } catch { close(); throw invalid(); }
    },
  };
}
