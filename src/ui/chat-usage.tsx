import { memo } from 'react';
import type { Message, ReplyUsage } from '../shared';

const valid = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const tokens = (n?: number) => valid(n) && Number.isSafeInteger(n) && n <= 1_000_000_000 ? n : undefined;
const cost = (n?: number) => valid(n) && n <= 1_000_000 ? n : undefined;
const quantity = (n: number) => n.toLocaleString('en-US');
const amount = (n: number) => n > 0 && n < .000001 ? '<0.000001' : n.toLocaleString('en-US', { maximumFractionDigits: 6 });

function label(usage: ReplyUsage, missing = 'Usage not reported') {
  const values: string[] = [];
  if (usage.total !== undefined) values.push(quantity(usage.total) + ' tokens');
  if (usage.input !== undefined) values.push(quantity(usage.input) + ' in');
  if (usage.cached) values.push(quantity(usage.cached) + ' cached');
  if (usage.output !== undefined) values.push(quantity(usage.output) + ' out');
  if (usage.estimatedUsd !== undefined) values.push(usage.estimatedUsd > 0 && usage.estimatedUsd < .000001
    ? 'Est. under US$0.000001' : 'Est. US$' + amount(usage.estimatedUsd));
  if (usage.credits !== undefined) values.push(amount(usage.credits) + ' credits');
  return values.join(' · ') || missing;
}

/** The selected path only. Never add the context ring, retries on another branch or a summary twice. */
export function usageSummary(messages: readonly Message[]) {
  const rows: { model: string; usage: ReplyUsage }[] = [];
  const totals: ReplyUsage = {};
  let priced = 0, counted = 0, completed = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const item = messages[index];
    if (item.role !== 'assistant' || item.status !== 'done' || item.notice ||
      (item.usage === undefined && item.usedTokens === undefined)) continue;
    const raw = item.usage;
    const usage: ReplyUsage = { total: tokens(raw?.total) ?? tokens(item.usedTokens), input: tokens(raw?.input),
      output: tokens(raw?.output), cached: tokens(raw?.cached), credits: cost(raw?.credits), estimatedUsd: cost(raw?.estimatedUsd) };
    if (usage.total !== undefined) { counted++; totals.total = (totals.total ?? 0) + usage.total; }
    if (usage.credits !== undefined) { priced++; totals.credits = (totals.credits ?? 0) + usage.credits; }
    else if (usage.estimatedUsd !== undefined) { priced++; totals.estimatedUsd = (totals.estimatedUsd ?? 0) + usage.estimatedUsd; }
    completed++;
    if (rows.length < 30) rows.push({ model: typeof item.model === 'string' && item.model || 'Reply', usage });
  }
  return { rows, totals, priced, counted, completed };
}

export const ChatUsage = memo(function ChatUsage({ messages }: { messages: readonly Message[] }) {
  const { rows, totals, priced, counted, completed } = usageSummary(messages);
  if (!rows.length) return null;
  return <details className="chat-usage">
    <summary>Usage · {label(totals, 'No totals reported')}</summary>
    <p>Current branch, completed replies only. Token totals for {counted} of {completed}; costs for {priced} of {completed}.</p>
    <p>Credits come from the provider. Dollar estimates use standard paid rates, not your bill. Free tiers, discounts and fees can change the cost.</p>
    <ol reversed start={completed}>{rows.map(({ model, usage }, index) =>
      <li key={completed - index}><strong>{model}</strong><span>{label(usage)}</span></li>)}</ol>
    {completed > rows.length && <p>Showing the latest 30 replies. Totals include all reports on this branch.</p>}
  </details>;
});
