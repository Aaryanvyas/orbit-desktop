import { describe, parseAction, type Action } from './planner';
import { isEditor } from '../../drive-types';
import type { Control, Reading } from './screen';

const arithmetic = new Set(('Zero|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Plus|Minus|Multiply by|Divide by|'
  + 'Equals|Decimal separator|Percent').split('|'));
// Buttons that only move around or change the view. Anything else, in any app, waits for F8.
const moves = new Set(['back', 'forward', 'next', 'previous', 'zoom in', 'zoom out', 'expand', 'collapse',
  'show more', 'more', 'scroll up', 'scroll down', 'page up', 'page down']);
/** Words that can send, buy, delete, sign in, share or change settings. Never automatic, even when the label looks harmless otherwise. */
export const riskyLabel = /\b(?:send|pay|buy|purchase|order|checkout|check out|delete|remove|erase|format|discard|clear|reset|sign|log ?in|log ?out|submit|post|publish|share|accept|agree|allow|grant|approve|confirm|install|uninstall|transfer|close|quit|exit|save|overwrite|replace|move|rename|upload|download|run|open|empty|restore|undo|redo|reply)\b/i;
const navigationKeys = new Set(['Left', 'Right', 'Up', 'Down', 'Home', 'End', 'PageUp', 'PageDown']);

/** Whether a click on this control can run without a confirmation in Drive mode. Matches Automatic in Hands.cs. */
export function autoClick(app: string, target: Control) {
  const label = target.label.toLowerCase();
  if (app === 'Calculator' && target.kind === 'button' && arithmetic.has(target.label)) return true;
  if (riskyLabel.test(label) && !moves.has(label)) return false;
  if (target.kind === 'tab' || target.kind === 'tree item') return true;
  return target.kind === 'button' && moves.has(label);
}

export function review(reading: Reading, action: Action, askEach: boolean) {
  const refuse = () => { throw new Error('Drive cannot verify this action.'); };
  const line = describe(action);
  if (JSON.stringify(parseAction(line)) !== JSON.stringify(action)) return refuse();
  if (action.op === 'done' || action.op === 'wait') return { line, ask: askEach, summary: line };
  const matches = reading.controls.filter(c => c.id === action.id);
  const target = matches[0];
  if (matches.length !== 1 || !target || target.hidden
      || /password|secret|credential|token|passcode/i.test(target.label)) return refuse();
  const editor = isEditor(target) && target.focused;
  if ((action.op === 'type' || action.op === 'press') && !editor) return refuse();
  // Scrolling and moving the caret change nothing. Typing and Enter always ask.
  const ask = askEach || action.op === 'type' || (action.op === 'press' && !navigationKeys.has(action.key))
    || (action.op === 'click' && !autoClick(reading.app, target));
  return { line, ask, summary: reading.app + ' · ' + target.label + ' · ' + line };
}

/** Pointer-free mode is an explicit single navigation click, not arbitrary native automation. */
export function reviewSemantic(reading: Reading, action: Action) {
  if (action.op !== 'click') throw new Error('Pointer-free needs a named navigation control.');
  const step = review(reading, action, true);
  const target = reading.controls.find(control => control.id === action.id);
  if (!target || (target.kind !== 'button' && target.kind !== 'tab') || riskyLabel.test(target.label)
      || !autoClick(reading.app, target))
    throw new Error('Pointer-free needs a named navigation button or tab.');
  return step;
}
