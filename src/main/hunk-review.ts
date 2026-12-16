import { createHash } from 'node:crypto';
import { projectHunks, reviewHunks, selectionText } from '../hunks';
import type { Thread, ToolStep } from '../shared';

/** A selection can only narrow one pending desktop file review. The ordinary decision gate still runs. */
export function partialReview(thread: Thread, step: ToolStep, approved: boolean, input: unknown) {
  const stale = () => new Error('This selection no longer matches the review. Open the changes again.');
  if (!approved || thread.mode !== 'act' || step.status !== 'pending' || !step.changes?.length
    || !['edit_file', 'write_file', 'restore'].includes(step.name)
    || thread.steps?.filter(item => item.status === 'pending').length !== 1 || !thread.steps.includes(step)) throw stale();
  if (!input || typeof input !== 'object' || !('indices' in input) || !('checksum' in input)
    || !Array.isArray(input.indices) || !input.indices.length || typeof input.checksum !== 'string') throw stale();
  const hunks = reviewHunks(step.changes);
  if (input.indices.length >= hunks.length) throw stale();
  const changes = projectHunks(step.changes, hunks, input.indices);
  const text = selectionText(thread.id, step.id, step.changes, input.indices, changes);
  if (createHash('sha256').update(text).digest('hex') !== input.checksum) throw stale();
  if (changes.some(change => Buffer.byteLength(change.after ?? '') > 262_144)) {
    throw new Error('The selected changes make this file too large. Choose a smaller set.');
  }
  return { changes, selectedHunks: { accepted: input.indices.length, total: hunks.length } };
}
