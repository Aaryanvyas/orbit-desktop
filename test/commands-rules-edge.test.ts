import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { commandLimits } from '../src/composer';
import { discoverRules, noteLimit, personalCommands, projectNotes, ruleText, workspaceCommands } from '../src/main/commands';
import { Workspace } from '../src/main/workspace';

let root: string | undefined;
async function folder() {
  root = await mkdtemp(path.join(tmpdir(), 'orbit-commands-edge-'));
  return root;
}
afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = undefined; });

it('reads inline, bracketed and listed path patterns from a rule header', () => {
  expect(ruleText('---\npaths: [src/**, "test/*.ts"]\n---\nBody')).toEqual({ paths: ['src/**', 'test/*.ts'], body: 'Body' });
  expect(ruleText('---\r\npaths:\r\n  - docs/**\r\n  - \'*.md\'\r\n---\r\nText\r\n')).toEqual({ paths: ['docs/**', '*.md'], body: 'Text' });
  expect(ruleText('No header at all')).toEqual({ paths: [], body: 'No header at all' });
  expect(ruleText('---\ntitle: x\n---\n')).toEqual({ paths: [], body: '' });
  expect(ruleText('---\npaths: a\nunterminated')).toEqual({ paths: [], body: '---\npaths: a\nunterminated' });
});

it('returns no personal commands when the folder is missing and skips bad files', async () => {
  const data = await folder();
  expect(await personalCommands(data)).toEqual([]);
  const commands = path.join(data, 'commands');
  await mkdir(commands);
  await writeFile(path.join(commands, 'ok.md'), 'description: Fine\nDo the thing');
  await writeFile(path.join(commands, 'notes.txt'), 'not markdown');
  await writeFile(path.join(commands, 'Bad Name.md'), 'spaces are not allowed');
  await writeFile(path.join(commands, 'huge.md'), 'x'.repeat(commandLimits.bytes + 1));
  await mkdir(path.join(commands, 'folder.md'));
  const found = await personalCommands(data);
  expect(found.map(command => command.name)).toEqual(['ok']);
});

it('lists workspace commands only from markdown files in the command folder', async () => {
  const base = await folder();
  const directory = path.join(base, 'project');
  await mkdir(path.join(directory, '.orbit', 'commands'), { recursive: true });
  await writeFile(path.join(directory, '.git'), '');
  await writeFile(path.join(directory, '.orbit', 'commands', 'ship.md'), 'Ship it');
  await writeFile(path.join(directory, '.orbit', 'commands', 'skip.json'), '{}');
  const scope = await Workspace.open(directory);
  expect((await workspaceCommands(scope)).map(command => command.name)).toEqual(['ship']);
  const empty = path.join(base, 'empty');
  await mkdir(empty);
  expect(await workspaceCommands(await Workspace.open(empty))).toEqual([]);
});

it('ignores blank and oversized personal notes and stops at the repository root', async () => {
  const base = await folder();
  const data = path.join(base, 'data');
  const repo = path.join(base, 'repo');
  const inner = path.join(repo, 'pkg');
  await mkdir(data); await mkdir(inner, { recursive: true });
  await mkdir(path.join(repo, '.git'));
  await writeFile(path.join(data, 'ORBIT.md'), '   \n');
  await writeFile(path.join(base, 'AGENTS.md'), 'outside the repository');
  await writeFile(path.join(repo, 'AGENTS.md'), 'repository notes');
  await writeFile(path.join(inner, 'CLAUDE.md'), 'package notes');
  await writeFile(path.join(inner, 'ORBIT.md'), 'y'.repeat(noteLimit + 1));
  const rules = await discoverRules(data, await Workspace.open(inner));
  expect(rules.map(rule => [rule.name, rule.body])).toEqual([['../AGENTS.md', 'repository notes'], ['CLAUDE.md', 'package notes']]);
  expect(new Set(rules.map(rule => rule.id)).size).toBe(2);
  expect(await discoverRules(data)).toEqual([]);
});

it('applies path-scoped notes only to matching files and honours disabled ids', async () => {
  const base = await folder();
  const data = path.join(base, 'data');
  const directory = path.join(base, 'work');
  await mkdir(data); await mkdir(directory);
  await mkdir(path.join(directory, '.git'));
  await writeFile(path.join(data, 'ORBIT.md'), 'Personal rule');
  await writeFile(path.join(directory, 'AGENTS.md'), '---\npaths: [src/**]\n---\nSource rule');
  const scope = await Workspace.open(directory);
  const rules = await discoverRules(data, scope);
  expect(await projectNotes(data, scope, [], ['README.md'])).toBe('Personal notes for every project:\nPersonal rule');
  const scoped = await projectNotes(data, scope, [], [path.join('src', 'index.ts')]);
  expect(scoped).toContain('Project notes from AGENTS.md:\nSource rule');
  const personal = rules.find(rule => rule.name === 'Personal notes')!;
  expect(await projectNotes(data, scope, [personal.id], ['README.md'])).toBe('');
  expect(await projectNotes(data, undefined, [], [])).toBe('Personal notes for every project:\nPersonal rule');
});
