import { diffLines } from 'diff';
import type { WorkspaceChange } from './shared';

export type Hunk = { file: number; offset: number; line: number; cut: string; add: string };
export interface HunkSelection { indices: number[]; checksum: string }
const maxHunks = 128;

/** Maximal adjacent changed lines, retaining the original terminators. Never guess when diffing times out. */
export function reviewHunks(changes: WorkspaceChange[]): Hunk[] {
  if (changes.length > maxHunks) return [];
  const hunks: Hunk[] = [];
  const end = Date.now() + 150;
  for (const [file, { before, after }] of changes.entries()) {
    if (Date.now() >= end) return [];
    // Creating or removing a file is one decision, including when the file is empty.
    if (before === null || after === null) {
      hunks.push({ file, offset: 0, line: 1, cut: before ?? '', add: after ?? '' });
    } else {
      const parts = diffLines(before, after, { timeout: Math.max(1, end - Date.now()), maxEditLength: 2_000 });
      if (!parts) return [];
      let offset = 0, line = 1;
      let current: Hunk | undefined;
      for (const part of parts) {
        if (part.added || part.removed) {
          if (!current) {
            current = { file, offset, line, cut: '', add: '' };
            hunks.push(current);
          }
          if (part.added) current.add += part.value;
          else current.cut += part.value;
        } else current = undefined;
        if (!part.added) { offset += part.value.length; line += part.count; }
      }
    }
    if (hunks.length > maxHunks) return [];
  }
  return hunks;
}

/** Reconstruct only from the original proposal. Neither replacement text nor paths come from the window. */
export function projectHunks(changes: WorkspaceChange[], hunks: Hunk[], indices: number[]): WorkspaceChange[] {
  const edits = new Map<number, WorkspaceChange>();
  let previous = hunks.length;
  for (let i = indices.length - 1; i >= 0; i--) {
    const index = indices[i];
    if (!Number.isInteger(index) || index < 0 || index >= previous) throw new Error('Choose the changes again.');
    previous = index;
    const { file, offset, cut, add } = hunks[index];
    const change = changes[file];
    if (change.before === null || change.after === null) edits.set(file, { ...change });
    else {
      const text = edits.get(file)?.after ?? change.before;
      edits.set(file, { ...change, after: text.slice(0, offset) + add + text.slice(offset + cut.length) });
    }
  }
  return [...edits.values()].reverse();
}

export function selectionText(thread: string, step: string, source: WorkspaceChange[], indices: number[], selected: WorkspaceChange[]) {
  const values = (files: WorkspaceChange[]) => files.map(change => [change.path, change.before, change.after]);
  return JSON.stringify([thread, step, values(source), indices, values(selected)]);
}
