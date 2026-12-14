import { describe, expect, it } from 'vitest';
import type { ChatTree, Message, Thread } from '../src/shared';
import { activePath, addChild, allTurns, fromLinear, selectSibling, siblingsOf, switchSibling, treeOf } from '../src/tree';

const msg = (id: string, role: Message['role'] = 'user', text = id): Message => ({ id, role, text } as Message);

describe('chat tree edge cases', () => {
  it('builds an empty tree from no messages', () => {
    const tree = fromLinear([]);
    expect(tree).toEqual({ nodes: {}, children: {}, active: {} });
    expect(activePath(tree)).toEqual([]);
  });

  it('links a linear chat in order with the root under the empty key', () => {
    const tree = fromLinear([msg('a'), msg('b', 'assistant'), msg('c')]);
    expect(tree.children['']).toEqual(['a']);
    expect(tree.nodes.c.parentId).toBe('b');
    expect(activePath(tree).map(node => node.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps branches and switches between them', () => {
    let tree = fromLinear([msg('a'), msg('b', 'assistant')]);
    tree = addChild(tree, 'a', msg('b2', 'assistant'));
    expect(siblingsOf(tree, 'b')).toEqual(['b', 'b2']);
    expect(activePath(tree).map(node => node.id)).toEqual(['a', 'b2']);
    tree = switchSibling(tree, 'b2', -1);
    expect(activePath(tree).map(node => node.id)).toEqual(['a', 'b']);
    expect(switchSibling(tree, 'b', -1)).toBe(tree);
    expect(switchSibling(tree, 'missing', 1)).toBe(tree);
  });

  it('returns the same tree when the sibling is already active', () => {
    const tree = fromLinear([msg('a')]);
    expect(selectSibling(tree, 'a')).toBe(tree);
    expect(selectSibling(tree, 'nope')).toBe(tree);
  });

  it('refuses duplicate ids, empty ids and unknown parents', () => {
    const tree = fromLinear([msg('a')]);
    expect(() => addChild(tree, null, msg('a'))).toThrow(/changed/);
    expect(() => addChild(tree, null, msg(''))).toThrow(/changed/);
    expect(() => addChild(tree, 'ghost', msg('z'))).toThrow(/changed/);
  });

  it('does not treat inherited object keys as nodes', () => {
    const tree = fromLinear([msg('a')]);
    expect(siblingsOf(tree, 'toString')).toEqual([]);
    expect(() => addChild(tree, 'constructor', msg('z'))).toThrow();
  });

  it('stops at a cycle or a mismatched parent instead of looping', () => {
    const a = { ...msg('a'), parentId: null };
    const b = { ...msg('b'), parentId: 'a' };
    const cyclic: ChatTree = { nodes: { a, b: { ...b, parentId: 'a' } }, children: { '': ['a'], a: ['b'], b: ['a'] }, active: { '': 'a', a: 'b', b: 'a' } };
    expect(activePath(cyclic).map(node => node.id)).toEqual(['a', 'b']);
    const wrongParent: ChatTree = { nodes: { a, b: { ...b, parentId: 'x' } }, children: { '': ['a'], a: ['b'] }, active: { '': 'a', a: 'b' } };
    expect(activePath(wrongParent).map(node => node.id)).toEqual(['a']);
    const notListed: ChatTree = { nodes: { a }, children: { '': [] }, active: { '': 'a' } };
    expect(activePath(notListed)).toEqual([]);
  });

  it('uses the stored tree only when all three parts exist', () => {
    const messages = [msg('a')];
    const base = { id: 't', title: 'T', mode: 'chat', updated: 1, messages } as unknown as Thread;
    expect(treeOf(base).children['']).toEqual(['a']);
    const partial = { ...base, nodes: {} } as Thread;
    expect(treeOf(partial).nodes.a).toBeDefined();
    const stored = fromLinear([msg('x'), msg('y', 'assistant')]);
    const full = { ...base, ...stored } as Thread;
    expect(treeOf(full).nodes.x).toBeDefined();
    expect(allTurns(full).map(turn => turn.id).sort()).toEqual(['x', 'y']);
    expect(allTurns(base)).toBe(messages);
  });
});
