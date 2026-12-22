import type { LeadCost, LeadCostKind, LeadModel, LeadPrice } from '../../fleet-lead';
import { leadCostKinds } from '../../fleet-lead';
import { standardPrice } from '../../model-prices';
import { readLeadModel, sameModel, type PricedModel } from './lead-models';

const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * Add one settled request or worker to a run's costs. `micros` is what the provider reported. `unknown` is what the cap
 * still holds because no cost arrived; undefined when the cost is known. The two are never added into one figure here.
 */
export function addCost(list: LeadCost[], kind: LeadCostKind, { provider, model, effort }: LeadModel, micros: number, unknown?: number): LeadCost[] {
  const use = { provider, model, ...(effort ? { effort } : {}) };
  const old = list.find(item => item.kind === kind && sameModel(item, use)) ?? { kind, ...use, count: 0, micros: 0, unknown: 0, unknownMicros: 0 };
  return [...list.filter(item => item !== old), { ...old, count: old.count + 1, micros: old.micros + micros,
    ...(unknown === undefined ? {} : { unknown: old.unknown + 1, unknownMicros: old.unknownMicros + unknown }) }];
}

/** Saved costs, or nothing when any row is damaged: a partial list would look like a smaller bill. */
export function readCosts(value: unknown): LeadCost[] | undefined {
  if (!Array.isArray(value) || value.length > 100) return;
  try {
    return value.map(item => {
      const { kind, count, micros, unknown, unknownMicros } = item as LeadCost;
      if (!leadCostKinds.includes(kind) || ![count, micros, unknown, unknownMicros].every(whole)) throw new Error('Damaged costs.');
      return { kind, ...readLeadModel({ provider: item.provider, model: item.model, effort: item.effort }), count, micros, unknown, unknownMicros };
    });
  } catch { return; }
}

/**
 * The least one lead request is expected to cost: its text, and a reply of about a page. Undefined when the price is unknown.
 * It is only used to refuse a request that clearly doesn't fit. A reply can still cost more.
 */
export function requestCost(use: LeadModel, models: PricedModel[], characters: number): number | undefined {
  const price: LeadPrice | undefined = models.find(item => item.provider === use.provider && item.model === use.model)?.price ?? use.rate ?? standardPrice(use.provider, use.model);
  return price && Math.ceil(characters / 4 * price.input + 500 * price.output);
}
