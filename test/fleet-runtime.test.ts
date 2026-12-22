import { createServer } from 'node:net';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { FleetTask } from '../src/fleet-types';
import { portFree, WorkerPorts } from '../src/main/fleet/runtime';
import { executeApproval, runtimeRules } from '../src/main/fleet/steps';
import { clearSandbox, prepareSandbox, sandboxEnvironment, workspaceSid } from '../src/main/sandbox';
import { reviewTaskCommand } from '../src/main/shell';

vi.mock('electron', () => ({ safeStorage: {} }));

it('gives workers that run together different ports and keeps each one until its worker ends', async () => {
  const busy = new Set([42_010]);
  const ports = new WorkerPorts(async port => !busy.has(port));
  const working = new Set(['a', 'b', 'c']);
  const port = (id: string) => ports.port(id, other => working.has(other));
  const [first, second, third] = await Promise.all([port('a'), port('b'), port('c')]);
  expect(first).toBe(42_000);
  expect([second, third].sort()).toEqual([42_020, 42_030]);
  // Its own server is listening there now, and it is still the same worker's port.
  busy.add(42_000);
  expect(await port('a')).toBe(42_000);
  working.delete('b');
  working.add('d');
  expect(await port('d')).toBe(second);
  ports.release('a');
  busy.delete(42_000);
  working.add('e');
  expect(await port('e')).toBe(42_000);
  expect(await new WorkerPorts(async () => false).port('x', () => true)).toBeUndefined();
});

it('sees a port that another program uses', async () => {
  const server = createServer();
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as { port: number };
  expect(await portFree(port)).toBe(false);
  await new Promise(done => server.close(done));
  expect(await portFree(port)).toBe(true);
});

it('keeps package caches with a separate copy only, and lets a command read its own port', () => {
  const sandbox = { temp: 'T', sid: workspaceSid('1:20') };
  const plain = sandboxEnvironment({}, sandbox, 'X');
  expect(plain).not.toHaveProperty('PORT');
  expect(plain).not.toHaveProperty('CARGO_HOME');
  expect(sandboxEnvironment({}, { ...sandbox, port: 42_010, copy: true }, 'X')).toMatchObject({ PORT: '42010', CARGO_HOME: join('T', 'cargo'), GRADLE_USER_HOME: join('T', 'gradle') });
  expect(reviewTaskCommand('npm.cmd run dev -- --port $env:PORT', 'C:\\work')).toEqual({ risks: [] });
  for (const command of ['Get-Content $env:PORTABLE', 'type $env:USERPROFILE\\x', "$env:PORT = '1'"]) expect(reviewTaskCommand(command, 'C:\\work').blocked, command).toBeTruthy();
});

it('tells only workers that can run commands about their port, and those in a copy to install there', () => {
  const task = { workspace: 'C:\\work' } as FleetTask;
  expect(runtimeRules(task)[0]).toContain('$env:PORT');
  expect(runtimeRules(task)[0]).not.toContain('fresh copy');
  expect(runtimeRules({ ...task, worktree: { root: 'x', branch: 'b', source: 's' } })[0]).toContain('install its packages here');
  expect(runtimeRules({ ...task, group: {} as FleetTask['group'] })).toEqual([]);
  expect(runtimeRules({} as FleetTask)).toEqual([]);
});

it.runIf(process.platform === 'win32')('runs an approved command with its port, and clears what a finished copy left', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'orbit-runtime-')));
  try {
    const work = join(base, 'work'), data = join(base, 'data');
    await mkdir(work);
    const task = { id: 'a', workspace: work, worktree: { root: work, branch: 'b', source: work } } as FleetTask;
    const command = "'port ' + $env:PORT";
    const approval = { id: '1', kind: 'run_command' as const, summary: '', detail: command, params: { command }, requestedAt: 1 };
    expect(await executeApproval(task, approval, data, new AbortController().signal, undefined, undefined, async () => 42_050)).toContain('port 42050');
    const { temp, sid } = await prepareSandbox(data, work);
    const id = (await import('../src/main/workspace')).Workspace.open(work).then(workspace => workspace.id);
    expect(workspaceSid(await id)).toBe(sid);
    await clearSandbox(data, await id);
    await expect(realpath(temp)).rejects.toThrow();
  } finally { await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
}, 90_000);
