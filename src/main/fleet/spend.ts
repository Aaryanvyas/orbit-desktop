import type { LeadPrice } from '../../fleet-lead';
import { isLocalProvider, type ReplyUsage } from '../../shared';

/**
 * A turn's cost from the provider's own usage report: OpenRouter credits when reported, otherwise Orbit's estimate at
 * standard rates, otherwise the price the owner entered. Cached input counts in full at that price, so it is never too low.
 * A model on this PC costs nothing, unless Ollama passes its requests on (`away`). Anything else is unknown, never guessed as zero.
 */
export function turnCostMicros(kind: string, usage: ReplyUsage | undefined, rate?: LeadPrice, away = false): number | undefined {
  if (isLocalProvider(kind) && !away) return 0;
  const own = rate && usage?.input !== undefined && usage.output !== undefined ? (usage.input * rate.input + usage.output * rate.output) / 1_000_000 : undefined;
  const usd = usage?.credits ?? usage?.estimatedUsd ?? own;
  return typeof usd === 'number' && Number.isFinite(usd) && usd >= 0 ? Math.ceil(usd * 1_000_000) : undefined;
}

export function costField(costMicros: number | undefined) {
  return costMicros === undefined ? {} : { costMicros };
}
