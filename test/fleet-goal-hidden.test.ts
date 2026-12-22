import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, toNamespacedPath } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { materializePinnedScope } from '../src/main/fleet/goal-copy';
import { changes } from '../src/main/fleet/goal-merge';
import { pinProject } from '../src/main/fleet/goal-review';

let directory: string, root: string, data: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const add = async (path: string, text: string | Buffer) => {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(toNamespacedPath(join(root, path)), text);
};
async function copy() {
  git('-c', 'core.longpaths=true', 'add', '-A');
  git('commit', '--quiet', '-m', 'Base');
  const plan = { goal: 'Change it', folder: root, parallel: 1, turns: 1, minutes: 6, tasks: [{ name: 'One', scope: 'src', after: [] }] };
  const { root: at } = await materializePinnedScope({ plan, pin: await pinProject(plan), model: 'local', waves: [] }, 1, data, new AbortController().signal);
  return { root: at, scope: 'src' };
}

beforeEach(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), 'orbit-hidden-')));
  root = join(directory, 'Project');
  data = join(directory, 'data');
  await mkdir(root);
  await mkdir(data);
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'user.name', 'Orbit Fixture');
  git('config', 'user.email', 'fixture@orbit.invalid');
  git('config', 'core.autocrlf', 'false');
  await add('src/notes.md', 'first line\n');
});
afterEach(() => rm(toNamespacedPath(directory), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

it('does not lose a file the worker wrote over one its copy left out', async () => {
  await add('src/large.json', Buffer.alloc(600 * 1024, 'a'));
  const task = await copy();
  expect(await changes(task)).toEqual([]);
  await writeFile(join(task.root, 'src', 'large.json'), '{}\n');
  await writeFile(join(task.root, 'src', 'new.md'), 'new\n');
  expect(await changes(task)).toMatch(/src\/large\.json/);
});

it('does not lose a new file the project ignores', async () => {
  await add('.gitignore', 'data/\n*.log\n');
  const task = await copy();
  await mkdir(join(task.root, 'src', 'data'));
  await writeFile(join(task.root, 'src', 'data', 'rates.json'), '{}\n');
  expect(await changes(task)).toMatch(/src\/data\/rates\.json/);
});

it('reads a path longer than Windows usually allows', async () => {
  const deep = 'src/' + Array.from({ length: 5 }, (_, i) => 'a-long-folder-name-for-this-test-' + i).join('/') + '/notes.md';
  await add(deep, 'deep\n');
  const task = await copy();
  expect(join(task.root, deep).length).toBeGreaterThan(260);
  expect(await changes(task)).toEqual([]);
  await writeFile(toNamespacedPath(join(task.root, deep)), 'changed\n');
  expect(await changes(task)).toEqual([{ path: deep, hash: expect.stringMatching(/^[a-f0-9]{40}$/) }]);
});
