import { describe, expect, it, vi } from 'vitest';
import type { Connection, Message } from '../src/shared';
import { addComparedReply, comparisonParent, keepComparedReply, replyModels } from '../src/comparison';
import { QuickRegistration, QuickVisibility, quickBounds, quickDefault, quickKeys, quickOptions, quickThread } from '../src/quick-ask';
import { activePath, addChild, fromLinear, siblingsOf } from '../src/tree';

const msg = (id: string, role: Message['role']): Message => ({ id, role, text: id } as Message);

describe('reply comparison edge cases', () => {
  const base = fromLinear([msg('q', 'user'), msg('r', 'assistant')]);

  it('adds a compared reply but keeps the original in view', () => {
    const tree = addComparedReply(base, 'r', msg('r2', 'assistant'));
    expect(siblingsOf(tree, 'r')).toEqual(['r', 'r2']);
    expect(activePath(tree).map(node => node.id)).toEqual(['q', 'r']);
    expect(activePath(keepComparedReply(tree, 'r', 'r2')).map(node => node.id)).toEqual(['q', 'r2']);
    expect(comparisonParent(tree, 'r')).toBe('q');
  });

  it('refuses user turns, unknown ids, hidden replies and replies outside the comparison', () => {
    expect(() => comparisonParent(base, 'q')).toThrow(/Choose a reply/);
    expect(() => comparisonParent(base, 'missing')).toThrow(/Choose a reply/);
    expect(() => comparisonParent(base, '__proto__')).toThrow(/Choose a reply/);
    const tree = addComparedReply(base, 'r', msg('r2', 'assistant'));
    expect(() => comparisonParent(tree, 'r2')).toThrow(/Choose a reply/);
    expect(() => keepComparedReply(tree, 'r', 'q')).toThrow(/this comparison/);
    const tool = addChild(base, 'q', msg('t', 'tool'));
    expect(() => keepComparedReply(tool, 't', 'r')).toThrow(/Choose a reply/);
  });

  it('refuses a reply whose parent is not a user turn', () => {
    const tree = fromLinear([msg('a', 'assistant'), msg('b', 'assistant')]);
    expect(() => comparisonParent(tree, 'b')).toThrow();
  });

  it('lists the current model first without repeats or blanks', () => {
    expect(replyModels('m1', ['m2', 'm1', '', 'm3'])).toEqual(['m1', 'm2', 'm3']);
    expect(replyModels('', ['m2'])).toEqual(['m2']);
  });
});

describe('quick ask edge cases', () => {
  it('validates stored options', () => {
    expect(quickOptions({ enabled: true, key: quickKeys[1] })).toEqual({ enabled: true, key: quickKeys[1] });
    expect(quickOptions({ enabled: 'yes', key: quickKeys[0] })).toBeUndefined();
    expect(quickOptions({ enabled: true, key: 'Ctrl+Q' })).toBeUndefined();
    expect(quickOptions({ enabled: true })).toBeUndefined();
    expect(quickOptions(null)).toBeUndefined();
    expect(quickDefault.enabled).toBe(false);
  });

  it('titles a quick thread by its first line and caps the length', () => {
    const connection = { id: 'c1', model: 'm' } as Connection;
    const thread = quickThread('t', 'm1', 'x'.repeat(80) + '\nmore', connection, undefined, 5);
    expect(thread.title).toHaveLength(54);
    expect(thread.connectionId).toBe('c1');
    expect(thread.children?.['']).toEqual(['m1']);
    expect(quickThread('t', 'm1', '\nbody', connection, 'p', 5).title).toBe('New chat');
  });

  it('centres the window and keeps it inside the work area', () => {
    const display = { x: 0, y: 0, width: 1920, height: 1080 };
    expect(quickBounds(display, { x: 0, y: 0, width: 1920, height: 1040 }, 200)).toEqual({ x: 640, y: 238, width: 640, height: 200 });
    const narrow = quickBounds(display, { x: 100, y: 0, width: 500, height: 1040 }, 10);
    expect(narrow).toMatchObject({ x: 100, width: 500, height: 72 });
    expect(quickBounds(display, { x: 0, y: 0, width: 1920, height: 1040 }, 5000).height).toBe(480);
    expect(quickBounds(display, { x: 0, y: 300, width: 1920, height: 350 }, 400)).toMatchObject({ y: 300, height: 350 });
  });

  it('registers, swaps and releases the shortcut', () => {
    const register = vi.fn(() => true);
    const unregister = vi.fn();
    const quick = new QuickRegistration(register, unregister, () => undefined);
    expect(quick.apply({ enabled: true, key: quickKeys[0] })).toBe(true);
    expect(quick.apply({ enabled: true, key: quickKeys[0] })).toBe(true);
    expect(register).toHaveBeenCalledTimes(1);
    expect(quick.apply({ enabled: true, key: quickKeys[2] })).toBe(true);
    expect(unregister).toHaveBeenCalledWith(quickKeys[0]);
    expect(quick.apply({ enabled: false, key: quickKeys[2] })).toBe(true);
    expect(unregister).toHaveBeenLastCalledWith(quickKeys[2]);
    quick.close();
    expect(unregister).toHaveBeenCalledTimes(2);
  });

  it('reports a refused or throwing registration as a failure', () => {
    const refused = new QuickRegistration(() => false, vi.fn(), () => undefined);
    expect(refused.apply({ enabled: true, key: quickKeys[0] })).toBe(false);
    const unregister = vi.fn();
    const throwing = new QuickRegistration(() => { throw new Error('taken'); }, unregister, () => undefined);
    expect(throwing.apply({ enabled: true, key: quickKeys[0] })).toBe(false);
    throwing.close();
    expect(unregister).not.toHaveBeenCalled();
  });

  it('clears a hidden window after five minutes unless shown again', () => {
    vi.useFakeTimers();
    try {
      const clear = vi.fn();
      const visibility = new QuickVisibility(clear);
      visibility.hide();
      vi.advanceTimersByTime(299_999);
      visibility.show();
      vi.advanceTimersByTime(10_000);
      expect(clear).not.toHaveBeenCalled();
      visibility.hide();
      visibility.hide();
      vi.advanceTimersByTime(300_000);
      expect(clear).toHaveBeenCalledTimes(1);
      visibility.hide();
      visibility.close();
      vi.advanceTimersByTime(300_000);
      expect(clear).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
