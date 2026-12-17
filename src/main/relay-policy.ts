import { matchesTarget, relayRoute, relayService, relayTarget, type RelayRoute, type RelayTarget } from '../relay';
import type { Connection } from '../shared';

export const relayReasons = {
  rate: 'Request limit reached',
  credits: 'Out of credits',
  quota: 'Daily quota reached',
  outage: 'Service unavailable',
  context: 'This chat needs a larger context window',
} as const;
export type RelayReason = keyof typeof relayReasons;

/** Only a definite server rejection can offer another service. Never pass raw error text onward. */
export function relayReason(status: number, detail: string): RelayReason | undefined {
  if (detail.length > 8192 || ![400, 402, 413, 422, 429, 503, 529].includes(status)) return;
  if (!detail.trim()) return status === 429 ? 'rate' : undefined;
  let error;
  try { error = JSON.parse(detail)?.error; } catch { return; }
  if (!error || typeof error !== 'object' || Array.isArray(error)) return;
  // Authentication, spend controls, plan/region restrictions and policy refusals are never retries.
  const forbidden = /spend|usage.limit|hard.limit|billing.verif|payment|verif[yic]|forbidden|authenti|authoriz|permission|policy|safety|content.filter|region|country|plan.limit|suspend|restricted|blocked|disabled|access.denied|invalid.(?:api.)?(?:key|token)|credential|moderation|not.allowed/i;
  if (forbidden.test(JSON.stringify(error))) return;
  if (typeof error.code === 'number' && error.code !== status) return;
  const tags = [error.code, error.type, error.status].filter(x => x != null && x !== status);
  if (tags.some(tag => typeof tag !== 'string')) return;
  const code = tags.map(x => x.toLowerCase());
  const known = /^(?:invalid_request_error|invalid_argument|bad_request|billing_error|credit_balance_exhausted|insufficient_(?:credits|quota)|daily_quota_exceeded|context_(?:length|window)_exceeded|input_too_long|rate_limit_(?:exceeded|error)|resource_exhausted|too_many_requests|service_unavailable_error|server_is_overloaded|overloaded_error|unavailable|tokens|requests)$/;
  if (!code.every(tag => known.test(tag))) return;
  const message = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  const has = (...tags: string[]) => code.some(tag => tags.includes(tag));
  if ([400, 413, 422].includes(status) && (has('context_length_exceeded', 'context_window_exceeded', 'input_too_long') ||
      /^(?:prompt is too long|this model's maximum context length|input token count .+ exceeds the maximum)/.test(message))) return 'context';
  if ([400, 402, 429].includes(status) && (has('insufficient_credits', 'credit_balance_exhausted', 'insufficient_quota') ||
      /^(?:your )?(?:credit balance is too low|insufficient credits|prepaid credits (?:are )?depleted)/.test(message))) return 'credits';
  if (status === 429) {
    if (has('daily_quota_exceeded') || /daily (?:quota|limit)|per[ _-]?day/i.test(message)) return 'quota';
    if (has('rate_limit_exceeded', 'rate_limit_error', 'resource_exhausted', 'too_many_requests') ||
        /^(?:too many requests|rate limit)/.test(message)) return 'rate';
  }
  // An internal error or a gateway losing the reply does not establish that processing stopped.
  if ([503, 529].includes(status) && !/timeout|timed out|upstream|gateway|network|connection reset/.test(message) &&
      (has('service_unavailable_error', 'server_is_overloaded', 'overloaded_error', 'unavailable') ||
      /^(?:service unavailable|overloaded)[.!]?$/.test(message))) return 'outage';
}

function retryAfter(header: string | null, now: number) {
  const value = header?.trim();
  if (!value) return;
  if (/^\d+$/.test(value)) return Math.min(Number(value) * 1000, Number.MAX_SAFE_INTEGER);
  const date = Date.parse(value);
  if (Number.isFinite(date) && new Date(date).toUTCString() === value) return Math.max(0, date - now);
}

const waitMs = { rate: 60_000, credits: 3_600_000, quota: 86_400_000, outage: 60_000, context: 0 };

/** One short retry for an explicitly refused text request, never for a partial reply or a long wait. */
export function relayWait(reason: RelayReason, header: string | null, now: number, mayRetry: boolean) {
  const wait = retryAfter(header, now);
  if (mayRetry && (reason === 'rate' || reason === 'outage') && (!header || wait !== undefined) && (wait ?? 0) <= 5000)
    return { retryMs: Math.max(1000, wait ?? 0) };
  return { cooldownMs: wait || waitMs[reason] };
}

type Wait = { until: number; reason: RelayReason };
/** In-memory, monotonic, per service, shared by eligible chats. Never shorten another turn's wait. */
export class RelayCooldowns {
  private waits = new Map<string, Wait>();
  constructor(private now = () => performance.now()) {}

  record(target: RelayTarget, reason: RelayReason, delay: number) {
    const service = relayService(target);
    const now = this.now();
    for (const [host, saved] of this.waits) if (saved.until <= now) this.waits.delete(host);
    if (delay > 0 && now + delay > (this.waits.get(service)?.until ?? 0))
      this.waits.set(service, { reason, until: now + delay });
  }

  reason(target: RelayTarget) {
    const wait = this.waits.get(relayService(target));
    if (wait && wait.until > this.now()) return wait.reason;
  }
}

export type RelayOffer = { from: RelayTarget; to: RelayTarget; reason: RelayReason };

/** One turn, always forward. An offer does not authorize a network request. */
export class RelayTurn {
  private index = 0;
  private minimum = 0;
  private pending?: RelayOffer;
  private stopped = false;

  private constructor(private route: RelayRoute, private waits: RelayCooldowns) {}

  static start(input: unknown, saved: readonly Connection[], selected: Connection, waits: RelayCooldowns) {
    const route = relayRoute(input, saved);
    if (route && matchesTarget(route.order[0], relayTarget(selected))) return new RelayTurn(route, waits);
  }

  get current() { return this.route.order[this.index]; }

  stop() {
    this.stopped = true;
    this.pending = undefined;
  }

  offer(reason: RelayReason, requiredTokens: number): RelayOffer | undefined {
    if (this.stopped || this.pending || !Number.isSafeInteger(requiredTokens) || requiredTokens <= 0) return;
    if (reason === 'context') this.minimum = this.current.contextTokens ?? Infinity;
    const to = this.route.order.slice(this.index + 1).find(item => !this.waits.reason(item) &&
      (!this.minimum || (item.contextTokens ?? 0) > this.minimum) && (!item.contextTokens || item.contextTokens > requiredTokens));
    if (!to) { this.stop(); return; }
    this.pending = Object.freeze({ from: this.current, to, reason });
    return this.pending;
  }

  /** Only the exact object held by the main process can be consumed, once, for unchanged settings. */
  accept(offer: RelayOffer, input: unknown, saved: readonly Connection[]) {
    const route = relayRoute(input, saved);
    if (this.stopped || this.pending !== offer || !route || !this.currentRoute(route) || this.waits.reason(offer.to)) {
      this.stop();
      return;
    }
    this.index = this.route.order.indexOf(offer.to);
    this.pending = undefined;
    return this.current;
  }

  private currentRoute(route: RelayRoute) {
    return route.carry === this.route.carry && route.order.length === this.route.order.length &&
      route.order.every((item, index) => matchesTarget(item, this.route.order[index]));
  }
}
