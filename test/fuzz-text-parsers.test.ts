import { describe, expect, it } from 'vitest';
import {
  commandNamePattern, composerToken, expandCommand, frontMatter, mentionLimit, mentionedPaths, parseCommandFile,
  parseSkillFile, parseSlash, rankPaths,
} from '../src/composer';
import { formatTodos, parseTodos, todoLimits, todoReminder, validTodos, type Todo } from '../src/todos';
import { toCsv } from '../src/ui/csv';
import { createRandom } from './helpers/random';

/** A strict reader for the CSV that toCsv writes, used only to check round trips. */
function readCsv(text: string) {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { rows.at(-1)!.push(cell); cell = ''; }
    else if (char === '\r' && text[index + 1] === '\n') { rows.at(-1)!.push(cell); cell = ''; rows.push([]); index++; }
    else cell += char;
  }
  rows.at(-1)!.push(cell);
  return rows;
}

const table = (cells: (string | null)[][]) => ({ rows: cells.map(row => ({ cells: row.map(textContent => ({ textContent })) })) });

describe('CSV export robustness', () => {
  it('round trips random cells with quotes, commas, line breaks and unicode', () => {
    const random = createRandom(0xc5f0);
    for (let round = 0; round < 300; round++) {
      const width = 1 + random.int(5);
      const cells = Array.from({ length: 1 + random.int(5) }, () => Array.from({ length: width }, () =>
        random.bool(0.3) ? random.pick(['"', ',', '\r\n', '\n', '\r', '""', 'a,"b"', '']) + random.unicode(8) : random.unicode(15)));
      expect(readCsv(toCsv(table(cells)))).toEqual(cells);
    }
  });

  it('treats a missing cell text as empty', () => {
    expect(toCsv(table([[null, 'a'], ['b', null]]))).toBe(',a\r\nb,');
  });
});

describe('composer parsing robustness', () => {
  it('never throws and keeps token ranges inside the text', () => {
    const random = createRandom(0xc0de);
    for (let round = 0; round < 400; round++) {
      const text = random.pick(['', '/', '@', ' @', 'see @']) + random.unicode(40);
      const cursor = random.int(text.length + 1);
      const token = composerToken(text, cursor);
      if (token) {
        expect(token.start).toBeGreaterThanOrEqual(0);
        expect(token.start).toBeLessThanOrEqual(token.end);
        expect(token.end).toBe(cursor);
      }
      const slash = parseSlash(text);
      if (slash) expect(slash.name).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      const paths = mentionedPaths(text);
      expect(paths.length).toBeLessThanOrEqual(mentionLimit);
      expect(new Set(paths).size).toBe(paths.length);
      expect(typeof expandCommand(random.unicode(30), random.unicode(10))).toBe('string');
      expect(() => frontMatter(text)).not.toThrow();
    }
  });

  it('returns a well-formed command or nothing for random command and skill files', () => {
    const random = createRandom(0x5c11);
    const starts = ['', '---\n', '---\ndescription: x\n---\n', 'description: hi\n', '﻿', '---\nname: Good-Name\ndescription: >\n  folded\n---\n'];
    for (let round = 0; round < 400; round++) {
      const text = random.pick(starts) + random.unicode(80);
      const name = random.pick(['plan', 'Plan', 'bad name', '-x', 'a'.repeat(41), random.string(10)]);
      for (const command of [parseCommandFile(name + random.pick(['.md', '.MD', '.txt', '']), 'workspace', text), parseSkillFile(name, 'personal', text)]) {
        if (!command) continue;
        expect(command.name).toMatch(commandNamePattern);
        expect(command.body?.trim()).toBeTruthy();
        expect(command.description.length).toBeLessThanOrEqual(200);
      }
    }
    expect(parseCommandFile('big.md', 'workspace', 'x'.repeat(100_000))).toBeUndefined();
    expect(parseSkillFile('big', 'workspace', 'x'.repeat(100_000))).toBeUndefined();
  });

  it('ranks random paths without throwing and never returns more than asked', () => {
    const random = createRandom(0x9a74);
    for (let round = 0; round < 200; round++) {
      const items = Array.from({ length: random.int(30) }, () => ({ path: random.string(30, 'abc/\\._-XYZ') }));
      const max = 1 + random.int(10);
      const ranked = rankPaths(random.unicode(4), items, max);
      expect(ranked.length).toBeLessThanOrEqual(max);
      for (const item of ranked) expect(items).toContain(item);
    }
  });
});

describe('todo list robustness', () => {
  it('parses random text or throws a plain Error with a readable message', () => {
    const random = createRandom(0x70d0);
    const prefixes = ['- [ ] ', '- [x] ', '* [~] ', '1. [>] ', '[-] ', '- [?] ', '- [] ', '-[ ]', ''];
    for (let round = 0; round < 400; round++) {
      const lines = Array.from({ length: random.int(40) }, () => random.pick(prefixes) + random.unicode(round % 20 === 0 ? 300 : 30));
      const source = lines.join(random.pick(['\n', '\r\n']));
      try {
        const todos = parseTodos(source);
        expect(validTodos(todos)).toBe(true);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message.length).toBeGreaterThan(0);
      }
    }
  });

  it('round trips valid lists through formatTodos', () => {
    const random = createRandom(0x70d1);
    const alphabet = 'abcdefghij XYZ0123456789.,;:!()[]#*_-é中';
    for (let round = 0; round < 200; round++) {
      const todos: Todo[] = Array.from({ length: 1 + random.int(todoLimits.items) }, () => ({
        text: random.string(todoLimits.text, alphabet).replace(/\s+/g, ' ').trim() || 'step',
        state: random.pick(['pending', 'active', 'done'] as const),
      }));
      expect(parseTodos(formatTodos(todos))).toEqual(todos);
      expect(todoReminder(todos)).toContain(formatTodos(todos));
    }
  });

  it('rejects random non-list values in validTodos without throwing', () => {
    const random = createRandom(0x70d2);
    for (let round = 0; round < 300; round++) expect(typeof validTodos(random.json(3))).toBe('boolean');
  });
});
