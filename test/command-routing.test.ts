import { expect, test, vi } from 'vitest';
import { commandScope, commandsInScope, routeSlash } from '../src/command-routing';
import type { SlashCommand } from '../src/composer';

const folder = { id: 'draft', mode: 'plan' as const, workspace: 'sample', workspaceId: 'a' };
const note: SlashCommand = { name: 'summary', description: 'Summarize', source: 'workspace', body: 'Cover $ARGUMENTS' };
const slash = { name: note.name, args: 'today' };
const list = (...commands: SlashCommand[]) => async () => ({ ok: true as const, value: commands });

test('a command preview belongs to one session, folder identity and project', () => {
  const cache = { scope: commandScope(folder, 'notes'), commands: [note] };
  expect(commandsInScope(cache, commandScope(folder, 'notes'))).toEqual([note]);
  for (const scope of [
    commandScope({ ...folder, id: 'new' }, 'notes'), commandScope({ ...folder, workspaceId: 'b' }, 'notes'),
    commandScope({ ...folder, workspace: 'other' }, 'notes'), commandScope(folder, 'another'), commandScope(),
  ]) expect(commandsInScope(cache, scope)).toBeUndefined();
});

test('pasting a slash command in another session resolves only its own command', async () => {
  const cache = { scope: commandScope(folder), commands: [note] };
  const preview = commandsInScope(cache, commandScope({ ...folder, id: 'other' }));
  const local = { ...note, body: 'Explain' };
  expect(await routeSlash(slash, preview, list(local))).toMatchObject({ kind: 'message', expanded: 'Explain\n\ntoday' });
  const missing = await routeSlash(slash, preview, list());
  expect(missing).toEqual({ kind: 'message', commands: [] });
});

test('a removed, replaced or newly shadowed command does not run or silently send text', async () => {
  for (const replacement of [[], [{ ...note, body: 'Other notes' }], [{ ...note, source: 'personal' as const }], [{ ...note, skill: true }]]) {
    expect(await routeSlash(slash, [note], list(...replacement))).toMatchObject({ kind: 'stop', commands: replacement });
  }
  const override = { ...note, name: 'branch' };
  const branch = { name: 'branch', args: 'alternate' };
  expect(await routeSlash(branch, [], list(override))).toMatchObject({ kind: 'stop' });
  expect(await routeSlash(branch, [override], list())).toMatchObject({ kind: 'stop' });
  expect(await routeSlash(branch, undefined, list(override))).toMatchObject({ kind: 'message', expanded: 'Cover alternate' });
  expect(await routeSlash(branch, undefined, list())).toMatchObject({ kind: 'built-in' });
});

test('failed command checks leave the draft alone without falling back to an older body', async () => {
  const failure = async () => ({ ok: false as const, error: 'Unavailable' });
  expect(await routeSlash(slash, [note], failure)).toMatchObject({ kind: 'stop' });
  expect(await routeSlash(slash, undefined, async () => { throw new Error('Closed'); })).toMatchObject({ kind: 'stop' });
});

test('reserved names never read prompt files and a prompt cannot become a second command', async () => {
  const load = vi.fn(list({ ...note, name: 'clear' }));
  expect(await routeSlash({ name: 'clear', args: '' }, undefined, load)).toEqual({ kind: 'built-in' });
  expect(load).not.toHaveBeenCalled();
  const command = { ...note, body: '/clear $ARGUMENTS' };
  expect(await routeSlash(slash, [command], list(command))).toMatchObject({ kind: 'message', expanded: '/clear today' });
});
