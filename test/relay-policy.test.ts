import { expect, it } from 'vitest';
import { presets, type Connection } from '../src/shared';
import { afterRelayEdit, relayRoute, relayService, relayTarget, type RelayRoute } from '../src/relay';
import { RelayCooldowns, RelayTurn, relayReason, relayWait } from '../src/main/relay-policy';

const local: Connection = { id: 'local', name: 'Desk', kind: 'ollama', url: presets.ollama.url, model: 'small', contextTokens: 8192 };
const remote: Connection = { id: 'next', name: 'Hosted', kind: 'custom', url: 'https://chat.example/v1', model: 'larger', contextTokens: 32768 };
const last: Connection = { ...remote, id: 'third', name: 'Third', url: 'https://other.example', model: 'large', contextTokens: 65536 };
const saved = [local, remote, last];
function settings(connections = saved): RelayRoute {
  return { enabled: true, carry: 'balanced', order: connections.map(item => relayTarget(item)!) };
}
const start = (waits = new RelayCooldowns(), connections = saved) => RelayTurn.start(settings(connections), connections, connections[0], waits)!;

it('stays off without a complete, named, explicitly enabled route for the selected connection', () => {
  const valid = settings();
  for (const input of [undefined, false, {}, { ...valid, enabled: 1 }, { ...valid, enabled: false },
    { ...valid, carry: 'other' }, { ...valid, order: [remote] }, { ...valid, order: [null, local] },
    { ...valid, order: [...saved, ...saved] }]) expect(relayRoute(input, saved)).toBeUndefined();
  expect(relayRoute(valid, [...saved, remote])).toBeUndefined();
  expect(RelayTurn.start(valid, saved, remote, new RelayCooldowns())).toBeUndefined();
  expect(RelayTurn.start(valid, saved, { ...local, model: 'override' }, new RelayCooldowns())).toBeUndefined();
  expect(relayRoute(settings(), saved)).toEqual(settings());
});

it.each(['http://host.example/v1', 'http://10.0.2.2/v1', 'http://127.1/v1', 'http://127.0.0.1.example/v1',
  'https://person@host.example/v1', 'https://host.example./v1', 'https://host.example:0/v1', 'https://host.example/v1?',
  'https://host.example/v1#', 'https://host.example/v1?x=1', 'https://host.example/path/v1', 'file:///v1', 'not a url'])
('refuses an unsafe or ambiguous destination %s', url => {
  expect(relayTarget({ ...remote, url })).toBeUndefined();
});

it('never serializes credentials or follows an address override, CLI or web-searching model', () => {
  const direct: Connection = { ...remote, kind: 'google', url: presets.google.url };
  expect(relayTarget(direct)).toBeUndefined();
  const target = relayTarget({ ...direct, keyMask: 'masked' });
  expect(target).toEqual(direct);
  expect(target).not.toHaveProperty('keyMask');
  expect(relayTarget({ ...local, url: remote.url })).toBeUndefined();
  expect(relayTarget({ ...remote, kind: 'codex', url: presets.codex.url })).toBeUndefined();
  expect(relayTarget({ ...remote, webSearch: true })).toBeUndefined();
  expect(relayTarget({ ...remote, kind: 'openrouter', model: 'search:online', keyMask: 'masked', url: presets.openrouter.url })).toBeUndefined();
  expect(relayTarget({ ...remote, name: 'Desk\u202e' })).toBeUndefined();
  expect(relayTarget({ ...remote, id: 'phone-identity' })).toBeUndefined();
  expect(relayTarget({ ...remote, contextTokens: -1 })).toBeUndefined();
});

it('never hops across accounts, paths, ports, models or loopback aliases of the same service', () => {
  for (const url of ['https://chat.example:8443/api/v1', 'https://chat.example/v1',
    'http://localhost:3000', 'http://127.0.0.1:3211', 'http://[::1]:3211/v1']) {
    const other = { ...last, url };
    expect(relayService(other)).toBe(url.startsWith('https:') ? 'chat.example' : 'loopback');
    expect(relayRoute(settings([local, remote, other]), [local, remote, other])).toBeUndefined();
  }
});

it.each([
  [429, { type: 'rate_limit_error' }, 'rate'],
  [429, { status: 'RESOURCE_EXHAUSTED', message: 'Requests per day exceeded' }, 'quota'],
  [429, { code: 'daily_quota_exceeded' }, 'quota'],
  [429, { type: 'insufficient_quota', code: 'credit_balance_exhausted' }, 'credits'],
  [402, { code: 402, message: 'Insufficient credits.' }, 'credits'],
  [400, { type: 'invalid_request_error', message: 'Your credit balance is too low.' }, 'credits'],
  [503, { status: 'UNAVAILABLE' }, 'outage'],
  [529, { type: 'overloaded_error' }, 'outage'],
  [400, { code: 'context_length_exceeded' }, 'context'],
  [413, { message: 'Prompt is too long: 201001 tokens' }, 'context'],
  [422, { code: 'input_too_long' }, 'context'],
] as const)('recognizes a definite %i rejection as %s', (status, error, reason) => {
  expect(relayReason(status, JSON.stringify({ error }))).toBe(reason);
});

it('refuses uncertain, policy, account, payment, spend, regional and malicious errors', () => {
  for (const status of [200, 401, 403, 404, 408, 504]) expect(relayReason(status, '')).toBeUndefined();
  for (const message of ['payment method required', 'region restricted', 'safety refusal', 'permission denied',
    'content_filter', 'API access denied', 'spend cap', 'billing verification required', 'plan limit reached'])
    expect(relayReason(429, JSON.stringify({ error: { type: 'rate_limit_error', message } }))).toBeUndefined();
  for (const detail of ['{}', '{"error":1}', 'rate limit', '{"error":{"code":403,"type":"rate_limit_error"}}',
    '{"error":{"code":"project_spend_limit_exceeded","type":"insufficient_quota"}}',
    '{"error":{"code":"invalid_api_key","type":"rate_limit_error"}}',
    '{"error":{"type":"rate_limit_error","status":"UNAUTHORIZED"}}',
    '{"error":{"type":"rate_limit_error","code":"unknown_limit"}}',
    '{"error":{"type":"rate_limit_error","message":"\\u0070olicy"}}',
    '{"error":{"type":"rate_limit_error","code":{"unexpected":true}}}', ' '.repeat(8193)])
    expect(relayReason(429, detail)).toBeUndefined();
  expect(relayReason(402, '{"error":{"type":"billing_error"}}')).toBeUndefined();
  expect(relayReason(413, '{"error":{"message":"file too large"}}')).toBeUndefined();
  expect(relayReason(429, '')).toBeUndefined();
  for (const status of [500, 502, 503, 529]) {
    expect(relayReason(status, '')).toBeUndefined();
    for (const type of ['server_error', 'api_error'])
      expect(relayReason(status, JSON.stringify({ error: { type } }))).toBeUndefined();
  }
});

it('requires a consistent affirmative refusal, even for a familiar HTTP code or structured error tag', () => {
  for (const [status, error] of [
    [503, { status: 'UNAVAILABLE', message: 'Reply lost' }],
    [529, { type: 'overloaded_error', message: 'Overloaded after starting the job' }],
    [429, { type: 'rate_limit_error', message: 'Accepted, waiting for results' }],
    [429, { type: 'rate_limit_error', code: 'context_length_exceeded' }],
    [429, { type: 'rate_limit_error', message: 'Rate limit exceeded', accepted: true }],
    [429, { status: 'RESOURCE_EXHAUSTED' }], [429, { type: 'rate_limit_error', message: {} }],
    [400, { code: 'context_length_exceeded', message: 'Queued' }],
    [402, { type: 'insufficient_credits', message: 'Charged for part of the run' }],
  ] as const) expect(relayReason(status, JSON.stringify({ error }))).toBeUndefined();
});

it('only permits one short busy retry before output; honors long Retry-After dates without caps', () => {
  const now = Date.UTC(2026, 1, 1);
  expect(relayWait('rate', null, now, true)).toEqual({ retryMs: 1000 });
  expect(relayWait('outage', '4', now, true)).toEqual({ retryMs: 4000 });
  expect(relayWait('rate', '4', now, false)).toEqual({ cooldownMs: 4000 });
  expect(relayWait('rate', '120000', now, true)).toEqual({ cooldownMs: 120000000 });
  expect(relayWait('rate', new Date(now + 3600000).toUTCString(), now, true)).toEqual({ cooldownMs: 3600000 });
  expect(relayWait('outage', 'nonsense', now, true)).toEqual({ cooldownMs: 60000 });
  expect(relayWait('quota', null, now, true)).toEqual({ cooldownMs: 86400000 });
  expect(relayWait('credits', null, now, true)).toEqual({ cooldownMs: 3600000 });
  expect(relayWait('context', null, now, true)).toEqual({ cooldownMs: 0 });
});

it('skips cooling providers, preserves longer waits, and returns to the first provider after recovery', () => {
  let now = 0;
  const waits = new RelayCooldowns(() => now);
  waits.record(local, 'rate', 1000);
  waits.record(remote, 'credits', 8000);
  waits.record(remote, 'rate', 500);
  expect(waits.reason({ ...remote, model: 'different', url: 'https://chat.example:8080' })).toBe('credits');
  const turn = start(waits);
  const offer = turn.offer(waits.reason(turn.current)!, 20)!;
  expect(offer.to).toEqual(last);
  expect(turn.current).toEqual(local);
  expect(turn.accept(offer, settings(), saved)).toEqual(last);
  expect(turn.offer('outage', 20)).toBeUndefined();
  now = 1000;
  expect(waits.reason(start(waits).current)).toBeUndefined();
  now = 8000;
  expect(start(waits).offer('quota', 20)?.to).toEqual(remote);
});

it('requires a strictly larger declared context across all later switches and room for the carried prompt', () => {
  for (const contextTokens of [undefined, 4096, 8192]) {
    expect(start(undefined, [local, { ...remote, contextTokens }, last]).offer('context', 400)?.to).toEqual(last);
  }
  expect(start(undefined, [{ ...local, contextTokens: undefined }, remote]).offer('context', 10)).toBeUndefined();
  expect(start().offer('rate', 32768)?.to).toEqual(last);
  const choices = [local, remote, { ...last, contextTokens: 4096 }];
  const turn = start(undefined, choices);
  turn.accept(turn.offer('context', 20)!, settings(choices), choices);
  expect(turn.offer('outage', 20)).toBeUndefined();
});

it('binds each offer once to the current turn, settings and destination, and stops on cancellation or concurrent cooldown', () => {
  const first = start(), other = start();
  const valid = first.offer('rate', 20)!;
  expect(Object.isFrozen(valid) && Object.isFrozen(valid.to)).toBe(true);
  expect(first.offer('credits', 20)).toBeUndefined();
  other.offer('rate', 20);
  expect(other.accept(valid, settings(), saved)).toBeUndefined();
  expect(first.accept(valid, settings(), saved)).toEqual(remote);
  expect(first.accept(valid, settings(), saved)).toBeUndefined();
  for (const changed of [{ name: 'Renamed' }, { model: 'other' }, { url: 'https://changed.example' }, { contextTokens: 65535 }]) {
    const turn = start();
    expect(turn.accept(turn.offer('rate', 20)!, settings(), [local, { ...remote, ...changed }, last])).toBeUndefined();
  }
  const turn = start();
  expect(turn.accept(turn.offer('credits', 20)!, { ...settings(), carry: 'full' }, saved)).toBeUndefined();
  const stopped = start(), proposal = stopped.offer('quota', 20)!;
  stopped.stop();
  expect(stopped.accept(proposal, settings(), saved)).toBeUndefined();
  const waits = new RelayCooldowns(), pending = start(waits), offer = pending.offer('quota', 20)!;
  waits.record(remote, 'credits', 1000);
  expect(pending.accept(offer, settings(), saved)).toBeUndefined();
});

it('turns relay off on a saved connection or model edit, not on a simple selection or unrelated change', () => {
  const route = settings();
  expect(afterRelayEdit(route, 'new')).toBe(route);
  expect(afterRelayEdit(route, local.id, local.model)).toBe(route);
  expect(afterRelayEdit(route, remote.id)).toBeUndefined();
  expect(afterRelayEdit(afterRelayEdit(route, remote.id, 'changed'), remote.id, remote.model)).toBeUndefined();
});
