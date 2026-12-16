import { recommendedOllamaModel, type OllamaProgress, type OllamaStatus } from '../shared';
import { installedCli } from './installed-cli';
import { probeLocalModels } from './provider';

export async function ollamaStatus(fetcher = fetch, find = installedCli): Promise<OllamaStatus> {
  // A reachable server is conclusive, even if the GUI installer hasn't updated our PATH.
  try { return { state: 'running', models: await probeLocalModels('ollama', fetcher) }; }
  catch { return { state: await find('ollama') ? 'stopped' : 'missing', models: [] }; }
}

const failed = 'Ollama couldn’t download the model. Check your connection and free disk space, then try again.';
const incomplete = 'Ollama didn’t finish the download. Try again to resume.';

/** Ollama sends NDJSON; network chunks need not end at a record or even a code point. */
async function readProgress(body: ReadableStream<Uint8Array>, report: (value: OllamaProgress) => void, signal: AbortSignal) {
  const layers = new Map<string, { total: number; completed: number }>();
  const reader = body.getReader();
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', abort, { once: true });
  const decoder = new TextDecoder();
  let pending = '';
  let previous = -1;
  let done = false;
  function consume(line: string) {
    signal.throwIfAborted();
    if (!line.trim()) return;
    if (line.length > 65536) throw new Error(incomplete);
    const row = JSON.parse(line);
    if (done || !row || row.error || typeof row.status !== 'string') throw new Error(failed);
    if (row.status === 'success') { done = true; return; }
    if (/^(verifying|writing|removing)/.test(row.status)) { report({ phase: 'verifying' }); return; }
    if (!Number.isSafeInteger(row.total) || row.total <= 0 || typeof row.digest !== 'string') return;
    if (layers.size >= 1024 && !layers.has(row.digest)) throw new Error(incomplete);
    const complete = Number.isSafeInteger(row.completed) ? row.completed : 0;
    layers.set(row.digest, { total: row.total, completed: Math.max(0, Math.min(row.total, complete)) });
    let total = 0, completed = 0;
    for (const layer of layers.values()) { total += layer.total; completed += layer.completed; }
    // More layers can appear later. Don't announce completion before re-reading /api/tags.
    const percent = Math.min(99, Math.floor(completed * 100 / total));
    if (percent !== previous) { previous = percent; report({ phase: 'pulling', percent }); }
  }
  try {
    for (;;) {
      signal.throwIfAborted();
      const part = await reader.read();
      signal.throwIfAborted();
      pending += decoder.decode(part.value, { stream: !part.done });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) consume(line);
      if (pending.length > 65536) throw new Error(incomplete);
      if (part.done) { consume(pending); break; }
    }
    if (!done) throw new Error(incomplete);
  } finally {
    signal.removeEventListener('abort', abort);
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

let active: AbortController | undefined;
export function cancelOllamaPull() { active?.abort(); }

/** One user-initiated, fixed-model transfer. The renderer never supplies a URL or request body. */
export async function pullOllama(report: (value: OllamaProgress) => void, fetcher = fetch): Promise<OllamaStatus> {
  if (active) throw new Error('An Ollama download is already in progress.');
  active = new AbortController();
  const signal = AbortSignal.any([active.signal, AbortSignal.timeout(2 * 60 * 60_000)]);
  try {
    const response = await fetcher('http://127.0.0.1:11434/api/pull', {
      method: 'POST', redirect: 'error', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: recommendedOllamaModel, stream: true }),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(failed);
    }
    await readProgress(response.body, report, signal);
    signal.throwIfAborted();
    const models = await probeLocalModels('ollama', fetcher);
    signal.throwIfAborted();
    if (!models.includes(recommendedOllamaModel)) throw new Error(incomplete);
    report({ phase: 'ready', percent: 100 });
    return { state: 'running', models };
  } catch (error) {
    if (signal.aborted) throw new Error(signal.reason?.name === 'TimeoutError' ? incomplete : 'Download canceled.');
    // Don't pass through arbitrary server text or transport errors.
    throw new Error(error instanceof Error && error.message === incomplete ? incomplete : failed);
  } finally { active = undefined; }
}
