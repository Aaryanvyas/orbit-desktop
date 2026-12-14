import { describe, expect, it } from 'vitest';
import { vimKey, vimStart, type VimState, type VimText } from '../src/ui/vim';

/** Press keys in order and return the final text, cursor and mode. The cursor is shown as | in the text. */
function press(start: string, keys: string[], mode: VimState['mode'] = 'normal') {
  let state: VimState = { mode };
  let current: VimText = { text: start.replace('|', ''), cursor: start.indexOf('|') };
  const passed: string[] = [];
  for (const key of keys) {
    const result = vimKey(state, key, current);
    state = result.state;
    if (result.edit) current = result.edit;
    if (!result.handled) passed.push(key);
  }
  return { text: current.text.slice(0, current.cursor) + '|' + current.text.slice(current.cursor), mode: state.mode, passed };
}

describe('Vim keys in the message box', () => {
  it('starts in Insert mode and lets typing through', () => {
    expect(vimStart.mode).toBe('insert');
    expect(press('ab|', ['x', 'Enter'], 'insert')).toEqual({ text: 'ab|', mode: 'insert', passed: ['x', 'Enter'] });
  });

  it('leaves Insert mode with Escape and steps back onto the last character', () => {
    expect(press('hello|', ['Escape'], 'insert')).toMatchObject({ text: 'hell|o', mode: 'normal' });
    expect(press('|', ['Escape'], 'insert')).toMatchObject({ text: '|', mode: 'normal' });
  });

  it('moves by character, word and line', () => {
    expect(press('|one two three', ['w', 'w']).text).toBe('one two |three');
    expect(press('one two |three', ['b']).text).toBe('one |two three');
    expect(press('|one two', ['e']).text).toBe('on|e two');
    expect(press('o|ne', ['$']).text).toBe('on|e');
    expect(press('  on|e', ['0']).text).toBe('|  one');
    expect(press('  on|e', ['^']).text).toBe('  |one');
    expect(press('ab|c\nde', ['j']).text).toBe('abc\nd|e');
    expect(press('abc\nd|e', ['k']).text).toBe('a|bc\nde');
    expect(press('a\nb\nc|', ['g', 'g']).text).toBe('|a\nb\nc');
    expect(press('a|\nb\nc', ['G']).text).toBe('a\nb\n|c');
    expect(press('|ab', ['h']).text).toBe('|ab');
    expect(press('a|b', ['l', 'l']).text).toBe('a|b');
  });

  it('edits with x, dd, dw, D and friends', () => {
    expect(press('a|bc', ['x']).text).toBe('a|c');
    expect(press('a|bc', ['X']).text).toBe('|bc');
    expect(press('one\ntw|o\nthree', ['d', 'd']).text).toBe('one\n|three');
    expect(press('one\ntw|o', ['d', 'd']).text).toBe('|one');
    expect(press('|one two', ['d', 'w']).text).toBe('|two');
    expect(press('one |two\nnext', ['d', 'w']).text).toBe('one| \nnext');
    expect(press('one |two three', ['D']).text).toBe('one| ');
  });

  it('switches to Insert mode where you would expect', () => {
    expect(press('a|bc', ['a'])).toMatchObject({ text: 'ab|c', mode: 'insert' });
    expect(press('a|bc', ['A'])).toMatchObject({ text: 'abc|', mode: 'insert' });
    expect(press('  a|bc', ['I'])).toMatchObject({ text: '|  abc', mode: 'insert' });
    expect(press('a|b\nc', ['o'])).toMatchObject({ text: 'ab\n|\nc', mode: 'insert' });
    expect(press('a\nc|d', ['O'])).toMatchObject({ text: 'a\n|\ncd', mode: 'insert' });
    expect(press('|one two', ['c', 'w'])).toMatchObject({ text: '| two', mode: 'insert' });
    expect(press('one |two', ['C'])).toMatchObject({ text: 'one |', mode: 'insert' });
    expect(press('x\nab|c\ny', ['c', 'c'])).toMatchObject({ text: 'x\n|\ny', mode: 'insert' });
  });

  it('never types stray keys in Normal mode, and lets Enter, Escape and shortcuts through', () => {
    expect(press('a|b', ['q', 'Z', 'Escape'])).toEqual({ text: 'a|b', mode: 'normal', passed: ['Escape'] });
    expect(press('ab|c', ['Backspace']).text).toBe('a|bc');
    expect(press('a|bc', ['Delete']).text).toBe('a|c');
    expect(press('a|b', ['Enter'])).toEqual({ text: 'a|b', mode: 'insert', passed: ['Enter'] });
    expect(vimKey({ mode: 'normal' }, 'k', { text: 'ab', cursor: 1 }, true).handled).toBe(false);
    expect(press('a|b', ['d', 'q', 'x']).text).toBe('|a');
  });
});
