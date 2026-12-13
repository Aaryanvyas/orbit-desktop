import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { commandEnvironment, stopCommandTree } from './shell';
import type { Workspace } from './workspace';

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
        || !Array.isArray(args) || !args.every(arg => typeof arg === 'string' && !arg.includes('\0'))
        || !Number.isInteger(timeout) || timeout < 100 || timeout > 30000) throw new Error('Check hook commands, arguments and timeouts.');
      hooks.push({ event, command, args, timeout });
    }
  }
  return hooks;
}

export async function hookFile(scope: Workspace) {
  let raw: string;
  try { raw = await scope.text('.orbit/hooks.json', 32000); }
  catch { return { hooks: [], digest: '' }; }
  const hooks = parseHooks(raw);
  const digest = createHash('sha256').update(JSON.stringify([scope.directory, scope.id, hooks])).digest('hex');
  return { hooks, digest };
}

function invoke(cwd: string, hook: Hook, input: object, signal?: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(hook.command, hook.args, { cwd, shell: false, windowsHide: true,
      env: commandEnvironment(), stdio: ['pipe', 'pipe', 'ignore'] });
    let output = '';
    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', fail);
      child.stdout.destroy();
      child.stdin.destroy();
      stopCommandTree(child);
    };
    const timer = setTimeout(fail, hook.timeout);
    signal?.addEventListener('abort', fail, { once: true });
    child.once('error', fail);
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (output.length > 16000) fail();
    });
    child.once('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', fail);
      if (failed || code !== 0) reject(new Error('The project hook stopped this step. Check the command and its timeout.'));
      else resolve(output.trim());
    });
    child.stdin.end(JSON.stringify(input) + '\n');
  });
}

export async function runHooks(scope: Workspace, trusted: string | undefined, event: EventName, input: object, signal?: AbortSignal) {
  if (!trusted) return;
  const { digest, hooks } = await hookFile(scope);
  if (digest !== trusted) throw new Error('Project hooks changed. Review them in Task controls before continuing.');
  for (const hook of hooks.filter(item => item.event === event)) {
    const text = await invoke(scope.directory, hook, { event, ...input }, signal);
    if (!text) continue;
    let result;
    try { result = JSON.parse(text); } catch { throw new Error('The hook must return JSON or no output.'); }
    if (event === 'PreToolUse' && (result?.block === true || result?.decision === 'block')) {
      throw new Error('The project hook blocked this tool.');
    }
    if (event === 'Stop' && result?.continue === true) return String(result.message || 'Continue toward the goal.').slice(0, 2000);
  }
}
