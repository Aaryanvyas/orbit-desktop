import type { DriveDraft } from '../../drive-types';
import { checkGoal } from './planner';

export function driveDrafts(value: unknown): DriveDraft[] {
  const fail = () => { throw new Error('Save up to eight short, non-sensitive Drive drafts with distinct names.'); };
  if (!Array.isArray(value) || value.length > 8) return fail();
  const seen = new Set<string>();
  return Array.from(value, raw => {
    if (!raw || typeof raw !== 'object' || Object.keys(raw).length !== 2 || typeof raw.name !== 'string'
        || typeof raw.goal !== 'string' || raw.name.length > 32 || raw.goal.length > 120) return fail();
    try {
      const name = checkGoal(raw.name.trim()), goal = checkGoal(raw.goal.trim());
      const key = name.toLowerCase();
      if (seen.has(key)) return fail();
      seen.add(key);
      return { name, goal };
    } catch { return fail(); }
  });
}

export function savedDrafts(value: unknown) {
  try { return driveDrafts(value); } catch { return []; }
}
