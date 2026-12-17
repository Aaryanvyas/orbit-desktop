import { expect, it, vi } from 'vitest';
import { link, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { defaultData, Storage } from '../src/main/storage';
import { groupChats } from '../src/ui/groups';
import { HistoryReview } from '../src/main/history-review';
import { historyImportBytes, readHistoryExport } from '../src/main/history-import';
import { readPickedHistory } from '../src/main/history-file';
import type { AppData } from '../src/shared';

vi.mock('electron', () => ({ safeStorage: {} }));

const source = Buffer.from(JSON.stringify([{ id: 'demo', title: 'Local notes', update_time: 10, mapping: {
  a: { parent: null, message: { author: { role: 'user' }, content: { content_type: 'text', parts: ['Private text'] } } },
} }]));
const pick = async (ids: string[]) => readHistoryExport(source, ids);
const existing = (): AppData => ({ ...defaultData(), threads: [
  { id: 'current', title: 'Current', mode: 'chat', updated: 1, messages: [] },
] });
async function directory(test: (path: string) => Promise<void>) {
  // Windows runners can abbreviate the temporary folder. Use the picker’s canonical form.
  const root = await mkdtemp(join(await realpath(tmpdir()), 'orbit-history-'));
  try { await test(root); } finally { await rm(root, { recursive: true, force: true }); }
}

it('does not invent an epoch date when a conversation has no recorded time', async () => {
  const { chats } = await pick([]);
  expect(groupChats([{ ...chats[0], updated: 0 }], new Date())[0].label).toBe('Undated');
});

it('reads just a regular selected file, refuses links, non-files, oversized or unrelated files and hides paths', () => directory(async root => {
  const folder = join(root, 'export');
  await mkdir(folder);
  const file = join(folder, 'conversations-01.json');
  await writeFile(file, source);
  expect((await readPickedHistory(file, [])).chats).toHaveLength(1);
  await symlink(folder, join(root, 'alias'), 'junction');
  await expect(readPickedHistory(join(root, 'alias', 'conversations-01.json'), [])).rejects.toThrow('Orbit couldn’t read');
  for (const name of ['profile.json', 'conversations.zip', 'conversations.json']) {
    await expect(readPickedHistory(join(root, name), [])).rejects.toThrow(/^Choose conversations|^Orbit couldn’t read that file/);
  }
  await expect(readPickedHistory('conversations.json', [])).rejects.toThrow('Choose conversations');
  await truncate(file, historyImportBytes + 1);
  await expect(readPickedHistory(file, [])).rejects.toThrow('128 MB');
  await writeFile(file, source);
  await link(file, join(root, 'conversations.json'));
  await expect(readPickedHistory(file, [])).rejects.toThrow('Orbit couldn’t read');
}));

it('returns counts only; a delayed read, canceled or replaced preview or replay can never save', async () => {
  const owner = new HistoryReview(), data = existing(), write = vi.fn();
  const preview = await owner.choose('one', data, pick);
  expect(preview).toMatchObject({ count: 1, messages: 1, duplicates: 0, skipped: 0, latest: 10000 });
  expect(JSON.stringify(preview)).not.toMatch(/Private text|Local notes|import-/);
  const delayed = owner.choose('two', data, async (ids, signal) => {
    await Promise.resolve();
    expect(signal.aborted).toBe(true);
    return pick(ids);
  });
  owner.cancel('two');
  expect(await delayed).toBeUndefined();
  const next = await owner.choose('three', data, pick);
  await expect(owner.confirm(preview!.token!, data, write)).rejects.toThrow('out of date');
  owner.cancel('three');
  await expect(owner.confirm(next!.token!, data, write)).rejects.toThrow('out of date');
  expect(write).not.toHaveBeenCalled();
  expect(data).toEqual(existing());
});

it('expires unused reviews and invalidates a preview when history changed', async () => {
  const owner = new HistoryReview(), data = existing(), write = vi.fn(async () => {});
  vi.useFakeTimers();
  try {
    const expired = await owner.choose('one', data, pick);
    vi.advanceTimersByTime(300_001);
    await expect(owner.confirm(expired!.token!, data, write)).rejects.toThrow('out of date');
    // After sleep the wall clock can be past the deadline before a queued timer runs.
    const suspended = await owner.choose('asleep', data, pick);
    vi.setSystemTime(Date.now() + 300_000);
    await expect(owner.confirm(suspended!.token!, data, write)).rejects.toThrow('out of date');
    const stale = await owner.choose('two', data, pick);
    data.threads.splice(0);
    await expect(owner.confirm(stale!.token!, data, write)).rejects.toThrow('out of date');
    expect(write).not.toHaveBeenCalled();
    expect(data.threads).toEqual([]);
  } finally { vi.useRealTimers(); }
});

it('does not publish before a successful save; the next save keeps concurrent edits and adds no duplicates', () => directory(async path => {
  const owner = new HistoryReview(), data = existing(), storage = new Storage(path);
  await storage.write(data);
  const preview = await owner.choose('one', data, pick);
  const saving = owner.confirm(preview!.token!, data, next => storage.write(next));
  expect(data.threads).toHaveLength(1);
  data.threads[0].title = 'Changed';
  const after = owner.saving!.then(() => storage.write(data));
  await expect(owner.confirm(preview!.token!, data, vi.fn())).rejects.toThrow('out of date');
  await Promise.all([saving, after]);
  const reopened = await storage.load();
  expect(reopened.threads.map(chat => chat.title)).toEqual(['Changed', 'Local notes']);
  reopened.threads[1].title = 'Renamed';
  const again = await owner.choose('two', reopened, pick);
  expect(again).toMatchObject({ count: 0, duplicates: 1, token: undefined });
  expect(reopened.threads[1].title).toBe('Renamed');
}));

it('keeps the previous checkpoint and never leaks an unsuccessful batch into a later save', () => directory(async path => {
  const owner = new HistoryReview(), data = existing();
  const replace = vi.fn(rename);
  const storage = new Storage(path, { read: readFile, writeExclusive: vi.fn(), rename: replace, pause: vi.fn() });
  await storage.write(data);
  replace.mockRejectedValueOnce({ code: 'ENOSPC' });
  const preview = await owner.choose('one', data, pick);
  await expect(owner.confirm(preview!.token!, data, next => storage.write(next))).rejects.toMatchObject({ name: 'SaveError' });
  expect((await storage.load()).threads).toHaveLength(1);
  expect(data).toEqual(existing());
  data.threads[0].title = 'Later edit';
  await storage.write(data);
  expect((await storage.load()).threads.map(chat => chat.title)).toEqual(['Later edit']);
}));
