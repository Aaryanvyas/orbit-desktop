/** Where people fix a model connection. Matches the heading in the Settings view. */
export const connectionSettings = 'Settings > Model connection';

export type FriendlyError = {
  /** A short, calm sentence that says what happened and what to do next. */
  message: string;
  /** The original text, kept for a tooltip when the friendly message replaced it. */
  detail?: string;
};

const networkCodes: Record<string, (name: string, title: string) => string> = {
  ECONNREFUSED: name => `Nothing answered at ${name}. If it runs on this PC, start it, then try again.`,
  ECONNRESET: name => `The connection to ${name} dropped. Try again.`,
  EPIPE: name => `The connection to ${name} dropped. Try again.`,
  ETIMEDOUT: (_name, title) => `${title} took too long to respond. Try again in a moment.`,
  UND_ERR_CONNECT_TIMEOUT: (_name, title) => `${title} took too long to respond. Try again in a moment.`,
  UND_ERR_HEADERS_TIMEOUT: (_name, title) => `${title} took too long to respond. Try again in a moment.`,
  ENOTFOUND: name => `Orbit couldn't find ${name}. Check your connection and the address in ${connectionSettings}.`,
  EAI_AGAIN: name => `Orbit couldn't reach ${name}. Check your connection and try again.`,
  ENETUNREACH: name => `Orbit couldn't reach ${name}. Check your connection and try again.`,
  EHOSTUNREACH: name => `Orbit couldn't reach ${name}. Check your connection and try again.`,
  CERT_HAS_EXPIRED: name => `Orbit couldn't make a secure connection to ${name}. Check the address in ${connectionSettings}.`,
};

/** A friendly sentence for an HTTP status from a model provider. */
export function statusMessage(status: number, name = 'The model server'): string {
  if (status === 401 || status === 403) return `${name} turned down the API key. Check it in ${connectionSettings}.`;
  if (status === 404) return `Couldn't find the model server at that address. Check the address and model in ${connectionSettings}.`;
  if (status === 408 || status === 504) return `${name} took too long to respond. Try again in a moment.`;
  if (status === 429) return `${name} says you've hit a limit. Wait a minute, then try again.`;
  if (status >= 500) return `${name} is unavailable right now. Try again later.`;
  return `${name} rejected the request. Check the model in ${connectionSettings}.`;
}

function codeOf(error: unknown): string | undefined {
  for (let current = error, depth = 0; current && typeof current === 'object' && depth < 4; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && code) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

function statusOf(error: unknown): number | undefined {
  const status = error && typeof error === 'object' ? (error as { status?: unknown }).status : undefined;
  return typeof status === 'number' && status >= 400 && status < 600 ? status : undefined;
}

function textOf(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  const message = error && typeof error === 'object' ? (error as { message?: unknown }).message : undefined;
  return typeof message === 'string' ? message : '';
}

/** A friendly message for a low-level network failure such as ECONNREFUSED, or undefined for any other error. */
export function networkErrorMessage(error: unknown, name = 'the model server'): string | undefined {
  const code = codeOf(error);
  const byCode = code ? networkCodes[code] : undefined;
  return byCode?.(name, name.charAt(0).toUpperCase() + name.slice(1));
}

/**
 * Turns a raw error, status code or message into a short message people can act on.
 * Messages Orbit already wrote for people pass through unchanged.
 */
export function friendlyError(error: unknown, name = 'the model server'): FriendlyError {
  const title = name.charAt(0).toUpperCase() + name.slice(1);
  const raw = textOf(error).trim();
  const detail = raw || undefined;
  const status = typeof error === 'number' ? error : statusOf(error);
  // A status with a bare or technical message gets a written one; a message Orbit already wrote stays.
  if (status !== undefined && (!raw || raw.includes(String(status)))) return { message: statusMessage(status, title), detail };
  const code = codeOf(error) ?? raw.match(/\b(E[A-Z]{3,}|UND_ERR_[A-Z_]+|CERT_HAS_EXPIRED)\b/)?.[1];
  const byCode = code ? networkCodes[code] : undefined;
  if (byCode) return { message: byCode(name, title), detail };
  if (/\b(?:AbortError|TimeoutError)\b|timed? ?out\b/i.test(raw)) {
    return { message: `${title} took too long to respond. Try again in a moment.`, detail };
  }
  if (/^(?:fetch failed|failed to fetch|network ?error|load failed|socket hang up)\.?$/i.test(raw)) {
    return { message: `Orbit couldn't reach ${name}. Check your connection and try again.`, detail };
  }
  const httpStatus = raw.match(/\b(?:status|HTTP)\s*:?\s*(4\d\d|5\d\d)\b/i)?.[1];
  if (httpStatus) return { message: statusMessage(Number(httpStatus), title), detail };
  if (!raw || /^\s*at\s|\n\s+at\s/.test(raw) || raw.length > 400) {
    return { message: 'Something went wrong. Try again, and if it keeps happening, check the details.', detail };
  }
  return { message: raw };
}
