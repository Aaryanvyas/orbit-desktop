import { randomUUID } from 'node:crypto';
import type { FleetGoalEdit, FleetTask } from '../../fleet-types';
import type { WorkspaceChange } from '../../shared';

const previewLimit = 64 * 1024;
const reportLimit = 512 * 1024;

// Retain bounded snapshots of successful approvals, never model claims, file handles or live reads.
export class GoalEdits {
  readonly #entries = new Map<string, { edit: FleetGoalEdit; change?: WorkspaceChange }>();
  readonly #removed = new Set<string>();
  #plan?: string;
  #bytes = 0;

  begin(id: string) {
    this.clear();
    this.#plan = id;
  }

  clear() {
    this.#entries.clear();
    this.#removed.clear();
    this.#bytes = 0;
    this.#plan = undefined;
  }

  record(task: Pick<FleetTask, 'id' | 'group'>, change: WorkspaceChange) {
    if (!task.group || task.group.id !== this.#plan || this.#removed.has(task.id) || change.after === change.before) return;
    const id = randomUUID();
    const path = task.group.scope + '/' + change.path;
    const texts = [change.before ?? '', change.after ?? ''];
    const size = texts.reduce((bytes, text) => bytes + Buffer.byteLength(text), 0);
    const preview = size <= previewLimit && this.#bytes + size <= reportLimit &&
      ![path, ...texts].some(text => /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff\p{Bidi_Control}]/u.test(text));
    const edit = { id, taskId: task.id, path, created: change.before === null, preview };
    if (preview) this.#bytes += size;
    this.#entries.set(id, { edit, change: preview ? { path, before: change.before, after: change.after } : undefined });
  }

  list() { return Array.from(this.#entries.values(), ({ edit }) => ({ ...edit })); }

  preview(id: unknown) {
    const value = typeof id === 'string' && this.#entries.get(id)?.change;
    if (!value) throw new Error('This preview is unavailable. Inspect the task copy instead.');
    return { ...value };
  }

  forget(taskId: string) {
    this.#removed.add(taskId);
    for (const [id, { edit }] of this.#entries) if (edit.taskId === taskId) this.#entries.delete(id);
  }
}
