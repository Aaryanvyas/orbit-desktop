import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FleetTask } from '../src/fleet-types';
import { executeApproval, runStep } from '../src/main/fleet/steps';
import { sanitizeTask } from '../src/main/fleet/store';
import { usesNetwork } from '../src/main/shell';

let root: string;
let userData: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orbit-fleet-sensitive-'));
  userData = await mkdtemp(join(tmpdir(), 'orbit-fleet-sensitive-data-'));
  await mkdir(join(root, 'scripts'));
  await mkdir(join(root, 'src'));
  await mkdir(join(root, '.github/workflows'), { recursive: true });
  for (const [file, text] of [['package.json', '{"name":"demo"}\n'], ['Makefile', 'all:\n'], ['.github/workflows/ci.yml', 'on: push\n'],
    ['scripts/release.mjs', 'export {};\n'], ['src/app.ts', 'export const a = 1;\n']]) await writeFile(join(root, file), text);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(userData, { recursive: true, force: true });
});

const autoTask = (): FleetTask => ({ id: randomUUID(), title: 't', goal: 'g', provider: 'openai', model: 'm', workspace: root,
  autonomy: 'auto', maxTurns: 10, status: 'running', health: 'healthy', healthNote: '', checkpoint: '', turns: [], interventions: 0,
  stalls: 0, consecutiveErrors: 0, pendingNudge: '', createdAt: 1, updatedAt: 1, lastActivity: 1 });
const block = (name: string, args: Record<string, unknown>) => '```orbit-tool\n' + JSON.stringify({ name, arguments: args }) + '\n```';
const step = (task: FleetTask, text: string) => runStep({ task, text, userData, signal: new AbortController().signal });

describe('Fleet sensitive edits in automatic mode', () => {
  it.each([
    ['package.json', 'package'], ['Makefile', 'build'], ['scripts/release.mjs', 'script'], ['.github/workflows/ci.yml', 'automation'],
  ] as const)('holds %s for review and says why', async (path, flag) => {
    const before = await readFile(join(root, path), 'utf8');
    const outcome = await step(autoTask(), block('write_file', { path, text: 'changed\n' }));
    expect(outcome.toolResult ?? '').toBe('');
    expect(outcome.approval?.kind).toBe('write_file');
    expect(outcome.approval?.flags).toEqual([flag]);
    expect(await readFile(join(root, path), 'utf8')).toBe(before);
  });

  it('still refuses .npmrc outright, as a file that can hold tokens', async () => {
    const outcome = await step(autoTask(), block('write_file', { path: '.npmrc', text: 'registry=x\n' }));
    expect(outcome.approval).toBeUndefined();
    expect(outcome.toolResult).toMatch(/secret files/);
  });

  it('still applies an ordinary source edit at once', async () => {
    const outcome = await step(autoTask(), block('edit_file', { path: 'src/app.ts', find: 'a = 1', replace: 'a = 2' }));
    expect(outcome.toolResult).toBe('Updated src/app.ts.');
    expect(outcome.approval).toBeUndefined();
    expect(await readFile(join(root, 'src/app.ts'), 'utf8')).toBe('export const a = 2;\n');
  });
});

describe('Fleet network commands', () => {
  it.each(['npm install left-pad', 'git pull', 'curl.exe -o x.zip https://example.com/x.zip', 'Invoke-WebRequest example.com',
    'pip install requests', 'npx vitest', 'winget install Git.Git',
    'git -C app pull', 'git -c color.ui=never --no-pager fetch', 'npm --prefix web install', 'npm -g i typescript', 'npm exec vite', 'yarn', 'yarn; echo done',
    'npm init vite', 'corepack enable', 'uvx ruff', 'bundle install', 'docker pull alpine', 'aws s3 ls', 'Get-Date; kubectl get pods'])('flags %s', command => {
    expect(usesNetwork(command)).toBe(true);
  });

  it.each(['npm test', 'git status', 'npm run build', 'Get-ChildItem src', 'git diff --stat',
    'git -C app status', 'git --no-pager log', 'npm --prefix web test', 'npm init -y', 'yarn test', 'npm run info', 'Get-Content az.txt'])('leaves %s unflagged', command => {
    expect(usesNetwork(command)).toBe(false);
  });

  it('stays quick on a long line of options', () => {
    const started = performance.now();
    for (const line of ['git ' + '-a '.repeat(260), 'git ' + '--a '.repeat(190), 'npm ' + '-c y '.repeat(150), 'git ' + '-c '.repeat(260)]) expect(usesNetwork(line)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('marks the approval card for a network command and not for a local one', async () => {
    const network = await step(autoTask(), block('run_command', { command: 'npm install left-pad' }));
    expect(network.approval?.kind).toBe('run_command');
    expect(network.approval?.flags).toEqual(['network']);
    const local = await step(autoTask(), block('run_command', { command: 'npm test' }));
    expect(local.approval?.kind).toBe('run_command');
    expect(local.approval?.flags).toBeUndefined();
  });
});

describe('a changed file or command after review', () => {
  it('needs a new review when the file changed meanwhile', async () => {
    const task = autoTask();
    const { approval } = await step(task, block('edit_file', { path: 'package.json', find: 'demo', replace: 'demo2' }));
    await writeFile(join(root, 'package.json'), '{"name":"demo","private":true}\n');
    await expect(executeApproval(task, approval!, userData, new AbortController().signal)).rejects.toThrow(/changed after review/);
    expect(await readFile(join(root, 'package.json'), 'utf8')).toBe('{"name":"demo","private":true}\n');
  });

  it('never runs a command that differs from the one on the card', async () => {
    const task = autoTask();
    const { approval } = await step(task, block('run_command', { command: 'npm install left-pad' }));
    const swapped = { ...approval!, params: { command: 'npm install other-pad' } };
    await expect(executeApproval(task, swapped, userData, new AbortController().signal)).rejects.toThrow(/new review/);
  });
});

describe('stored approval flags', () => {
  it('keeps known flags and drops anything else', () => {
    const task = sanitizeTask({ ...autoTask(), status: 'needs-attention', approval: { id: randomUUID(), kind: 'run_command', summary: 's',
      detail: 'npm install', params: { command: 'npm install' }, requestedAt: 1, flags: ['network', 'skip-review', 7] } });
    expect(task?.approval?.flags).toEqual(['network']);
  });
});
