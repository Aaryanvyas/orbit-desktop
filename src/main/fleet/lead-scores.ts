import { leadLimits, leadRoles, type LeadModel, type LeadRole, type LeadScore } from '../../fleet-lead';
import { leadModelName, readLeadModel, sameModel } from './lead-models';

const counts = ['accepted', 'failed', 'wins', 'races', 'spentMicros', 'ms'] as const;
type Count = (typeof counts)[number];

/** How each model did at each kind of task on this PC. It holds names and totals only, never a goal, path or project. */
export class LeadScores {
  #list: LeadScore[] = [];

  add({ provider, model, effort }: LeadModel, role: LeadRole, change: Partial<Record<Count | 'unknown', number>>) {
    const use = { provider, model, ...(effort ? { effort } : {}) };
    const old = this.#list.find(item => item.role === role && sameModel(item, use)) ?? { ...use, role, accepted: 0, failed: 0, wins: 0, races: 0, spentMicros: 0, ms: 0 };
    const next = { ...old };
    for (const name of counts) next[name] += change[name] ?? 0;
    if (change.unknown) next.unknown = (next.unknown ?? 0) + change.unknown;
    // The most recently used stay when the list is full.
    this.#list = [...this.#list.filter(item => item !== old), next].slice(-leadLimits.scores);
  }

  list() { return this.#list.map(item => ({ ...item })); }
  clear() { this.#list = []; }

  /** Saved totals. A damaged row is dropped without losing the others. */
  load(value: unknown) {
    this.#list = (Array.isArray(value) ? value as LeadScore[] : []).slice(-leadLimits.scores).flatMap(item => {
      try {
        const use = readLeadModel(item);
        if (!leadRoles.includes(item.role) || !counts.every(name => Number.isSafeInteger(item[name]) && item[name] >= 0)) return [];
        return [{ ...use, role: item.role, ...Object.fromEntries(counts.map(name => [name, item[name]])), ...(Number.isSafeInteger(item.unknown) && item.unknown! > 0 ? { unknown: item.unknown } : {}) } as LeadScore];
      } catch { return []; }
    });
  }

  /** What the planner is told about one model. A few results say little, so they are left out. */
  note(use: LeadModel) {
    const rows = this.#list.filter(item => sameModel(item, use) && item.accepted + item.failed >= leadLimits.scoreFrom);
    return rows.map(item => item.role + ': ' + item.accepted + ' of ' + (item.accepted + item.failed) + ' results accepted'
      + (item.races ? ', kept in ' + item.wins + ' of ' + item.races + ' races' : '')
      + (item.accepted && item.spentMicros ? (item.unknown ? ', at least US$' : ', about US$') + (item.spentMicros / item.accepted / 1_000_000).toFixed(3) + ' for each' : '')).join('; ');
  }

  /** The models whose earlier results the planner was shown. */
  used(models: LeadModel[]) { return models.filter(item => this.note(item)).map(item => leadModelName(item, models)); }
}
