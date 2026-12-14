import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { isSecret } from './workspace';
import type { GitChange, GitChanges, WorkspaceChange } from '../shared';

/** Text larger than this is not shown as a diff. */
const diffLimit = 512 * 1024;
const maxFiles = 500;

type Run = (args: string[], options?: { timeout?: number }) => Promise<string>;

/**
 * Git in a task folder, without a shell. Status and diffs never run repository code: fsmonitor is
 * turned off and no external diff or text conversion is used. A commit runs the repository's own
 * hooks, like any commit the owner makes.
 */
export function gitIn(directory: string): Run {
  return (args, { timeout = 15_000 } = {}) => new Promise((resolve, reject) => {
    execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-c', 'color.ui=false', ...args], {
      cwd: directory, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_PAGER: 'cat', LC_ALL: 'C' },
    }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return reject(new Error('Install Git to see and commit changes here.'));
      reject(Object.assign(new Error(gitMessage(String(stderr || error.message))), { git: true }));
    });
  });
}

/** Plain words for the git failures an owner can fix. */
export function gitMessage(stderr: string): string {
  if (/please tell me who you are|unable to auto-detect email|empty ident/i.test(stderr)) {
    return 'Git needs your name and email before it can commit. Set user.name and user.email in Git, then try again.';
  }
  if (/index\.lock|another git process/i.test(stderr)) return 'Another Git program is using this repository. Wait for it to finish, then try again.';
  if (/nothing (added )?to commit|no changes added to commit/i.test(stderr)) return 'There is nothing to commit in the chosen files.';
  if (/hook/i.test(stderr) && /fail|declined|exit/i.test(stderr)) return 'A Git hook in this repository stopped the commit. ' + lastLine(stderr);
  if (/dubious ownership/i.test(stderr)) return 'Git does not trust this folder because another account owns it. Mark it as safe in Git, then try again.';
  if (/timed out|ETIMEDOUT|SIGTERM/i.test(stderr)) return 'Git took too long to answer. Try again.';
  return 'Git could not finish. ' + lastLine(stderr);
}

function lastLine(text: string) {
  const line = text.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? '';
  return line.replace(/^(fatal|error):\s*/i, '').slice(0, 300);
}

const states: Record<string, GitChange['state']> = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'added', T: 'modified' };

/** Parse `git status --porcelain=v1 -z` and keep the entries inside `prefix`, relative to it. */
export function parseStatus(output: string, prefix: string): GitChange[] {
  const parts = output.split('\0');
  const changes: GitChange[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    const x = entry[0], y = entry[1];
    const path = entry.slice(3);
    const from = x === 'R' || x === 'C' ? parts[++i] : undefined;
    if (!path.startsWith(prefix)) continue;
    const local = path.slice(prefix.length);
    const conflicted = x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D');
    const state: GitChange['state'] = conflicted ? 'conflicted' : x === '?' ? 'untracked'
      : states[y !== ' ' ? y : x] ?? states[x] ?? 'modified';
    changes.push({
      path: local, state,
      ...(from !== undefined && from.startsWith(prefix) ? { from: from.slice(prefix.length) } : {}),
      ...(local.split('/').some(isSecret) ? { secret: true } : {}),
    });
  }
  return changes.sort((a, b) => a.path.localeCompare(b.path));
}

async function repository(git: Run) {
  try {
    const [top, prefix] = (await git(['rev-parse', '--show-toplevel', '--show-prefix'])).split(/\r?\n/);
    return { top, prefix: prefix ?? '' };
  } catch (error) {
    if (error instanceof Error && 'git' in error) return undefined;
    throw error;
  }
}

export async function gitChanges(directory: string, git = gitIn(directory)): Promise<GitChanges> {
  const repo = await repository(git);
  if (!repo) return { repository: false, files: [] };
  const [branch, status] = await Promise.all([
    git(['branch', '--show-current']).then(name => name.trim()),
    git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.']),
  ]);
  const files = parseStatus(status, repo.prefix);
  return { repository: true, branch: branch || undefined, files: files.slice(0, maxFiles), ...(files.length > maxFiles ? { truncated: true } : {}) };
}

function text(bytes: Buffer, label: string) {
  if (bytes.length > diffLimit) throw new Error(label + ' is too large to show here.');
  if (bytes.includes(0)) throw new Error(label + ' is not a text file.');
  return bytes.toString('utf8');
}

/** The committed and current text of one changed file, for the same diff view as a proposed edit. */
export async function gitDiff(directory: string, path: string, git = gitIn(directory)): Promise<WorkspaceChange> {
  const changes = await gitChanges(directory, git);
  const change = changes.files.find(file => file.path === path);
  if (!change) throw new Error('This file no longer has changes.');
  if (change.secret) throw new Error('Orbit does not show files that may hold secrets.');
  const label = basename(path);
  const prefix = (await repository(git))?.prefix ?? '';
  let before: string | null = null;
  if (change.state !== 'added' && change.state !== 'untracked') {
    try {
      before = text(Buffer.from(await git(['show', 'HEAD:' + prefix + (change.from ?? path)]), 'utf8'), label);
    } catch (error) {
      if (!(error instanceof Error && 'git' in error)) throw error;
    }
  }
  let after: string | null = null;
  if (change.state !== 'deleted') after = text(await readFile(join(directory, ...path.split('/'))), label);
  return { path, before, after };
}

/** Stage exactly the chosen files and commit them with the owner's message. Nothing is pushed. */
export async function gitCommit(directory: string, message: unknown, paths: unknown, git = gitIn(directory)) {
  if (typeof message !== 'string' || !message.trim()) throw new Error('Write a commit message first.');
  if (message.length > 5000) throw new Error('Keep the commit message under 5,000 characters.');
  if (!Array.isArray(paths) || !paths.length || paths.some(path => typeof path !== 'string')) throw new Error('Choose at least one file to commit.');
  const changes = await gitChanges(directory, git);
  if (!changes.repository) throw new Error('This folder is not in a Git repository.');
  const chosen = changes.files.filter(file => (paths as string[]).includes(file.path));
  if (chosen.length !== new Set(paths).size) throw new Error('Some chosen files no longer have changes. Check the list and try again.');
  if (chosen.some(file => file.state === 'conflicted')) throw new Error('Resolve the merge conflicts in the chosen files before committing.');
  // Literal pathspecs, so a file name is never read as a glob or an option.
  const specs = chosen.flatMap(file => [file.path, ...(file.from ? [file.from] : [])]).map(path => ':(literal)' + path);
  await git(['add', '-A', '--', ...specs]);
  await git(['commit', '--quiet', '-m', message.trim(), '--', ...specs], { timeout: 120_000 });
  const [hash, subject] = (await git(['log', '-1', '--format=%h%n%s'])).split(/\r?\n/);
  return { hash, subject };
}
