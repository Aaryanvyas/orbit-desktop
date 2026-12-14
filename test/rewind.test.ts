import { describe, expect, it } from 'vitest';
import type { ChatTree, Message, ToolStep } from '../src/shared';
import { activePath, addChild, fromLinear, siblingsOf } from '../src/tree';
import { currentTurn, isRewindScope, rewindBlocked, rewindChat, rewindCheckpoints, rewindSummary, rewoundMessages } from '../src/rewind';
import { decodeHistory } from '../src/main/history-codec';

const turn = (id: string, role: Message['role'] = 'user', extra: Partial<Message> = {}): Message => ({ id, role, text: 'text ' + id, status: 'done', ...extra });
const ids = (messages: readonly Message[]) => messages.map(message => message.id);
const step = (id: string, extra: Partial<ToolStep> = {}): ToolStep => ({ id, name: 'write_file', params: {}, status: 'approved', checkpoint: true, ...extra });

function chat(): ChatTree {
  return fromLinear([turn('u1'), turn('a1', 'assistant'), turn('u2'), turn('a2', 'assistant'), turn('u3'), turn('a3', 'assistant')]);
}

describe('chat rewind', () => {
  it('drops the message and everything after it and returns its text', () => {
    const result = rewindChat(chat(), 'u2');
    expect(ids(activePath(result.tree))).toEqual(['u1', 'a1']);
    expect(result.text).toBe('text u2');
    expect(ids(rewoundMessages(chat(), 'u2'))).toEqual(['u2', 'a2', 'u3', 'a3']);
  });

  it('keeps the dropped turns as an earlier version beside the next message', () => {
    const rewound = rewindChat(chat(), 'u2').tree;
    expect(Object.keys(rewound.nodes)).toHaveLength(6);
    const next = addChild(rewound, 'a1', turn('u2b'));
    expect(ids(activePath(next))).toEqual(['u1', 'a1', 'u2b']);
    expect(siblingsOf(next, 'u2b')).toEqual(['u2', 'u2b']);
  });

  it('empties the conversation when rewinding the first message', () => {
    const result = rewindChat(chat(), 'u1');
    expect(activePath(result.tree)).toEqual([]);
    expect(result.text).toBe('text u1');
  });

  it('rewinds the visible version only', () => {
    const edited = addChild(chat(), 'a1', turn('u2b'));
    const answered = addChild(edited, 'u2b', turn('a2b', 'assistant'));
    expect(ids(rewoundMessages(answered, 'u2b'))).toEqual(['u2b', 'a2b']);
    const result = rewindChat(answered, 'u2b');
    expect(ids(activePath(result.tree))).toEqual(['u1', 'a1']);
    expect(result.tree.children.a1).toEqual(['u2', 'u2b']);
  });

  it('refuses replies and messages off the visible path', () => {
    expect(() => rewindChat(chat(), 'a1')).toThrow(/your messages/);
    const edited = addChild(chat(), 'a1', turn('u2b'));
    expect(() => rewindChat(edited, 'u3')).toThrow(/your messages/);
    expect(() => rewindChat(chat(), 'missing')).toThrow(/your messages/);
    expect(rewoundMessages(chat(), 'missing')).toEqual([]);
  });

  it('survives saving and loading a rewound chat', () => {
    const tree = rewindChat(chat(), 'u2').tree;
    const thread = { id: 't', title: 'Chat', mode: 'chat', updated: 1, messages: activePath(tree), ...tree };
    const decoded = decodeHistory(JSON.stringify({ threads: [thread] }));
    expect(decoded.problem?.skippedChats ?? 0).toBe(0);
    expect(ids(decoded.data.threads[0].messages)).toEqual(['u1', 'a1']);
  });
});

describe('checkpoint selection', () => {
  it('picks checkpoints made at or after the message, newest first', () => {
    const steps = [
      step('s1', { turn: 'u1' }), step('read', { turn: 'u2', checkpoint: undefined, name: 'read_file' }),
      step('s2', { turn: 'u2' }), step('s3', { turn: 'u3' }), step('s4', { turn: 'u3' }),
    ];
    expect(rewindCheckpoints(chat(), steps, 'u2')).toEqual(['s4', 's3', 's2']);
    expect(rewindCheckpoints(chat(), steps, 'u3')).toEqual(['s4', 's3']);
    expect(rewindCheckpoints(chat(), steps, 'u1')).toEqual(['s4', 's3', 's2', 's1']);
  });

  it('returns nothing when no steps follow the message', () => {
    expect(rewindCheckpoints(chat(), [], 'u1')).toEqual([]);
    expect(rewindCheckpoints(chat(), [step('s1', { turn: 'u1' })], 'u2')).toEqual([]);
    expect(rewindCheckpoints(chat(), [step('r', { turn: 'u3', checkpoint: false })], 'u3')).toEqual([]);
    expect(rewindCheckpoints(chat(), [step('s1', { turn: 'u1' })], 'missing')).toEqual([]);
  });

  it('includes later checkpoints from other versions and untagged restores', () => {
    const edited = addChild(chat(), 'a1', turn('u2b'));
    const steps = [step('s1', { turn: 'u2' }), step('s2', { turn: 'u2b' }), step('restore', { name: 'restore' })];
    expect(rewindCheckpoints(edited, steps, 'u2')).toEqual(['restore', 's2', 's1']);
    expect(rewindCheckpoints(edited, steps, 'u2b')).toEqual(['restore', 's2']);
    expect(rewindCheckpoints(edited, steps, 'u1')).toEqual(['restore', 's2', 's1']);
  });

  it('places older steps through the tool result that answered them', () => {
    const tree = fromLinear([turn('u1'), turn('a1', 'assistant'), turn('t1', 'tool', { toolId: 'call-1' }), turn('u2'), turn('t2', 'tool', { toolId: 'call-2' })]);
    const steps = [step('s1', { callId: 'call-1' }), step('s2', { callId: 'call-2' }), step('s3')];
    expect(rewindCheckpoints(tree, steps, 'u2')).toEqual(['s3', 's2']);
    expect(rewindCheckpoints(tree, steps, 'u1')).toEqual(['s3', 's2', 's1']);
  });

  it('records the latest real user message as the turn', () => {
    expect(currentTurn([turn('u1'), turn('a1', 'assistant'), turn('u2'), turn('a2', 'assistant')])).toBe('u2');
    expect(currentTurn([turn('note', 'user', { displayOnly: true })])).toBeUndefined();
    expect(currentTurn([])).toBeUndefined();
  });
});

describe('rewind guards and wording', () => {
  it('refuses while a reply streams or a review is pending', () => {
    expect(rewindBlocked({ streaming: true })).toMatch(/reply to finish/);
    expect(rewindBlocked({ streaming: false, steps: [step('p', { status: 'pending' })] })).toMatch(/pending review/);
    expect(rewindBlocked({ streaming: false, steps: [step('s')] })).toBeUndefined();
  });

  it('validates the scope', () => {
    expect(['chat', 'files', 'both'].every(isRewindScope)).toBe(true);
    expect(isRewindScope('code')).toBe(false);
    expect(isRewindScope(undefined)).toBe(false);
  });

  it('describes what each choice does', () => {
    expect(rewindSummary('chat', 1, 0)).toBe('Remove this message. Its text goes back in the composer.');
    expect(rewindSummary('chat', 2, 0)).toBe('Remove this message and the 1 message after it. Its text goes back in the composer.');
    expect(rewindSummary('files', 4, 1)).toBe('Review a restore of 1 file checkpoint made after this message, newest first.');
    expect(rewindSummary('both', 4, 3)).toBe('Remove this message and the 3 messages after it. Its text goes back in the composer. '
      + 'Review a restore of 3 file checkpoints made after this message, newest first.');
  });
});
