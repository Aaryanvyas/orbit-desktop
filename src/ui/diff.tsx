import * as en from './locales/en';
import { message as uiText } from './locale';
import type { ReactNode } from 'react';
import { diffLines } from 'diff';
import type { WorkspaceChange } from '../shared';

type Row = { before?: number; after?: number; text: string; kind?: 'added' | 'removed' };

function lines(value: string): string[] {
  return value ? value.replace(/\r?\n$/, '').split(/\r?\n/) : [];
}

function changesBetween(before: string | null, after: string | null): Row[] | undefined {
  const changes = diffLines(before ?? '', after ?? '', { timeout: 150, maxEditLength: 2000 });
  let previousLine = 0;
  let nextLine = 0;
  return changes?.flatMap(change => lines(change.value).map(text => ({
    before: change.added ? undefined : ++previousLine,
    after: change.removed ? undefined : ++nextLine,
    text,
    kind: change.added ? 'added' : change.removed ? 'removed' : undefined,
  })));
}

const number = (line?: number) => <span className="diff-line-number" aria-hidden="true">{line}</span>;

function DiffRows({ rows, side, empty, mark }: {
  rows: Row[]; side?: 'before' | 'after'; empty: string; mark?: (line: number) => ReactNode;
}) {
  return <pre className="scroll diff-code" tabIndex={0} role="region" aria-label={side === 'before' ? uiText(en.before) : side === 'after' ? uiText(en.after) : uiText(en.inline_diff)}>
    {rows.length ? rows.map((row, index) => <span className={['diff-row', row.kind, side ? 'diff-one-number' : 'diff-two-numbers'].filter(Boolean).join(' ')} key={index}>
      {side !== 'after' && number(row.before)}
      {side !== 'before' && (mark && row.after ? mark(row.after) : number(row.after))}
      <span className="diff-sign" role={row.kind ? 'img' : undefined} aria-label={row.kind ? uiText(row.kind === 'added' ? en.diff_added_line : en.diff_removed_line) : undefined}>{row.kind === 'added' ? '+' : row.kind === 'removed' ? '−' : ' '}</span>
      <span>{row.text || ' '}</span>
    </span>) : <span className="diff-empty">{empty}</span>}
  </pre>;
}

/** `mark` draws the new file's line numbers. `footer` adds something under each file. */
export function ChangePreview({ changes, mark, footer }: { changes: WorkspaceChange[]; mark?: (path: string, line: number) => ReactNode; footer?: (path: string) => ReactNode }) {
  return <div className="diff-list">{changes.map(change => {
    const line = mark && ((value: number) => mark(change.path, value));
    const rows = changesBetween(change.before, change.after);
    const before = rows?.filter(row => row.before !== undefined) ??
      lines(change.before ?? '').map((text, index) => ({ text, before: index + 1 }));
    const after = rows?.filter(row => row.after !== undefined) ??
      lines(change.after ?? '').map((text, index) => ({ text, after: index + 1 }));
    return <section className="diff-file" key={change.path}>
      <div className="diff-label"><strong role="heading" aria-level={3}>{change.path}</strong><span>{change.before === null ? uiText(en.new_file) : change.after === null ? uiText(en.remove_file) : uiText(en.edit)}</span></div>
      <div className="diff-columns">
        <div><p>{uiText(en.before)}</p><DiffRows rows={before} side="before" empty={uiText(change.before === null ? en.diff_file_absent : en.diff_file_empty)}/></div>
        <div><p>{uiText(en.after)}</p><DiffRows rows={after} side="after" mark={line} empty={uiText(change.after === null ? en.diff_file_absent : en.diff_file_empty)}/></div>
      </div>
      <div className="diff-inline">
        <DiffRows rows={rows ?? []} mark={line} empty={uiText(rows ? en.diff_file_empty : en.diff_too_large_inline)}/>
      </div>
      {footer?.(change.path)}
    </section>;
  })}</div>;
}
