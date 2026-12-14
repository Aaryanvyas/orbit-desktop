import { describe, expect, it } from 'vitest';
import type { ChatTree, Message, ToolStep } from '../src/shared';
import { activePath, addChild, fromLinear } from '../src/tree';
import { currentTurn, isRewindScope, rewindBlocked, rewindChat, rewindCheckpoints, rewindScopes, rewindSummary, rewoundMessages } from '../src/rewind';

const turn = (id: string, role: Message['role'] = 'user', extra: Partial<Message> = {}): Message => ({ id, role, text: 'text ' + id, status: 'done', ...extra });
const ids = (messages: readonly Message[]) => messages.map(message => message.id);
const step = (id: string, extra: Partial<ToolStep> = {}): ToolStep => ({ id, name: 'write_file', params: {}, status: 'approved', checkpoint: true, ...extra });
const chat = () => fromLinear([turn('u1'), turn('a1', 'assistant'), turn('u2'), turn('a2', 'assistant')]);

describe('rewinding the chat only', () => {
  it('leaves the original tree untouched', () => {
    const tree = chat();
    const before = JSON.stringify(tree);
    rewindChat(tree, 'u2');
    expect(JSON.stringify(tree)).toBe(before);
  });

  it('can rewind twice, each time to an earlier message', () => {
    const once = rewindChat(chat(), 'u2').tree;
    expect(ids(activePath(once))).toEqual(['u1', 'a1']);
    const twice = rewindChat(once, 'u1');
    expect(activePath(twice.tree)).toEqual([]);
    expect(twice.text).toBe('text u1');
    expect(() => rewindChat(twice.tree, 'u1')).toThrow(/your messages/);
  });

  it('rewinds a chat with a single message', () => {
    const result = rewindChat(fromLinear([turn('only')]), 'only');
    expect(activePath(result.tree)).toEqual([]);
    expect(result.text).toBe('text only');
  });

  it('refuses an empty chat and tool messages', () => {
    expect(() => rewindChat(fromLinear([]), 'u1')).toThrow(/your messages/);
    const tree = fromLinear([turn('u1'), turn('t1', 'tool', { toolId: 'c1' })]);
    expect(() => rewindChat(tree, 't1')).toThrow(/your messages/);
  });

  it('returns unicode and empty text as it was written', () => {
    const tree = fromLinear([turn('u1', 'user', { text: '重写这一段 🚀\n第二行' }), turn('u2', 'user', { text: '' })]);
    expect(rewindChat(tree, 'u1').text).toBe('重写这一段 🚀\n第二行');
    expect(rewindChat(tree, 'u2').text).toBe('');
  });

  it('does not treat object prototype names as messages', () => {
    for (const id of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(() => rewindChat(chat(), id)).toThrow(/your messages/);
      expect(rewoundMessages(chat(), id)).toEqual([]);
      expect(rewindCheckpoints(chat(), [step('s', { turn: id })], id)).toEqual([]);
    }
  });

  it('counts the last message alone when rewinding it', () => {
    const tree = fromLinear([turn('u1'), turn('a1', 'assistant'), turn('u2')]);
    expect(ids(rewoundMessages(tree, 'u2'))).toEqual(['u2']);
    expect(rewindSummary('chat', 1, 0)).toBe('Remove this message. Its text goes back in the composer.');
  });
});

describe('rewinding files only', () => {
  it('ignores steps tied to a turn that no longer exists and has no call id', () => {
    const steps = [step('ghost', { turn: 'gone' }), step('s2', { turn: 'u2' })];
    expect(rewindCheckpoints(chat(), steps, 'u1')).toEqual(['s2']);
  });

  it('falls back to the tool result when the recorded turn is missing', () => {
    const tree = fromLinear([turn('u1'), turn('t1', 'tool', { toolId: 'call-a' }), turn('u2')]);
    expect(rewindCheckpoints(tree, [step('s1', { turn: 'gone', callId: 'call-a' })], 'u1')).toEqual(['s1']);
    expect(rewindCheckpoints(tree, [step('s1', { turn: 'gone', callId: 'call-a' })], 'u2')).toEqual([]);
  });

  it('keeps every checkpoint after the first matching step, even untagged ones, but none before it', () => {
    const steps = [step('early-untagged'), step('s1', { turn: 'u2' }), step('later-untagged'), step('read', { checkpoint: false })];
    expect(rewindCheckpoints(chat(), steps, 'u2')).toEqual(['later-untagged', 's1']);
  });

  it('returns nothing when every step is a read', () => {
    const steps = [step('r1', { turn: 'u1', checkpoint: false }), step('r2', { turn: 'u2', checkpoint: undefined })];
    expect(rewindCheckpoints(chat(), steps, 'u1')).toEqual([]);
  });

  it('stops walking a parent chain that loops instead of hanging', () => {
    const tree: ChatTree = chat();
    tree.nodes.x = { ...turn('x'), parentId: 'y' };
    tree.nodes.y = { ...turn('y'), parentId: 'x' };
    expect(rewindCheckpoints(tree, [step('loop', { turn: 'x' })], 'u1')).toEqual([]);
    expect(rewindCheckpoints(tree, [step('loop', { turn: 'x' })], 'y')).toEqual(['loop']);
  });

  it('handles a long history without recursion trouble', () => {
    const messages: Message[] = [];
    for (let index = 0; index < 2_000; index++) messages.push(turn('u' + index), turn('a' + index, 'assistant'));
    const tree = fromLinear(messages);
    const steps = [step('first', { turn: 'u10' }), step('last', { turn: 'u1999' })];
    expect(rewindCheckpoints(tree, steps, 'u5')).toEqual(['last', 'first']);
    expect(rewindCheckpoints(tree, steps, 'u1999')).toEqual(['last']);
    expect(rewoundMessages(tree, 'u1999')).toHaveLength(2);
  });

  it('describes zero, one and many file checkpoints', () => {
    expect(rewindSummary('files', 4, 0)).toBe('Review a restore of 0 file checkpoints made after this message, newest first.');
    expect(rewindSummary('files', 4, 1)).toBe('Review a restore of 1 file checkpoint made after this message, newest first.');
    expect(rewindSummary('files', 1, 12)).toMatch(/^Review a restore of 12 file checkpoints/);
  });
});

describe('rewinding both', () => {
  it('pairs the chat and file sentences in that order', () => {
    expect(rewindSummary('both', 3, 2)).toBe('Remove this message and the 2 messages after it. Its text goes back in the composer. '
      + 'Review a restore of 2 file checkpoints made after this message, newest first.');
    expect(rewindSummary('both', 2, 1)).toMatch(/^Remove this message and the 1 message after it\./);
  });

  it('treats zero or negative message counts as just this message', () => {
    expect(rewindSummary('chat', 0, 0)).toBe('Remove this message. Its text goes back in the composer.');
    expect(rewindSummary('both', -5, 0)).toMatch(/^Remove this message\. /);
  });

  it('finds the same checkpoints for a message on an earlier version as on the visible one', () => {
    const edited = addChild(chat(), 'a1', turn('u2b'));
    const steps = [step('old', { turn: 'u2' }), step('new', { turn: 'u2b' })];
    // u2 is no longer visible, so the chat part refuses it while the file part still finds its steps.
    expect(() => rewindChat(edited, 'u2')).toThrow(/your messages/);
    expect(rewindCheckpoints(edited, steps, 'u2')).toEqual(['new', 'old']);
  });
});

describe('rewind guards', () => {
  it('accepts only the three exact scope names', () => {
    expect(rewindScopes).toEqual(['chat', 'files', 'both']);
    for (const bad of ['Chat', 'BOTH', ' files', 'all', '', null, undefined, 0, ['chat'], { scope: 'chat' }]) expect(isRewindScope(bad), String(bad)).toBe(false);
  });

  it('puts streaming ahead of a pending review and allows finished steps', () => {
    expect(rewindBlocked({ streaming: true, steps: [step('p', { status: 'pending' })] })).toMatch(/Wait for the reply/);
    expect(rewindBlocked({ streaming: false, steps: [step('r', { status: 'running' })] })).toMatch(/pending review/);
    expect(rewindBlocked({ streaming: false, steps: [step('d', { status: 'approved' }), step('x', { status: 'rejected' })] })).toBeUndefined();
    expect(rewindBlocked({ streaming: false })).toBeUndefined();
  });

  it('skips display-only notes and assistant messages when recording the turn', () => {
    expect(currentTurn([turn('u1'), turn('note', 'user', { displayOnly: true }), turn('a1', 'assistant')])).toBe('u1');
    expect(currentTurn([turn('a1', 'assistant'), turn('t1', 'tool')])).toBeUndefined();
  });
});
