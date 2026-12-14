import { copyFailedMessage } from '../friendly-error';

export type CopyState = '' | 'done' | 'failed';

/** Writes text with the given copier and reports whether it reached the clipboard, never throwing. */
export async function copyWith(write: (text: string) => Promise<{ ok: boolean } | void>, text: string): Promise<CopyState> {
  try {
    const result = await write(text);
    return result && !result.ok ? 'failed' : 'done';
  } catch { return 'failed'; }
}

/** A quiet status line when a copy button couldn't write to the clipboard. */
export function CopyNote({ state }: { state: CopyState }) {
  return state === 'failed' ? <p className="muted copy-note" role="status">{copyFailedMessage}</p> : null;
}
