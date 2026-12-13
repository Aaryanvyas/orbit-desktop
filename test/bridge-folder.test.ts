import { describe, expect, it } from 'vitest';
import { insideFolder } from '../src/main/bridge/server';

describe('insideFolder', () => {
  it('accepts the folder itself and files inside it, including names that start with two dots', () => {
    expect(insideFolder('/work/notes', '/work/notes', false)).toBe(true);
    expect(insideFolder('/work/notes/a.md', '/work/notes', false)).toBe(true);
    expect(insideFolder('/work/notes/..drafts/a.md', '/work/notes', false)).toBe(true);
  });

  it('rejects paths that leave the folder, including sibling folders that share a prefix', () => {
    expect(insideFolder('/work/notes-old/a.md', '/work/notes', false)).toBe(false);
    expect(insideFolder('/work/notes/../secret.txt', '/work/notes', false)).toBe(false);
    expect(insideFolder('/work', '/work/notes', false)).toBe(false);
    expect(insideFolder('/elsewhere/a.md', '/work/notes', false)).toBe(false);
  });
});
