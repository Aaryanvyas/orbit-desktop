import { spawn } from 'node:child_process';
import { join } from 'node:path';
import type { Connection } from '../../shared';
import { checkGoal, type KeyReader } from './planner';
import { providerBinding, providerUrl } from '../provider';

const unavailable = () => new Error('Voice stopped. Check microphone access and the Windows speech language, then try one short phrase.');
type Clip = { text: string; wav: Buffer };

function record(signal: AbortSignal) {
  const child = spawn(join(__dirname, 'OrbitDrive.exe'), ['--talk'], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { SystemRoot: process.env.SystemRoot },
  });
  let started!: () => void;
  const readySignal = new Promise<void>(resolve => { started = resolve; });
  let buffer = '';
  let listening = false;
  let released = false;
  let ready = false;
  let fail: () => void;
  const result = new Promise<Clip>((resolve, reject) => {
    let ended = false;
    const finish = (clip?: Clip) => {
      if (ended) return;
      ended = true;
      buffer = '';
      signal.removeEventListener('abort', fail);
      child.kill();
      if (clip) resolve(clip);
      else reject(unavailable());
    };
    fail = () => finish();
    signal.addEventListener('abort', fail, { once: true });
    child.once('error', fail).once('close', fail);
    child.stdin.on('error', fail);
    child.stdout.on('error', fail).setEncoding('utf8').on('data', (chunk: string) => {
      buffer += chunk;
      if (buffer.length > 1_050_000 || signal.aborted) return fail();
      while (!ended && buffer.includes('\n')) {
        const end = buffer.indexOf('\n');
        try {
          const message = JSON.parse(buffer.slice(0, end));
          buffer = buffer.slice(end + 1);
          if (message.ready === true && !ready && !released) {
            ready = true;
            child.stdin.write('hold\n');
          } else if (message.listening === true && ready && !listening && !released) {
            listening = true;
            started();
          } else {
            if (!listening || !released || typeof message.wav !== 'string') return fail();
            const text = checkGoal(message.text);
            const wav = Buffer.from(message.wav, 'base64');
            if (wav.length <= 44 || wav.length > 768000 || wav.toString('ascii', 0, 4) !== 'RIFF'
                || wav.toString('ascii', 8, 12) !== 'WAVE') { wav.fill(0); return fail(); }
            finish({ text, wav });
          }
        } catch { fail(); }
      }
    });
  });
  return { result, readySignal, release() {
    if (released || !listening) { fail(); return; }
    released = true;
    child.stdin.end('release\n');
  } };
}

async function transcribe(connection: Connection, model: string, clip: Clip, readKey: KeyReader, signal: AbortSignal) {
  const key = connection.keyMask ? await readKey(connection.id, providerBinding(connection)) : undefined;
  signal.throwIfAborted();
  if (!key && connection.kind === 'openai') throw unavailable();
  const body = new FormData();
  body.set('model', model);
  body.set('file', new Blob([new Uint8Array(clip.wav)], { type: 'audio/wav' }), 'phrase.wav');
  const response = await fetch(providerUrl(connection.kind, connection.url) + '/audio/transcriptions', {
    method: 'POST', redirect: 'error', signal, body, headers: key ? { Authorization: 'Bearer ' + key } : {},
  });
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/json')) {
    await response.body?.cancel();
    throw unavailable();
  }
  const reader = response.body.getReader();
  let bytes = Buffer.alloc(0);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length + bytes.length > 8192) throw unavailable();
      bytes = Buffer.concat([bytes, value]);
    }
    signal.throwIfAborted();
    return checkGoal(JSON.parse(bytes.toString('utf8')).text);
  } finally { await reader.cancel().catch(() => {}); }
}

type Voice = {
  controller: AbortController;
  connection: Connection;
  model: string;
  child: ReturnType<typeof record>;
  phase: 'holding' | 'checking' | 'review' | 'sending';
  clip?: Clip;
  timer?: NodeJS.Timeout;
};

export class PushToTalk {
  private active?: Voice;
  constructor(private readonly capture = record) {}
  get busy() { return !!this.active; }
  get sending() { return this.active?.phase === 'sending'; }

  discard() {
    const voice = this.active;
    if (!voice) return;
    this.active = undefined;
    clearTimeout(voice.timer);
    voice.controller.abort();
    voice.clip?.wav.fill(0);
  }

  private expire(voice: Voice, ms: number) {
    clearTimeout(voice.timer);
    voice.timer = setTimeout(() => { if (this.active === voice) this.discard(); }, ms);
  }

  hold(enabled: boolean, connection: Connection, model: unknown) {
    if (!enabled || this.active || !['openai', 'custom'].includes(connection.kind)
        || typeof model !== 'string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(model)) throw unavailable();
    providerBinding(connection);
    const controller = new AbortController();
    const child = this.capture(controller.signal);
    const voice: Voice = { connection: { ...connection }, model, controller, child, phase: 'holding' };
    this.active = voice;
    this.expire(voice, 12_000);
    void child.result.catch(() => { if (this.active === voice) this.discard(); });
    return Promise.race([child.readySignal, child.result.then(() => {})]);
  }

  async release() {
    const voice = this.active;
    if (!voice || voice.phase !== 'holding') throw unavailable();
    voice.phase = 'checking';
    voice.child.release();
    this.expire(voice, 6000);
    const clip = await voice.child.result;
    if (this.active !== voice) { clip.wav.fill(0); throw unavailable(); }
    voice.clip = clip;
    voice.phase = 'review';
    this.expire(voice, 30_000);
    return clip.text;
  }

  async send(current: Connection, readKey: KeyReader) {
    const voice = this.active;
    if (!voice || voice.phase !== 'review' || !voice.clip) throw unavailable();
    voice.phase = 'sending';
    try {
      if (voice.connection.id !== current.id || providerBinding(voice.connection) !== providerBinding(current))
        throw unavailable();
      checkGoal(voice.clip.text);
      this.expire(voice, 20_000);
      return await transcribe(voice.connection, voice.model, voice.clip, readKey, voice.controller.signal);
    } catch { throw new Error('Voice stopped. Check that the connection supports the selected transcription model.'); }
    finally { if (this.active === voice) this.discard(); }
  }
}
