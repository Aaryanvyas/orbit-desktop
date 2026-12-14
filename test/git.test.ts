import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitChanges, gitCommit, gitDiff, gitMessage, parseStatus } from '../src/main/git';
import { changesSummary, defaultChoice } from '../src/ui/changes-panel';

let root: string;
let folder: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orbit-git-'));
  folder = join(root, 'app');
  await mkdir(join(folder, 'src'), { recursive: true });
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'user.name', 'Orbit Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'core.autocrlf', 'false');
  await writeFile(join(folder, 'src', 'kept.ts'), 'export const kept = 1;\n');
  await writeFile(join(folder, 'old.txt'), 'old\n');
  await writeFile(join(root, 'outside.txt'), 'outside\n');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'Start');
});

afterEach(async () => { await rm(root, { recursive: true, force: true, maxRetries: 5 }); });

describe('parseStatus', () => {
  it('keeps entries inside the folder, relative to it, with renames, conflicts and secrets', () => {
    const output = ['?? app/new.ts', ' M app/src/kept.ts', 'R  app/b.txt', 'app/a.txt', 'UU app/clash.ts', '?? app/.env', ' M other/x.ts', ''].join('\0');
    expect(parseStatus(output, 'app/')).toEqual([
      { path: '.env', state: 'untracked', secret: true },
      { path: 'b.txt', state: 'renamed', from: 'a.txt' },
      { path: 'clash.ts', state: 'conflicted' },
      { path: 'new.ts', state: 'untracked' },
      { path: 'src/kept.ts', state: 'modified' },
    ]);
  });
});

describe('a task folder inside a repository', () => {
  it('lists only changes in the folder, with the branch', async () => {
    await writeFile(join(folder, 'src', 'kept.ts'), 'export const kept = 2;\n');
    await writeFile(join(folder, 'added.ts'), 'export {};\n');
    await writeFile(join(root, 'outside.txt'), 'changed outside\n');
    const changes = await gitChanges(folder);
    expect(changes).toMatchObject({ repository: true, branch: 'main' });
    expect(changes.files.map(file => [file.path, file.state])).toEqual([['added.ts', 'untracked'], ['src/kept.ts', 'modified']]);
    expect(changesSummary(changes)).toBe('2 files changed on main');
  });

  it('reports a folder outside any repository without failing', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'orbit-plain-'));
    try {
      expect(await gitChanges(plain)).toEqual({ repository: false, files: [] });
      expect(changesSummary({ repository: false, files: [] })).toBe('');
    } finally { await rm(plain, { recursive: true, force: true }); }
  });

  it('shows the committed and current text for edited, new and removed files', async () => {
    await writeFile(join(folder, 'src', 'kept.ts'), 'export const kept = 2;\n');
    await writeFile(join(folder, 'added.ts'), 'export {};\n');
    await unlink(join(folder, 'old.txt'));
    expect(await gitDiff(folder, 'src/kept.ts')).toEqual({ path: 'src/kept.ts', before: 'export const kept = 1;\n', after: 'export const kept = 2;\n' });
    expect(await gitDiff(folder, 'added.ts')).toEqual({ path: 'added.ts', before: null, after: 'export {};\n' });
    expect(await gitDiff(folder, 'old.txt')).toEqual({ path: 'old.txt', before: 'old\n', after: null });
    await expect(gitDiff(folder, 'src/unchanged.ts')).rejects.toThrow('no longer has changes');
  });

  it('never shows likely secrets or binary files', async () => {
    await writeFile(join(folder, '.env'), 'KEY=value\n');
    await writeFile(join(folder, 'image.bin'), Buffer.from([1, 0, 2]));
    await expect(gitDiff(folder, '.env')).rejects.toThrow('may hold secrets');
    await expect(gitDiff(folder, 'image.bin')).rejects.toThrow('not a text file');
  });

  it('commits only the chosen files, reading names literally', async () => {
    await writeFile(join(folder, 'src', 'kept.ts'), 'export const kept = 2;\n');
    await writeFile(join(folder, '[a].txt'), 'literal\n');
    await writeFile(join(folder, 'a.txt'), 'not chosen\n');
    const result = await gitCommit(folder, '  Update kept and add a literal name  ', ['src/kept.ts', '[a].txt']);
    expect(result.subject).toBe('Update kept and add a literal name');
    expect(git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort()).toEqual(['app/[a].txt', 'app/src/kept.ts']);
    expect((await gitChanges(folder)).files.map(file => file.path)).toEqual(['a.txt']);
  });

  it('commits a removal and asks for a message and files first', async () => {
    await unlink(join(folder, 'old.txt'));
    await expect(gitCommit(folder, ' ', ['old.txt'])).rejects.toThrow('Write a commit message first.');
    await expect(gitCommit(folder, 'Remove', [])).rejects.toThrow('Choose at least one file');
    await expect(gitCommit(folder, 'Remove', ['missing.txt'])).rejects.toThrow('no longer have changes');
    await gitCommit(folder, 'Remove old', ['old.txt']);
    expect(git('show', '--name-status', '--format=', 'HEAD').trim()).toBe('D\tapp/old.txt');
  });

  it('does not run a configured fsmonitor command while reading changes', async () => {
    const marker = join(root, 'fsmonitor-ran');
    await writeFile(join(root, '.git', 'monitor.sh'), '#!/bin/sh\necho ran > "' + marker.replaceAll('\\', '/') + '"\n');
    git('config', 'core.fsmonitor', '.git/monitor.sh');
    await writeFile(join(folder, 'added.ts'), 'export {};\n');
    await gitChanges(folder);
    await gitDiff(folder, 'added.ts');
    expect(existsSync(marker)).toBe(false);
  });
});

it('chooses everything except likely secrets and conflicts', () => {
  expect([...defaultChoice([{ path: 'a.ts', state: 'modified' }, { path: '.env', state: 'untracked', secret: true },
    { path: 'b.ts', state: 'conflicted' }])]).toEqual(['a.ts']);
});

it('explains git failures an owner can fix', () => {
  expect(gitMessage('Author identity unknown\n*** Please tell me who you are.')).toMatch(/name and email/);
  expect(gitMessage("fatal: Unable to create '.git/index.lock': File exists.")).toMatch(/Another Git program/);
  expect(gitMessage('husky - pre-commit hook exited with code 1 (error)')).toMatch(/hook in this repository stopped the commit/);
  expect(gitMessage('fatal: something odd')).toBe('Git could not finish. something odd');
});
