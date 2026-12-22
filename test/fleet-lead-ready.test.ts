import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { checkoutSize, freeSpace, gitProblem, projectProblem, spaceProblem } from '../src/main/fleet/lead-ready';

let root: string;
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Orbit Fixture', '-c', 'user.email=fixture@orbit.invalid', ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
beforeEach(async () => { root = await realpath(await mkdtemp(join(tmpdir(), 'orbit-ready-'))); });
afterEach(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

it('says what is wrong with a folder instead of one message for everything', async () => {
  expect(await projectProblem(root)).toMatch(/isn’t the root of a Git project/);
  git('init', '--quiet', '--initial-branch=main');
  expect(await projectProblem(root)).toMatch(/first commit/);
  await writeFile(join(root, 'a.md'), '12345');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'One');
  expect(await projectProblem(root)).toBeUndefined();
  expect(await checkoutSize(root, 'HEAD')).toBe(5);
  await mkdir(join(root, 'inner'));
  expect(await projectProblem(join(root, 'inner'))).toMatch(/isn’t the root/);
  git('worktree', 'add', '--quiet', '--detach', join(root, 'linked'));
  expect(await projectProblem(join(root, 'linked'))).toMatch(/linked copy/);
  expect(gitProblem('ENOENT', '')).toMatch(/Install Git/);
  expect(gitProblem(128, "fatal: detected dubious ownership in repository at 'D:/Work'")).toMatch(/another account/);
  expect(gitProblem(128, 'fatal: something else')).toBeUndefined();
});

it('names the drive without room, and does not stop for a drive that reports nothing', async () => {
  expect(await freeSpace(root)).toBeGreaterThan(0);
  expect(await freeSpace(join(root, 'missing'))).toBeUndefined();
  expect(await spaceProblem([root, join(root, 'b')], 2 * 1024 * 1024, async folder => folder === root ? 9e9 : 1024 * 1024)).toMatch(/^Only 1 MB is free on .+ about 2 MB/);
  expect(await spaceProblem([root], 1, async () => undefined)).toBeUndefined();
});
