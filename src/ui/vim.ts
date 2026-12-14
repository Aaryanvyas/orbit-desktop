/**
 * A small Vim mode for the message box: Insert and Normal modes with the motions and edits people
 * reach for most. It works on plain text and a cursor, so it can be tested without a browser.
 */

export type VimMode = 'insert' | 'normal';

export interface VimState {
  mode: VimMode;
  /** The first key of a two-key command, such as d in dd or g in gg. */
  pending?: 'd' | 'c' | 'g';
}

export interface VimText {
  text: string;
  cursor: number;
}

export interface VimResult {
  state: VimState;
  /** The new text and cursor. Absent when the key changed only the mode or did nothing. */
  edit?: VimText;
  /** False when the key should reach the message box as usual. */
  handled: boolean;
}

export const vimStart: VimState = { mode: 'insert' };

const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1;
const lineEnd = (text: string, at: number) => {
  const end = text.indexOf('\n', at);
  return end === -1 ? text.length : end;
};
/** In Normal mode the cursor sits on a character, never after the last one in a line. */
function settle(text: string, at: number) {
  const start = lineStart(text, at);
  const end = lineEnd(text, at);
  return Math.max(start, Math.min(at, end > start ? end - 1 : start));
}
const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}_]/u.test(char);
const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);
const kind = (char: string | undefined) => char === undefined ? 0 : isSpace(char) ? 1 : isWord(char) ? 2 : 3;

function nextWord(text: string, at: number) {
  let index = at;
  const first = kind(text[index]);
  if (first > 1) while (index < text.length && kind(text[index]) === first) index++;
  while (index < text.length && isSpace(text[index])) index++;
  return index;
}

function previousWord(text: string, at: number) {
  let index = at;
  while (index > 0 && isSpace(text[index - 1])) index--;
  const group = kind(text[index - 1]);
  while (index > 0 && kind(text[index - 1]) === group && group > 1) index--;
  return index;
}

function wordEnd(text: string, at: number) {
  let index = at + 1;
  while (index < text.length && isSpace(text[index])) index++;
  const group = kind(text[index]);
  while (index + 1 < text.length && kind(text[index + 1]) === group) index++;
  return Math.min(index, Math.max(0, text.length - 1));
}

function verticalMove(text: string, at: number, down: boolean) {
  const start = lineStart(text, at);
  const column = at - start;
  if (down) {
    const end = lineEnd(text, at);
    if (end >= text.length) return at;
    const next = end + 1;
    return settle(text, Math.min(next + column, lineEnd(text, next)));
  }
  if (start === 0) return at;
  const previous = lineStart(text, start - 1);
  return settle(text, Math.min(previous + column, start - 1));
}

/** Remove the whole line under the cursor, with its line break. */
function deleteLine(text: string, at: number): VimText {
  const start = lineStart(text, at);
  const end = lineEnd(text, at);
  if (end < text.length) return { text: text.slice(0, start) + text.slice(end + 1), cursor: start };
  const from = start > 0 ? start - 1 : start;
  const rest = text.slice(0, from);
  return { text: rest, cursor: lineStart(rest, from) };
}

/** Apply one key press. Keys with Ctrl, Alt or Meta always pass through. */
export function vimKey(state: VimState, key: string, current: VimText, modifiers = false): VimResult {
  const { text } = current;
  const at = Math.max(0, Math.min(current.cursor, text.length));
  if (state.mode === 'insert') {
    if (key === 'Escape' && !modifiers) {
      return { state: { mode: 'normal' }, edit: { text, cursor: settle(text, at > lineStart(text, at) ? at - 1 : at) }, handled: true };
    }
    return { state, handled: false };
  }
  if (modifiers) return { state: { mode: 'normal' }, handled: false };
  const move = (cursor: number): VimResult => ({ state: { mode: 'normal' }, edit: { text, cursor: settle(text, cursor) }, handled: true });
  const insert = (edit: VimText): VimResult => ({ state: { mode: 'insert' }, edit, handled: true });
  const change = (edit: VimText): VimResult => ({ state: { mode: 'normal' }, edit: { text: edit.text, cursor: settle(edit.text, edit.cursor) }, handled: true });

  if (state.pending) {
    const pending = state.pending;
    if (pending === 'g') return key === 'g' ? move(0) : { state: { mode: 'normal' }, handled: true };
    if (key === pending) {
      if (pending === 'd') return change(deleteLine(text, at));
      const start = lineStart(text, at);
      return insert({ text: text.slice(0, start) + text.slice(lineEnd(text, at)), cursor: start });
    }
    if (key === 'w' || key === 'e') {
      // cw changes to the end of the word, like Vim; dw also takes the space after it.
      const end = Math.min(pending === 'c' || key === 'e' ? wordEnd(text, at) + 1 : nextWord(text, at), lineEnd(text, at));
      const edit = { text: text.slice(0, at) + text.slice(end), cursor: at };
      return pending === 'c' ? insert(edit) : change(edit);
    }
    if (key === '$') {
      const edit = { text: text.slice(0, at) + text.slice(lineEnd(text, at)), cursor: at };
      return pending === 'c' ? insert(edit) : change(edit);
    }
    return { state: { mode: 'normal' }, handled: true };
  }

  switch (key) {
    case 'i': return insert({ text, cursor: at });
    case 'a': return insert({ text, cursor: Math.min(at + (at < lineEnd(text, at) ? 1 : 0), text.length) });
    case 'I': return insert({ text, cursor: lineStart(text, at) });
    case 'A': return insert({ text, cursor: lineEnd(text, at) });
    case 'o': {
      const end = lineEnd(text, at);
      return insert({ text: text.slice(0, end) + '\n' + text.slice(end), cursor: end + 1 });
    }
    case 'O': {
      const start = lineStart(text, at);
      return insert({ text: text.slice(0, start) + '\n' + text.slice(start), cursor: start });
    }
    case 'h': case 'ArrowLeft': case 'Backspace': return move(Math.max(lineStart(text, at), at - 1));
    case 'l': case 'ArrowRight': return move(Math.min(at + 1, lineEnd(text, at)));
    case 'j': case 'ArrowDown': return move(verticalMove(text, at, true));
    case 'k': case 'ArrowUp': return move(verticalMove(text, at, false));
    case '0': case 'Home': return move(lineStart(text, at));
    case '^': {
      let index = lineStart(text, at);
      while (index < lineEnd(text, at) && /[ \t]/.test(text[index])) index++;
      return move(index);
    }
    case '$': case 'End': return move(lineEnd(text, at));
    case 'w': return move(nextWord(text, at));
    case 'b': return move(previousWord(text, at));
    case 'e': return move(wordEnd(text, at));
    case 'G': return move(lineStart(text, text.length));
    case 'g': case 'd': case 'c': return { state: { mode: 'normal', pending: key }, handled: true };
    case 'x': case 'Delete': return at < lineEnd(text, at) ? change({ text: text.slice(0, at) + text.slice(at + 1), cursor: at }) : move(at);
    case 'X': return at > lineStart(text, at) ? change({ text: text.slice(0, at - 1) + text.slice(at), cursor: at - 1 }) : move(at);
    case 'D': return change({ text: text.slice(0, at) + text.slice(lineEnd(text, at)), cursor: at - 1 });
    case 'C': return insert({ text: text.slice(0, at) + text.slice(lineEnd(text, at)), cursor: at });
    case 'S': {
      const start = lineStart(text, at);
      return insert({ text: text.slice(0, start) + text.slice(lineEnd(text, at)), cursor: start });
    }
    // Enter sends, and the next message starts in Insert mode. Escape keeps its usual meaning, such as stopping a reply.
    case 'Enter': return { state: { mode: 'insert' }, handled: false };
    case 'Escape': case 'Tab': return { state: { mode: 'normal' }, handled: false };
    default:
      // Other printable keys do nothing in Normal mode, so a stray key never edits the message.
      return { state: { mode: 'normal' }, handled: key.length === 1 };
  }
}
