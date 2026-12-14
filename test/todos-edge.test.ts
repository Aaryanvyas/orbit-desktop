import { describe, expect, it } from 'vitest';
import { formatTodos, parseTodos, todoLimits, todoProgress, todoReminder, validTodos } from '../src/todos';

describe('checklist parsing edge cases', () => {
  it('accepts every bullet style, numbered items and blank lines', () => {
    const todos = parseTodos('* [ ] one\n\n+ [x] two\r\n1. [~] three\n2) [>] four\n[-] five\n   - [X] six');
    expect(todos.map(todo => todo.state)).toEqual(['pending', 'done', 'active', 'active', 'active', 'done']);
    expect(todos[2].text).toBe('three');
  });

  it('treats an empty box as waiting and collapses inner spaces', () => {
    expect(parseTodos('- [] tidy    up   the\tfolder  ')).toEqual([{ text: 'tidy up the folder', state: 'pending' }]);
  });

  it('rejects lines that are not checklist items', () => {
    expect(() => parseTodos('- [ ] ok\njust text')).toThrow(/Write each item/);
    expect(() => parseTodos('- [?] odd')).toThrow(/Write each item/);
    expect(() => parseTodos('- [ ]')).toThrow(/Write each item/);
  });

  it('rejects empty input, non-text input and lists over the limits', () => {
    expect(() => parseTodos('  \n ')).toThrow(/at least one/);
    expect(() => parseTodos(42 as unknown as string)).toThrow(/Markdown/);
    expect(() => parseTodos('- [ ] ' + 'a'.repeat(todoLimits.text + 1))).toThrow(/under/);
    expect(parseTodos('- [ ] ' + 'a'.repeat(todoLimits.text))).toHaveLength(1);
    const many = Array.from({ length: todoLimits.items + 1 }, (_, i) => '- [ ] step ' + i).join('\n');
    expect(() => parseTodos(many)).toThrow(/or fewer/);
  });

  it('round-trips through formatTodos', () => {
    const source = '- [ ] a\n- [~] b\n- [x] c';
    expect(formatTodos(parseTodos(source))).toBe(source);
    expect(parseTodos(formatTodos(parseTodos('* [>] go')))).toEqual([{ text: 'go', state: 'active' }]);
  });

  it('reports progress and the first active item', () => {
    expect(todoProgress([])).toEqual({ done: 0, total: 0, active: undefined });
    expect(todoProgress(parseTodos('- [x] a\n- [~] b\n- [~] c'))).toEqual({ done: 1, total: 3, active: 'b' });
  });

  it('validates stored lists strictly', () => {
    expect(validTodos([])).toBe(true);
    expect(validTodos([{ text: 'a', state: 'done' }])).toBe(true);
    expect(validTodos([{ text: '', state: 'done' }])).toBe(false);
    expect(validTodos([{ text: 'a', state: 'later' }])).toBe(false);
    expect(validTodos([null])).toBe(false);
    expect(validTodos('nope')).toBe(false);
    expect(validTodos(Array.from({ length: todoLimits.items + 1 }, () => ({ text: 'a', state: 'pending' })))).toBe(false);
  });

  it('nudges for a checklist when none exists and shows the list otherwise', () => {
    expect(todoReminder(undefined)).toMatch(/keep a checklist/);
    expect(todoReminder([])).toMatch(/keep a checklist/);
    const reminder = todoReminder(parseTodos('- [x] a\n- [ ] b'));
    expect(reminder).toContain('(1 of 2 done)');
    expect(reminder.endsWith('- [x] a\n- [ ] b')).toBe(true);
  });
});
