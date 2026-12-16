import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import type { FleetApproval } from '../fleet-types';
import { checkBrowseUrl } from './browse';

const addressError = 'Enter one public https page without sign-in details, a port, query or fragment.';

/** A proposal is never a grant. Keep the address simple enough to show in full on a review card. */
export function publicPage(value: unknown): URL {
  if (typeof value !== 'string' || value.length > 511 || /\s/.test(value) || !/^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9_~./-]*)?$/i.test(value)) {
    throw new Error(addressError);
  }
  const checked = checkBrowseUrl(value);
  if ('error' in checked) throw new Error(addressError);
  const url = new URL(checked.url);
  const host = url.hostname;
  if (isIP(host) || host.length > 253 || host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      /\.(?:onion|arpa|invalid|test|example)$/.test(host) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(value)) throw new Error(addressError);
  return url;
}

interface PageRequest {
  readPage?: unknown;
  browse?: unknown;
  workspace?: unknown;
  autonomy?: unknown;
  provider?: unknown;
  model?: unknown;
}

/** The caller supplies the provider explicitly. No workspace means no file, command or interaction tools. */
export function pageProposal(input: PageRequest): string | undefined {
  if (input.readPage === undefined) return;
  if (input.workspace || input.browse || input.autonomy === 'auto') throw new Error('Read one page without a folder, automatic changes or browser controls.');
  if (!input.provider || input.provider === 'any' || input.provider === 'custom') throw new Error('Choose a specific built-in provider to read this page.');
  if (typeof input.model !== 'string' || !/^[\x21-\x7e][\x20-\x7e]{0,255}$/.test(input.model.trim())) throw new Error('Choose a model for this page.');
  return publicPage(input.readPage).href;
}

type PageTask = PageRequest & { id: string; provider: string; model: string };

function pageDetail(task: PageTask, url: string) {
  return [url, '', 'Read this page once without signing in. No links, forms or downloads.',
    'Share public text with ' + task.provider + ' / ' + task.model.trim() + '. The answer stays in the task.'].join('\n');
}

export function pageReview(task: PageTask): FleetApproval {
  const url = pageProposal(task);
  if (!url) throw new Error('Choose one public page first.');
  return { id: randomUUID(), kind: 'browse_page', summary: 'Read one public page', detail: pageDetail(task, url),
    params: { scope: 'read-once', task: task.id, url, origin: new URL(url).origin }, requestedAt: Date.now() };
}

/** Check both the actual destination and what was shown, not just the name of the requested tool. */
export function matchesPageReview(task: PageTask, approval: FleetApproval | undefined, url: string) {
  return approval?.kind === 'browse_page' && approval.params.scope === 'read-once' && approval.params.task === task.id &&
    approval.params.url === url && approval.params.origin === publicPage(url).origin && pageProposal(task) === url &&
    approval.summary === 'Read one public page' && approval.detail === pageDetail(task, url);
}
