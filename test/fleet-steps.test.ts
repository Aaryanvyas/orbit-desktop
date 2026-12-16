import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FleetAutonomy, FleetTask } from '../src/fleet-types';
import { executeApproval, runStep } from '../src/main/fleet/steps';

let root: string;
let userData: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orbit-fleet-ws-'));
  userData = await mkdtemp(join(tmpdir(), 'orbit-fleet-data-'));
  await writeFile(join(root, 'a.txt'), 'alpha\nbeta\n');
  await writeFile(join(root, 'notes.md'), 'old text here\n');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(userData, { recursive: true, force: true });
});

function taskFor(autonomy: FleetAutonomy): FleetTask {
  return { id: randomUUID(), title: 't', goal: 'g', provider: 'openai', model: 'm', workspace: root, autonomy,
    maxTurns: 10, status: 'running', health: 'healthy', healthNote: '', checkpoint: '', turns: [], interventions: 0,
    stalls: 0, consecutiveErrors: 0, pendingNudge: '', createdAt: 1, updatedAt: 1, lastActivity: 1 };
}

const block = (name: string, args: Record<string, unknown>) => '```orbit-tool\n' + JSON.stringify({ name, arguments: args }) + '\n```';
const step = (task: FleetTask, text: string) => runStep({ task, text, userData, signal: new AbortController().signal });

describe('fleet steps', () => {
  it('uses the workspace root when a provider sends an empty optional folder', async () => {
    const task = taskFor('review');
    const list = await runStep({ task, text: '', userData, signal: new AbortController().signal,
      calls: [{ id: 'list', name: 'list_files', arguments: '{"path":""}' }] });
    expect(list.toolResult).toContain('a.txt');
    const search = await step(task, block('search_files', { path: '', pattern: 'alpha' }));
    expect(search.toolResult).toContain('a.txt');
    const read = await step(task, block('read_file', { path: '' }));
    expect(read.toolResult).toMatch(/Invalid workspace path/);
  });

  it('reads a file in the workspace right away', async () => {
    const outcome = await step(taskFor('review'), block('read_file', { path: 'a.txt' }));
    expect(outcome.toolResult).toContain('alpha');
    expect(outcome.approval).toBeUndefined();
  });

  it('keeps reads inside the workspace folder', async () => {
    const outcome = await step(taskFor('review'), block('read_file', { path: '../outside.txt' }));
    expect(outcome.toolResult).toMatch(/^The tool could not run:/);
    expect(outcome.toolResult).not.toContain('outside contents');
  });

  it('asks before editing in review mode and leaves the file alone', async () => {
    const outcome = await step(taskFor('review'), block('edit_file', { path: 'notes.md', find: 'old text', replace: 'new text' }));
    expect(outcome.approval?.kind).toBe('edit_file');
    expect(outcome.approval?.params).toMatchObject({ path: 'notes.md', replace: 'new text' });
    expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe('old text here\n');
  });

  it('applies an edit at once in automatic mode', async () => {
    const outcome = await step(taskFor('auto'), block('edit_file', { path: 'notes.md', find: 'old text', replace: 'new text' }));
    expect(outcome.toolResult).toBe('Updated notes.md.');
    expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe('new text here\n');
  });

  it('guards automatic writes even when Stop arrives during checkpoint storage', async () => {
    const controller = new AbortController();
    const text = block('edit_file', { path: 'notes.md', find: 'old text', replace: 'new text' });
    await runStep({ task: taskFor('auto'), text, userData, signal: controller.signal,
      beforeEffect: async () => controller.abort() });
    expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe('old text here\n');
  });

  it('runs an approved change later, from the saved request', async () => {
    const task = taskFor('review');
    const outcome = await step(task, block('write_file', { path: 'report.md', text: '# Findings\n' }));
    expect(outcome.approval).toBeDefined();
    const result = await executeApproval(task, outcome.approval!, userData, new AbortController().signal);
    expect(result).toBe('Updated report.md.');
    expect(await readFile(join(root, 'report.md'), 'utf8')).toBe('# Findings\n');
  });

  it('requires review for configuration and rejects a different command preview', async () => {
    const task = taskFor('auto');
    const config = await step(task, block('write_file', { path: 'AGENTS.md', text: 'Project rules' }));
    expect(config.approval?.kind).toBe('write_file');
    const { approval } = await step(taskFor('review'), block('run_command', { command: 'Get-ChildItem' }));
    await expect(executeApproval(task, { ...approval!, detail: 'A different preview' }, userData,
      new AbortController().signal)).rejects.toThrow('new review');
  });

  it('preserves intervening work when a reviewed file changes before approval', async () => {
    const task = taskFor('review');
    const { approval } = await step(task, block('write_file', { path: 'notes.md', text: 'Replacement' }));
    await writeFile(join(root, 'notes.md'), 'New work');
    await expect(executeApproval(task, approval!, userData, new AbortController().signal)).rejects.toThrow('changed after review');
    expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe('New work');
  });

  it('reports an edit whose find text does not match exactly once', async () => {
    const outcome = await step(taskFor('auto'), block('edit_file', { path: 'a.txt', find: 'missing', replace: 'x' }));
    expect(outcome.toolResult).toMatch(/^The tool could not run:/);
    expect(await readFile(join(root, 'a.txt'), 'utf8')).toBe('alpha\nbeta\n');
  });

  it('keeps inspection commands behind an approval in automatic mode', async () => {
    const task = taskFor('auto');
    const { approval, toolResult } = await step(task, block('run_command', { command: 'Get-ChildItem' }));
    expect(toolResult).toBeUndefined();
    expect(approval?.kind).toBe('run_command');
    expect(await executeApproval(task, approval!, userData, new AbortController().signal)).toContain('a.txt');
  });

  it('waits for review of a general shell command even in automatic mode', async () => {
    const task = taskFor('auto');
    const outcome = await runStep({ task, userData, text: '', signal: new AbortController().signal,
      calls: [{ id: 'tool-1', name: 'run_command', arguments: JSON.stringify({ command: 'Write-Output hello' }) }] });
    expect(outcome.approval).toMatchObject({ kind: 'run_command', detail: 'Write-Output hello' });
    if (process.platform === 'win32') {
      expect(await executeApproval(task, outcome.approval!, userData, new AbortController().signal)).toContain('hello');
    }
  });

  it('refuses risky shell commands', async () => {
    const outcome = await step(taskFor('auto'), block('run_command', { command: 'Remove-Item -Recurse -Force .' }));
    expect(outcome.toolResult).toMatch(/^Fleet cannot run that command\./);
    expect(outcome.approval).toBeUndefined();
  });

  it('turns a malformed tool block into a message for the model, not an error', async () => {
    const outcome = await step(taskFor('review'), block('delete_everything', {}));
    expect(outcome.toolResult).toMatch(/^Your tool call could not be used/);
  });

  it('turns finish into the done marker and asks no question', async () => {
    const outcome = await step(taskFor('review'), block('finish', { summary: 'Report written.' }));
    expect(outcome.text).toBe('Report written.\nSTATUS: DONE');
    expect(outcome.question).toBeUndefined();
  });

  it('does nothing when the task has no workspace', async () => {
    const task = { ...taskFor('review'), workspace: undefined };
    const outcome = await step(task, block('read_file', { path: 'a.txt' }));
    expect(outcome).toEqual({});
  });
});
