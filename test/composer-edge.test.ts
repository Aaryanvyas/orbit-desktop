import { describe, expect, it } from 'vitest';
import {
  builtInCommands, commandLimits, composerToken, expandCommand, matchCommands, mentionLimit, mentionedPaths,
  mergeCommands, parseCommandFile, parseSlash, rankPaths,
} from '../src/composer';

describe('composer tokens', () => {
  it('finds a slash command only at the very start', () => {
    expect(composerToken('/Co')).toEqual({ kind: 'command', query: 'co', start: 0, end: 3 });
    expect(composerToken('/')).toEqual({ kind: 'command', query: '', start: 0, end: 1 });
    expect(composerToken(' /co')).toBeUndefined();
    expect(composerToken('/co x')).toBeUndefined();
  });

  it('finds an @-mention at the cursor, not in an email address', () => {
    expect(composerToken('see @src/ma')).toEqual({ kind: 'mention', query: 'src/ma', start: 4, end: 11 });
    expect(composerToken('@')).toEqual({ kind: 'mention', query: '', start: 0, end: 1 });
    expect(composerToken('mail me@host')).toBeUndefined();
    expect(composerToken('see @src/main.ts now', 8)).toEqual({ kind: 'mention', query: 'src', start: 4, end: 8 });
  });
});

describe('slash commands', () => {
  it('parses names case-insensitively with multi-line arguments', () => {
    expect(parseSlash('  /Model  ')).toEqual({ name: 'model', args: '' });
    expect(parseSlash('/review first\nsecond ')).toEqual({ name: 'review', args: 'first\nsecond' });
    expect(parseSlash('/-bad')).toBeUndefined();
    expect(parseSlash('hello /model')).toBeUndefined();
  });

  it('replaces every $ARGUMENTS or appends the arguments', () => {
    expect(expandCommand('Fix $ARGUMENTS then test $ARGUMENTS', 'x')).toBe('Fix x then test x');
    expect(expandCommand('Fix $ARGUMENTS', '')).toBe('Fix ');
    expect(expandCommand('Review this  \n', 'carefully')).toBe('Review this\n\ncarefully');
    expect(expandCommand('Review this', '')).toBe('Review this');
  });

  it('hides task-only commands outside a task and puts prefix matches first', () => {
    const outside = matchCommands('', builtInCommands, false).map(command => command.name);
    expect(outside).not.toContain('act');
    expect(matchCommands('', builtInCommands, true).map(command => command.name)).toContain('act');
    const found = matchCommands('c', builtInCommands, false).map(command => command.name);
    expect(found.slice(0, 3)).toEqual(['clear', 'controls', 'compact']);
    expect(found.indexOf('clear')).toBeLessThan(found.indexOf('recap'));
  });

  it('reads command files with front matter, a description line or neither', () => {
    expect(parseCommandFile('Review.md', 'workspace', '﻿---\ndescription: "Check it"\n---\nLook at $ARGUMENTS\n'))
      .toEqual({ name: 'review', source: 'workspace', body: 'Look at $ARGUMENTS', description: 'Check it' });
    expect(parseCommandFile('tidy.md', 'personal', 'Description: Clean up\r\nTidy the folder'))
      .toMatchObject({ description: 'Clean up', body: 'Tidy the folder' });
    expect(parseCommandFile('plain.md', 'personal', 'First line\nSecond')?.description).toBe('First line');
    expect(parseCommandFile('long.md', 'personal', 'x'.repeat(200))?.description).toHaveLength(commandLimits.description);
  });

  it('rejects bad file names, empty bodies and oversized files', () => {
    expect(parseCommandFile('notes.txt', 'personal', 'body')).toBeUndefined();
    expect(parseCommandFile('Bad Name.md', 'personal', 'body')).toBeUndefined();
    expect(parseCommandFile('-x.md', 'personal', 'body')).toBeUndefined();
    expect(parseCommandFile('empty.md', 'personal', '---\ndescription: d\n---\n   ')).toBeUndefined();
    expect(parseCommandFile('big.md', 'personal', 'x'.repeat(commandLimits.bytes + 1))).toBeUndefined();
  });

  it('lets workspace commands win and never replaces a built-in', () => {
    const personal = [{ name: 'zeta', description: 'p', source: 'personal' as const, body: 'p' },
      { name: 'help', description: 'p', source: 'personal' as const, body: 'p' }];
    const workspace = [{ name: 'zeta', description: 'w', source: 'workspace' as const, body: 'w' },
      { name: 'alpha', description: 'w', source: 'workspace' as const, body: 'w' }];
    const merged = mergeCommands(personal, workspace);
    expect(merged.map(command => command.name)).toEqual(['alpha', 'zeta']);
    expect(merged[1].source).toBe('workspace');
  });
});

describe('path ranking and mentions', () => {
  const items = ['src/main/index.ts', 'src/ui/App.tsx', 'README.md', 'test\\app.test.ts', 'docs/deep/nested/apple.md'].map(path => ({ path }));

  it('prefers names that start with the query, then paths, then scattered letters', () => {
    expect(rankPaths('app', items).map(item => item.path)).toEqual(['src/ui/App.tsx', 'test\\app.test.ts', 'docs/deep/nested/apple.md']);
    expect(rankPaths('smi', items).map(item => item.path)).toContain('src/main/index.ts');
    expect(rankPaths('zzz', items)).toEqual([]);
  });

  it('treats a backslash query like a slash and lists shallow files first for an empty query', () => {
    expect(rankPaths('src\\ui', items)[0].path).toBe('src/ui/App.tsx');
    expect(rankPaths('', items)[0].path).toBe('README.md');
    expect(rankPaths('', items, 2)).toHaveLength(2);
  });

  it('collects mentioned paths in order without repeats or emails', () => {
    expect(mentionedPaths('look at @src/a.ts and (@b.md) then @src/a.ts. Mail 338427511+orcaonmars@users.noreply.github.com')).toEqual(['src/a.ts', 'b.md']);
    const many = Array.from({ length: mentionLimit + 3 }, (_, i) => '@f' + i).join(' ');
    expect(mentionedPaths(many)).toHaveLength(mentionLimit);
  });
});
