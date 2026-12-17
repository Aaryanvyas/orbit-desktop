import { presets, requiresProviderKey, requiresWebSearch, type Connection } from './shared';

/** Public destination snapshot. Never copy authentication, a key hint, or arbitrary saved fields. */
export type RelayTarget = Pick<Connection, 'id' | 'name' | 'kind' | 'model' | 'url' | 'contextTokens'>;
export type RelayCarry = 'light' | 'balanced' | 'full';
export type RelayRoute = { enabled: true; carry: RelayCarry; order: RelayTarget[]; cache?: true };
export type RelayReceipt = {
  from: string; to: string; host: string; model: string; carried: number; full: number; cache?: true;
};
export type RelayPreview = {
  from: RelayTarget; to: RelayTarget; reason: string; carry: RelayCarry; continuing: boolean;
  system: string; messages: { role: 'assistant' | 'user'; text: string }[];
  carried: number; full: number; summarized: number; photoCount?: number; cache?: true;
};
export type RelayReview = { chat: string; token: string; share: RelayPreview };
/** Never silently re-enable a route when a changed model or saved credential is later restored. */
export function afterRelayEdit(route: RelayRoute | undefined, id: string, model?: string) {
  return route?.order.some(item => item.id === id && item.model !== model) ? undefined : route;
}
export const maxRelayTargets = 5;
const local = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Never add explicit cache writes to a custom server or an arbitrary gateway model. */
export function relayCache(target?: RelayTarget) {
  if (target?.kind === 'anthropic' && target.url === presets.anthropic.url) return 'messages';
  if (target?.kind === 'openrouter' && target.url === presets.openrouter.url &&
      /^anthropic\/[a-z0-9][a-z0-9.-]*$/.test(target.model)) return 'gateway';
}

/** A different model, account, port or path is not a different service. */
export function relayService(target: RelayTarget) {
  const host = new URL(target.url).hostname;
  return local.has(host) ? 'loopback' : host;
}

export function relayTarget(saved: Connection): RelayTarget | undefined {
  const { id, name, kind, model, url, contextTokens } = saved;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) || /^(?:phone-identity$|fleet-)/i.test(id) ||
      !name || name.length > 80 || !model || model.length > 256 || name.trim() !== name ||
      model.trim() !== model || /[\p{Cc}\p{Cf}]/u.test(name + model) ||
      !Object.hasOwn(presets, kind) || kind === 'codex' || saved.webSearch || requiresWebSearch(kind, model) ||
      (requiresProviderKey(kind) && !saved.keyMask) ||
      (contextTokens !== undefined && (!Number.isSafeInteger(contextTokens) || contextTokens < 1 || contextTokens > 1_000_000_000))) return;
  if (kind !== 'custom' && url !== presets[kind].url) return;
  try {
    const address = new URL(url);
    // Use only the exact canonical base the owner reviewed. Keep credentials and opaque keys in paths out.
    if (url.length > 2048 || address.href.replace(/\/+$/, '') !== url || address.port === '0' ||
        address.hostname.endsWith('.') || address.username || address.password || /[?#@\\]/.test(url) ||
        (address.protocol !== 'https:' && !(address.protocol === 'http:' && local.has(address.hostname))) ||
        (kind === 'custom' && !/^\/(?:api(?:\/v1)?|v1(?:beta)?(?:\/openai)?)?$/.test(address.pathname))) return;
  } catch { return; }
  return { id, name, kind, model, url, contextTokens };
}

export function matchesTarget(target: RelayTarget, other?: RelayTarget) {
  return other && target.id === other.id && target.kind === other.kind && target.name === other.name &&
    target.model === other.model && target.url === other.url && target.contextTokens === other.contextTokens;
}

/** Restoring a profile or editing a connection must never silently retarget a reviewed route. */
export function relayRoute(input: unknown, saved: readonly Connection[]): RelayRoute | undefined {
  const value = input as Partial<RelayRoute> | undefined;
  if (value?.enabled !== true || !['light', 'balanced', 'full'].includes(value.carry ?? '') ||
      !Array.isArray(value.order) || value.order.length < 2 || value.order.length > maxRelayTargets) return;
  const order: RelayTarget[] = [];
  const hosts = new Set<string>();
  for (const reviewed of value.order) {
    const matches = saved.filter(item => item.id === reviewed?.id);
    const target = matches.length === 1 && relayTarget(matches[0]);
    if (!target || !matchesTarget(target, reviewed) || hosts.has(relayService(target))) return;
    order.push(Object.freeze(target));
    hosts.add(relayService(target));
  }
  if (value.cache !== undefined && (value.cache !== true || !order.slice(1).some(relayCache))) return;
  return { enabled: true, carry: value.carry!, order, ...(value.cache ? { cache: true } : {}) };
}
