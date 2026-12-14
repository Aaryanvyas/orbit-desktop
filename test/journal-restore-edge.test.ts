import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { Workspace } from '../src/main/workspace';
import { applyChanges, prepareRestore, previewWrite, textDigest } from '../src/main/journal';

const task = '5b0c9a3e-1d2f-4e6a-8b7c-9d0e1f2a3b4c';
const first = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const second = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
let root: string | undefined;

async function setup() {
  root = await mkdtemp(path.join(tmpdir(), 'orbit-journal-edge-'));
  const directory = path.join(root, 'workspace');
  const profile = path.join(root, 'profile');
  await mkdir(directory);
  return { directory, profile, scope: await Workspace.open(directory) };
}
afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = undefined; });

it('digests a missing file differently from empty text', () => {
  expect(textDigest(null)).toBe('missing');
  expect(textDigest('')).toMatch(/^[a-f0-9]{64}$/);
  expect(textDigest('a')).not.toBe(textDigest('b'));
});

it('refuses no-op, missing-target, NUL and oversized previews', async () => {
  const { scope, directory } = await setup();
  await writeFile(path.join(directory, 'same.txt'), 'same');
  await expect(previewWrite(scope, 'same.txt', 'same')).rejects.toThrow('as it is');
  await expect(previewWrite(scope, 'absent.txt', 'x', 'old')).rejects.toThrow('does not exist');
  await expect(previewWrite(scope, 'zero.txt', 'a\u0000b')).rejects.toThrow('writing limit');
  await expect(previewWrite(scope, 'big.txt', 'x'.repeat(262_145))).rejects.toThrow('writing limit');
  const created = await previewWrite(scope, 'new.txt', 'hello');
  expect(created).toEqual({ path: 'new.txt', before: null, after: 'hello' });
});

it('rejects checkpoint identities that are not UUID-shaped before touching files', async () => {
  const { scope, directory, profile } = await setup();
  await writeFile(path.join(directory, 'a.txt'), 'A');
  const change = await previewWrite(scope, 'a.txt', 'B');
  for (const [badTask, badStep] of [['..', first], [task, path.join('..', 'escape')], [task, ''], [task + 'x', first]]) {
    await expect(applyChanges(scope, profile, badTask, badStep, [change])).rejects.toThrow('checkpoint identity');
  }
  expect(await readFile(path.join(directory, 'a.txt'), 'utf8')).toBe('A');
  await expect(prepareRestore(scope, profile, task, ['not-a-step'])).rejects.toThrow('checkpoint identity');
});

it('creates and then restores away a new file, and refuses a reused step id', async () => {
  const { scope, directory, profile } = await setup();
  const created = await previewWrite(scope, 'fresh.txt', 'brand new');
  await applyChanges(scope, profile, task, first, [created]);
  expect(await readFile(path.join(directory, 'fresh.txt'), 'utf8')).toBe('brand new');
  await expect(applyChanges(scope, profile, task, first, [await previewWrite(scope, 'other.txt', 'x')])).rejects.toThrow();
  const restore = await prepareRestore(scope, profile, task, [first]);
  expect(restore).toEqual([{ path: 'fresh.txt', before: 'brand new', after: null }]);
  await applyChanges(scope, profile, task, second, restore);
  await expect(readFile(path.join(directory, 'fresh.txt'), 'utf8')).rejects.toThrow();
});

it('merges consecutive steps into one restore and drops files that end where they started', async () => {
  const { scope, directory, profile } = await setup();
  await writeFile(path.join(directory, 'a.txt'), 'v1');
  await writeFile(path.join(directory, 'b.txt'), 'keep');
  await applyChanges(scope, profile, task, first, [await previewWrite(scope, 'a.txt', 'v2'), await previewWrite(scope, 'b.txt', 'temp')]);
  await applyChanges(scope, profile, task, second, [await previewWrite(scope, 'a.txt', 'v3'), await previewWrite(scope, 'b.txt', 'keep')]);
  const restore = await prepareRestore(scope, profile, task, [first, second]);
  expect(restore).toEqual([{ path: 'a.txt', before: 'v3', after: 'v1' }]);
});

it('refuses a checkpoint from another workspace and an edited file at restore time', async () => {
  const { scope, directory, profile } = await setup();
  await writeFile(path.join(directory, 'a.txt'), 'one');
  await applyChanges(scope, profile, task, first, [await previewWrite(scope, 'a.txt', 'two')]);
  const receipt = path.join(profile, 'checkpoints', task, first, 'changes.json');
  const saved = JSON.parse(await readFile(receipt, 'utf8'));
  await writeFile(path.join(directory, 'a.txt'), 'edited elsewhere');
  await expect(prepareRestore(scope, profile, task, [first])).rejects.toThrow('changed since review');
  await writeFile(receipt, JSON.stringify({ ...saved, workspace: 'someone-else' }));
  await expect(prepareRestore(scope, profile, task, [first])).rejects.toThrow('different workspace');
});

it('refuses discontinuous history between two receipts', async () => {
  const { scope, directory, profile } = await setup();
  await writeFile(path.join(directory, 'a.txt'), 'one');
  await applyChanges(scope, profile, task, first, [await previewWrite(scope, 'a.txt', 'two')]);
  await writeFile(path.join(directory, 'a.txt'), 'three');
  await applyChanges(scope, profile, task, second, [await previewWrite(scope, 'a.txt', 'four')]);
  await expect(prepareRestore(scope, profile, task, [first, second])).rejects.toThrow('discontinuous');
});
