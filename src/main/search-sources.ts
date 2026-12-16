import type { SearchReport } from '../shared';
import { checkBrowseUrl } from './browse';

export type ReportSources = (report: SearchReport) => void;

/** Data only. Parsing a citation never opens the URL, performs DNS or loads a preview. */
export function addSource(into: Map<string, string>, url: unknown, title: unknown) {
  if (into.size >= 20 || typeof url !== 'string' || !/^https?:\/\//i.test(url)
    || /[\p{Cc}\p{Cf}\\]/u.test(url) || url.length > 2048) return;
  const valid = checkBrowseUrl(url);
  if ('error' in valid || valid.url.length > 2048 || into.has(valid.url)) return;
  const parsed = new URL(valid.url);
  for (const name of parsed.searchParams.keys()) {
    if (/(?:^|[_-])(?:auth|key|token|signature|password|secret|session|sig)(?:$|[_-])/i.test(name)) return;
  }
  const label = typeof title === 'string' ? title.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  into.set(valid.url, label || parsed.host);
}

export function reportSources(report: ReportSources, citations: Map<string, string>, found?: Map<string, string>) {
  const list = citations.size || !found ? citations : found;
  report({ cited: !!citations.size, sources: [...list].map(([url, title]) => ({ url, title })) });
}
