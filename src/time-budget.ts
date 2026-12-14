/** A blank field leaves the existing turn and stall limits in charge. */
export const maxBudgetMinutes = 72 * 60;
export const budgetExpired = 'Time budget reached. Resume when you’re ready for another run.';

export function validBudget(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= maxBudgetMinutes;
}

export function readBudget(value: unknown) {
  if (value === undefined || validBudget(value)) return value;
  throw new Error('Enter a time budget from 0.1 to 72 hours, or leave it empty for no limit.');
}

export function deadline(minutes: number | undefined, now: number) {
  return validBudget(minutes) ? now + minutes * 60_000 : undefined;
}

/** Time spent waiting for a person to review a step is outside the run. */
export function approvalDeadline(minutes: number | undefined, left: number | undefined, now: number) {
  const cap = deadline(minutes, now);
  if (cap === undefined || left === undefined) return cap;
  if (!Number.isSafeInteger(left) || left < 0) return now;
  return Math.min(now + left, cap);
}

/** Timers can run late after sleep or a busy event loop. Recheck the clock at each dispatch. */
export function runBudget(limit: number | undefined, onExpire: () => void, parent?: AbortSignal) {
  const timeout = new AbortController();
  const signal = parent ? AbortSignal.any([parent, timeout.signal]) : timeout.signal;
  const expire = () => {
    if (signal.aborted) return;
    timeout.abort();
    onExpire();
  };
  const timer = limit === undefined ? undefined : setTimeout(expire, Math.max(0, limit - Date.now()));
  function elapsed() {
    if (limit !== undefined && Date.now() >= limit) expire();
    return timeout.signal.aborted;
  }
  return {
    signal, elapsed,
    throwIfAborted() { elapsed(); signal.throwIfAborted(); },
    dispose() { clearTimeout(timer); },
  };
}
