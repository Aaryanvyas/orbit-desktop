import { createHash } from 'node:crypto';
import { matchesGlob } from 'node:path';
import { homedir } from 'node:os';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { commandLimits, mergeCommands, mergeSkills, parseCommandFile, type SlashCommand } from '../composer';
import { personalSkills, workspaceSkills } from './skills';
import type { Workspace } from './workspace';

export const workspaceCommandFolder = '.orbit/commands';
export const noteLimit = 24_000;

/** Reads a small regular file from Orbit's own data folder. Links and large files are skipped. */
async function personalFile(location: string, limit: number) {
  const stat = await lstat(location);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit) return undefined;
  return readFile(location, 'utf8');
}

export async function personalCommands(dataFolder: string): Promise<SlashCommand[]> {
  const folder = path.join(dataFolder, 'commands');
  let names: string[];
  try { names = (await readdir(folder)).filter(name => name.toLowerCase().endsWith('.md')).slice(0, commandLimits.files); }
  catch { return []; }
  const found: SlashCommand[] = [];
  for (const name of names) {
    try {
      const text = await personalFile(path.join(folder, name), commandLimits.bytes);
      const command = text === undefined ? undefined : parseCommandFile(name, 'personal', text);
      if (command) found.push(command);
    } catch { /* An unreadable command file is left out of the menu. */ }
  }
  return found;
}

export async function workspaceCommands(scope: Workspace): Promise<SlashCommand[]> {
  let entries: { path: string; kind: string }[];
  try { entries = await scope.list(workspaceCommandFolder, commandLimits.files); }
  catch { return []; }
  const found: SlashCommand[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'file' || !entry.path.toLowerCase().endsWith('.md')) continue;
    try {
      const command = parseCommandFile(path.basename(entry.path), 'workspace', await scope.text(entry.path, commandLimits.bytes));
      if (command) found.push(command);
    } catch { /* Oversized, binary or blocked files are left out. */ }
  }
  return found;
}

/** Custom commands and skills for the composer menu. Project files are only read for a task with a folder. */
export async function customCommands(dataFolder: string, scope?: Workspace, plugins: readonly SlashCommand[] = []) {
  const commands = mergeCommands(await personalCommands(dataFolder), scope ? await workspaceCommands(scope) : []);
  return mergeSkills(commands, [...plugins, ...await personalSkills(dataFolder)], scope ? await workspaceSkills(scope) : []);
}

export const projectNoteFiles = ['ORBIT.md', 'AGENTS.md', 'CLAUDE.md', '.clinerules'] as const;

export function ruleText(text: string) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  const raw = header?.[1].match(/^paths:\s*([^\r\n]*(?:\r?\n[ \t]*-[^\r\n]*)*)/m)?.[1];
  const paths = raw?.replace(/^\[|\]$/g, '').split(/,|\r?\n/).map(item =>
    item.trim().replace(/^-\s*/, '').replace(/^['"]|['"]$/g, '')).filter(Boolean) ?? [];
  return { paths, body: text.slice(header?.[0].length ?? 0).trim() };
}

export async function discoverRules(dataFolder: string, scope?: Workspace) {
  const rules: { name: string; id: string; paths: string[]; body: string; base: string }[] = [];
  const add = (name: string, base: string, text?: string) => {
    if (!text?.trim()) return;
    const id = createHash('sha256').update(JSON.stringify([base, name])).digest('hex');
    rules.push({ name, base, id, ...ruleText(text) });
  };
  try { add('Personal notes', scope?.directory ?? dataFolder, await personalFile(path.join(dataFolder, 'ORBIT.md'), noteLimit)); }
  catch { /* Optional. */ }
  if (!scope) return rules;
  const dirs = [scope.directory];
  while (dirs.length < 12) {
    const here = dirs[0];
    if (here === homedir() || here === path.dirname(here)) break;
    if (await lstat(path.join(here, '.git')).then(() => true, () => false)) break;
    const parent = path.dirname(here);
    if (parent === homedir() || parent === path.dirname(parent)) break;
    dirs.unshift(parent);
  }
  for (const dir of dirs) {
    const entries = await Promise.all(projectNoteFiles.map(async name => {
      try { return dir === scope.directory ? await scope.text(name, noteLimit) : await personalFile(path.join(dir, name), noteLimit); }
      catch { return undefined; }
    }));
    entries.forEach((text, index) => add(path.relative(scope.directory, path.join(dir, projectNoteFiles[index])).replace(/\\/g, '/'), dir, text));
  }
  return rules;
}

export async function projectNotes(dataFolder: string, scope?: Workspace, disabled: string[] = [], files: string[] = []) {
  const rules = await discoverRules(dataFolder, scope);
  return rules.filter(rule => !disabled.includes(rule.id) && (!rule.paths.length || scope && files.some(file =>
    rule.paths.some(pattern => matchesGlob(path.relative(rule.base, path.resolve(scope.directory, file)), pattern)))))
    .map(rule => (rule.name === 'Personal notes' ? 'Personal notes for every project' : 'Project notes from ' + rule.name) + ':\n' + rule.body)
    .join('\n\n').slice(0, noteLimit * 5);
}
