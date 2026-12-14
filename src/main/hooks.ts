import { createHash } from 'node:crypto';
import { delimiter, isAbsolute, join, relative, resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { commandEnvironment, stopCommandTree } from './shell';
import type { Workspace } from './workspace';
import { hookErrorMessage } from '../friendly-error';

type EventName = 'PreToolUse' | 'Stop';
interface Hook { event: EventName; command: string; args: string[]; timeout: number }
export function parseHooks(value: string): Hook[] {
  const input = JSON.parse(value);
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new Error('Invalid hooks file.');
  const hooks: Hook[] = [];
  for (const event of ['PreToolUse', 'Stop'] as const) {
    const entries = input[event] ?? [];
    if (!Array.isArray(entries) || entries.length > 8) throw new Error('Use up to eight hooks per event.');
    for (const entry of entries) {
      const { command, args = [], timeout = 10000 } = entry ?? {};
      if (typeof command !== 'string' || !command.trim() || /[\r\n\0]/.test(command)
        || !Array.isArray(args) || args.length > 64 || !args.every(arg => typeof arg === 'string' && !arg.includes('\0'))
        || !Number.isInteger(timeout) || timeout < 100 || timeout > 30000) throw new Error('Check hook commands, arguments and timeouts.');
      hooks.push({ event, command, args, timeout });
    }
  }
  return hooks;
}

async function resolvedCommand(command: string, directory: string) {
  if (isAbsolute(command)) return command;
  if (/[\\/]/.test(command)) return resolve(directory, command);
  // Avoid Windows' implicit current-directory executable search for bare names.
  const suffix = process.platform === 'win32' && !/\.exe$/i.test(command) ? '.exe' : '';
  for (const item of (process.env.PATH ?? '').split(delimiter)) {
    const base = item.replace(/^"|"$/g, '');
    if (!isAbsolute(base) || relative(directory, base) === '') continue;
    const file = join(base, command + suffix);
    if (await stat(file).then(value => value.isFile(), () => false)) return file;
  }
  throw new Error(hookErrorMessage('missing'));
}

/** Bind trust to directly referenced workspace scripts as well as the command line. */
async function projectFiles(scope: Workspace, hooks: Hook[]) {
  const inputs = new Map<string, string>();
  for (const hook of hooks) {
    hook.command = await resolvedCommand(hook.command, scope.directory);
    for (const arg of [hook.command, ...hook.args]) {
      if (!arg || arg.startsWith('-') || arg.length > 1024 || /[\r\n]/.test(arg)) continue;
      const file = relative(scope.directory, resolve(scope.directory, arg));
      if (!file || isAbsolute(file) || file.startsWith('..') || inputs.has(file)) continue;
      // Non-path arguments are common. If one later becomes a file it invalidates the digest.
      const info = await stat(resolve(scope.directory, file)).catch(() => undefined);
      if (!info?.isFile()) continue;
      if (inputs.size >= 32) throw new Error('Too many hook script files.');
      const bytes = await scope.bytes(file, 1_048_576);
      inputs.set(file, createHash('sha256').update(bytes).digest('hex'));
    }
  }
  return [...inputs];
}

export async function hookFile(scope: Workspace) {
  let raw: string;
  try { raw = await scope.text('.orbit/hooks.json', 32000); }
  catch { return { hooks: [], digest: '' }; }
  const hooks = parseHooks(raw);
  const files = await projectFiles(scope, hooks);
  const digest = createHash('sha256').update(JSON.stringify([scope.directory, scope.id, hooks, files])).digest('hex');
  return { hooks, digest };
}

function invoke(cwd: string, hook: Hook, input: object, signal?: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(hook.command, hook.args, { cwd, shell: false, windowsHide: true,
      env: commandEnvironment(), stdio: ['pipe', 'pipe', 'ignore'] });
    let output = '';
    let failed = false;
    let failure: 'timeout' | 'exit' | 'missing' = 'exit';
    const fail = () => {
      if (failed) return;
      failed = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', fail);
      child.stdout.destroy();
      child.stdin.destroy();
      stopCommandTree(child);
    };
    const timer = setTimeout(() => { failure = 'timeout'; fail(); }, hook.timeout);
    signal?.addEventListener('abort', fail, { once: true });
    child.once('error', error => {
      const code = (error as { code?: unknown }).code;
      if (code === 'ENOENT' || code === 'EACCES') failure = 'missing';
      fail();
    });
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (output.length > 16000) fail();
    });
    child.once('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', fail);
      if (failed || code !== 0) reject(new Error(hookErrorMessage(failure, hook.timeout)));
      else resolve(output.trim());
    });
    child.stdin.end(JSON.stringify(input) + '\n');
  });
}

export async function runHooks(scope: Workspace, trusted: string | undefined, event: EventName, input: object, signal?: AbortSignal) {
  if (!trusted) return;
  const { digest, hooks } = await hookFile(scope);
  if (digest !== trusted) throw new Error('Project hooks changed. Review them in Task controls before continuing.');
  let first = true;
  for (const hook of hooks.filter(item => item.event === event)) {
    if (!first && (await hookFile(scope)).digest !== trusted) throw new Error('Project hooks changed. Review them again.');
    first = false;
    const text = await invoke(scope.directory, hook, { event, ...input }, signal);
    if (!text) continue;
    let result;
    try { result = JSON.parse(text); } catch { throw new Error(hookErrorMessage('output')); }
    if (event === 'PreToolUse' && (result?.block === true || result?.decision === 'block')) {
      throw new Error('The project hook blocked this tool.');
    }
    if (event === 'Stop' && result?.continue === true) return String(result.message || 'Continue toward the goal.').slice(0, 2000);
  }
}
