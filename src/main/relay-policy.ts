import { matchesTarget, relayCache, relayRoute, relayService, relayTarget, type RelayRoute, type RelayTarget } from '../relay';
import type { Connection } from '../shared';

export const relayReasons = {
  rate: 'Request limit reached',
  credits: 'Out of credits',
  quota: 'Daily quota reached',
  outage: 'Service unavailable',
  context: 'This chat needs a larger context window',
} as const;
export type RelayReason = keyof typeof relayReasons;

/** Recognize a small catalog of explicit, internally consistent service refusals, never arbitrary prose.
 * On ambiguity (even if the HTTP status is usually transient), leave the normal error untouched. */
export function relayReason(status: number, detail: string): RelayReason | undefined {
  if (!detail.trim() || detail.length > 8192 || ![400, 402, 413, 422, 429, 503, 529].includes(status)) return;
  let packet;
  try { packet = JSON.parse(detail); } catch { return; }
  const error = packet?.error;
  if (!error || typeof error !== 'object' || Array.isArray(error) ||
      Object.keys(packet).some(key => !['error', 'id', 'object', 'model', 'created', 'provider', 'request_id', 'type', 'choices'].includes(key)) ||
      (packet.choices !== undefined && (!Array.isArray(packet.choices) || packet.choices.length)) ||
      (packet.type !== undefined && packet.type !== 'error') ||
      Object.keys(error).some(key => !['code', 'type', 'status', 'message', 'param'].includes(key)) ||
      (error.param != null && error.param !== 'messages' && error.param !== 'input') ||
      (error.message !== undefined && typeof error.message !== 'string')) return;
  if (typeof error.code === 'number' && error.code !== status) return;
  const tags = [error.code, error.type, error.status].filter(x => x != null && x !== status);
  if (tags.some(tag => typeof tag !== 'string')) return;
  const code = tags.map(x => x.toLowerCase());
  const message = (error.message ?? '').trim().toLowerCase().replace(/[.!]$/, '');
  // All supplied tags must belong to one family, and any supplied message must confirm the same reason.
  const matches = (positive: string[], also: string[], wording: RegExp) =>
    code.every(tag => positive.includes(tag) || also.includes(tag)) &&
    (message ? wording.test(message) : code.some(tag => positive.includes(tag)));
  if ([400, 413, 422].includes(status) && matches(['context_length_exceeded', 'context_window_exceeded', 'input_too_long'],
    ['invalid_request_error', 'invalid_argument', 'bad_request'],
    /^(?:context (?:length|window) exceeded|input is too long|prompt is too long(?:: \d+ tokens(?: > \d+ maximum)?)?|this model's maximum context length is \d+ tokens(?:\. however, you requested \d+ tokens)?|input token count \d+ exceeds the maximum \d+)$/)) return 'context';
  if ([400, 402, 429].includes(status) && matches(['insufficient_credits', 'credit_balance_exhausted', 'insufficient_quota'],
    ['invalid_request_error', 'billing_error'], /^(?:your )?(?:credit balance is too low|insufficient credits|prepaid credits (?:are )?depleted|out of credits)$/)) return 'credits';
  if (status === 429) {
    if (matches(['daily_quota_exceeded'], ['rate_limit_exceeded', 'resource_exhausted', 'rate_limit_error'],
      /^(?:daily (?:quota|limit)|(?:requests|tokens) per day) exceeded$/)) return 'quota';
    if (matches(['rate_limit_exceeded', 'rate_limit_error', 'too_many_requests'], ['tokens', 'requests', 'resource_exhausted'],
      /^(?:too many requests|rate limit (?:reached|exceeded)|(?:requests|tokens) per minute exceeded)$/)) return 'rate';
  }
  if ([503, 529].includes(status) && matches(['service_unavailable_error', 'server_is_overloaded', 'overloaded_error', 'unavailable'],
    [], /^(?:service (?:temporarily )?unavailable|(?:server is )?overloaded|server busy)(?:[.,] (?:please )?try again later)?$/)) return 'outage';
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

export type RelayOffer = { from: RelayTarget; to: RelayTarget; reason: RelayReason; cache?: true };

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
    this.pending = Object.freeze({ from: this.current, to, reason,
      ...(this.route.cache && relayCache(to) ? { cache: true as const } : {}) });
    return this.pending;
  }

  valid(input: unknown, saved: readonly Connection[]) {
    const route = relayRoute(input, saved);
    return !this.stopped && !!route && this.currentRoute(route);
  }

  /** Only the exact object held by the main process can be consumed, once, for unchanged settings. */
  accept(offer: RelayOffer, input: unknown, saved: readonly Connection[]) {
    if (this.pending !== offer || !this.valid(input, saved) || this.waits.reason(offer.to)) {
      this.stop();
      return;
    }
    this.index = this.route.order.indexOf(offer.to);
    this.pending = undefined;
    return this.current;
  }

  private currentRoute(route: RelayRoute) {
    return route.carry === this.route.carry && route.cache === this.route.cache && route.order.length === this.route.order.length &&
      route.order.every((item, index) => matchesTarget(item, this.route.order[index]));
  }
}
