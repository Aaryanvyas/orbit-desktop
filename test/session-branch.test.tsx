import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { activeBuiltIns, builtInCommands, matchCommands, mergeCommands, parseSlash } from '../src/composer';
import { decodeHistory } from '../src/main/history-codec';
import { confirmUploads, uploadsForReply } from '../src/main/attachment-turns';
import { uploadReview } from '../src/upload-sharing';
import { AttachmentStore } from '../src/main/attachments';
import { branchSession, sessionGuard, unreferencedUploads } from '../src/main/session-branch';
import { Workspace } from '../src/main/workspace';
import { forkChat } from '../src/preferences';
import { currentPlan, type Thread } from '../src/shared';
import { activePath, addChild, fromLinear } from '../src/tree';
import { resumeMatches } from '../src/ui/chat-search';
import { Palette } from '../src/ui/palette';

const chat = (): Thread => ({
  id: 'first', title: 'Design', mode: 'chat', updated: 100, projectId: 'book', queued: ['Old request'],
  messages: [{ id: 'u', role: 'user', text: 'Pick a title', status: 'done' }],
});

it('keeps only the chosen conversation path and no waiting sends across a restart', async () => {
  const original = chat();
  const first = addChild(fromLinear(original.messages), 'u', { id: 'a', role: 'assistant', text: 'Earlier', status: 'done' });
  const active = addChild(first, 'u', { id: 'b', role: 'assistant', text: 'Later', status: 'done' });
  const tree = addChild(active, 'b', { id: 'card', role: 'assistant', text: 'Read-only note', displayOnly: true });
  Object.assign(original, tree, { messages: activePath(tree) });
  const branch = await branchSession(original, 'second', 'New direction', 200, () => true);
  const fork = forkChat(original, 'third', 300);
  expect(fork.queued).toBeUndefined();
  expect(fork.nodes?.a.text).toBe('Earlier');
  expect(fork.nodes?.card.displayOnly).toBe(true);
  expect(branch.nodes?.card).toBeUndefined();
  expect(branch.nodes?.a).toBeUndefined();
  expect(branch.messages.map(turn => turn.text)).toEqual(['Pick a title', 'Later']);
  expect(branch).toMatchObject({ id: 'second', projectId: 'book', title: 'New direction' });
  const saved = decodeHistory(JSON.stringify({ threads: [original, branch, fork] }));
  expect(saved.data.threads).toHaveLength(3);
  expect(saved.data.threads[1].queued).toBeUndefined();
  expect(saved.data.threads[0].queued).toEqual(['Old request']);
  branch.messages[0].text = 'Another title';
  expect(original.messages[0].text).toBe('Pick a title');
});

it('returns folder branches to Plan without inheriting permission, tool history or an actionable plan', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'orbit-branch-'));
  try {
    const workspace = await Workspace.open(dir);
    const source: Thread = { ...chat(), mode: 'act', workspace: dir, workspaceId: workspace.id,
      options: { policy: { edit_file: 'allow', read_file: 'deny' }, disabled: ['notes'], trusted: 'f'.repeat(64), webSearch: true },
      plan: 'Earlier', finished: true, steps: [{ id: 's', name: 'write_file', params: {}, status: 'approved', checkpoint: true }],
      messages: [...chat().messages, { id: 'tool', role: 'tool', text: 'Earlier output' },
        { id: 'reply', role: 'assistant', status: 'done', text: '1. Inspect notes\n2. Choose a title' }],
    };
    const branch = await branchSession(source, 'copy', '', 200, () => true);
    expect(branch.mode).toBe('plan');
    expect(branch.workspaceId).toBe(workspace.id);
    expect(branch.options).toEqual({ disabled: ['notes'], policy: { edit_file: 'ask', read_file: 'deny' } });
    expect(source.options?.policy?.edit_file).toBe('allow');
    expect(branch.messages.map(turn => turn.id)).toEqual(['u', 'reply']);
    expect(currentPlan({ ...branch, messages: source.messages })).toContain('Inspect');
    expect(currentPlan(branch)).toBeUndefined();
    const saved = decodeHistory(JSON.stringify({ threads: [branch] })).data.threads[0];
    expect(currentPlan(saved)).toBeUndefined();
    for (const key of ['steps', 'plan', 'finished', 'queued', 'resume']) expect(branch).not.toHaveProperty(key);
    await expect(branchSession({ ...source, workspaceId: 'changed' }, 'copy', '', 200, () => true)).rejects.toThrow('changed');
    await expect(branchSession(source, 'copy', '', 200, vi.fn().mockReturnValueOnce(true).mockReturnValue(false))).rejects.toThrow('changed');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it('never branches a temporary, empty, busy or pending session', async () => {
  const sources: Thread[] = [{ ...chat(), temporary: true }, { ...chat(), messages: [] },
    { ...chat(), steps: [{ id: 'p', name: 'edit_file', params: {}, status: 'pending' }] }];
  for (const source of sources) await expect(branchSession(source, 'copy', '', 0, () => true)).rejects.toThrow();
  await expect(branchSession(chat(), 'copy', '', 0, () => false)).rejects.toThrow();
});

it('shows recent saved sessions by time without unrelated actions and searches archived chats explicitly', () => {
  const records = [chat(), { ...chat(), id: 'empty', messages: [] }, { ...chat(), id: 'old', archived: true },
    { ...chat(), id: 'latest', title: 'Book', updated: 900 }, { ...chat(), id: 'temporary', temporary: true }];
  expect(resumeMatches(records, '').map(match => match.id)).toEqual(['latest', 'first']);
  expect(resumeMatches(records, 'ook').map(match => match.id)).toEqual(['latest']);
  expect(resumeMatches(records, 'archived:').map(match => match.id)).toEqual(['old']);
  const html = renderToStaticMarkup(<Palette resume="" actions={[{ label: 'Unrelated', icon: 'chat', run: vi.fn() }]}
    chats={records} openChat={vi.fn()} close={vi.fn()}/>);
  expect(html).toContain('Resume a saved chat or task');
  expect(html).not.toContain('Unrelated');
  expect(html.indexOf('Book')).toBeLessThan(html.indexOf('Design'));
});

it('keeps file commands in tasks and preserves custom names', () => {
  expect(parseSlash('/branch Second pass')).toEqual({ name: 'branch', args: 'Second pass' });
  const chatNames = matchCommands('', builtInCommands, false).map(option => option.name);
  expect(chatNames).toEqual(expect.arrayContaining(['branch', 'resume']));
  expect(chatNames).not.toContain('undo');
  expect(chatNames).not.toContain('instructions');
  const commands = mergeCommands([{ name: 'resume', source: 'personal', description: 'Saved', body: 'Text' }], []);
  expect(activeBuiltIns(commands).some(command => command.name === 'resume')).toBe(false);
});

it('invalidates a prepared undo when its session state is no longer current', () => {
  const thread: Thread = { ...chat(), steps: [] };
  const original = sessionGuard(thread, () => true);
  expect(original()).toBe(true);
  thread.steps!.push({ id: 's', name: 'edit_file', params: {}, status: 'approved' });
  expect(original()).toBe(false);
  const fileReview = sessionGuard(thread, () => true);
  thread.messages.push({ id: 'next', role: 'user', text: 'Another turn' });
  expect(fileReview()).toBe(false);
  const latest = sessionGuard(thread, () => true);
  thread.options = { disabled: ['notes'] };
  expect(latest()).toBe(false);
});

it.each(['original', 'branch', 'fork'])('keeps shared uploads when the %s is deleted first', async first => {
  const dir = await mkdtemp(path.join(tmpdir(), 'orbit-session-files-'));
  const store = new AttachmentStore(dir, () => { throw new Error('Not an image'); });
  try {
    const shared = await store.add('draft.txt', Buffer.from('Read this later'), false);
    const single = await store.add('private.txt', Buffer.from('Older revision'), false);
    store.commit([shared, single]);
    const original = chat();
    original.messages[0].attachments = [shared];
    const copy = first === 'fork' ? forkChat(original, 'copy', 200) : await branchSession(original, 'copy', '', 200, () => true);
    const [deleted, saved] = first === 'original' ? [original, copy] : [copy, original];
    const tree = addChild(fromLinear(saved.messages), null, { id: 'alternate', role: 'user', text: 'New draft' });
    Object.assign(saved, tree, { messages: activePath(tree), archived: true });
    const removedTree = addChild(fromLinear(deleted.messages), null, { id: 'extra', role: 'user', text: 'Another', attachments: [single] });
    Object.assign(deleted, removedTree, { messages: activePath(removedTree) });
    await store.removeChat(unreferencedUploads(deleted, { threads: [saved] }));
    expect(await store.text(shared.id)).toBe('Read this later');
    await expect(store.text(single.id)).rejects.toThrow();
    expect(unreferencedUploads(saved, { threads: [], projects: [{
      id: 'book', name: 'Book', color: 'sun', files: [shared], instructions: '', created: 1, updated: 2,
    }] })).toEqual([]);
    await store.removeChat(unreferencedUploads(saved, { threads: [] }));
    expect(await readdir(path.join(dir, 'attachments'))).toEqual([]);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it('keeps attachments visible but never copies permission to send them, even on a hidden path', async () => {
  const model = { id: 'local', name: 'Local', kind: 'custom' as const, url: 'http://127.0.0.1:8910/v1', model: 'reader' };
  const files = [{ id: 'draft', kind: 'text' as const, mime: 'text/plain', name: 'draft.txt', size: 8 }];
  const reviewed = confirmUploads(files, model, true, uploadReview(files, model)?.confirmation);
  const turn = { ...chat().messages[0], ...reviewed };
  const paths = addChild(fromLinear([turn]), null, { ...turn, id: 'other' });
  const original = { ...chat(), ...paths, messages: structuredClone(activePath(paths)) };
  const fork = forkChat(original, 'full', 100);
  const branch = await branchSession(original, 'selected', '', 200, () => true);
  for (const copy of [fork, branch, forkChat({ ...chat(), messages: [turn] }, 'legacy', 300)]) {
    for (const message of [...copy.messages, ...Object.values(copy.nodes ?? {})]) {
      expect(message.attachments).toEqual(files);
      expect(message.uploadReceipt).toBeUndefined();
      expect(uploadsForReply([message], model)[0].attachments).toEqual([]);
    }
  }
  expect(Object.values(original.nodes).every(message => message.uploadReceipt === reviewed.uploadReceipt)).toBe(true);
  expect(uploadsForReply(original.messages, model)[0].attachments).toEqual(files);
});
