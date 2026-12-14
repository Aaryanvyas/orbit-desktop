import { describe, expect, it } from 'vitest';
import { syntaxFor } from '../src/ui/syntax-engine';

interface Node { type: string; value?: string; children?: Node[]; properties?: { className?: string[] } }

const text = (nodes: Node[]): string => nodes.map(node => node.value ?? text(node.children ?? [])).join('');
const classes = (nodes: Node[]): string[] => nodes.flatMap(node => [...(node.properties?.className ?? []), ...classes(node.children ?? [])]);

describe('syntaxFor', () => {
  it('returns nothing for unknown or inherited names', async () => {
    expect(await syntaxFor('brainfuck')).toBeUndefined();
    expect(await syntaxFor('')).toBeUndefined();
    expect(await syntaxFor('toString')).toBeUndefined();
    expect(await syntaxFor('__proto__')).toBeUndefined();
    expect(await syntaxFor('constructor')).toBeUndefined();
  });

  it('highlights a language and keeps the source text intact', async () => {
    const highlight = await syntaxFor('python');
    expect(highlight).toBeTypeOf('function');
    const source = 'def add(a, b):\n    return a + b  # sum\n';
    const nodes = highlight!(source) as Node[];
    expect(text(nodes)).toBe(source);
    expect(classes(nodes)).toEqual(expect.arrayContaining(['token', 'keyword', 'comment']));
  });

  it('resolves aliases to their grammar', async () => {
    const short = await syntaxFor('ts');
    const full = await syntaxFor('typescript');
    const source = 'const value: number = 1;';
    expect(short!(source)).toEqual(full!(source));
    expect(text((await syntaxFor('yml'))!('a: 1') as Node[])).toBe('a: 1');
    expect(text((await syntaxFor('html'))!('<b>x</b>') as Node[])).toBe('<b>x</b>');
  });

  it('loads a grammar once when asked for it several times at once', async () => {
    const results = await Promise.all([syntaxFor('rust'), syntaxFor('rust'), syntaxFor('rust')]);
    expect(results.every(result => typeof result === 'function')).toBe(true);
    expect(text(results[0]!('fn main() {}') as Node[])).toBe('fn main() {}');
  });

  it('loads a grammar that depends on another one', async () => {
    const highlight = await syntaxFor('cpp');
    const nodes = highlight!('int main() { return 0; }') as Node[];
    expect(classes(nodes)).toContain('keyword');
  });

  it('handles empty source', async () => {
    expect((await syntaxFor('json'))!('')).toEqual([]);
  });
});
