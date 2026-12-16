import { describe, parseAction, type Action } from './planner';
import type { Reading } from './screen';

const simple = new Set(('Zero|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Plus|Minus|Multiply by|Divide by|'
  + 'Equals|Decimal separator|Percent').split('|'));

export function review(reading: Reading, action: Action, askEach: boolean) {
  const refuse = () => { throw new Error('Drive cannot verify this action.'); };
  const line = describe(action);
  if (JSON.stringify(parseAction(line)) !== JSON.stringify(action)) return refuse();
  if (action.op === 'done' || action.op === 'wait') return { line, ask: askEach, summary: line };
  const matches = reading.controls.filter(c => c.id === action.id);
  const target = matches[0];
  if (matches.length !== 1 || !target || /password|secret|credential|token|passcode/i.test(target.label)) return refuse();
  const editor = reading.app === 'Notepad' && target.kind === 'editor' && target.label === 'Document';
  if (action.op !== 'click' && (!editor || !target.focused)) return refuse();
  if (action.op === 'click' && !editor && target.kind !== 'button') return refuse();
  // Only navigation in the focused editor and calculator arithmetic can skip review.
  const ask = askEach || action.op === 'type' || (action.op === 'click'
    && (reading.app !== 'Calculator' || target.kind !== 'button' || !simple.has(target.label)));
  return { line, ask, summary: reading.app + ' · ' + target.label + ' · ' + line };
}
