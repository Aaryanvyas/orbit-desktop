import { rm } from 'node:fs/promises';
import { leadLimits, type LeadCheckStep } from '../../fleet-lead';
import { gitIn } from '../git';
import { prepareSandbox } from '../sandbox';
import { reviewTaskCommand, runShellCommand, type ShellResult } from '../shell';
import { projectGit } from './goal-review';
import { removeCopy } from './lead-git';

/** Runs commands in one folder. `close` removes what the commands left in Orbit's own temporary folder. */
export interface CheckRunner { run(command: string, signal: AbortSignal): Promise<ShellResult>; close(): Promise<void> }

/**
 * PowerShell carries on after its own errors, and a mistyped program name would still end as a success.
 * Text a program writes to its error output is not a failure. Its exit code decides.
 */
const strict = (command: string) => ['$Error.Clear(); try { & {', command,
  // Windows PowerShell wraps each line of a program's error output in its own error report. Keep the line.
  "} 2>&1 | ForEach-Object { if ($_ -is [Management.Automation.ErrorRecord] -and $_.FullyQualifiedErrorId -like 'NativeCommand*') { $_.Exception.Message } else { $_ } } } catch { $_; $global:LASTEXITCODE = 1 }",
  "if (-not $global:LASTEXITCODE -and @($Error | Where-Object { $_.FullyQualifiedErrorId -notlike 'NativeCommand*' }).Count) { $global:LASTEXITCODE = 1 }"].join('\n');

/** Orbit's command sandbox: writes stay in this copy and a temporary folder, and no key or token is in the environment. */
export const sandboxedChecks = (userData: string, port: () => Promise<number | undefined>) => async (directory: string): Promise<CheckRunner> => {
  const sandbox = { ...await prepareSandbox(userData, directory), copy: true, port: await port() };
  return {
    // Test programs report failures last, so read far more than is kept.
    run: (command, signal) => runShellCommand(directory, strict(command), signal, () => {}, leadLimits.checkMs, 4 * 1024 * 1024, sandbox),
    close: () => rm(sandbox.temp, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined),
  };
};

/** The owner's own list, one command each. A command Fleet calls risky, such as a push, is refused, because a check should only build and test. */
export function readChecks(value: unknown, folder: string): string[] {
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string')) throw new Error('Write one command on each line.');
  const commands = value.map(item => item.trim()).filter(Boolean);
  if (commands.length > leadLimits.checks) throw new Error('Use up to ' + leadLimits.checks + ' commands.');
  for (const command of commands) {
    // Only the last program's exit code counts on one line, so an earlier failure would go unseen.
    if (command.replace(/'[^']*'|"[^"]*"/g, '').includes(';')) throw new Error('Write each command on its own line instead of using “;”.');
    const { blocked, risks } = reviewTaskCommand(command, folder);
    if (blocked || risks?.length) throw new Error('Orbit can’t use “' + command.slice(0, 80) + '” as a check. ' + (blocked || risks?.join('. ')));
  }
  return commands;
}

/** Usual build and test commands for the files at the project's root. A suggestion: the owner reads it and starts it. */
export async function suggestChecks(folder: string, commit: string): Promise<string[]> {
  const git = projectGit(folder);
  const names = new Set((await git(['ls-tree', '--name-only', '-z', commit])).split('\0'));
  const has = (...files: string[]) => files.some(name => names.has(name));
  if (has('package.json')) {
    // The .cmd names work where Windows doesn't allow PowerShell scripts, which is its default.
    let scripts: Record<string, unknown> = {};
    try { scripts = (JSON.parse(await git(['cat-file', 'blob', commit + ':package.json'])) as { scripts?: Record<string, unknown> }).scripts ?? {}; } catch { /* Only the install is suggested. */ }
    const [tool, install] = has('pnpm-lock.yaml') ? ['pnpm.cmd', 'pnpm.cmd install --frozen-lockfile'] : has('yarn.lock') ? ['yarn.cmd', 'yarn.cmd install --frozen-lockfile']
      : ['npm.cmd', has('package-lock.json') ? 'npm.cmd ci' : 'npm.cmd install'];
    const wanted = ['build', 'typecheck', 'lint', 'test'].filter(name => typeof scripts[name] === 'string');
    return wanted.length ? [install, ...wanted.map(name => tool + ' run ' + name)] : [];
  }
  if (has('Cargo.toml')) return ['cargo build', 'cargo test'];
  if (has('go.mod')) return ['go build ./...', 'go test ./...'];
  if (has('gradlew.bat')) return ['.\\gradlew.bat build'];
  if (has('pyproject.toml', 'pytest.ini', 'tox.ini')) return ['python -m pytest'];
  if ([...names].some(name => /\.slnx?$/i.test(name))) return ['dotnet build', 'dotnet test'];
  return [];
}

/** A full checkout of one commit, outside the project. No branch points at it and no hook runs. */
export async function openCheckCopy(folder: string, commit: string, root: string) {
  await gitIn(folder)(['-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--quiet', '--detach', root, commit], { timeout: 120_000 });
}

export async function removeCheckCopy(folder: string, root: string) {
  // Files first: this deletes a link itself, never what it points to.
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await removeCopy(folder, root);
}

/** The end of a command's output, as plain text. */
export function checkOutput(output: string) {
  const text = output.replace(/\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '').replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n\t]|\p{Bidi_Control}/gu, '').trim();
  return text.length > leadLimits.checkOutput ? '…' + text.slice(-leadLimits.checkOutput) : text;
}

/** Runs the steps in order and stops at the first one that doesn't pass, because later ones usually fail for the same reason. */
export async function runChecks(runner: CheckRunner, steps: LeadCheckStep[], signal: AbortSignal, changed: () => void, now: () => number) {
  for (const step of steps) {
    if (signal.aborted) return false;
    step.state = 'running';
    changed();
    const started = now();
    const result = await runner.run(step.command, signal);
    step.state = result.state === 'completed' ? 'passed' : result.state;
    step.ms = Math.max(0, now() - started);
    if (result.exitCode !== undefined) step.exitCode = result.exitCode;
    const output = checkOutput(result.output);
    if (output) step.output = output;
    changed();
    if (step.state !== 'passed') return false;
  }
  return true;
}
