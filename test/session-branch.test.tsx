import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { activeBuiltIns, builtInCommands, matchCommands, mergeCommands, parseSlash } from '../src/composer';
import { decodeHistory } from '../src/main/history-codec';
import { branchSession, sessionGuard } from '../src/main/session-branch';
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
  const tree = addChild(first, 'u', { id: 'b', role: 'assistant', text: 'Later', status: 'done' });
  Object.assign(original, tree, { messages: activePath(tree) });
  const branch = await branchSession(original, 'second', 'New direction', 200, () => true);
  const fork = forkChat(original, 'third', 300);
  expect(fork.queued).toBeUndefined();
  expect(fork.nodes?.a.text).toBe('Earlier');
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
