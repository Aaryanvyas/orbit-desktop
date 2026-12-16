import type { SearchReport } from '../shared';
import { CopyMessage } from './message-actions';

export function SearchAnswer({ text, report }: { text: string; report: SearchReport }) {
  const sources = Array.isArray(report?.sources) ? report.sources.slice(0, 20).filter(item =>
    item && typeof item.title === 'string' && typeof item.url === 'string') : [];
  return <div className="web-answer">
    <small>Web search · Read only</small>
    <div className="web-answer-text">{text}</div>
    {sources.length ? <details>
      <summary>{report.cited ? 'Cited pages' : 'Pages found, not cited'} · {sources.length}</summary>
      <ol>{sources.map(({ title, url }, index) => <li key={index}>
        <strong>{title}</strong>
        <div><span dir="ltr">{url}</span><CopyMessage text={url} label={'Copy address for ' + title}/></div>
      </li>)}</ol>
    </details> : <small>No sources returned. This answer may not reflect a live search.</small>}
  </div>;
}
